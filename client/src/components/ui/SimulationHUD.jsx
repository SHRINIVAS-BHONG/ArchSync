import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Activity, AlertOctagon, ChevronDown, Cpu, Sparkles } from 'lucide-react';
import { useArchStore } from '../../store/useArchStore.js';

export function SimulationHUD({ apiFetch, onFocusNode, onRunSimulation }) {
  const simulating = useArchStore((s) => s.simulating);
  const result = useArchStore((s) => s.simulationResult);
  const ghostDiffPlan = useArchStore((s) => s.ghostDiffPlan);
  const ghostPreviewActive = useArchStore((s) => s.ghostPreviewActive);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [fixing, setFixing] = useState(false);
  const fetchedForSigRef = useRef('');

  const ensureRemediationPlan = async () => {
    const state = useArchStore.getState();
    const sig = `${state.graph.nodes.length}-${state.graph.edges.length}-${state.trafficMultiplier}-${state.chaosNodeId}`;
    if (state.ghostDiffPlan && fetchedForSigRef.current === sig) {
      return state.ghostDiffPlan;
    }
    if (!apiFetch) return null;
    try {
      const res = await apiFetch('/api/ai/remediate', {
        method: 'POST',
        body: JSON.stringify({
          graph: state.graph,
          options: {
            trafficMultiplier: state.trafficMultiplier,
            chaosNodeId: state.chaosNodeId,
          },
        }),
      });
      if (!res.ok) return null;
      const plan = await res.json();
      fetchedForSigRef.current = sig;
      useArchStore.getState().setGhostDiffPlan(plan);
      return plan;
    } catch {
      return null;
    }
  };

  const handleHoverAutoFix = async () => {
    const plan = await ensureRemediationPlan();
    if (plan?.hasChanges) {
      useArchStore.getState().setGhostPreviewActive(true);
    }
  };

  const handleLeaveAutoFix = () => {
    useArchStore.getState().setGhostPreviewActive(false);
  };

  const handleApplyAutoFix = async () => {
    setFixing(true);
    try {
      const plan = await ensureRemediationPlan();
      if (plan?.hasChanges && plan.remediatedGraph) {
        useArchStore.getState().setGhostPreviewActive(false);
        useArchStore.getState().setGhostDiffPlan(null);
        useArchStore.getState().setChaosNodeId(null);
        useArchStore.getState().replaceGraph(plan.remediatedGraph, 'AI Auto-Fix Bottlenecks');
        setTimeout(() => onRunSimulation?.({ chaosNodeId: null }), 60);
      }
    } finally {
      setFixing(false);
    }
  };

  const bottlenecks = result?.bottlenecks || [];

  return (
    <AnimatePresence>
      {simulating && result && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ type: 'spring', stiffness: 380, damping: 30 }}
          aria-live="polite"
          className="telemetry-dock"
          style={{ maxWidth: 'calc(100vw - 380px)' }}
        >
          {/* Hover Preview Tooltip showing projected P99 delta */}
          {ghostPreviewActive && ghostDiffPlan?.hasChanges && (
            <div
              style={{
                position: 'fixed',
                bottom: 54,
                left: '50%',
                transform: 'translateX(-50%)',
                padding: '7px 12px',
                borderRadius: 8,
                background: 'rgba(18, 18, 22, 0.96)',
                border: '1px solid rgba(129, 140, 248, 0.45)',
                boxShadow: '0 12px 32px rgba(0, 0, 0, 0.65)',
                fontSize: 11.5,
                color: '#e4e4e7',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                zIndex: 50,
                whiteSpace: 'nowrap',
              }}
            >
              <Sparkles size={13} color="#818cf8" />
              <span>{ghostDiffPlan.summary}</span>
              <span className="metric-value" style={{ color: '#34d399', fontWeight: 600 }}>
                P99 {Math.round(ghostDiffPlan.currentSummary.systemP99Ms)}ms →{' '}
                {Math.round(ghostDiffPlan.projectedSummary.systemP99Ms)}ms
              </span>
            </div>
          )}

          {/* Bottlenecks Popover Drawer */}
          {popoverOpen && bottlenecks.length > 0 && (
            <div
              style={{
                position: 'fixed',
                bottom: 54,
                left: '50%',
                transform: 'translateX(-50%)',
                padding: 8,
                borderRadius: 9,
                background: '#111113',
                border: '1px solid var(--border-strong)',
                boxShadow: '0 16px 40px rgba(0,0,0,0.72)',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                minWidth: 260,
                zIndex: 50,
              }}
            >
              {bottlenecks.map((b) => (
                <button
                  key={b.nodeId}
                  type="button"
                  onClick={() => {
                    onFocusNode?.(b.nodeId);
                    setPopoverOpen(false);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '6px 8px',
                    borderRadius: 6,
                    border: 'none',
                    background: 'transparent',
                    color: '#fafafa',
                    fontSize: 11.5,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <AlertOctagon size={12} color="#ef4444" />
                    <span>{b.label}</span>
                  </span>
                  <span className="metric-value" style={{ color: '#fca5a5' }}>
                    {Math.round(b.utilization * 100)}% · {Math.round(b.p99Ms)}ms
                  </span>
                </button>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <Activity size={13} color="#22c55e" />
            <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-primary)' }}>
              Live
            </span>
          </div>

          <span className="latency-pill-subtle">
            {Math.round(result.summary.totalThroughputRps)} RPS
          </span>
          <span
            className={
              result.summary.errorRatePercent > 1 ? 'latency-pill-warning' : 'latency-pill-subtle'
            }
          >
            Err {result.summary.errorRatePercent}%
          </span>
          <span className="latency-pill-subtle">P50 {result.summary.systemP50Ms}ms</span>
          <span
            className={
              result.summary.systemP99Ms > 180 ? 'latency-pill-warning' : 'latency-pill-subtle'
            }
          >
            P99 {result.summary.systemP99Ms}ms
          </span>

          {bottlenecks.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setPopoverOpen((o) => !o)}
                className="latency-pill-warning"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  cursor: 'pointer',
                }}
              >
                <AlertOctagon size={11} />
                <span>
                  {bottlenecks.length} Bottleneck{bottlenecks.length > 1 ? 's' : ''}
                </span>
                <ChevronDown size={11} />
              </button>

              <button
                type="button"
                disabled={fixing}
                onMouseEnter={handleHoverAutoFix}
                onMouseLeave={handleLeaveAutoFix}
                onFocus={handleHoverAutoFix}
                onBlur={handleLeaveAutoFix}
                onClick={handleApplyAutoFix}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '3px 9px',
                  borderRadius: 6,
                  border: '1px solid rgba(129, 140, 248, 0.45)',
                  background: 'rgba(129, 140, 248, 0.16)',
                  color: '#c7d2fe',
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Sparkles size={11} />
                <span>{fixing ? 'Applying...' : 'Auto-Fix'}</span>
              </button>
            </>
          )}

          <div
            className="metric-value"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 10.5,
              color: 'var(--text-muted)',
              flexShrink: 0,
            }}
          >
            <Cpu size={11} />
            <span>worker #{result.workerThreadId}</span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
