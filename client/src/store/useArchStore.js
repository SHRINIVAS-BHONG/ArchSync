import { create } from 'zustand';
import {
  pushCommand,
  undoHistory,
  redoHistory,
  createAddNodeCommand,
  createDeleteNodeCommand,
  createMoveNodeCommand,
  createUpdateNodeCommand,
  createConnectEdgeCommand,
  createDeleteEdgeCommand,
  createReplaceGraphCommand,
} from './commandHistory.js';
import { spatialStore } from '../engine/spatialStore.js';
import { ARCHITECTURE_TEMPLATES } from './templates.js';

const CLIENT_ID = `cli-${crypto.randomUUID().slice(0, 8)}`;
const INITIAL_GRAPH = ARCHITECTURE_TEMPLATES[0].build();
spatialStore.syncGraphTopology(INITIAL_GRAPH.nodes, INITIAL_GRAPH.edges);

export const useArchStore = create((set, get) => ({
  // Identity & Workspace
  user: null,
  accessToken: null,
  workspaces: [],
  activeWorkspace: null,
  role: 'editor',
  collaborators: [],
  cacheStats: { redisWrites: 0, dbFlushes: 0, writeReductionPercent: 0 },

  // Graph State
  graph: INITIAL_GRAPH,
  history: { past: [], future: [] },
  logicalClock: 1,
  clientId: CLIENT_ID,

  // Selection & UI
  selectedNodeId: null,
  selectedNodeIds: [],
  selectedEdgeId: null,
  connectFromNodeId: null,
  snapEnabled: true,
  showGrid: true,
  commandPaletteOpen: false,
  snapshotModalOpen: false,
  authModalOpen: false,
  shareModalOpen: false,
  aiPromptOpen: true,
  aiStreaming: false,
  ghostDiffPlan: null,
  ghostPreviewActive: false,

  // Simulation
  simulating: false,
  trafficMultiplier: 1.0,
  chaosNodeId: null,
  simulationResult: null,
  simulationLoading: false,
  simulationError: null,

  // Remote Sync Callback hook (injected by useWebSocket)
  _emitMutations: null,
  _emitSimulationSync: null,

  setRealtimeEmitters(emitMutations, emitSimulationSync) {
    set({ _emitMutations: emitMutations, _emitSimulationSync: emitSimulationSync });
  },

  nextLogicalTs() {
    const next = get().logicalClock + 1;
    set({ logicalClock: next });
    return next;
  },

  advanceLogicalClock(remoteTs) {
    const current = get().logicalClock;
    if (Number(remoteTs) >= current) {
      set({ logicalClock: Number(remoteTs) + 1 });
    }
  },

  setAuthSession({ user, accessToken }) {
    set({ user, accessToken });
  },

  setWorkspaces(workspaces) {
    set({ workspaces });
  },

  setActiveWorkspace(workspace, role = 'editor') {
    const graph = workspace?.graphJson || ARCHITECTURE_TEMPLATES[0].build();
    spatialStore.syncGraphTopology(graph.nodes, graph.edges);
    set({
      activeWorkspace: workspace,
      role,
      graph,
      history: { past: [], future: [] },
      selectedNodeId: null,
      selectedNodeIds: [],
      selectedEdgeId: null,
      simulationResult: null,
      simulating: false,
    });
  },

  setCollaborators(users) {
    set({ collaborators: users });
  },

  setCacheStats(stats) {
    if (stats) set({ cacheStats: stats });
  },

  setSelectedNodeId(id) {
    set({ selectedNodeId: id, selectedNodeIds: id ? [id] : [], selectedEdgeId: null });
  },

  setSelectedNodeIds(ids) {
    const unique = Array.from(new Set(ids || []));
    set({
      selectedNodeIds: unique,
      selectedNodeId: unique.length === 1 ? unique[0] : null,
      selectedEdgeId: null,
    });
  },

  setSelectedEdgeId(id) {
    set({ selectedEdgeId: id, selectedNodeId: null, selectedNodeIds: [] });
  },

  setConnectFromNodeId(id) {
    set({ connectFromNodeId: id });
  },

  setCommandPaletteOpen(open) {
    set({ commandPaletteOpen: open });
  },

  setSnapshotModalOpen(open) {
    set({ snapshotModalOpen: open });
  },

  setAuthModalOpen(open) {
    set({ authModalOpen: open });
  },

  setShareModalOpen(open) {
    set({ shareModalOpen: open });
  },

  setAiPromptOpen(open) {
    set({ aiPromptOpen: open });
  },

  setAiStreaming(streaming) {
    set({ aiStreaming: streaming });
  },

  setGhostDiffPlan(plan) {
    set({ ghostDiffPlan: plan });
  },

  setGhostPreviewActive(active) {
    set({ ghostPreviewActive: active });
  },

  streamAppendNode(node) {
    const current = get().graph;
    if (current.nodes.some((n) => n.id === node.id)) return;
    const nextGraph = { ...current, nodes: [...current.nodes, { ...node, _aiStreamed: true }] };
    spatialStore.syncGraphTopology(nextGraph.nodes, nextGraph.edges);
    set({ graph: nextGraph });
  },

  streamAppendEdge(edge) {
    const current = get().graph;
    if (current.edges.some((e) => e.id === edge.id)) return;
    const nextGraph = { ...current, edges: [...current.edges, edge] };
    spatialStore.syncGraphTopology(nextGraph.nodes, nextGraph.edges);
    set({ graph: nextGraph });
  },

  toggleSnap() {
    set((s) => ({ snapEnabled: !s.snapEnabled }));
  },

  toggleGrid() {
    set((s) => ({ showGrid: !s.showGrid }));
  },

  setTrafficMultiplier(val) {
    set({ trafficMultiplier: val });
  },

  setChaosNodeId(id) {
    set({ chaosNodeId: id });
  },

  setSimulationState({ simulating, result, loading, error }) {
    set((s) => ({
      simulating: simulating !== undefined ? simulating : s.simulating,
      simulationResult: result !== undefined ? result : s.simulationResult,
      simulationLoading: loading !== undefined ? loading : s.simulationLoading,
      simulationError: error !== undefined ? error : s.simulationError,
    }));
  },

  /**
   * Executes a Command Pattern action locally (optimistic UI) and emits LWW mutations over WebSocket.
   */
  executeCommand(command) {
    const state = get();
    if (state.role === 'viewer') return;

    const { graph: nextGraph, history: nextHistory } = pushCommand(
      state.history,
      command,
      state.graph
    );
    spatialStore.syncGraphTopology(nextGraph.nodes, nextGraph.edges);
    set({ graph: nextGraph, history: nextHistory });

    if (state._emitMutations) {
      const mutations = command.toApplyMutations(() => get().nextLogicalTs(), state.clientId);
      state._emitMutations(mutations);
    }
  },

  undo() {
    const state = get();
    if (state.role === 'viewer') return;
    const undone = undoHistory(state.history, state.graph);
    if (!undone) return;

    spatialStore.syncGraphTopology(undone.graph.nodes, undone.graph.edges);
    set({ graph: undone.graph, history: undone.history, selectedNodeId: null });

    if (state._emitMutations) {
      const mutations = undone.command.toRevertMutations(
        () => get().nextLogicalTs(),
        state.clientId
      );
      state._emitMutations(mutations);
    }
  },

  redo() {
    const state = get();
    if (state.role === 'viewer') return;
    const redone = redoHistory(state.history, state.graph);
    if (!redone) return;

    spatialStore.syncGraphTopology(redone.graph.nodes, redone.graph.edges);
    set({ graph: redone.graph, history: redone.history });

    if (state._emitMutations) {
      const mutations = redone.command.toApplyMutations(
        () => get().nextLogicalTs(),
        state.clientId
      );
      state._emitMutations(mutations);
    }
  },

  addNode(node) {
    get().executeCommand(createAddNodeCommand(node));
    set({ selectedNodeId: node.id, selectedNodeIds: [node.id], selectedEdgeId: null });
  },

  moveNode(nodeId, fromPos, toPos) {
    if (Math.abs(fromPos.x - toPos.x) < 0.5 && Math.abs(fromPos.y - toPos.y) < 0.5) return;
    get().executeCommand(createMoveNodeCommand(nodeId, fromPos, toPos));
  },

  moveNodesBatch(moves) {
    const valid = moves.filter(
      (m) => Math.abs(m.fromPos.x - m.toPos.x) >= 0.5 || Math.abs(m.fromPos.y - m.toPos.y) >= 0.5
    );
    if (valid.length === 0) return;
    if (valid.length === 1) {
      get().moveNode(valid[0].nodeId, valid[0].fromPos, valid[0].toPos);
      return;
    }
    const prevGraph = get().graph;
    const moveMap = new Map(valid.map((m) => [m.nodeId, m.toPos]));
    const nextGraph = {
      ...prevGraph,
      nodes: prevGraph.nodes.map((n) => {
        const to = moveMap.get(n.id);
        return to ? { ...n, x: to.x, y: to.y } : n;
      }),
    };
    get().executeCommand(createReplaceGraphCommand(prevGraph, nextGraph, `Move ${valid.length} nodes`));
  },

  alignSelectedNodes(axis = 'x') {
    const state = get();
    const ids = state.selectedNodeIds;
    if (!ids || ids.length < 2) return;
    const selectedSet = new Set(ids);
    const targets = state.graph.nodes.filter((n) => selectedSet.has(n.id));
    if (targets.length < 2) return;

    const avg = Math.round(
      targets.reduce((acc, n) => acc + (axis === 'x' ? n.x : n.y), 0) / targets.length
    );
    const moves = targets.map((n) => ({
      nodeId: n.id,
      fromPos: { x: n.x, y: n.y },
      toPos: axis === 'x' ? { x: avg, y: n.y } : { x: n.x, y: avg },
    }));
    state.moveNodesBatch(moves);
  },

  updateNodeConfig(nodeId, prevPatch, nextPatch) {
    get().executeCommand(createUpdateNodeCommand(nodeId, prevPatch, nextPatch));
  },

  deleteNode(nodeId) {
    const state = get();
    const node = state.graph.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const incidentEdges = state.graph.edges.filter(
      (e) => e.source === nodeId || e.target === nodeId
    );
    get().executeCommand(createDeleteNodeCommand(node, incidentEdges));
    if (state.selectedNodeId === nodeId) set({ selectedNodeId: null });
  },

  connectNodes(sourceId, targetId) {
    if (!sourceId || !targetId || sourceId === targetId) return;
    const state = get();
    const exists = state.graph.edges.some(
      (e) => e.source === sourceId && e.target === targetId
    );
    if (exists) return;

    const edge = {
      id: `edge-${crypto.randomUUID().slice(0, 8)}`,
      source: sourceId,
      target: targetId,
      weight: 1,
    };
    get().executeCommand(createConnectEdgeCommand(edge));
  },

  deleteEdge(edgeId) {
    const edge = get().graph.edges.find((e) => e.id === edgeId);
    if (!edge) return;
    get().executeCommand(createDeleteEdgeCommand(edge));
    if (get().selectedEdgeId === edgeId) set({ selectedEdgeId: null });
  },

  replaceGraph(nextGraph, label = 'Load template') {
    const prevGraph = get().graph;
    get().executeCommand(createReplaceGraphCommand(prevGraph, nextGraph, label));
    set({ selectedNodeId: null, selectedEdgeId: null, simulationResult: null, simulating: false });
  },

  /**
   * Applies incoming remote WebSocket mutation cleanly without pushing onto local undo stack.
   */
  applyRemoteMutation(mutation) {
    get().advanceLogicalClock(mutation.logicalTs);
    const current = get().graph;
    let nextGraph = current;

    switch (mutation.type) {
      case 'UPSERT_NODE': {
        const idx = current.nodes.findIndex((n) => n.id === mutation.node.id);
        const nodes =
          idx >= 0
            ? current.nodes.map((n, i) =>
                i === idx
                  ? { ...n, ...mutation.node, config: { ...n.config, ...mutation.node.config } }
                  : n
              )
            : [...current.nodes, mutation.node];
        nextGraph = { ...current, nodes };
        break;
      }
      case 'PATCH_NODE': {
        const { nodeId, patch } = mutation;
        nextGraph = {
          ...current,
          nodes: current.nodes.map((n) => {
            if (n.id !== nodeId) return n;
            const merged = {
              ...n,
              ...patch,
              config: patch.config ? { ...n.config, ...patch.config } : n.config,
            };
            if (patch.x !== undefined || patch.y !== undefined) {
              spatialStore.updateNodePositionImperative(nodeId, merged.x, merged.y);
            }
            return merged;
          }),
        };
        break;
      }
      case 'DELETE_NODE': {
        nextGraph = {
          nodes: current.nodes.filter((n) => n.id !== mutation.nodeId),
          edges: current.edges.filter(
            (e) => e.source !== mutation.nodeId && e.target !== mutation.nodeId
          ),
        };
        break;
      }
      case 'UPSERT_EDGE': {
        const exists = current.edges.some((e) => e.id === mutation.edge.id);
        const edges = exists
          ? current.edges.map((e) => (e.id === mutation.edge.id ? { ...e, ...mutation.edge } : e))
          : [...current.edges, mutation.edge];
        nextGraph = { ...current, edges };
        break;
      }
      case 'DELETE_EDGE': {
        nextGraph = {
          ...current,
          edges: current.edges.filter((e) => e.id !== mutation.edgeId),
        };
        break;
      }
      case 'REPLACE_GRAPH': {
        if (mutation.graph) nextGraph = mutation.graph;
        break;
      }
      default:
        break;
    }

    spatialStore.syncGraphTopology(nextGraph.nodes, nextGraph.edges);
    set({ graph: nextGraph });
  },
}));
