import crypto from 'node:crypto';
import { simulationWorkerPool } from '../simulation/workerPool.js';
import { validateSimulationGraph } from '../simulation/graphValidator.js';

/**
 * Deterministic Layered DAG Layout (Sugiyama-style topological rank placement)
 * so streamed AI-generated nodes never overlap and flow left-to-right cleanly.
 */
export function layoutGraphLayered(nodes, edges) {
  const inDegree = new Map(nodes.map((n) => [n.id, 0]));
  const adj = new Map(nodes.map((n) => [n.id, []]));

  for (const e of edges) {
    if (adj.has(e.source) && inDegree.has(e.target)) {
      adj.get(e.source).push(e.target);
      inDegree.set(e.target, inDegree.get(e.target) + 1);
    }
  }

  const rank = new Map();
  const queue = [];
  for (const n of nodes) {
    if ((inDegree.get(n.id) || 0) === 0) {
      rank.set(n.id, 0);
      queue.push(n.id);
    }
  }

  while (queue.length > 0) {
    const u = queue.shift();
    const uRank = rank.get(u) || 0;
    for (const v of adj.get(u) || []) {
      rank.set(v, Math.max(rank.get(v) || 0, uRank + 1));
      inDegree.set(v, inDegree.get(v) - 1);
      if (inDegree.get(v) === 0) queue.push(v);
    }
  }

  nodes.forEach((n, idx) => {
    if (!rank.has(n.id)) rank.set(n.id, idx % 4);
  });

  const layers = new Map();
  for (const n of nodes) {
    const r = rank.get(n.id);
    if (!layers.has(r)) layers.set(r, []);
    layers.get(r).push(n);
  }

  const X_GAP = 315;
  const Y_GAP = 152;
  const START_X = 80;
  const CENTER_Y = 290;

  const positioned = [];
  for (const [layerIdx, layerNodes] of layers.entries()) {
    const totalHeight = (layerNodes.length - 1) * Y_GAP;
    layerNodes.forEach((n, i) => {
      positioned.push({
        ...n,
        x: Math.round(START_X + layerIdx * X_GAP),
        y: Math.round(CENTER_Y - totalHeight / 2 + i * Y_GAP),
      });
    });
  }
  return positioned;
}

function parseRpsFromPrompt(prompt, defaultRps = 2500) {
  const m = prompt.match(/(\d+(?:\.\d+)?)\s*(k|m)?\s*(?:rps|qps|req|requests)/i);
  if (!m) return defaultRps;
  let val = parseFloat(m[1]);
  const unit = (m[2] || '').toLowerCase();
  if (unit === 'k') val *= 1000;
  if (unit === 'm') val *= 1_000_000;
  return Math.min(200000, Math.max(200, Math.round(val)));
}

function isChaosCommand(text, lower) {
  // Long specifications (> 180 chars) or explicit build/design/architect requests should build architectures
  if (text.length > 180) return false;
  if (
    lower.includes('build') ||
    lower.includes('design') ||
    lower.includes('create') ||
    lower.includes('architect')
  ) {
    return false;
  }

  return (
    lower.includes('outage') ||
    lower.includes('kill') ||
    lower.includes('fail') ||
    lower.includes('chaos') ||
    lower.includes('spike') ||
    lower.includes('black friday') ||
    lower.includes('flash') ||
    lower.includes('az ')
  );
}

const DOMAIN_SERVICE_CATALOG = [
  { keywords: ['auth', 'identity', 'session', 'sso', 'oauth', 'jwt'], label: 'Auth & Session Service', lat: 12 },
  { keywords: ['order', 'checkout', 'cart', 'booking', 'ticket', 'reservation'], label: 'Order & Booking Engine', lat: 18 },
  { keywords: ['payment', 'billing', 'ledger', 'stripe', 'wallet'], label: 'Payment Ledger Service', lat: 22 },
  { keywords: ['search', 'catalog', 'feed', 'recommend'], label: 'Search & Discovery API', lat: 15 },
  { keywords: ['chat', 'realtime', 'websocket', 'stream', 'video', 'presence'], label: 'Realtime Fanout Gateway', lat: 10 },
  { keywords: ['notify', 'notification', 'email', 'webhook', 'alert'], label: 'Notification Worker', lat: 14 },
  { keywords: ['analytics', 'telemetry', 'ingest', 'metrics', 'event'], label: 'Telemetry Ingestor', lat: 14 },
];

/**
 * Classifies natural-language chaos commands or synthesizes comprehensive multi-tier architectures.
 */
export function interpretAiPrompt(promptText) {
  const text = (promptText || '').trim();
  const lower = text.toLowerCase();

  if (isChaosCommand(text, lower)) {
    let multiplier = 1.0;
    const multMatch = lower.match(/(\d+(?:\.\d+)?)\s*x/);
    if (multMatch) multiplier = Math.min(10, Math.max(0.5, parseFloat(multMatch[1])));
    else if (lower.includes('black friday') || lower.includes('flash') || lower.includes('spike')) {
      multiplier = 3.2;
    }

    let targetPattern = null;
    if (lower.includes('db') || lower.includes('database') || lower.includes('postgres')) {
      targetPattern = 'database';
    } else if (lower.includes('cache') || lower.includes('redis')) {
      targetPattern = 'cache';
    } else if (
      lower.includes('az') ||
      lower.includes('region') ||
      lower.includes('pod') ||
      lower.includes('service')
    ) {
      targetPattern = 'microservice';
    } else if (lower.includes('lb') || lower.includes('balancer')) {
      targetPattern = 'load_balancer';
    } else if (lower.includes('outage') || lower.includes('fail')) {
      targetPattern = 'microservice';
    }

    return {
      mode: 'chaos',
      trafficMultiplier: multiplier,
      targetPattern,
      description: text,
    };
  }

  const ingressRps = parseRpsFromPrompt(text, lower.includes('ticket') ? 12000 : 3600);
  const idPrefix = `ai-${crypto.randomUUID().slice(0, 4)}`;

  const nodes = [];
  const edges = [];
  const add = (key, type, label, config) => {
    const id = `${idPrefix}-${key}`;
    nodes.push({ id, type, label, x: 0, y: 0, config });
    return id;
  };
  const link = (source, target, weight = 1) => {
    edges.push({ id: `${idPrefix}-e-${edges.length + 1}`, source, target, weight });
  };

  const client = add(
    'client',
    'client',
    lower.includes('multi-region') || lower.includes('global')
      ? 'Global Multi-Region Clients'
      : 'Edge Clients',
    {
      incomingRps: Math.min(25000, ingressRps),
      burstMultiplier: 1.0,
      baseLatencyMs: 14,
    }
  );

  const cdn = add('cdn', 'cdn', 'Anycast Edge CDN', {
    maxRps: Math.max(30000, ingressRps * 2),
    replicas: 2,
    cacheHitRate: 0.45,
    baseLatencyMs: 5,
  });
  link(client, cdn);

  const lb = add('lb', 'load_balancer', 'L7 Geo Load Balancer', {
    algorithm: 'least-connections',
    maxRps: Math.max(12000, Math.round(ingressRps * 0.9)),
    replicas: 2,
    baseLatencyMs: 4,
  });
  link(cdn, lb);

  const gw = add('gw', 'api_gateway', 'API Gateway & Auth', {
    maxRps: Math.max(10000, Math.round(ingressRps * 0.85)),
    replicas: 2,
    rateLimitRps: Math.max(15000, ingressRps * 1.5),
    authOverheadMs: 5,
    baseLatencyMs: 7,
  });
  link(lb, gw);

  // Pick up to 3 tailored microservices matched from the user's specification
  const matchedDomains = DOMAIN_SERVICE_CATALOG.filter((d) =>
    d.keywords.some((kw) => lower.includes(kw))
  ).slice(0, 3);

  const servicesToBuild =
    matchedDomains.length >= 2
      ? matchedDomains
      : [
          matchedDomains[0] || { label: 'Core API Service', lat: 16 },
          { label: 'Domain Compute Worker', lat: 14 },
        ];

  const replicasNeeded = Math.max(2, Math.min(8, Math.ceil((ingressRps * 0.45) / 1400)));
  const svcIds = servicesToBuild.map((svc, idx) => {
    const svcId = add(`svc${idx + 1}`, 'microservice', svc.label, {
      maxRps: 1800,
      replicas: replicasNeeded,
      baseLatencyMs: svc.lat,
      failureRate: 0.001,
    });
    link(gw, svcId, idx === 0 ? 1.2 : 0.8);
    return svcId;
  });

  const redis = add('cache', 'cache', 'Redis Cluster', {
    maxRps: Math.max(15000, ingressRps),
    replicas: 2,
    cacheHitRate: 0.82,
    baseLatencyMs: 2,
    evictionPolicy: 'allkeys-lru',
  });
  link(svcIds[0], redis);

  const mq = add('mq', 'queue', 'Event Stream (Kafka)', {
    maxRps: Math.max(8000, ingressRps),
    replicas: 1,
    partitionCount: 8,
    consumerConcurrency: 4,
    baseLatencyMs: 4,
  });
  svcIds.forEach((sId, i) => {
    if (i > 0 || svcIds.length === 1) link(sId, mq, 0.7);
    else link(sId, mq, 0.45);
  });

  const db = add('db', 'database', 'PostgreSQL Primary', {
    maxRps: 1400,
    replicas: 1,
    readReplicas: 2,
    baseLatencyMs: 20,
    connectionPoolSize: 150,
  });
  link(redis, db);
  link(mq, db);

  const positionedNodes = layoutGraphLayered(nodes, edges);

  return {
    mode: 'architecture',
    title: text.length > 48 ? `${text.slice(0, 45)}...` : text,
    graph: { nodes: positionedNodes, edges },
  };
}

/**
 * Computes concrete Ghost Diff remediations for saturated bottlenecks in the active graph,
 * then runs the proposed graph through the worker_threads simulator to quantify P99 & throughput gains.
 */
export async function computeGhostRemediation({ graph, options = {} }) {
  const { sanitizedGraph } = validateSimulationGraph(graph);
  const currentSim = await simulationWorkerPool.run({
    graph: sanitizedGraph,
    options,
  });

  if (!currentSim.bottlenecks || currentSim.bottlenecks.length === 0) {
    return {
      hasChanges: false,
      summary: 'Architecture is already operating within healthy thresholds.',
      currentSummary: currentSim.summary,
      projectedSummary: currentSim.summary,
      ghostNodes: [],
      ghostEdges: [],
      patchedNodes: [],
    };
  }

  const nextGraph = structuredClone(sanitizedGraph);
  const ghostNodes = [];
  const ghostEdges = [];
  const patchedNodes = [];
  const actionsTaken = [];

  const nodeMap = new Map(nextGraph.nodes.map((n) => [n.id, n]));

  for (const bottleneck of currentSim.bottlenecks.slice(0, 3)) {
    const node = nodeMap.get(bottleneck.nodeId);
    if (!node) continue;

    if (node.type === 'database') {
      const incomingEdges = nextGraph.edges.filter((e) => e.target === node.id);
      const hasUpstreamCache = incomingEdges.some((e) => nodeMap.get(e.source)?.type === 'cache');

      if (!hasUpstreamCache && incomingEdges.length > 0) {
        const cacheId = `ghost-redis-${node.id.slice(0, 6)}`;
        const cacheNode = {
          id: cacheId,
          type: 'cache',
          label: 'Redis Read-Through',
          x: Math.round(node.x - 260),
          y: Math.round(node.y - 80),
          config: {
            maxRps: 12000,
            replicas: 1,
            cacheHitRate: 0.85,
            baseLatencyMs: 2,
            evictionPolicy: 'allkeys-lru',
          },
        };
        ghostNodes.push(cacheNode);
        nextGraph.nodes.push(cacheNode);
        nodeMap.set(cacheId, cacheNode);

        for (const inc of incomingEdges) {
          inc.target = cacheId;
        }
        const cacheToDbEdge = {
          id: `ghost-edge-${cacheId}`,
          source: cacheId,
          target: node.id,
          weight: 1,
        };
        ghostEdges.push(cacheToDbEdge);
        nextGraph.edges.push(cacheToDbEdge);
        actionsTaken.push(`Inserted Redis Read-Through Cache (85% hit) before ${node.label}`);
      }

      const currentRR = Number(node.config?.readReplicas ?? 0);
      const targetRR = Math.max(2, currentRR + 2);
      const patched = {
        ...node,
        config: {
          ...node.config,
          readReplicas: targetRR,
          connectionPoolSize: Math.max(160, Number(node.config?.connectionPoolSize ?? 100)),
        },
      };
      node.config = patched.config;
      patchedNodes.push(patched);
      actionsTaken.push(`Scaled ${node.label} to ${targetRR} Read Replicas`);
    } else if (
      node.type === 'microservice' ||
      node.type === 'api_gateway' ||
      node.type === 'load_balancer'
    ) {
      const currentReplicas = Number(node.config?.replicas ?? 1);
      const neededReplicas = Math.min(
        12,
        Math.max(currentReplicas + 2, Math.ceil(currentReplicas * bottleneck.utilization * 1.35))
      );
      const patched = {
        ...node,
        config: {
          ...node.config,
          replicas: neededReplicas,
          ...(node.type === 'load_balancer' ? { algorithm: 'least-connections' } : {}),
        },
      };
      node.config = patched.config;
      patchedNodes.push(patched);
      actionsTaken.push(`Autoscale ${node.label} (${currentReplicas}x → ${neededReplicas}x replicas)`);
    } else {
      const nextCap = Math.round(
        Number(node.config?.maxRps ?? 1500) * Math.max(1.5, bottleneck.utilization * 1.4)
      );
      const patched = {
        ...node,
        config: { ...node.config, maxRps: nextCap },
      };
      node.config = patched.config;
      patchedNodes.push(patched);
      actionsTaken.push(`Upgraded ${node.label} capacity to ${nextCap} RPS`);
    }
  }

  const projectedSim = await simulationWorkerPool.run({
    graph: nextGraph,
    options,
  });

  return {
    hasChanges: ghostNodes.length > 0 || patchedNodes.length > 0,
    summary: actionsTaken.join(' · '),
    actions: actionsTaken,
    currentSummary: currentSim.summary,
    projectedSummary: projectedSim.summary,
    ghostNodes,
    ghostEdges,
    patchedNodes,
    remediatedGraph: nextGraph,
  };
}
