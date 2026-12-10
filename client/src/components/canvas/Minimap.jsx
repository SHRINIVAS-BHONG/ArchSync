import React, { useEffect, useState, useRef } from 'react';
import { useArchStore } from '../../store/useArchStore.js';
import { spatialStore } from '../../engine/spatialStore.js';

export function Minimap({ onFitView }) {
  const nodes = useArchStore((s) => s.graph.nodes);
  const simMetrics = useArchStore((s) => (s.simulating ? s.simulationResult?.nodeMetrics : null));
  const [camera, setCamera] = useState(spatialStore.camera);
  const svgRef = useRef(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    return spatialStore.subscribeCamera((cam) => setCamera({ ...cam }));
  }, []);

  if (!nodes || nodes.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + 240 > maxX) maxX = n.x + 240;
    if (n.y + 98 > maxY) maxY = n.y + 98;
  }

  const w = 168;
  const h = 92;
  const spanX = Math.max(800, maxX - minX + 200);
  const spanY = Math.max(500, maxY - minY + 200);
  const scale = Math.min((w - 16) / spanX, (h - 16) / spanY);

  const panToMinimapEvent = (e) => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const rect = svgEl.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    const worldX = (mx - 8) / scale + minX - 100;
    const worldY = (my - 8) / scale + minY - 100;
    const zoom = spatialStore.camera.zoom;
    const vpW = spatialStore.viewportEl?.clientWidth || window.innerWidth;
    const vpH = spatialStore.viewportEl?.clientHeight || window.innerHeight;

    spatialStore.setCamera(
      {
        x: vpW / 2 - worldX * zoom,
        y: vpH / 2 - worldY * zoom,
        zoom,
      },
      true
    );
  };

  const viewLeft = (-camera.x / camera.zoom - minX + 100) * scale + 8;
  const viewTop = (-camera.y / camera.zoom - minY + 100) * scale + 8;
  const vpW = spatialStore.viewportEl?.clientWidth || window.innerWidth;
  const vpH = spatialStore.viewportEl?.clientHeight || window.innerHeight;
  const viewW = (vpW / camera.zoom) * scale;
  const viewH = (vpH / camera.zoom) * scale;

  return (
    <div
      data-testid="minimap-radar"
      style={{
        position: 'absolute',
        right: 14,
        bottom: 14,
        width: w,
        height: h + 22,
        borderRadius: 9,
        background: 'var(--bg-panel)',
        backdropFilter: 'blur(12px)',
        border: '1px solid var(--border-subtle)',
        overflow: 'hidden',
        zIndex: 30,
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
      }}
    >
      <div
        style={{
          height: 22,
          padding: '0 8px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1px solid var(--border-subtle)',
          fontSize: 10,
          color: 'var(--text-muted)',
        }}
      >
        <span style={{ letterSpacing: '0.06em', fontWeight: 600 }}>OVERVIEW</span>
        <button
          type="button"
          onClick={onFitView}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--text-secondary)',
            fontSize: 10,
            cursor: 'pointer',
            padding: 0,
          }}
        >
          Fit (F)
        </button>
      </div>
      <svg
        ref={svgRef}
        width={w}
        height={h}
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          panToMinimapEvent(e);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) panToMinimapEvent(e);
        }}
        onPointerUp={(e) => {
          draggingRef.current = false;
          e.currentTarget.releasePointerCapture?.(e.pointerId);
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
        style={{ display: 'block', cursor: 'crosshair', touchAction: 'none' }}
      >
        {nodes.map((n) => {
          const metric = simMetrics?.[n.id];
          const util = metric?.utilization ?? (metric?.loadPercent ? metric.loadPercent / 100 : 0);
          const color =
            util >= 0.85 || metric?.status === 'critical'
              ? '#ef4444'
              : util >= 0.8 || metric?.status === 'degraded'
                ? '#eab308'
                : metric
                  ? '#22c55e'
                  : '#52525b';
          return (
            <rect
              key={n.id}
              data-radar-node={n.id}
              x={(n.x - minX + 100) * scale + 8}
              y={(n.y - minY + 100) * scale + 8}
              width={Math.max(4, 240 * scale)}
              height={Math.max(3, 98 * scale)}
              rx={1.5}
              fill={color}
              opacity={0.92}
            />
          );
        })}
        <rect
          x={viewLeft}
          y={viewTop}
          width={Math.max(8, viewW)}
          height={Math.max(8, viewH)}
          fill="rgba(250, 250, 250, 0.06)"
          stroke="rgba(250, 250, 250, 0.52)"
          strokeWidth={1}
          rx={2}
        />
      </svg>
    </div>
  );
}
