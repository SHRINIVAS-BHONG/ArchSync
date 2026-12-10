import React, { useEffect, useRef } from 'react';
import {
  Globe,
  Cloud,
  Network,
  ShieldCheck,
  Cpu,
  Database,
  Layers,
  Zap,
} from 'lucide-react';
import { COMPONENT_META_MAP } from '../../store/templates.js';
import { spatialStore } from '../../engine/spatialStore.js';

const ICONS = {
  client: Globe,
  cdn: Cloud,
  load_balancer: Network,
  api_gateway: ShieldCheck,
  microservice: Cpu,
  cache: Zap,
  queue: Layers,
  database: Database,
};

const TIER_COLORS = {
  client: 'var(--tier-edge)',
  cdn: 'var(--tier-edge)',
  api_gateway: 'var(--tier-edge)',
  load_balancer: 'var(--tier-compute)',
  microservice: 'var(--tier-compute)',
  cache: 'var(--tier-cache)',
  queue: 'var(--tier-stream)',
  database: 'var(--tier-db)',
};

function LatencySparkline({ values = [], color = '#22c55e' }) {
  if (!values || values.length < 2) return null;
  const w = 214;
  const h = 18;
  const min = Math.min(...values);
  const max = Math.max(...values, min + 1);
  const points = values
    .map((v, i) => {
      const px = (i / (values.length - 1)) * w;
      const py = h - ((v - min) / (max - min)) * (h - 4) - 2;
      return `${px.toFixed(1)},${py.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={w} height={h} style={{ display: 'block', marginTop: 6 }} aria-hidden="true">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.4"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={points}
      />
    </svg>
  );
}

function formatIdleSummary(node) {
  const cfg = node.config || {};
  switch (node.type) {
    case 'client':
      return `${Number(cfg.incomingRps ?? 1000).toLocaleString()} RPS`;
    case 'load_balancer':
      return `${cfg.algorithm || 'round-robin'} · ${cfg.replicas ?? 1}x`;
    case 'cache':
    case 'cdn':
      return `${Math.round((cfg.cacheHitRate ?? 0.75) * 100)}% hit · ${cfg.replicas ?? 1}x`;
    case 'database':
      return `${cfg.maxRps ?? 650} RPS · ${cfg.readReplicas ?? 0} RR`;
    case 'queue':
      return `${cfg.partitionCount ?? 4} parts · ${cfg.consumerConcurrency ?? 2}x`;
    default:
      return `${cfg.maxRps ?? 1000} RPS · ${cfg.replicas ?? 1}x`;
  }
}

export const NodeCard = React.memo(function NodeCard({
  node,
  selected,
  dimmed = false,
  isConnectingTarget,
  isChaosTarget,
  isGhost = false,
  isPatchedPreview = false,
  simMetric,
  zoom = 1,
  onStartDrag,
  onSelect,
  onStartConnect,
  onCompleteConnect,
  onHoverStart,
  onHoverEnd,
}) {
  const rootRef = useRef(null);
  const meta = COMPONENT_META_MAP[node.type] || COMPONENT_META_MAP.microservice;
  const Icon = ICONS[node.type] || Cpu;
  const accent = TIER_COLORS[node.type] || 'var(--tier-compute)';

  useEffect(() => {
    if (isGhost) return;
    spatialStore.registerNodeElement(node.id, rootRef.current);
    return () => spatialStore.registerNodeElement(node.id, null);
  }, [node.id, isGhost]);

  useEffect(() => {
    if (rootRef.current) {
      rootRef.current.style.setProperty('--x', `${node.x.toFixed(1)}px`);
      rootRef.current.style.setProperty('--y', `${node.y.toFixed(1)}px`);
      rootRef.current.style.transform = `translate3d(${node.x.toFixed(1)}px, ${node.y.toFixed(1)}px, 0)`;
    }
  }, [node.x, node.y]);

  const isMacroZoom = zoom < 0.55;
  const showSparkline = zoom >= 0.85 || selected;

  const status = simMetric?.status || 'idle';
  const loadPct = simMetric?.loadPercent ?? 0;
  const isCritical = !isGhost && (status === 'critical' || loadPct >= 85);
  const isDegraded = !isGhost && !isCritical && (status === 'degraded' || loadPct >= 65);
  const injectedMs = Number(node.config?.injectedLatencyMs ?? 0);

  const meterColor = isCritical
    ? 'var(--status-critical)'
    : isDegraded
      ? 'var(--status-degraded)'
      : simMetric
        ? 'var(--status-healthy)'
        : accent;

  const borderColor = isGhost
    ? '#818cf8'
    : selected
      ? 'rgba(250, 250, 250, 0.5)'
      : isConnectingTarget
        ? 'rgba(250, 250, 250, 0.36)'
        : isPatchedPreview
          ? 'rgba(52, 211, 153, 0.65)'
          : isCritical
            ? 'rgba(239, 68, 68, 0.65)'
            : 'var(--border-subtle)';

  return (
    <div
      ref={rootRef}
      data-node-id={node.id}
      className={`arch-node ${isGhost ? 'is-ghost' : ''} ${dimmed ? 'is-dimmed' : ''} ${
        node._aiStreamed ? 'ai-streamed-node' : ''
      }`}
      role={isGhost ? undefined : 'button'}
      tabIndex={isGhost ? -1 : 0}
      aria-label={`${node.label} (${meta.title})`}
      onMouseEnter={isGhost ? undefined : () => onHoverStart?.(node.id)}
      onMouseLeave={isGhost ? undefined : () => onHoverEnd?.(node.id)}
      onPointerDown={
        isGhost
          ? undefined
          : (e) => {
              if (e.button !== 0) return;
              if (e.target.closest('[data-port]')) return;
              e.stopPropagation();
              onSelect(node.id);
              onStartDrag(e, node);
            }
      }
      onKeyDown={
        isGhost
          ? undefined
          : (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelect(node.id);
              }
            }
      }
      style={{
        '--x': `${node.x.toFixed(1)}px`,
        '--y': `${node.y.toFixed(1)}px`,
        '--node-accent': accent,
        transform: `translate3d(${node.x.toFixed(1)}px, ${node.y.toFixed(1)}px, 0)`,
        border: `1px solid ${borderColor}`,
        boxShadow: selected
          ? '0 0 0 1px rgba(250, 250, 250, 0.22), 0 14px 32px rgba(0, 0, 0, 0.62)'
          : '0 8px 20px rgba(0, 0, 0, 0.45)',
        zIndex: isGhost ? 25 : selected ? 20 : 10,
      }}
    >
      {isCritical && <div className="node-critical-pulse" />}

      {!isGhost && (
        <>
          <button
            type="button"
            data-port="input"
            className="studio-port"
            aria-label={`Connect into ${node.label}`}
            onPointerUp={(e) => {
              e.stopPropagation();
              onCompleteConnect(node.id);
            }}
            onClick={(e) => {
              e.stopPropagation();
              onCompleteConnect(node.id);
            }}
            style={{
              left: -5,
              borderColor: isConnectingTarget ? '#fafafa' : undefined,
            }}
          />

          <button
            type="button"
            data-port="output"
            className="studio-port"
            aria-label={`Connect from ${node.label}`}
            onPointerDown={(e) => {
              e.stopPropagation();
              onStartConnect(e, node.id);
            }}
            style={{ right: -5 }}
          />
        </>
      )}

      {isMacroZoom ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 11, minHeight: 68 }}>
          <div className="node-icon-badge" style={{ width: 38, height: 38, borderRadius: 9 }}>
            <Icon size={20} strokeWidth={1.85} />
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="node-title" style={{ fontSize: 14.5, fontWeight: 700 }}>
              {node.label}
            </div>
            <div
              className="metric-value"
              style={{
                marginTop: 3,
                fontSize: 12,
                fontWeight: 600,
                color: isCritical ? '#fca5a5' : 'var(--text-secondary)',
              }}
            >
              {isGhost
                ? '✨ AI Suggested'
                : simMetric
                  ? `${Math.round(loadPct)}% load · ${Math.round(simMetric.latencyP99Ms)}ms`
                  : meta.shortLabel}
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Header Row: Full uninterrupted node title + subtle status dot */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div className="node-icon-badge">
              <Icon size={14} strokeWidth={1.85} />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="node-title" title={node.label}>
                {node.label}
              </div>
              <div
                style={{
                  fontSize: 10.5,
                  color: isGhost ? '#a5b4fc' : injectedMs > 0 || isChaosTarget ? '#fca5a5' : 'var(--text-muted)',
                  marginTop: 1,
                }}
              >
                {isGhost
                  ? '✨ AI Suggested Addition'
                  : isPatchedPreview
                    ? '✨ Auto-Scaled Preview'
                    : `${node.config?.replicas || 1}x · ${meta.shortLabel}${
                        isChaosTarget ? ' · KILLED' : injectedMs > 0 ? ` · +${injectedMs}ms` : ''
                      }`}
              </div>
            </div>
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: isGhost ? '#818cf8' : simMetric ? meterColor : '#3f3f46',
                flexShrink: 0,
              }}
            />
          </div>

          {/* Bottom Monospace Row: 962 RPS • 72ms • 27% */}
          <div
            className="metric-value"
            style={{
              marginTop: 11,
              fontSize: 11.5,
              color: simMetric ? 'var(--text-secondary)' : 'var(--text-muted)',
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              whiteSpace: 'nowrap',
            }}
          >
            {simMetric ? (
              <>
                <span style={{ color: 'var(--text-primary)' }}>
                  {Math.round(simMetric.incomingRps).toLocaleString()} RPS
                </span>
                <span style={{ color: 'var(--text-muted)' }}>•</span>
                <span style={{ color: isCritical ? '#fca5a5' : 'var(--text-secondary)' }}>
                  {Math.round(simMetric.latencyP99Ms)}ms
                </span>
                <span style={{ color: 'var(--text-muted)' }}>•</span>
                <span style={{ color: isCritical ? '#fca5a5' : isDegraded ? '#fde047' : 'var(--text-muted)' }}>
                  {Math.round(loadPct)}%
                </span>
              </>
            ) : (
              <span>{isGhost ? 'Read-Through Cache (85% hit)' : formatIdleSummary(node)}</span>
            )}
          </div>

          {simMetric && showSparkline && (
            <LatencySparkline values={simMetric.latencyHistory} color={meterColor} />
          )}
        </>
      )}

      {(simMetric || isGhost) && (
        <div className="node-meter">
          <div
            className="node-meter-fill"
            style={{
              width: `${isGhost ? 42 : Math.min(100, loadPct)}%`,
              backgroundColor: isGhost ? '#818cf8' : meterColor,
            }}
          />
        </div>
      )}
    </div>
  );
});
