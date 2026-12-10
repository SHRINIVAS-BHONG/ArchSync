/**
 * Per-Property Last-Write-Wins (LWW) Conflict Resolution Engine.
 * Tags every property mutation with a Lamport logical timestamp + deterministic clientId tie-breaker.
 * Concurrent edits to different properties of the same node (e.g., User A edits color/config while
 * User B drags position x/y) are merged without clobbering each other.
 */

export function compareLwwStamp(tsA, clientA, tsB, clientB) {
  if (tsA !== tsB) return tsA > tsB ? 1 : -1;
  if (clientA === clientB) return 0;
  return clientA > clientB ? 1 : -1;
}

export function parseStamp(raw) {
  if (!raw) return { ts: -1, clientId: '' };
  const sep = raw.indexOf(':');
  if (sep === -1) return { ts: Number(raw) || 0, clientId: '' };
  return {
    ts: Number(raw.slice(0, sep)) || 0,
    clientId: raw.slice(sep + 1),
  };
}

export function formatStamp(ts, clientId) {
  return `${Number(ts)}:${String(clientId || '')}`;
}

function shouldApply(lwwMap, propKey, incomingTs, incomingClientId) {
  const current = parseStamp(lwwMap[propKey]);
  if (compareLwwStamp(incomingTs, incomingClientId, current.ts, current.clientId) >= 0) {
    lwwMap[propKey] = formatStamp(incomingTs, incomingClientId);
    return true;
  }
  return false;
}

/**
 * Applies a mutation onto an in-memory graph snapshot + LWW property clock map.
 * Returns { graph, lwwMap, applied, effectivePatch }.
 */
export function applyLwwMutation(currentGraph, currentLwwMap, mutation) {
  const graph = {
    nodes: Array.isArray(currentGraph?.nodes) ? [...currentGraph.nodes] : [],
    edges: Array.isArray(currentGraph?.edges) ? [...currentGraph.edges] : [],
  };
  const lwwMap = { ...(currentLwwMap || {}) };
  const ts = Number(mutation.logicalTs ?? Date.now());
  const clientId = String(mutation.clientId || 'unknown');
  let applied = false;

  switch (mutation.type) {
    case 'UPSERT_NODE': {
      const incoming = mutation.node;
      if (!incoming?.id) break;
      const deletedStamp = parseStamp(lwwMap[`node:${incoming.id}:deleted`]);
      // Do not resurrect if deleted at a newer stamp
      if (
        lwwMap[`node:${incoming.id}:deletedVal`] === '1' &&
        compareLwwStamp(ts, clientId, deletedStamp.ts, deletedStamp.clientId) < 0
      ) {
        break;
      }

      const idx = graph.nodes.findIndex((n) => n.id === incoming.id);
      const existing = idx >= 0 ? { ...graph.nodes[idx], config: { ...(graph.nodes[idx].config || {}) } } : {
        id: incoming.id,
        type: incoming.type,
        label: incoming.label,
        x: incoming.x,
        y: incoming.y,
        config: {},
      };

      let changed = false;
      if (shouldApply(lwwMap, `node:${incoming.id}:deleted`, ts, clientId)) {
        lwwMap[`node:${incoming.id}:deletedVal`] = '0';
      }
      for (const field of ['type', 'label', 'x', 'y']) {
        if (incoming[field] !== undefined && shouldApply(lwwMap, `node:${incoming.id}:${field}`, ts, clientId)) {
          existing[field] = incoming[field];
          changed = true;
        }
      }
      if (incoming.config && typeof incoming.config === 'object') {
        for (const [k, v] of Object.entries(incoming.config)) {
          if (shouldApply(lwwMap, `node:${incoming.id}:config:${k}`, ts, clientId)) {
            existing.config[k] = v;
            changed = true;
          }
        }
      }

      if (idx >= 0) {
        graph.nodes[idx] = existing;
      } else {
        graph.nodes.push(existing);
        changed = true;
      }
      applied = changed;
      break;
    }

    case 'PATCH_NODE': {
      const { nodeId, patch } = mutation;
      if (!nodeId || !patch) break;
      const deletedStamp = parseStamp(lwwMap[`node:${nodeId}:deleted`]);
      if (
        lwwMap[`node:${nodeId}:deletedVal`] === '1' &&
        compareLwwStamp(ts, clientId, deletedStamp.ts, deletedStamp.clientId) <= 0
      ) {
        break;
      }

      const idx = graph.nodes.findIndex((n) => n.id === nodeId);
      if (idx === -1) break;

      const existing = { ...graph.nodes[idx], config: { ...(graph.nodes[idx].config || {}) } };
      let changed = false;

      for (const field of ['label', 'x', 'y', 'type']) {
        if (patch[field] !== undefined && shouldApply(lwwMap, `node:${nodeId}:${field}`, ts, clientId)) {
          existing[field] = patch[field];
          changed = true;
        }
      }
      if (patch.config && typeof patch.config === 'object') {
        for (const [k, v] of Object.entries(patch.config)) {
          if (shouldApply(lwwMap, `node:${nodeId}:config:${k}`, ts, clientId)) {
            existing.config[k] = v;
            changed = true;
          }
        }
      }

      if (changed) {
        graph.nodes[idx] = existing;
        applied = true;
      }
      break;
    }

    case 'DELETE_NODE': {
      const { nodeId } = mutation;
      if (!nodeId) break;
      if (shouldApply(lwwMap, `node:${nodeId}:deleted`, ts, clientId)) {
        lwwMap[`node:${nodeId}:deletedVal`] = '1';
        const beforeLen = graph.nodes.length;
        graph.nodes = graph.nodes.filter((n) => n.id !== nodeId);
        graph.edges = graph.edges.filter((e) => e.source !== nodeId && e.target !== nodeId);
        applied = graph.nodes.length !== beforeLen || true;
      }
      break;
    }

    case 'UPSERT_EDGE': {
      const incoming = mutation.edge;
      if (!incoming?.id) break;
      const deletedStamp = parseStamp(lwwMap[`edge:${incoming.id}:deleted`]);
      if (
        lwwMap[`edge:${incoming.id}:deletedVal`] === '1' &&
        compareLwwStamp(ts, clientId, deletedStamp.ts, deletedStamp.clientId) < 0
      ) {
        break;
      }

      const idx = graph.edges.findIndex((e) => e.id === incoming.id);
      const existing = idx >= 0 ? { ...graph.edges[idx] } : {
        id: incoming.id,
        source: incoming.source,
        target: incoming.target,
        label: incoming.label,
        weight: incoming.weight ?? 1,
      };

      let changed = false;
      if (shouldApply(lwwMap, `edge:${incoming.id}:deleted`, ts, clientId)) {
        lwwMap[`edge:${incoming.id}:deletedVal`] = '0';
      }
      for (const field of ['source', 'target', 'label', 'weight']) {
        if (incoming[field] !== undefined && shouldApply(lwwMap, `edge:${incoming.id}:${field}`, ts, clientId)) {
          existing[field] = incoming[field];
          changed = true;
        }
      }

      if (idx >= 0) {
        graph.edges[idx] = existing;
      } else {
        graph.edges.push(existing);
        changed = true;
      }
      applied = changed;
      break;
    }

    case 'DELETE_EDGE': {
      const { edgeId } = mutation;
      if (!edgeId) break;
      if (shouldApply(lwwMap, `edge:${edgeId}:deleted`, ts, clientId)) {
        lwwMap[`edge:${edgeId}:deletedVal`] = '1';
        const before = graph.edges.length;
        graph.edges = graph.edges.filter((e) => e.id !== edgeId);
        applied = graph.edges.length !== before || true;
      }
      break;
    }

    case 'REPLACE_GRAPH': {
      if (mutation.graph && shouldApply(lwwMap, 'graph:replaced', ts, clientId)) {
        graph.nodes = Array.isArray(mutation.graph.nodes) ? mutation.graph.nodes : [];
        graph.edges = Array.isArray(mutation.graph.edges) ? mutation.graph.edges : [];
        for (const n of graph.nodes) {
          lwwMap[`node:${n.id}:deleted`] = formatStamp(ts, clientId);
          lwwMap[`node:${n.id}:deletedVal`] = '0';
          for (const field of ['type', 'label', 'x', 'y']) {
            lwwMap[`node:${n.id}:${field}`] = formatStamp(ts, clientId);
          }
          if (n.config) {
            for (const k of Object.keys(n.config)) {
              lwwMap[`node:${n.id}:config:${k}`] = formatStamp(ts, clientId);
            }
          }
        }
        applied = true;
      }
      break;
    }

    default:
      break;
  }

  return { graph, lwwMap, applied };
}
