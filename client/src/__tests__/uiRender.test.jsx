import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { useArchStore } from '../store/useArchStore.js';
import { ARCHITECTURE_TEMPLATES } from '../store/templates.js';
import { computeCubicBezierPath } from '../engine/spatialStore.js';
import { generateDockerComposeYaml, generateMermaidDiagram } from '../store/exporters.js';
import { CommandPalette } from '../components/ui/CommandPalette.jsx';
import { InspectorDrawer } from '../components/ui/InspectorDrawer.jsx';
import { SimulationHUD } from '../components/ui/SimulationHUD.jsx';
import { AIPromptDock } from '../components/ui/AIPromptDock.jsx';
import { ShareExportModal } from '../components/ui/ShareExportModal.jsx';
import { TopToolbar } from '../components/ui/TopToolbar.jsx';
import { useCanvasKeyboardNav } from '../hooks/useCanvasKeyboardNav.js';
import { InfiniteViewport } from '../components/canvas/InfiniteViewport.jsx';
import { NodeCard } from '../components/canvas/NodeCard.jsx';
import { Minimap } from '../components/canvas/Minimap.jsx';

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
}

describe('ArchSync React UI Components', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    useArchStore.setState({
      graph: ARCHITECTURE_TEMPLATES[0].build(),
      commandPaletteOpen: false,
      shareModalOpen: false,
      selectedNodeId: null,
      simulating: false,
      simulationResult: null,
      aiPromptOpen: true,
      ghostPreviewActive: false,
      ghostDiffPlan: null,
    });
  });

  it('renders InfiniteViewport with starter nodes, dual-tier grid, and bottom-left controls', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(<InfiniteViewport />);
    });

    expect(container.querySelector('[data-testid="infinite-viewport"]')).toBeTruthy();
    expect(container.querySelector('.arch-viewport-grid')).toBeTruthy();
    expect(container.textContent).toContain('Global Clients');
    expect(container.textContent).toContain('Rendered:');

    act(() => root.unmount());
  });

  it('supports staggered Bezier labelT offsets (0.42 vs 0.58) to prevent fan-out pill collision', () => {
    const upper = computeCubicBezierPath(0, 0, 300, -140, 240, 98, 0.42);
    const lower = computeCubicBezierPath(0, 0, 300, 140, 240, 98, 0.58);
    expect(upper.midX).toBeLessThan(lower.midX);
    expect(upper.midY).toBeLessThan(lower.midY);
  });

  it('applies Semantic Zoom, Hover Path Dimming (.is-dimmed), bottom monospace metrics, and Ghost Diff', () => {
    const node = { id: 'n-test', type: 'database', label: 'Payment Ledger Service', x: 10, y: 10, config: {} };
    const simMetric = {
      incomingRps: 962,
      latencyP99Ms: 72,
      loadPercent: 27,
      status: 'healthy',
      latencyHistory: [40, 55, 68, 72],
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    // Macro zoom at 35% (< 0.55)
    act(() => {
      root.render(
        <NodeCard
          node={node}
          selected={false}
          dimmed={true}
          simMetric={simMetric}
          zoom={0.35}
          onSelect={() => {}}
          onStartDrag={() => {}}
          onStartConnect={() => {}}
          onCompleteConnect={() => {}}
        />
      );
    });
    expect(container.querySelector('.arch-node.is-dimmed')).toBeTruthy();
    expect(container.textContent).toContain('27% load · 72ms');
    expect(container.querySelector('polyline')).toBeFalsy();

    // Micro + Sparkline zoom at 90% (>= 0.85) with bottom monospace row
    act(() => {
      root.render(
        <NodeCard
          node={node}
          selected={false}
          dimmed={false}
          simMetric={simMetric}
          zoom={0.9}
          onSelect={() => {}}
          onStartDrag={() => {}}
          onStartConnect={() => {}}
          onCompleteConnect={() => {}}
        />
      );
    });
    expect(container.textContent).toContain('962 RPS');
    expect(container.textContent).toContain('72ms');
    expect(container.textContent).toContain('27%');
    expect(container.querySelector('polyline')).toBeTruthy();

    // Ghost Diff AI Suggested node
    act(() => {
      root.render(
        <NodeCard
          node={{ id: 'ghost-1', type: 'cache', label: 'Redis Read-Through', x: 10, y: 10, config: {} }}
          isGhost={true}
          zoom={0.8}
        />
      );
    });
    expect(container.querySelector('.arch-node.is-ghost')).toBeTruthy();
    expect(container.textContent).toContain('AI Suggested Addition');

    act(() => root.unmount());
  });

  it('renders Minimap Bottleneck Radar with amber (>=80%) and red (>=85%) indicators', () => {
    useArchStore.setState({
      simulating: true,
      graph: {
        nodes: [
          { id: 'n-ok', type: 'microservice', label: 'OK', x: 0, y: 0, config: {} },
          { id: 'n-warn', type: 'cache', label: 'Warn', x: 300, y: 0, config: {} },
          { id: 'n-crit', type: 'database', label: 'Crit', x: 600, y: 0, config: {} },
        ],
        edges: [],
      },
      simulationResult: {
        nodeMetrics: {
          'n-ok': { utilization: 0.4, status: 'healthy' },
          'n-warn': { utilization: 0.82, status: 'degraded' },
          'n-crit': { utilization: 1.25, status: 'critical' },
        },
      },
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(<Minimap onFitView={() => {}} />);
    });

    expect(container.querySelector('[data-radar-node="n-ok"]').getAttribute('fill')).toBe('#22c55e');
    expect(container.querySelector('[data-radar-node="n-warn"]').getAttribute('fill')).toBe('#eab308');
    expect(container.querySelector('[data-radar-node="n-crit"]').getAttribute('fill')).toBe('#ef4444');

    act(() => root.unmount());
  });

  it('serializes architecture graph to valid docker-compose.yml and Mermaid.js graph LR', () => {
    const sample = {
      nodes: [
        { id: 'c1', type: 'client', label: 'Clients', x: 0, y: 0, config: {} },
        { id: 'svc1', type: 'microservice', label: 'Orders API', x: 200, y: 0, config: { replicas: 3, maxRps: 1500 } },
        { id: 'redis1', type: 'cache', label: 'Redis Cache', x: 400, y: 0, config: {} },
        { id: 'kafka1', type: 'queue', label: 'Order Events', x: 400, y: 150, config: { partitionCount: 8 } },
        { id: 'pg1', type: 'database', label: 'Postgres Core', x: 650, y: 0, config: {} },
      ],
      edges: [
        { id: 'e1', source: 'svc1', target: 'redis1' },
        { id: 'e2', source: 'svc1', target: 'kafka1' },
        { id: 'e3', source: 'redis1', target: 'pg1' },
      ],
    };

    const compose = generateDockerComposeYaml(sample);
    expect(compose).toContain('services:');
    expect(compose).toContain('image: postgres:16-alpine');
    expect(compose).toContain('image: redis:7-alpine');
    expect(compose).toContain('image: confluentinc/cp-kafka:7.6.0');
    expect(compose).toContain('replicas: 3');
    expect(compose).toContain('depends_on:');
    expect(compose).toContain('- redis-cache');

    const mermaid = generateMermaidDiagram(sample, {
      edgeMetrics: { e1: { rps: 1250 } },
    });
    expect(mermaid).toContain('graph LR');
    expect(mermaid).toContain('svc1 -->|1250 RPS| redis1');
    expect(mermaid).toContain('pg1[("Postgres Core")]');
  });

  it('renders accessible CommandPalette, InspectorDrawer chaos triggers, AIPromptDock, ShareExportModal, and SimulationHUD', () => {
    useArchStore.setState({
      commandPaletteOpen: true,
      shareModalOpen: true,
      selectedNodeId: 'node-lb',
      simulating: true,
      simulationResult: {
        summary: {
          totalThroughputRps: 1200,
          errorRatePercent: 4.5,
          systemP50Ms: 42,
          systemP99Ms: 1280,
        },
        nodeMetrics: {
          'node-lb': {
            incomingRps: 1200,
            effectiveCapacity: 6000,
            loadPercent: 20,
            cpuPercent: 21.6,
            latencyP50Ms: 4.1,
            latencyP99Ms: 7.4,
            droppedRps: 0,
            status: 'healthy',
            latencyHistory: [4, 5, 4.2, 4.8],
          },
        },
        edgeMetrics: {},
        bottlenecks: [
          { nodeId: 'node-pg', label: 'Inventory DB', utilization: 16.59, p99Ms: 16322 },
          { nodeId: 'node-svc', label: 'Checkout Pod', utilization: 1.4, p99Ms: 420 },
        ],
        workerThreadId: 2,
        computeDurationMs: 1.8,
      },
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(
        <>
          <CommandPalette />
          <InspectorDrawer />
          <AIPromptDock />
          <SimulationHUD />
          <ShareExportModal />
        </>
      );
    });

    expect(container.querySelector('[role="dialog"]')).toBeTruthy();
    expect(container.textContent).toContain('Kill Node');
    expect(container.textContent).toContain('Inject +300ms');
    expect(container.querySelector('.ai-prompt-dock')).toBeTruthy();
    expect(container.querySelector('.telemetry-dock')).toBeTruthy();
    expect(container.textContent).toContain('2 Bottlenecks');
    expect(container.textContent).toContain('Export Code');

    act(() => root.unmount());
  });

  it('navigates topology via ArrowRight, ArrowDown, ArrowLeft in useCanvasKeyboardNav and renders accessible TopToolbar labels', () => {
    const graph = ARCHITECTURE_TEMPLATES[0].build();
    let selected = null;
    const setSelected = (id) => {
      selected = id;
    };

    function NavHarness({ currentId }) {
      useCanvasKeyboardNav({
        nodes: graph.nodes,
        edges: graph.edges,
        selectedNodeId: currentId,
        setSelectedNodeId: setSelected,
      });
      return <TopToolbar />;
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(<NavHarness currentId={selected} />);
    });

    // Accessible labels on Clock & User icons
    expect(container.querySelector('[aria-label="Version History & Snapshots"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="Account & Sign In"]')).toBeTruthy();

    // First ArrowRight selects leftmost entry node (node-client)
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    });
    expect(selected).toBe('node-client');

    // Re-render with node-client selected -> ArrowRight steps to node-lb -> node-gw -> node-svc-orders
    act(() => root.render(<NavHarness currentId="node-gw" />));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    });
    expect(selected).toBe('node-svc-orders');

    // ArrowDown cycles sibling microservice in same column (node-svc-orders -> node-svc-auth)
    act(() => root.render(<NavHarness currentId="node-svc-orders" />));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    });
    expect(selected).toBe('node-svc-auth');

    // ArrowLeft navigates upstream back to API Gateway
    act(() => root.render(<NavHarness currentId="node-svc-auth" />));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    });
    expect(selected).toBe('node-gw');

    act(() => root.unmount());
  });
});
