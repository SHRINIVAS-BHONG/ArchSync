import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef } from 'react';
import { useAuth } from './hooks/useAuth.js';
import { useWebSocket } from './hooks/useWebSocket.js';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts.js';
import { useCanvasKeyboardNav } from './hooks/useCanvasKeyboardNav.js';
import { useArchStore } from './store/useArchStore.js';
import { spatialStore } from './engine/spatialStore.js';
import { runOptimisticSimulation } from './engine/localSimulator.js';
import { TopToolbar } from './components/ui/TopToolbar.jsx';
import { ComponentPalette } from './components/ui/ComponentPalette.jsx';
import { InspectorDrawer } from './components/ui/InspectorDrawer.jsx';
import { SimulationHUD } from './components/ui/SimulationHUD.jsx';
import { AIPromptDock } from './components/ui/AIPromptDock.jsx';
import { InfiniteViewport } from './components/canvas/InfiniteViewport.jsx';
import { Minimap } from './components/canvas/Minimap.jsx';

// Lazy-load secondary modals so initial interactive bundle renders immediately
const CommandPalette = lazy(() =>
  import('./components/ui/CommandPalette.jsx').then((m) => ({ default: m.CommandPalette }))
);
const SnapshotModal = lazy(() =>
  import('./components/ui/SnapshotModal.jsx').then((m) => ({ default: m.SnapshotModal }))
);
const AuthModal = lazy(() =>
  import('./components/ui/AuthModal.jsx').then((m) => ({ default: m.AuthModal }))
);
const ShareExportModal = lazy(() =>
  import('./components/ui/ShareExportModal.jsx').then((m) => ({ default: m.ShareExportModal }))
);

export default function App() {
  const { apiFetch, loadWorkspacesAndJoin } = useAuth();
  const { emitCursorMove, emitDragDelta, emitSimulationSync } = useWebSocket();
  const fitViewRef = useRef(() => {});
  const simDebounceRef = useRef(null);
  const isPanHoldActiveRef = useRef(false);

  const activeWorkspaceId = useArchStore((s) => s.activeWorkspace?.id);
  const nodes = useArchStore((s) => s.graph.nodes);
  const edges = useArchStore((s) => s.graph.edges);
  const selectedNodeId = useArchStore((s) => s.selectedNodeId);
  const simulating = useArchStore((s) => s.simulating);
  const simulationResult = useArchStore((s) => s.simulationResult);

  // Frame diagram cleanly inside unobstructed viewport box whenever workspace loads
  useEffect(() => {
    if (!activeWorkspaceId) return;
    const t = setTimeout(() => fitViewRef.current?.(), 20);
    return () => clearTimeout(t);
  }, [activeWorkspaceId]);

  const runSimulation = useCallback(
    async (overrides = {}) => {
      const state = useArchStore.getState();
      const multiplier = overrides.trafficMultiplier ?? state.trafficMultiplier;
      const chaosId =
        overrides.chaosNodeId !== undefined ? overrides.chaosNodeId : state.chaosNodeId;

      if (!state.graph.nodes.length) return;

      // 0ms Instant Optimistic Preview on the client before worker_threads roundtrip completes
      const optimisticResult = runOptimisticSimulation({
        graph: state.graph,
        options: { trafficMultiplier: multiplier, chaosNodeId: chaosId },
      });
      state.setSimulationState({
        simulating: true,
        result: optimisticResult,
        loading: false,
        error: null,
      });

      if (!state.accessToken) return;

      try {
        const res = await apiFetch('/api/simulations/run', {
          method: 'POST',
          body: JSON.stringify({
            graph: state.graph,
            options: {
              trafficMultiplier: multiplier,
              chaosNodeId: chaosId,
              tickCount: 20,
              sampleRequests: 400,
            },
          }),
        });
        if (!res.ok) return;
        const result = await res.json();
        useArchStore.getState().setSimulationState({
          simulating: true,
          result,
          loading: false,
          error: null,
        });
        emitSimulationSync(true, result, { trafficMultiplier: multiplier });
      } catch {
        // Optimistic local simulation already rendered with 0ms delay
      }
    },
    [apiFetch, emitSimulationSync]
  );

  const stopSimulation = useCallback(() => {
    useArchStore.getState().setSimulationState({ simulating: false });
    emitSimulationSync(false, null, {});
  }, [emitSimulationSync]);

  const toggleSimulation = useCallback(() => {
    if (useArchStore.getState().simulating) {
      stopSimulation();
    } else {
      runSimulation();
    }
  }, [runSimulation, stopSimulation]);

  const rerunIfActive = useCallback(
    (chaosOverride = undefined) => {
      if (!useArchStore.getState().simulating) return;
      if (simDebounceRef.current) clearTimeout(simDebounceRef.current);
      simDebounceRef.current = setTimeout(() => {
        runSimulation(chaosOverride !== undefined ? { chaosNodeId: chaosOverride } : {});
      }, 60);
    },
    [runSimulation]
  );

  const handleMultiplierChange = useCallback(
    (val) => {
      useArchStore.getState().setTrafficMultiplier(val);
      if (useArchStore.getState().simulating) {
        // Instant 0ms update while dragging slider, debounced server worker sync
        const instant = runOptimisticSimulation({
          graph: useArchStore.getState().graph,
          options: {
            trafficMultiplier: val,
            chaosNodeId: useArchStore.getState().chaosNodeId,
          },
        });
        useArchStore.getState().setSimulationState({ simulating: true, result: instant });
      }
      if (simDebounceRef.current) clearTimeout(simDebounceRef.current);
      simDebounceRef.current = setTimeout(() => {
        runSimulation({ trafficMultiplier: val });
      }, 110);
    },
    [runSimulation]
  );

  const handleCreateWorkspace = useCallback(async () => {
    const count = useArchStore.getState().workspaces.length + 1;
    const res = await apiFetch('/api/workspaces', {
      method: 'POST',
      body: JSON.stringify({
        name: `System Blueprint #${count}`,
        isPublic: true,
      }),
    });
    if (res.ok) {
      const { workspace } = await res.json();
      const prev = useArchStore.getState().workspaces;
      useArchStore.getState().setWorkspaces([workspace, ...prev]);
      useArchStore.getState().setActiveWorkspace(workspace, 'owner');
    }
  }, [apiFetch]);

  const handleSelectWorkspace = useCallback(
    async (id) => {
      const res = await apiFetch(`/api/workspaces/${id}`);
      if (res.ok) {
        const { workspace, cacheStats } = await res.json();
        useArchStore.getState().setActiveWorkspace(workspace, workspace.role || 'editor');
        if (cacheStats) useArchStore.getState().setCacheStats(cacheStats);
        setTimeout(() => fitViewRef.current?.(), 40);
      }
    },
    [apiFetch]
  );

  const handleFocusNode = useCallback((nodeId) => {
    const node = useArchStore.getState().graph.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const pos = spatialStore.getNodePosition(nodeId);
    const zoom = Math.max(0.85, spatialStore.camera.zoom);
    spatialStore.animateCameraTo({
      x: window.innerWidth / 2 - (pos.x + 120) * zoom,
      y: window.innerHeight / 2 - (pos.y + 49) * zoom,
      zoom,
    });
    useArchStore.getState().setSelectedNodeId(nodeId);
  }, []);

  useKeyboardShortcuts({
    onRunSimulation: toggleSimulation,
    onFitView: () => fitViewRef.current?.(),
  });

  useCanvasKeyboardNav({
    nodes,
    edges,
    selectedNodeId,
    setSelectedNodeId: (id) => useArchStore.getState().setSelectedNodeId(id),
    onFitView: () => fitViewRef.current?.(),
    onToggleSimulate: toggleSimulation,
    isPanHoldActiveRef,
  });

  const liveStatusAnnouncement = useMemo(() => {
    if (!simulating || !simulationResult) return '';
    const { summary, bottlenecks } = simulationResult;
    if (bottlenecks && bottlenecks.length > 0) {
      const top = bottlenecks[0];
      return `Warning: ${top.label} reached ${Math.round(top.utilization * 100)}% load, P99 latency ${Math.round(
        top.p99Ms
      )} milliseconds. ${bottlenecks.length} total bottlenecks detected.`;
    }
    return `Simulation active: ${Math.round(
      summary.totalThroughputRps
    )} requests per second, P99 latency ${Math.round(summary.systemP99Ms)} milliseconds, all services healthy.`;
  }, [simulating, simulationResult]);

  return (
    <main style={{ position: 'relative', width: '100vw', height: '100vh', overflow: 'hidden', background: 'var(--bg-canvas)' }}>
      <div className="sr-only" aria-live="polite" data-testid="aria-live-telemetry">
        {liveStatusAnnouncement}
      </div>
      <InfiniteViewport
        emitCursorMove={emitCursorMove}
        emitDragDelta={emitDragDelta}
        isPanHoldActiveRef={isPanHoldActiveRef}
        onExposeFitView={(fn) => {
          fitViewRef.current = fn;
        }}
      />
      <TopToolbar
        onRunSimulation={runSimulation}
        onStopSimulation={stopSimulation}
        onCreateWorkspace={handleCreateWorkspace}
        onSelectWorkspace={handleSelectWorkspace}
        onTrafficMultiplierChange={handleMultiplierChange}
      />
      <ComponentPalette onFitView={() => fitViewRef.current?.()} />
      <InspectorDrawer onRerunSimulationIfActive={rerunIfActive} />
      <AIPromptDock
        apiFetch={apiFetch}
        onFitView={() => fitViewRef.current?.()}
        onRunSimulation={runSimulation}
      />
      <SimulationHUD
        apiFetch={apiFetch}
        onFocusNode={handleFocusNode}
        onRunSimulation={runSimulation}
      />
      <Minimap onFitView={() => fitViewRef.current?.()} />

      <Suspense fallback={null}>
        <CommandPalette
          onRunSimulation={toggleSimulation}
          onFitView={() => fitViewRef.current?.()}
        />
        <SnapshotModal apiFetch={apiFetch} />
        <AuthModal onAuthSuccess={(token) => loadWorkspacesAndJoin(token)} />
        <ShareExportModal />
      </Suspense>
    </main>
  );
}
