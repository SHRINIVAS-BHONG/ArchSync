import { AppError } from '../../middleware/errorHandler.js';

export function validateSimulationGraph(graph) {
  if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
    throw new AppError('Simulation graph must include nodes and edges arrays', 400, 'INVALID_GRAPH');
  }
  if (graph.nodes.length === 0) {
    throw new AppError('Cannot simulate an empty architecture graph', 400, 'EMPTY_GRAPH');
  }
  if (graph.nodes.length > 2500) {
    throw new AppError('Graph exceeds maximum simulation limit of 2500 nodes', 400, 'GRAPH_TOO_LARGE');
  }

  const nodeIds = new Set();
  for (const node of graph.nodes) {
    if (nodeIds.has(node.id)) {
      throw new AppError(`Duplicate node ID detected: ${node.id}`, 400, 'DUPLICATE_NODE_ID');
    }
    nodeIds.add(node.id);
  }

  const validEdges = [];
  const orphanEdges = [];
  for (const edge of graph.edges) {
    if (edge.source === edge.target) {
      throw new AppError(`Self-referential edge detected on node ${edge.source}`, 400, 'SELF_LOOP');
    }
    if (nodeIds.has(edge.source) && nodeIds.has(edge.target)) {
      validEdges.push(edge);
    } else {
      orphanEdges.push(edge.id);
    }
  }

  return {
    sanitizedGraph: { nodes: graph.nodes, edges: validEdges },
    warnings: orphanEdges.length > 0 ? [`Ignored ${orphanEdges.length} disconnected edge(s)`] : [],
  };
}
