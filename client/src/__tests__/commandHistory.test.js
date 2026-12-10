import { describe, it, expect } from 'vitest';
import {
  pushCommand,
  undoHistory,
  redoHistory,
  createAddNodeCommand,
  createMoveNodeCommand,
  createConnectEdgeCommand,
  createDeleteNodeCommand,
} from '../store/commandHistory.js';
import { fuzzyScore } from '../components/ui/CommandPalette.jsx';

describe('Command Pattern Undo/Redo & Fuzzy Search', () => {
  it('supports ADD_NODE, MOVE_NODE, CONNECT_EDGE, DELETE_NODE across undo and redo', () => {
    let graph = { nodes: [], edges: [] };
    let history = { past: [], future: [] };

    const n1 = { id: 'n1', type: 'client', label: 'Clients', x: 50, y: 50, config: {} };
    const n2 = { id: 'n2', type: 'load_balancer', label: 'LB', x: 300, y: 50, config: {} };

    let step = pushCommand(history, createAddNodeCommand(n1), graph);
    graph = step.graph;
    history = step.history;

    step = pushCommand(history, createAddNodeCommand(n2), graph);
    graph = step.graph;
    history = step.history;

    step = pushCommand(
      history,
      createConnectEdgeCommand({ id: 'e1', source: 'n1', target: 'n2' }),
      graph
    );
    graph = step.graph;
    history = step.history;

    step = pushCommand(
      history,
      createMoveNodeCommand('n2', { x: 300, y: 50 }, { x: 420, y: 180 }),
      graph
    );
    graph = step.graph;
    history = step.history;

    expect(graph.nodes.find((n) => n.id === 'n2').x).toBe(420);
    expect(graph.edges.length).toBe(1);

    // Undo move
    const u1 = undoHistory(history, graph);
    graph = u1.graph;
    history = u1.history;
    expect(graph.nodes.find((n) => n.id === 'n2').x).toBe(300);

    // Redo move
    const r1 = redoHistory(history, graph);
    graph = r1.graph;
    history = r1.history;
    expect(graph.nodes.find((n) => n.id === 'n2').x).toBe(420);

    // Delete n2 and ensure undo restores both n2 and edge e1
    step = pushCommand(history, createDeleteNodeCommand(graph.nodes[1], graph.edges), graph);
    graph = step.graph;
    history = step.history;
    expect(graph.nodes.length).toBe(1);
    expect(graph.edges.length).toBe(0);

    const uDel = undoHistory(history, graph);
    graph = uDel.graph;
    expect(graph.nodes.length).toBe(2);
    expect(graph.edges.length).toBe(1);
  });

  it('scores fuzzy command queries accurately', () => {
    expect(fuzzyScore('redis', 'Insert Node Insert Redis Cache')).toBeGreaterThan(50);
    expect(fuzzyScore('simtr', 'Simulation Simulate Traffic')).toBeGreaterThan(0);
    expect(fuzzyScore('zzzz', 'Insert Load Balancer')).toBe(-1);
  });
});
