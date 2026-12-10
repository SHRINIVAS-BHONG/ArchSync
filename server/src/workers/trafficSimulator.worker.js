import { parentPort, threadId } from 'node:worker_threads';

/**
 * Deterministic fast PRNG (Mulberry32) for reproducible Monte Carlo latency sampling
 * inside worker_threads without blocking the Node.js main Event Loop.
 */
function createPrng(seed) {
  let state = seed >>> 0;
  return function nextRand() {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getEffectiveCapacity(node, chaosNodeId) {
  if (chaosNodeId && node.id === chaosNodeId) return 0;
  const cfg = node.config || {};
  const replicas = Math.max(1, Number(cfg.replicas ?? 1));
  const baseCap = Math.max(10, Number(cfg.maxRps ?? 1500));

  switch (node.type) {
    case 'client':
    case 'cdn':
      return Math.max(100, Number(cfg.maxRps ?? 50000)) * replicas;
    case 'database': {
      const readReplicas = Math.max(0, Number(cfg.readReplicas ?? 0));
      const poolBoost = Math.min(1.5, Math.max(0.5, Number(cfg.connectionPoolSize ?? 100) / 100));
      return baseCap * (replicas + readReplicas * 0.65) * poolBoost;
    }
    case 'queue': {
      const partitions = Math.max(1, Number(cfg.partitionCount ?? 4));
      const concurrency = Math.max(1, Number(cfg.consumerConcurrency ?? 2));
      return Math.max(baseCap, partitions * concurrency * 250) * replicas;
    }
    default:
      return baseCap * replicas;
  }
}

function getBaseLatency(node) {
  const cfg = node.config || {};
  const base = Math.max(1, Number(cfg.baseLatencyMs ?? 12));
  const injected = Math.max(0, Number(cfg.injectedLatencyMs ?? 0));
  if (node.type === 'api_gateway') {
    return base + injected + Math.max(0, Number(cfg.authOverheadMs ?? 4));
  }
  return base + injected;
}

function computeDistributions(node, outgoingEdges, nodeMap, nodeLoadMap, incomingRps) {
  if (!outgoingEdges || outgoingEdges.length === 0) return [];
  const cfg = node.config || {};

  // Cache nodes only forward cache misses downstream
  let forwardRps = incomingRps;
  if (node.type === 'cache') {
    const hitRate = Math.min(0.99, Math.max(0, Number(cfg.cacheHitRate ?? 0.75)));
    forwardRps = incomingRps * (1 - hitRate);
  } else if (node.type === 'cdn') {
    const hitRate = Math.min(0.95, Math.max(0, Number(cfg.cacheHitRate ?? 0.45)));
    forwardRps = incomingRps * (1 - hitRate);
  } else if (node.type === 'api_gateway') {
    const rateLimit = Number(cfg.rateLimitRps ?? Infinity);
    if (Number.isFinite(rateLimit) && rateLimit > 0) {
      forwardRps = Math.min(forwardRps, rateLimit);
    }
  }

  // Only healthy capacity flows downstream when node is not completely failed
  const nodeState = nodeLoadMap.get(node.id);
  if (nodeState && nodeState.effectiveCapacity === 0) {
    return outgoingEdges.map((e) => ({ edge: e, rps: 0 }));
  }

  if (node.type === 'load_balancer') {
    const algo = cfg.algorithm || 'round-robin';
    if (algo === 'least-connections') {
      const scores = outgoingEdges.map((e) => {
        const target = nodeMap.get(e.target);
        if (!target) return 0.01;
        const cap = getEffectiveCapacity(target, null);
        const cur = nodeLoadMap.get(e.target)?.incomingRps ?? 0;
        return Math.max(0.05, cap - cur * 0.5);
      });
      const sum = scores.reduce((a, b) => a + b, 0) || 1;
      return outgoingEdges.map((e, i) => ({ edge: e, rps: (forwardRps * scores[i]) / sum }));
    }

    if (algo === 'weighted') {
      const weights = outgoingEdges.map((e) => {
        const target = nodeMap.get(e.target);
        const replicas = Number(target?.config?.replicas ?? 1);
        return Math.max(0.1, Number(e.weight ?? 1) * replicas);
      });
      const sum = weights.reduce((a, b) => a + b, 0) || 1;
      return outgoingEdges.map((e, i) => ({ edge: e, rps: (forwardRps * weights[i]) / sum }));
    }

    if (algo === 'ip-hash') {
      // Consistent hashing introduces realistic mild hotspot skew (~25% bias to primary shard)
      const weights = outgoingEdges.map((_, idx) => (idx === 0 ? 1.35 : 0.85));
      const sum = weights.reduce((a, b) => a + b, 0) || 1;
      return outgoingEdges.map((e, i) => ({ edge: e, rps: (forwardRps * weights[i]) / sum }));
    }

    // Round-robin default
    const perTarget = forwardRps / outgoingEdges.length;
    return outgoingEdges.map((e) => ({ edge: e, rps: perTarget }));
  }

  // Non-load-balancer nodes fan out requests proportionally by edge weight (capped at 1x per fan-out branch unless >1 weight)
  const totalWeight = outgoingEdges.reduce((acc, e) => acc + Math.max(0.1, Number(e.weight ?? 1)), 0);
  if (outgoingEdges.length === 1) {
    return [{ edge: outgoingEdges[0], rps: forwardRps }];
  }
  return outgoingEdges.map((e) => ({
    edge: e,
    rps: (forwardRps * Math.max(0.1, Number(e.weight ?? 1))) / totalWeight,
  }));
}

function sampleNodeLatency(baseLatencyMs, utilization, sampleCount, rand) {
  if (utilization <= 0) {
    return { p50: baseLatencyMs, p95: baseLatencyMs * 1.15, p99: baseLatencyMs * 1.25, samples: [] };
  }

  const samples = new Float64Array(sampleCount);
  const clampedUtil = Math.min(0.985, utilization);

  if (utilization >= 1.0) {
    // Saturated queue: heavy-tailed timeout and queueing delay
    const overload = Math.min(4, utilization - 1);
    for (let i = 0; i < sampleCount; i++) {
      const u = Math.max(1e-6, rand());
      const expJitter = -Math.log(u);
      samples[i] = baseLatencyMs * (4.5 + overload * 6) + expJitter * (180 + overload * 350);
    }
  } else {
    // M/M/c queuing delay with log-normal / exponential tail
    const queueFactor = clampedUtil / (1 - clampedUtil);
    const scale = baseLatencyMs * (0.25 + 0.55 * queueFactor);
    for (let i = 0; i < sampleCount; i++) {
      const u = Math.max(1e-6, rand());
      const expTail = -Math.log(u);
      const serviceJitter = baseLatencyMs * (0.75 + rand() * 0.5);
      samples[i] = serviceJitter + scale * expTail;
    }
  }

  samples.sort();
  const p50 = samples[Math.floor(sampleCount * 0.5)];
  const p95 = samples[Math.floor(sampleCount * 0.95)];
  const p99 = samples[Math.min(sampleCount - 1, Math.floor(sampleCount * 0.99))];

  return {
    p50: Number(p50.toFixed(2)),
    p95: Number(p95.toFixed(2)),
    p99: Number(p99.toFixed(2)),
  };
}

export function runTrafficSimulation({ graph, options = {} }) {
  const start = performance.now();
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];
  const trafficMultiplier = Math.max(0.1, Number(options.trafficMultiplier ?? 1.0));
  const tickCount = Math.min(48, Math.max(8, Number(options.tickCount ?? 20)));
  const sampleCount = Math.min(1000, Math.max(100, Number(options.sampleRequests ?? 400)));
  const chaosNodeId = options.chaosNodeId || null;
  const seed = Number(options.seed ?? 133742);
  const rand = createPrng(seed);

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const outgoingMap = new Map();
  const inDegreeMap = new Map(nodes.map((n) => [n.id, 0]));

  for (const edge of edges) {
    if (!nodeMap.has(edge.source) || !nodeMap.has(edge.target)) continue;
    if (!outgoingMap.has(edge.source)) outgoingMap.set(edge.source, []);
    outgoingMap.get(edge.source).push(edge);
    inDegreeMap.set(edge.target, (inDegreeMap.get(edge.target) || 0) + 1);
  }

  const nodeLoadMap = new Map();
  for (const node of nodes) {
    nodeLoadMap.set(node.id, {
      incomingRps: 0,
      effectiveCapacity: getEffectiveCapacity(node, chaosNodeId),
    });
  }

  // Entry nodes: client nodes, or cdn/root nodes if no client nodes exist
  let entryNodes = nodes.filter((n) => n.type === 'client');
  if (entryNodes.length === 0) {
    entryNodes = nodes.filter((n) => (inDegreeMap.get(n.id) || 0) === 0);
  }

  const queue = [];
  let totalIncomingRps = 0;

  for (const entry of entryNodes) {
    const baseEntryRps = Number(entry.config?.incomingRps ?? 1000);
    const burst = Number(entry.config?.burstMultiplier ?? 1.0);
    const rps = baseEntryRps * burst * trafficMultiplier;
    totalIncomingRps += rps;
    nodeLoadMap.get(entry.id).incomingRps += rps;
    queue.push({ nodeId: entry.id, rps, depth: 0 });
  }

  // Propagate flow across graph with cycle-depth protection
  const maxDepth = Math.max(16, nodes.length * 2);
  const edgeRpsMap = new Map(edges.map((e) => [e.id, 0]));
  const edgeVisitedCount = new Map();

  while (queue.length > 0) {
    const { nodeId, rps, depth } = queue.shift();
    if (depth > maxDepth || rps < 0.01) continue;

    const node = nodeMap.get(nodeId);
    if (!node) continue;

    const outgoing = outgoingMap.get(nodeId) || [];
    const distributions = computeDistributions(node, outgoing, nodeMap, nodeLoadMap, rps);

    for (const { edge, rps: branchRps } of distributions) {
      if (branchRps <= 0) continue;
      const visits = (edgeVisitedCount.get(edge.id) || 0) + 1;
      if (visits > 4) continue; // Cycle damping
      edgeVisitedCount.set(edge.id, visits);

      const dampedRps = visits > 1 ? branchRps * 0.25 : branchRps;
      edgeRpsMap.set(edge.id, (edgeRpsMap.get(edge.id) || 0) + dampedRps);

      const targetState = nodeLoadMap.get(edge.target);
      if (targetState) {
        targetState.incomingRps += dampedRps;
        queue.push({ nodeId: edge.target, rps: dampedRps, depth: depth + 1 });
      }
    }
  }

  const nodeMetrics = {};
  const bottlenecks = [];
  let totalDroppedRps = 0;
  let criticalCount = 0;
  let degradedCount = 0;

  for (const node of nodes) {
    const state = nodeLoadMap.get(node.id);
    const incoming = state.incomingRps;
    const cap = state.effectiveCapacity;
    const utilization = cap > 0 ? incoming / cap : incoming > 0 ? 2.5 : 0;
    const processedRps = cap > 0 ? Math.min(incoming, cap) : 0;
    const baseFailureRate = Math.min(0.5, Math.max(0, Number(node.config?.failureRate ?? 0)));
    const capacityDropped = Math.max(0, incoming - processedRps);
    const droppedRps = capacityDropped + processedRps * baseFailureRate;

    if (node.type !== 'client') {
      totalDroppedRps += droppedRps;
    }

    const baseLat = getBaseLatency(node);
    const lat = sampleNodeLatency(baseLat, utilization, sampleCount, rand);
    const cpuPercent = Math.min(100, Number((utilization * 88 + (utilization > 0 ? 4 : 0)).toFixed(1)));

    let status = 'healthy';
    if (utilization >= 0.85 || cap === 0) {
      status = 'critical';
      criticalCount++;
      bottlenecks.push({
        nodeId: node.id,
        label: node.label,
        type: node.type,
        utilization: Number(utilization.toFixed(2)),
        cpuPercent,
        p99Ms: lat.p99,
        reason:
          cap === 0
            ? 'Node offline (chaos fault injected)'
            : utilization >= 1
              ? `Capacity saturated (${Math.round(incoming)}/${Math.round(cap)} RPS)`
              : `High load >85% (${Math.round(utilization * 100)}% utilization)`,
      });
    } else if (utilization >= 0.65) {
      status = 'degraded';
      degradedCount++;
    }

    // Generate 20-tick latency sparkline series for UI charts
    const latencyHistory = [];
    for (let t = 0; t < tickCount; t++) {
      const wave = 1 + Math.sin(t * 0.65 + incoming * 0.01) * 0.12 + (rand() - 0.5) * 0.18;
      const spike = utilization > 0.85 && t % 5 === 0 ? 1.35 : 1.0;
      latencyHistory.push(Number((lat.p95 * wave * spike).toFixed(1)));
    }

    nodeMetrics[node.id] = {
      incomingRps: Number(incoming.toFixed(1)),
      processedRps: Number(processedRps.toFixed(1)),
      droppedRps: Number(droppedRps.toFixed(1)),
      effectiveCapacity: Math.round(cap),
      utilization: Number(utilization.toFixed(3)),
      loadPercent: Number(Math.min(150, utilization * 100).toFixed(1)),
      cpuPercent,
      latencyP50Ms: lat.p50,
      latencyP95Ms: lat.p95,
      latencyP99Ms: lat.p99,
      status,
      latencyHistory,
    };
  }

  // Edge metrics reflect target congestion & latency
  const edgeMetrics = {};
  for (const edge of edges) {
    const rps = edgeRpsMap.get(edge.id) || 0;
    const targetMetric = nodeMetrics[edge.target];
    const sourceMetric = nodeMetrics[edge.source];
    const maxUtil = Math.max(targetMetric?.utilization ?? 0, sourceMetric?.utilization ?? 0);

    let health = 'healthy';
    if (maxUtil >= 0.85) health = 'critical';
    else if (maxUtil >= 0.65) health = 'degraded';

    edgeMetrics[edge.id] = {
      rps: Number(rps.toFixed(1)),
      latencyMs: targetMetric?.latencyP95Ms ?? 5,
      utilization: Number(maxUtil.toFixed(3)),
      health,
    };
  }

  // End-to-end critical path latency estimation across reachable paths
  let systemP50Ms = 0;
  let systemP95Ms = 0;
  let systemP99Ms = 0;

  function findLongestPathLatency(nodeId, visited = new Set()) {
    if (visited.has(nodeId)) return { p50: 0, p95: 0, p99: 0 };
    const nextVisited = new Set(visited);
    nextVisited.add(nodeId);
    const m = nodeMetrics[nodeId] || { latencyP50Ms: 0, latencyP95Ms: 0, latencyP99Ms: 0 };
    const outgoing = outgoingMap.get(nodeId) || [];
    let worstChild = { p50: 0, p95: 0, p99: 0 };
    for (const edge of outgoing) {
      if ((edgeRpsMap.get(edge.id) || 0) <= 0) continue;
      const childLat = findLongestPathLatency(edge.target, nextVisited);
      if (childLat.p99 > worstChild.p99) worstChild = childLat;
    }
    return {
      p50: m.latencyP50Ms + worstChild.p50,
      p95: m.latencyP95Ms + worstChild.p95,
      p99: m.latencyP99Ms + worstChild.p99,
    };
  }

  for (const entry of entryNodes) {
    const pathLat = findLongestPathLatency(entry.id);
    systemP50Ms = Math.max(systemP50Ms, pathLat.p50);
    systemP95Ms = Math.max(systemP95Ms, pathLat.p95);
    systemP99Ms = Math.max(systemP99Ms, pathLat.p99);
  }

  const totalThroughputRps = Math.max(0, totalIncomingRps - totalDroppedRps);
  const errorRatePercent =
    totalIncomingRps > 0 ? Math.min(100, (totalDroppedRps / totalIncomingRps) * 100) : 0;

  bottlenecks.sort((a, b) => b.utilization - a.utilization);

  return {
    summary: {
      totalIncomingRps: Number(totalIncomingRps.toFixed(1)),
      totalThroughputRps: Number(totalThroughputRps.toFixed(1)),
      totalDroppedRps: Number(totalDroppedRps.toFixed(1)),
      errorRatePercent: Number(errorRatePercent.toFixed(2)),
      systemP50Ms: Number(systemP50Ms.toFixed(1)),
      systemP95Ms: Number(systemP95Ms.toFixed(1)),
      systemP99Ms: Number(systemP99Ms.toFixed(1)),
      criticalCount,
      degradedCount,
      nodeCount: nodes.length,
      edgeCount: edges.length,
    },
    nodeMetrics,
    edgeMetrics,
    bottlenecks: bottlenecks.slice(0, 10),
    computeDurationMs: Number((performance.now() - start).toFixed(2)),
    workerThreadId: threadId,
  };
}

if (parentPort) {
  parentPort.on('message', (task) => {
    try {
      const result = runTrafficSimulation(task.payload);
      parentPort.postMessage({ taskId: task.taskId, ok: true, result });
    } catch (err) {
      parentPort.postMessage({
        taskId: task.taskId,
        ok: false,
        error: err?.message || 'Worker simulation error',
      });
    }
  });
}
