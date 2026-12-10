import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Trash2, AlertTriangle, Link2, Clock } from 'lucide-react';
import { useArchStore } from '../../store/useArchStore.js';
import { COMPONENT_META_MAP } from '../../store/templates.js';
import { StudioSlider, ScrubNumberInput } from './StudioControls.jsx';

const LB_ALGORITHMS = [
  { id: 'round-robin', label: 'Round Robin' },
  { id: 'least-connections', label: 'Least Conn' },
  { id: 'weighted', label: 'Weighted' },
  { id: 'ip-hash', label: 'IP Hash' },
];

export function InspectorDrawer({ onRerunSimulationIfActive }) {
  const selectedNodeId = useArchStore((s) => s.selectedNodeId);
  const selectedEdgeId = useArchStore((s) => s.selectedEdgeId);
  const nodes = useArchStore((s) => s.graph.nodes);
  const edges = useArchStore((s) => s.graph.edges);
  const simMetric = useArchStore((s) =>
    s.simulating && selectedNodeId ? s.simulationResult?.nodeMetrics?.[selectedNodeId] : null
  );
  const chaosNodeId = useArchStore((s) => s.chaosNodeId);

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || null;
  const selectedEdge = edges.find((e) => e.id === selectedEdgeId) || null;

  const updateField = (patch) => {
    if (!selectedNode) return;
    const prevPatch = {};
    if (patch.label !== undefined) prevPatch.label = selectedNode.label;
    if (patch.config) {
      prevPatch.config = {};
      for (const k of Object.keys(patch.config)) {
        prevPatch.config[k] = selectedNode.config?.[k];
      }
    }
    useArchStore.getState().updateNodeConfig(selectedNode.id, prevPatch, patch);
    onRerunSimulationIfActive?.();
  };

  return (
    <AnimatePresence mode="wait">
      {selectedNode && (
        <motion.aside
          key={selectedNode.id}
          layoutId="inspector-panel"
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 20 }}
          transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          aria-label="Node configuration inspector"
          style={drawerStyle}
        >
          <div style={drawerHeaderStyle}>
            <div>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                {COMPONENT_META_MAP[selectedNode.type]?.title || selectedNode.type}
              </div>
              <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)', marginTop: 2 }}>
                {selectedNode.label}
              </div>
            </div>
            <button
              type="button"
              aria-label="Close inspector"
              onClick={() => useArchStore.getState().setSelectedNodeId(null)}
              className="studio-icon-btn"
            >
              <X size={14} />
            </button>
          </div>

          <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <label style={fieldLabelStyle}>
              <span>Label</span>
              <input
                type="text"
                value={selectedNode.label}
                onChange={(e) => updateField({ label: e.target.value })}
                style={inputStyle}
              />
            </label>

            {selectedNode.type === 'client' && (
              <div style={fieldLabelStyle}>
                <div style={sliderLabelRow}>
                  <span>Ingress Traffic</span>
                  <span className="metric-value" style={{ color: 'var(--text-primary)' }}>
                    {Number(selectedNode.config?.incomingRps ?? 1200).toLocaleString()} RPS
                  </span>
                </div>
                <StudioSlider
                  ariaLabel="Ingress traffic RPS"
                  min={100}
                  max={10000}
                  step={100}
                  value={selectedNode.config?.incomingRps ?? 1200}
                  onChange={(val) => updateField({ config: { incomingRps: val } })}
                />
              </div>
            )}

            {selectedNode.type === 'load_balancer' && (
              <div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  Routing Algorithm
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: 3,
                    padding: 3,
                    borderRadius: 7,
                    background: 'var(--bg-canvas)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  {LB_ALGORITHMS.map((alg) => {
                    const active = (selectedNode.config?.algorithm || 'round-robin') === alg.id;
                    return (
                      <button
                        key={alg.id}
                        type="button"
                        onClick={() => updateField({ config: { algorithm: alg.id } })}
                        style={{
                          position: 'relative',
                          padding: '6px 8px',
                          borderRadius: 5,
                          border: 'none',
                          background: 'transparent',
                          color: active ? '#09090b' : 'var(--text-secondary)',
                          fontSize: 11.5,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        {active && (
                          <motion.div
                            layoutId="algo-pill"
                            transition={{ type: 'spring', stiffness: 440, damping: 34 }}
                            style={{
                              position: 'absolute',
                              inset: 0,
                              borderRadius: 5,
                              background: '#fafafa',
                            }}
                          />
                        )}
                        <span style={{ position: 'relative', zIndex: 1 }}>{alg.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {selectedNode.type !== 'client' && (
              <>
                <ScrubNumberInput
                  label="Max Capacity / Replica"
                  unit="RPS"
                  min={50}
                  max={50000}
                  step={50}
                  value={selectedNode.config?.maxRps ?? 1000}
                  onChange={(val) => updateField({ config: { maxRps: val } })}
                />

                <div style={fieldLabelStyle}>
                  <div style={sliderLabelRow}>
                    <span>Horizontal Replicas</span>
                    <span className="metric-value" style={{ color: 'var(--text-primary)' }}>
                      {selectedNode.config?.replicas ?? 1}x
                    </span>
                  </div>
                  <StudioSlider
                    ariaLabel="Horizontal Replicas"
                    min={1}
                    max={12}
                    step={1}
                    value={selectedNode.config?.replicas ?? 1}
                    onChange={(val) => updateField({ config: { replicas: val } })}
                  />
                </div>
              </>
            )}

            {(selectedNode.type === 'cache' || selectedNode.type === 'cdn') && (
              <div style={fieldLabelStyle}>
                <div style={sliderLabelRow}>
                  <span>Cache Hit Ratio</span>
                  <span className="metric-value" style={{ color: 'var(--text-primary)' }}>
                    {Math.round((selectedNode.config?.cacheHitRate ?? 0.78) * 100)}%
                  </span>
                </div>
                <StudioSlider
                  ariaLabel="Cache Hit Ratio"
                  min={0}
                  max={0.98}
                  step={0.02}
                  value={selectedNode.config?.cacheHitRate ?? 0.78}
                  onChange={(val) => updateField({ config: { cacheHitRate: val } })}
                />
              </div>
            )}

            {selectedNode.type === 'database' && (
              <div style={fieldLabelStyle}>
                <div style={sliderLabelRow}>
                  <span>Read Replicas</span>
                  <span className="metric-value" style={{ color: 'var(--text-primary)' }}>
                    {selectedNode.config?.readReplicas ?? 0}
                  </span>
                </div>
                <StudioSlider
                  ariaLabel="Read Replicas"
                  min={0}
                  max={6}
                  step={1}
                  value={selectedNode.config?.readReplicas ?? 0}
                  onChange={(val) => updateField({ config: { readReplicas: val } })}
                />
              </div>
            )}

            {selectedNode.type === 'api_gateway' && (
              <ScrubNumberInput
                label="Rate Limit Threshold"
                unit="RPS"
                min={100}
                max={50000}
                step={100}
                value={selectedNode.config?.rateLimitRps ?? 5000}
                onChange={(val) => updateField({ config: { rateLimitRps: val } })}
              />
            )}

            <ScrubNumberInput
              label="Base Latency"
              unit="ms"
              min={1}
              max={500}
              step={1}
              value={selectedNode.config?.baseLatencyMs ?? 12}
              onChange={(val) => updateField({ config: { baseLatencyMs: val } })}
            />

            {simMetric && (
              <div
                className="metric-value"
                style={{
                  padding: 10,
                  borderRadius: 7,
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: 11,
                  color: 'var(--text-secondary)',
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '6px 10px',
                }}
              >
                <div>Ingress: <span style={{ color: 'var(--text-primary)' }}>{Math.round(simMetric.incomingRps)}</span></div>
                <div>Cap: <span style={{ color: 'var(--text-primary)' }}>{simMetric.effectiveCapacity}</span></div>
                <div>P50: <span style={{ color: 'var(--text-primary)' }}>{simMetric.latencyP50Ms}ms</span></div>
                <div>P99: <span style={{ color: 'var(--text-primary)' }}>{simMetric.latencyP99Ms}ms</span></div>
                <div>CPU: <span style={{ color: 'var(--text-primary)' }}>{simMetric.cpuPercent}%</span></div>
                <div>Drop: <span style={{ color: simMetric.droppedRps > 0 ? '#fca5a5' : 'var(--text-primary)' }}>{Math.round(simMetric.droppedRps)}</span></div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 2 }}>
              <div style={{ fontSize: 10.5, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)' }}>
                1-Click Chaos Triggers
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  onClick={() => {
                    const next = chaosNodeId === selectedNode.id ? null : selectedNode.id;
                    useArchStore.getState().setChaosNodeId(next);
                    onRerunSimulationIfActive?.(next);
                  }}
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 5,
                    padding: '7px 8px',
                    borderRadius: 6,
                    border: '1px solid var(--border-subtle)',
                    background:
                      chaosNodeId === selectedNode.id
                        ? 'rgba(239, 68, 68, 0.18)'
                        : 'var(--bg-surface)',
                    color: chaosNodeId === selectedNode.id ? '#fca5a5' : 'var(--text-secondary)',
                    fontSize: 11,
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  <AlertTriangle size={12} />
                  <span>{chaosNodeId === selectedNode.id ? 'Recover Node' : 'Kill Node'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const current = Number(selectedNode.config?.injectedLatencyMs ?? 0);
                    updateField({ config: { injectedLatencyMs: current >= 300 ? 0 : 300 } });
                  }}
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 5,
                    padding: '7px 8px',
                    borderRadius: 6,
                    border: '1px solid var(--border-subtle)',
                    background:
                      Number(selectedNode.config?.injectedLatencyMs ?? 0) >= 300
                        ? 'rgba(234, 179, 8, 0.16)'
                        : 'var(--bg-surface)',
                    color:
                      Number(selectedNode.config?.injectedLatencyMs ?? 0) >= 300
                        ? '#fde047'
                        : 'var(--text-secondary)',
                    fontSize: 11,
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  <Clock size={12} />
                  <span>
                    {Number(selectedNode.config?.injectedLatencyMs ?? 0) >= 300
                      ? 'Clear +300ms'
                      : 'Inject +300ms'}
                  </span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => useArchStore.getState().deleteNode(selectedNode.id)}
                aria-label="Delete node"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  padding: '6px 10px',
                  borderRadius: 6,
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface)',
                  color: '#fca5a5',
                  fontSize: 11.5,
                  cursor: 'pointer',
                }}
              >
                <Trash2 size={12} />
                <span>Delete Component</span>
              </button>
            </div>
          </div>
        </motion.aside>
      )}

      {!selectedNode && selectedEdge && (
        <motion.aside
          key={selectedEdge.id}
          layoutId="inspector-panel"
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 20 }}
          style={drawerStyle}
        >
          <div style={drawerHeaderStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Link2 size={14} color="#a1a1aa" />
              <span style={{ fontSize: 13, fontWeight: 600 }}>Connection</span>
            </div>
            <button
              type="button"
              onClick={() => useArchStore.getState().setSelectedEdgeId(null)}
              className="studio-icon-btn"
            >
              <X size={14} />
            </button>
          </div>
          <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {nodes.find((n) => n.id === selectedEdge.source)?.label || selectedEdge.source} →{' '}
              {nodes.find((n) => n.id === selectedEdge.target)?.label || selectedEdge.target}
            </div>
            <button
              type="button"
              onClick={() => useArchStore.getState().deleteEdge(selectedEdge.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                padding: '7px 10px',
                borderRadius: 6,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface)',
                color: '#fca5a5',
                fontSize: 12,
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              <Trash2 size={13} />
              <span>Delete Connection</span>
            </button>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

const drawerStyle = {
  position: 'absolute',
  right: 14,
  top: 62,
  width: 276,
  maxHeight: 'calc(100% - 190px)',
  overflowY: 'auto',
  borderRadius: 9,
  background: 'var(--bg-panel)',
  backdropFilter: 'blur(12px)',
  border: '1px solid var(--border-subtle)',
  boxShadow: '0 14px 34px rgba(0, 0, 0, 0.5)',
  zIndex: 35,
};

const drawerHeaderStyle = {
  padding: '10px 12px',
  borderBottom: '1px solid var(--border-subtle)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
};

const fieldLabelStyle = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  fontSize: 11.5,
  color: 'var(--text-secondary)',
};

const sliderLabelRow = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
};

const inputStyle = {
  padding: '6px 9px',
  borderRadius: 6,
  border: '1px solid var(--border-subtle)',
  background: 'var(--bg-surface)',
  color: 'var(--text-primary)',
  fontSize: 12.5,
  outline: 'none',
};
