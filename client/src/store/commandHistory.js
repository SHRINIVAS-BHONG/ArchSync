/**
 * Command Pattern for Immutable Undo/Redo without cloning the entire graph on every move.
 * Supports ADD_NODE, DELETE_NODE, MOVE_NODE, UPDATE_NODE, CONNECT_EDGE, DELETE_EDGE, REPLACE_GRAPH.
 */

export const MAX_HISTORY = 100;

export function createAddNodeCommand(node) {
  return {
    type: 'ADD_NODE',
    label: `Add ${node.label}`,
    apply(graph) {
      if (graph.nodes.some((n) => n.id === node.id)) return graph;
      return { ...graph, nodes: [...graph.nodes, node] };
    },
    revert(graph) {
      return {
        nodes: graph.nodes.filter((n) => n.id !== node.id),
        edges: graph.edges.filter((e) => e.source !== node.id && e.target !== node.id),
      };
    },
    toApplyMutations(nextTs, clientId) {
      return [{ type: 'UPSERT_NODE', node, logicalTs: nextTs(), clientId }];
    },
    toRevertMutations(nextTs, clientId) {
      return [{ type: 'DELETE_NODE', nodeId: node.id, logicalTs: nextTs(), clientId }];
    },
  };
}

export function createDeleteNodeCommand(node, incidentEdges = []) {
  return {
    type: 'DELETE_NODE',
    label: `Delete ${node.label}`,
    apply(graph) {
      return {
        nodes: graph.nodes.filter((n) => n.id !== node.id),
        edges: graph.edges.filter((e) => e.source !== node.id && e.target !== node.id),
      };
    },
    revert(graph) {
      const existingNodeIds = new Set(graph.nodes.map((n) => n.id));
      const nextNodes = existingNodeIds.has(node.id) ? graph.nodes : [...graph.nodes, node];
      const existingEdgeIds = new Set(graph.edges.map((e) => e.id));
      const restoredEdges = incidentEdges.filter((e) => !existingEdgeIds.has(e.id));
      return {
        nodes: nextNodes,
        edges: [...graph.edges, ...restoredEdges],
      };
    },
    toApplyMutations(nextTs, clientId) {
      return [{ type: 'DELETE_NODE', nodeId: node.id, logicalTs: nextTs(), clientId }];
    },
    toRevertMutations(nextTs, clientId) {
      return [
        { type: 'UPSERT_NODE', node, logicalTs: nextTs(), clientId },
        ...incidentEdges.map((edge) => ({
          type: 'UPSERT_EDGE',
          edge,
          logicalTs: nextTs(),
          clientId,
        })),
      ];
    },
  };
}

export function createMoveNodeCommand(nodeId, fromPos, toPos) {
  return {
    type: 'MOVE_NODE',
    label: 'Move node',
    apply(graph) {
      return {
        ...graph,
        nodes: graph.nodes.map((n) =>
          n.id === nodeId ? { ...n, x: toPos.x, y: toPos.y } : n
        ),
      };
    },
    revert(graph) {
      return {
        ...graph,
        nodes: graph.nodes.map((n) =>
          n.id === nodeId ? { ...n, x: fromPos.x, y: fromPos.y } : n
        ),
      };
    },
    toApplyMutations(nextTs, clientId) {
      return [
        {
          type: 'PATCH_NODE',
          nodeId,
          patch: { x: toPos.x, y: toPos.y },
          logicalTs: nextTs(),
          clientId,
        },
      ];
    },
    toRevertMutations(nextTs, clientId) {
      return [
        {
          type: 'PATCH_NODE',
          nodeId,
          patch: { x: fromPos.x, y: fromPos.y },
          logicalTs: nextTs(),
          clientId,
        },
      ];
    },
  };
}

export function createUpdateNodeCommand(nodeId, prevPatch, nextPatch) {
  return {
    type: 'UPDATE_NODE',
    label: 'Update node configuration',
    apply(graph) {
      return {
        ...graph,
        nodes: graph.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                ...nextPatch,
                config: nextPatch.config ? { ...n.config, ...nextPatch.config } : n.config,
              }
            : n
        ),
      };
    },
    revert(graph) {
      return {
        ...graph,
        nodes: graph.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                ...prevPatch,
                config: prevPatch.config ? { ...n.config, ...prevPatch.config } : n.config,
              }
            : n
        ),
      };
    },
    toApplyMutations(nextTs, clientId) {
      return [{ type: 'PATCH_NODE', nodeId, patch: nextPatch, logicalTs: nextTs(), clientId }];
    },
    toRevertMutations(nextTs, clientId) {
      return [{ type: 'PATCH_NODE', nodeId, patch: prevPatch, logicalTs: nextTs(), clientId }];
    },
  };
}

export function createConnectEdgeCommand(edge) {
  return {
    type: 'CONNECT_EDGE',
    label: 'Connect edge',
    apply(graph) {
      if (graph.edges.some((e) => e.id === edge.id)) return graph;
      return { ...graph, edges: [...graph.edges, edge] };
    },
    revert(graph) {
      return { ...graph, edges: graph.edges.filter((e) => e.id !== edge.id) };
    },
    toApplyMutations(nextTs, clientId) {
      return [{ type: 'UPSERT_EDGE', edge, logicalTs: nextTs(), clientId }];
    },
    toRevertMutations(nextTs, clientId) {
      return [{ type: 'DELETE_EDGE', edgeId: edge.id, logicalTs: nextTs(), clientId }];
    },
  };
}

export function createDeleteEdgeCommand(edge) {
  return {
    type: 'DELETE_EDGE',
    label: 'Delete edge',
    apply(graph) {
      return { ...graph, edges: graph.edges.filter((e) => e.id !== edge.id) };
    },
    revert(graph) {
      if (graph.edges.some((e) => e.id === edge.id)) return graph;
      return { ...graph, edges: [...graph.edges, edge] };
    },
    toApplyMutations(nextTs, clientId) {
      return [{ type: 'DELETE_EDGE', edgeId: edge.id, logicalTs: nextTs(), clientId }];
    },
    toRevertMutations(nextTs, clientId) {
      return [{ type: 'UPSERT_EDGE', edge, logicalTs: nextTs(), clientId }];
    },
  };
}

export function createReplaceGraphCommand(prevGraph, nextGraph, label = 'Load template') {
  return {
    type: 'REPLACE_GRAPH',
    label,
    apply() {
      return nextGraph;
    },
    revert() {
      return prevGraph;
    },
    toApplyMutations(nextTs, clientId) {
      return [{ type: 'REPLACE_GRAPH', graph: nextGraph, logicalTs: nextTs(), clientId }];
    },
    toRevertMutations(nextTs, clientId) {
      return [{ type: 'REPLACE_GRAPH', graph: prevGraph, logicalTs: nextTs(), clientId }];
    },
  };
}

export function pushCommand(history, command, currentGraph) {
  const nextGraph = command.apply(currentGraph);
  const past = [...history.past, command].slice(-MAX_HISTORY);
  return {
    graph: nextGraph,
    history: { past, future: [] },
  };
}

export function undoHistory(history, currentGraph) {
  if (history.past.length === 0) return null;
  const cmd = history.past[history.past.length - 1];
  const nextGraph = cmd.revert(currentGraph);
  return {
    command: cmd,
    graph: nextGraph,
    history: {
      past: history.past.slice(0, -1),
      future: [cmd, ...history.future].slice(0, MAX_HISTORY),
    },
  };
}

export function redoHistory(history, currentGraph) {
  if (history.future.length === 0) return null;
  const cmd = history.future[0];
  const nextGraph = cmd.apply(currentGraph);
  return {
    command: cmd,
    graph: nextGraph,
    history: {
      past: [...history.past, cmd].slice(-MAX_HISTORY),
      future: history.future.slice(1),
    },
  };
}
