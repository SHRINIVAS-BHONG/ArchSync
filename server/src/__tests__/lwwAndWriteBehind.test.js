import test from 'node:test';
import assert from 'node:assert/strict';
import { applyLwwMutation } from '../realtime/lwwEngine.js';

test('LWW merges concurrent property edits on the same node without clobbering', () => {
  const initialGraph = {
    nodes: [
      {
        id: 'n1',
        type: 'load_balancer',
        label: 'Edge LB',
        x: 100,
        y: 200,
        config: { algorithm: 'round-robin', maxRps: 2000 },
      },
    ],
    edges: [],
  };
  let lwwMap = {};

  // User A moves node position at logicalTs = 10
  const moveRes = applyLwwMutation(initialGraph, lwwMap, {
    type: 'PATCH_NODE',
    nodeId: 'n1',
    patch: { x: 420, y: 310 },
    logicalTs: 10,
    clientId: 'client-A',
  });
  assert.equal(moveRes.applied, true);

  // User B concurrently updates algorithm at same logicalTs = 10
  const cfgRes = applyLwwMutation(moveRes.graph, moveRes.lwwMap, {
    type: 'PATCH_NODE',
    nodeId: 'n1',
    patch: { config: { algorithm: 'least-connections' } },
    logicalTs: 10,
    clientId: 'client-B',
  });
  assert.equal(cfgRes.applied, true);

  const node = cfgRes.graph.nodes[0];
  assert.equal(node.x, 420);
  assert.equal(node.y, 310);
  assert.equal(node.config.algorithm, 'least-connections');
  assert.equal(node.config.maxRps, 2000);
});

test('LWW rejects stale out-of-order updates and prevents deleted node resurrection', () => {
  const initialGraph = {
    nodes: [{ id: 'n1', type: 'microservice', label: 'Orders', x: 50, y: 50, config: {} }],
    edges: [],
  };
  let lwwMap = {};

  // Newer position update at ts = 20
  const res1 = applyLwwMutation(initialGraph, lwwMap, {
    type: 'PATCH_NODE',
    nodeId: 'n1',
    patch: { x: 300 },
    logicalTs: 20,
    clientId: 'client-A',
  });
  assert.equal(res1.graph.nodes[0].x, 300);

  // Stale position update arriving late at ts = 15 should be ignored
  const res2 = applyLwwMutation(res1.graph, res1.lwwMap, {
    type: 'PATCH_NODE',
    nodeId: 'n1',
    patch: { x: 99 },
    logicalTs: 15,
    clientId: 'client-B',
  });
  assert.equal(res2.applied, false);
  assert.equal(res2.graph.nodes[0].x, 300);

  // Delete node at ts = 25
  const delRes = applyLwwMutation(res2.graph, res2.lwwMap, {
    type: 'DELETE_NODE',
    nodeId: 'n1',
    logicalTs: 25,
    clientId: 'client-A',
  });
  assert.equal(delRes.graph.nodes.length, 0);

  // Stale PATCH arriving at ts = 22 must not resurrect deleted node
  const stalePatch = applyLwwMutation(delRes.graph, delRes.lwwMap, {
    type: 'PATCH_NODE',
    nodeId: 'n1',
    patch: { label: 'Ghost' },
    logicalTs: 22,
    clientId: 'client-B',
  });
  assert.equal(stalePatch.applied, false);
  assert.equal(stalePatch.graph.nodes.length, 0);
});
