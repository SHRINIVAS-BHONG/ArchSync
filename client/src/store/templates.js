export const COMPONENT_CATALOG = [
  {
    type: 'client',
    title: 'Client Traffic',
    shortLabel: 'Clients',
    color: '#38bdf8',
    description: 'Entry traffic generator (web, mobile, IoT edge)',
    defaultConfig: { incomingRps: 1200, burstMultiplier: 1.0, baseLatencyMs: 12 },
  },
  {
    type: 'cdn',
    title: 'Edge CDN',
    shortLabel: 'CDN',
    color: '#22d3ee',
    description: 'Global edge caching & TLS termination',
    defaultConfig: { maxRps: 15000, replicas: 1, cacheHitRate: 0.55, baseLatencyMs: 6 },
  },
  {
    type: 'load_balancer',
    title: 'Load Balancer',
    shortLabel: 'LB',
    color: '#a78bfa',
    description: 'L7 traffic distribution (Round Robin, Least Conn, IP Hash)',
    defaultConfig: { algorithm: 'least-connections', maxRps: 3000, replicas: 2, baseLatencyMs: 4 },
  },
  {
    type: 'api_gateway',
    title: 'API Gateway',
    shortLabel: 'Gateway',
    color: '#818cf8',
    description: 'Auth verification, JWT validation & rate limiting',
    defaultConfig: { maxRps: 2500, replicas: 2, rateLimitRps: 5000, authOverheadMs: 6, baseLatencyMs: 8 },
  },
  {
    type: 'microservice',
    title: 'Microservice',
    shortLabel: 'Service',
    color: '#34d399',
    description: 'Stateless horizontally-scalable compute service',
    defaultConfig: { maxRps: 900, replicas: 2, baseLatencyMs: 18, failureRate: 0.002 },
  },
  {
    type: 'cache',
    title: 'Redis Cache',
    shortLabel: 'Redis',
    color: '#fb7185',
    description: 'In-memory key-value store absorbing read traffic',
    defaultConfig: { maxRps: 6000, replicas: 1, cacheHitRate: 0.8, baseLatencyMs: 2, evictionPolicy: 'allkeys-lru' },
  },
  {
    type: 'queue',
    title: 'Message Queue',
    shortLabel: 'Kafka/MQ',
    color: '#2dd4bf',
    description: 'Async partitioned event stream & backpressure buffer',
    defaultConfig: { maxRps: 4000, replicas: 1, partitionCount: 6, consumerConcurrency: 4, baseLatencyMs: 5 },
  },
  {
    type: 'database',
    title: 'PostgreSQL DB',
    shortLabel: 'Postgres',
    color: '#fbbf24',
    description: 'Transactional relational store with read replicas',
    defaultConfig: { maxRps: 650, replicas: 1, readReplicas: 1, baseLatencyMs: 22, connectionPoolSize: 100 },
  },
];

export const COMPONENT_META_MAP = Object.fromEntries(COMPONENT_CATALOG.map((c) => [c.type, c]));

export function createNodeFromType(type, x, y, customLabel = null) {
  const meta = COMPONENT_META_MAP[type] || COMPONENT_CATALOG[4];
  return {
    id: `node-${crypto.randomUUID().slice(0, 8)}`,
    type: meta.type,
    label: customLabel || meta.title,
    x: Math.round(x),
    y: Math.round(y),
    config: { ...meta.defaultConfig },
  };
}

export function build500NodeStressTemplate() {
  const nodes = [];
  const edges = [];
  const cols = 25;
  const rows = 20;
  const xStep = 310;
  const yStep = 170;

  const colTypes = ['client', 'cdn', 'load_balancer', 'api_gateway', 'microservice', 'cache', 'queue', 'database'];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const type = c === 0 ? 'client' : colTypes[Math.min(colTypes.length - 1, (c % 7) + 1)];
      const meta = COMPONENT_META_MAP[type];
      const id = `stress-${r}-${c}`;
      nodes.push({
        id,
        type,
        label: `${meta.shortLabel} #${idx + 1}`,
        x: 60 + c * xStep,
        y: 60 + r * yStep,
        config: {
          ...meta.defaultConfig,
          ...(type === 'client' ? { incomingRps: 450 } : {}),
        },
      });

      if (c > 0) {
        edges.push({
          id: `edge-${r}-${c}`,
          source: `stress-${r}-${c - 1}`,
          target: id,
          weight: 1,
        });
      }
    }
  }

  return { nodes, edges };
}

export const ARCHITECTURE_TEMPLATES = [
  {
    id: 'ecommerce-core',
    name: 'Distributed E-Commerce Core',
    description: '7-node production core with Edge LB, API Gateway, Orders/Auth Services, Redis & Postgres',
    build: () => ({
      nodes: [
        {
          id: 'node-client',
          type: 'client',
          label: 'Global Clients',
          x: 80,
          y: 260,
          config: { incomingRps: 1200, burstMultiplier: 1.0, baseLatencyMs: 12 },
        },
        {
          id: 'node-lb',
          type: 'load_balancer',
          label: 'Edge Load Balancer',
          x: 340,
          y: 260,
          config: { algorithm: 'least-connections', maxRps: 3000, replicas: 2, baseLatencyMs: 4 },
        },
        {
          id: 'node-gw',
          type: 'api_gateway',
          label: 'API Gateway',
          x: 610,
          y: 260,
          config: { maxRps: 2500, replicas: 2, authOverheadMs: 6, rateLimitRps: 5000, baseLatencyMs: 8 },
        },
        {
          id: 'node-svc-orders',
          type: 'microservice',
          label: 'Orders Service',
          x: 900,
          y: 140,
          config: { maxRps: 850, replicas: 2, baseLatencyMs: 18, failureRate: 0.002 },
        },
        {
          id: 'node-svc-auth',
          type: 'microservice',
          label: 'Session Service',
          x: 900,
          y: 380,
          config: { maxRps: 1400, replicas: 2, baseLatencyMs: 12, failureRate: 0.001 },
        },
        {
          id: 'node-redis',
          type: 'cache',
          label: 'Redis Cluster',
          x: 1190,
          y: 140,
          config: { maxRps: 5000, replicas: 1, cacheHitRate: 0.78, baseLatencyMs: 2, evictionPolicy: 'allkeys-lru' },
        },
        {
          id: 'node-pg',
          type: 'database',
          label: 'PostgreSQL Primary',
          x: 1480,
          y: 260,
          config: { maxRps: 650, replicas: 1, readReplicas: 1, baseLatencyMs: 22, connectionPoolSize: 100 },
        },
      ],
      edges: [
        { id: 'edge-1', source: 'node-client', target: 'node-lb', weight: 1 },
        { id: 'edge-2', source: 'node-lb', target: 'node-gw', weight: 1 },
        { id: 'edge-3', source: 'node-gw', target: 'node-svc-orders', weight: 1.2 },
        { id: 'edge-4', source: 'node-gw', target: 'node-svc-auth', weight: 0.8 },
        { id: 'edge-5', source: 'node-svc-orders', target: 'node-redis', weight: 1 },
        { id: 'edge-6', source: 'node-redis', target: 'node-pg', weight: 1 },
        { id: 'edge-7', source: 'node-svc-auth', target: 'node-pg', weight: 1 },
      ],
    }),
  },
  {
    id: 'high-load-bottleneck',
    name: 'Flash Sale Spike (Bottleneck Demo)',
    description: 'High ingress traffic overwhelming an uncached database so you can watch >85% pulses & fix it',
    build: () => ({
      nodes: [
        {
          id: 'fs-client',
          type: 'client',
          label: 'Flash Sale Surge',
          x: 80,
          y: 240,
          config: { incomingRps: 3400, burstMultiplier: 1.2, baseLatencyMs: 14 },
        },
        {
          id: 'fs-cdn',
          type: 'cdn',
          label: 'Cloudflare Edge',
          x: 340,
          y: 240,
          config: { maxRps: 20000, replicas: 1, cacheHitRate: 0.35, baseLatencyMs: 5 },
        },
        {
          id: 'fs-lb',
          type: 'load_balancer',
          label: 'L7 Ingress LB',
          x: 610,
          y: 240,
          config: { algorithm: 'ip-hash', maxRps: 4500, replicas: 2, baseLatencyMs: 4 },
        },
        {
          id: 'fs-svc-a',
          type: 'microservice',
          label: 'Checkout Pod A',
          x: 900,
          y: 120,
          config: { maxRps: 1100, replicas: 1, baseLatencyMs: 26, failureRate: 0.005 },
        },
        {
          id: 'fs-svc-b',
          type: 'microservice',
          label: 'Checkout Pod B',
          x: 900,
          y: 360,
          config: { maxRps: 1100, replicas: 1, baseLatencyMs: 26, failureRate: 0.005 },
        },
        {
          id: 'fs-db',
          type: 'database',
          label: 'Inventory DB',
          x: 1220,
          y: 240,
          config: { maxRps: 800, replicas: 1, readReplicas: 0, baseLatencyMs: 32, connectionPoolSize: 80 },
        },
      ],
      edges: [
        { id: 'fs-e1', source: 'fs-client', target: 'fs-cdn', weight: 1 },
        { id: 'fs-e2', source: 'fs-cdn', target: 'fs-lb', weight: 1 },
        { id: 'fs-e3', source: 'fs-lb', target: 'fs-svc-a', weight: 1 },
        { id: 'fs-e4', source: 'fs-lb', target: 'fs-svc-b', weight: 1 },
        { id: 'fs-e5', source: 'fs-svc-a', target: 'fs-db', weight: 1 },
        { id: 'fs-e6', source: 'fs-svc-b', target: 'fs-db', weight: 1 },
      ],
    }),
  },
  {
    id: 'stress-500',
    name: '500-Node Viewport Culling Stress Test',
    description: '25x20 distributed mesh (500 nodes) showcasing 60fps AABB viewport culling & pan/zoom',
    build: build500NodeStressTemplate,
  },
];
