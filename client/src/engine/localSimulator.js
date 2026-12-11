/**
 * Zero-Latency Optimistic Client-Side Traffic Preview.
 * Runs instantaneously (<1ms) when clicking Simulate or scrubbing Load,
 * while the authoritative worker_threads simulation reconciles asynchronously.
 */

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

export function runOptimisticSimulation({ graph, options = {} }) {
  const start = performance.now();
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];
  const trafficMultiplier = Math.max(0.1, Number(options.trafficMultiplier ?? 1.0));
  const chaosNodeId = options.chaosNodeId || null;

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

  let entryNodes = nodes.filter((n) => n.type === 'client');
  if (entryNodes.length === 0) {
    entryNodes = nodes.filter((n) => (inDegreeMap.get(n.id) || 0) === 0);
  }

  const queue = [];
  let totalIncomingRps = 0;
  for (const entry of entryNodes) {
    const rps =
      Number(entry.config?.incomingRps ?? 1000) *
      Number(entry.config?.burstMultiplier ?? 1.0) *
      trafficMultiplier;
    totalIncomingRps += rps;
    nodeLoadMap.get(entry.id).incomingRps += rps;
    queue.push({ nodeId: entry.id, rps, depth: 0 });
  }

  const edgeRpsMap = new Map(edges.map((e) => [e.id, 0]));
  const visitedCount = new Map();
  const maxDepth = Math.max(16, nodes.length * 2);

  while (queue.length > 0) {
    const { nodeId, rps, depth } = queue.shift();
    if (depth > maxDepth || rps < 0.01) continue;
    const node = nodeMap.get(nodeId);
    if (!node || nodeLoadMap.get(nodeId)?.effectiveCapacity === 0) continue;

    const outgoing = outgoingMap.get(nodeId) || [];
    if (outgoing.length === 0) continue;

    let forwardRps = rps;
    const cfg = node.config || {};
    if (node.type === 'cache') forwardRps = rps * (1 - Math.min(0.99, Math.max(0, Number(cfg.cacheHitRate ?? 0.75))));
    else if (node.type === 'cdn') forwardRps = rps * (1 - Math.min(0.95, Math.max(0, Number(cfg.cacheHitRate ?? 0.45))));
    else if (node.type === 'api_gateway' && Number.isFinite(Number(cfg.rateLimitRps))) {
      forwardRps = Math.min(forwardRps, Number(cfg.rateLimitRps));
    }

    const totalWeight = outgoing.reduce((s, e) => s + Math.max(0.1, Number(e.weight ?? 1)), 0);
    for (const edge of outgoing) {
      const visits = (visitedCount.get(edge.id) || 0) + 1;
      if (visits > 4) continue;
      visitedCount.set(edge.id, visits);

      const branch =
        outgoing.length === 1
          ? forwardRps
          : (forwardRps * Math.max(0.1, Number(edge.weight ?? 1))) / totalWeight;
      const damped = visits > 1 ? branch * 0.25 : branch;
      edgeRpsMap.set(edge.id, (edgeRpsMap.get(edge.id) || 0) + damped);

      const targetState = nodeLoadMap.get(edge.target);
      if (targetState) {
        targetState.incomingRps += damped;
        queue.push({ nodeId: edge.target, rps: damped, depth: depth + 1 });
      }
    }
  }

  const nodeMetrics = {};
  const bottlenecks = [];
  let totalDroppedRps = 0;

  for (const node of nodes) {
    const st = nodeLoadMap.get(node.id);
    const inc = st.incomingRps;
    const cap = st.effectiveCapacity;
    const util = cap > 0 ? inc / cap : inc > 0 ? 2.5 : 0;
    const processed = cap > 0 ? Math.min(inc, cap) : 0;
    const dropped = Math.max(0, inc - processed);
    if (node.type !== 'client') totalDroppedRps += dropped;

    const baseLat =
      Math.max(1, Number(node.config?.baseLatencyMs ?? 12)) +
      Math.max(0, Number(node.config?.injectedLatencyMs ?? 0));
    const qFactor = util >= 1 ? 8 + (util - 1) * 10 : util / Math.max(0.05, 1 - util);
    const p50 = Number((baseLat * (1 + 0.35 * qFactor)).toFixed(1));
    const p99 = Number((baseLat * (1.35 + 1.45 * qFactor)).toFixed(1));

    const status = util >= 0.85 || cap === 0 ? 'critical' : util >= 0.65 ? 'degraded' : 'healthy';
    if (status === 'critical') {
      bottlenecks.push({
        nodeId: node.id,
        label: node.label,
        type: node.type,
        utilization: Number(util.toFixed(2)),
        cpuPercent: Math.min(100, Number((util * 90).toFixed(1))),
        p99Ms: p99,
      });
    }

    const latencyHistory = Array.from({ length: 12 }, (_, i) =>
      Number((p99 * (0.88 + Math.sin(i * 0.8) * 0.12)).toFixed(1))
    );

    nodeMetrics[node.id] = {
      incomingRps: Number(inc.toFixed(1)),
      processedRps: Number(processed.toFixed(1)),
      droppedRps: Number(dropped.toFixed(1)),
      effectiveCapacity: Math.round(cap),
      utilization: Number(util.toFixed(3)),
      loadPercent: Number(Math.min(150, util * 100).toFixed(1)),
      cpuPercent: Math.min(100, Number((util * 88).toFixed(1))),
      latencyP50Ms: p50,
      latencyP95Ms: Number(((p50 + p99) / 2).toFixed(1)),
      latencyP99Ms: p99,
      status,
      latencyHistory,
    };
  }

  const edgeMetrics = {};
  for (const edge of edges) {
    const rps = edgeRpsMap.get(edge.id) || 0;
    const maxUtil = Math.max(
      nodeMetrics[edge.target]?.utilization ?? 0,
      nodeMetrics[edge.source]?.utilization ?? 0
    );
    edgeMetrics[edge.id] = {
      rps: Number(rps.toFixed(1)),
      latencyMs: nodeMetrics[edge.target]?.latencyP95Ms ?? 5,
      utilization: Number(maxUtil.toFixed(3)),
      health: maxUtil >= 0.85 ? 'critical' : maxUtil >= 0.65 ? 'degraded' : 'healthy',
    };
  }

  bottlenecks.sort((a, b) => b.utilization - a.utilization);
  const avgP50 = nodes.reduce((s, n) => s + (nodeMetrics[n.id]?.latencyP50Ms || 0), 0);
  const avgP99 = nodes.reduce((s, n) => s + (nodeMetrics[n.id]?.latencyP99Ms || 0), 0);

  return {
    optimistic: true,
    summary: {
      totalIncomingRps: Number(totalIncomingRps.toFixed(1)),
      totalThroughputRps: Number(Math.max(0, totalIncomingRps - totalDroppedRps).toFixed(1)),
      totalDroppedRps: Number(totalDroppedRps.toFixed(1)),
      errorRatePercent:
        totalIncomingRps > 0 ? Number(Math.min(100, (totalDroppedRps / totalIncomingRps) * 100).toFixed(2)) : 0,
      systemP50Ms: Number((avgP50 * 0.6).toFixed(1)),
      systemP95Ms: Number(((avgP50 + avgP99) * 0.45).toFixed(1)),
      systemP99Ms: Number((avgP99 * 0.7).toFixed(1)),
    },
    nodeMetrics,
    edgeMetrics,
    bottlenecks: bottlenecks.slice(0, 10),
    computeDurationMs: Number((performance.now() - start).toFixed(2)),
    workerThreadId: 'instant',
  };
}
