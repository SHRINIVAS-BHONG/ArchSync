import test from 'node:test';
import assert from 'node:assert/strict';
import { runTrafficSimulation } from '../workers/trafficSimulator.worker.js';
import { simulationWorkerPool } from '../modules/simulation/workerPool.js';

const sampleGraph = {
  nodes: [
    { id: 'c1', type: 'client', label: 'Clients', x: 0, y: 0, config: { incomingRps: 2000 } },
    {
      id: 'lb1',
      type: 'load_balancer',
      label: 'LB',
      x: 200,
      y: 0,
      config: { algorithm: 'round-robin', maxRps: 5000, replicas: 1, baseLatencyMs: 3 },
    },
    {
      id: 'cache1',
      type: 'cache',
      label: 'Redis',
      x: 400,
      y: 0,
      config: { maxRps: 5000, cacheHitRate: 0.8, baseLatencyMs: 2 },
    },
    {
      id: 'db1',
      type: 'database',
      label: 'Postgres',
      x: 600,
      y: 0,
      config: { maxRps: 500, replicas: 1, readReplicas: 0, baseLatencyMs: 25 },
    },
  ],
  edges: [
    { id: 'e1', source: 'c1', target: 'lb1' },
    { id: 'e2', source: 'lb1', target: 'cache1' },
    { id: 'e3', source: 'cache1', target: 'db1' },
  ],
};

test('Redis cache hit rate attenuates downstream PostgreSQL load', () => {
  const withCache = runTrafficSimulation({ graph: sampleGraph });
  // 2000 * (1 - 0.80) = 400 RPS reaches DB (cap 500 => 80% utilization, healthy/degraded)
  assert.equal(Math.round(withCache.nodeMetrics.db1.incomingRps), 400);
  assert.equal(withCache.nodeMetrics.db1.status, 'degraded');

  // If cache hit rate drops to 0.2, 1600 RPS hits DB => saturated critical bottleneck!
  const coldCacheGraph = structuredClone(sampleGraph);
  coldCacheGraph.nodes[2].config.cacheHitRate = 0.2;
  const withoutCache = runTrafficSimulation({ graph: coldCacheGraph });

  assert.equal(Math.round(withoutCache.nodeMetrics.db1.incomingRps), 1600);
  assert.equal(withoutCache.nodeMetrics.db1.status, 'critical');
  assert.ok(withoutCache.bottlenecks.some((b) => b.nodeId === 'db1'));
  assert.ok(withoutCache.summary.systemP99Ms > withCache.summary.systemP99Ms);
});

test('Worker pool executes simulations off the main Event Loop', async () => {
  simulationWorkerPool.init();
  try {
    const results = await Promise.all([
      simulationWorkerPool.run({ graph: sampleGraph, options: { trafficMultiplier: 1.0 } }),
      simulationWorkerPool.run({ graph: sampleGraph, options: { trafficMultiplier: 1.5 } }),
      simulationWorkerPool.run({ graph: sampleGraph, options: { trafficMultiplier: 2.5 } }),
    ]);

    assert.equal(results.length, 3);
    for (const r of results) {
      assert.ok(r.workerThreadId > 0, 'Expected execution on a worker thread (threadId > 0)');
      assert.ok(r.summary.totalIncomingRps > 0);
    }
    assert.ok(results[2].summary.errorRatePercent > results[0].summary.errorRatePercent);
  } finally {
    await simulationWorkerPool.shutdown();
  }
});

test('Injected +300ms latency increases node and end-to-end system latency', () => {
  const baseRes = runTrafficSimulation({ graph: sampleGraph });
  const lagGraph = structuredClone(sampleGraph);
  lagGraph.nodes[2].config.injectedLatencyMs = 300;
  const lagRes = runTrafficSimulation({ graph: lagGraph });

  assert.ok(lagRes.nodeMetrics.cache1.latencyP50Ms >= baseRes.nodeMetrics.cache1.latencyP50Ms + 250);
  assert.ok(lagRes.summary.systemP99Ms >= baseRes.summary.systemP99Ms + 250);
});
