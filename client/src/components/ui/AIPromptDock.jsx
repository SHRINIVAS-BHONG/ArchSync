import React, { useState, useRef, useEffect } from 'react';
import { Sparkles, ArrowUp, X, Zap } from 'lucide-react';
import { useArchStore } from '../../store/useArchStore.js';
import { spatialStore } from '../../engine/spatialStore.js';

const AI_PRESETS = [
  'Build multi-region ticket booking for 50k RPS',
  'Simulate AWS us-east-1 AZ outage',
  'Inject 3x Black Friday flash spike',
];

export function AIPromptDock({ apiFetch, onFitView, onRunSimulation }) {
  const open = useArchStore((s) => s.aiPromptOpen);
  const simulating = useArchStore((s) => s.simulating);
  const streaming = useArchStore((s) => s.aiStreaming);

  const [prompt, setPrompt] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [focused, setFocused] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      // Allow immediate typing when summoned via Ctrl+I / Cmd+I
      const el = inputRef.current;
      if (el && document.activeElement === document.body) {
        // don't steal focus on initial mount unless toggled
      }
    }
  }, [open]);

  if (!open) return null;

  const runPrompt = async (textToRun) => {
    const clean = (textToRun ?? prompt).trim();
    if (!clean || streaming) return;

    const store = useArchStore.getState();
    store.setAiStreaming(true);
    setStatusMsg('Synthesizing...');

    try {
      const doFetch = apiFetch
        ? () => apiFetch('/api/ai/architect', { method: 'POST', body: JSON.stringify({ prompt: clean }) })
        : () => {
            const token = store.accessToken;
            return fetch('/api/ai/architect', {
              method: 'POST',
              credentials: 'include',
              headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
              },
              body: JSON.stringify({ prompt: clean }),
            });
          };

      const res = await doFetch();

      if (!res.ok || !res.body) {
        const errBody = await res.json().catch(() => null);
        throw new Error(errBody?.error?.message || `AI stream error (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let prevGraphSnapshot = null;
      let clearedForStream = false;

      const handleEvent = (eventType, payload) => {
        if (eventType === 'chaos') {
          const curNodes = useArchStore.getState().graph.nodes;
          let chaosId = null;
          if (payload.targetPattern) {
            const match = curNodes.find((n) => n.type === payload.targetPattern);
            if (match) chaosId = match.id;
          }
          useArchStore.getState().setTrafficMultiplier(payload.trafficMultiplier || 1.0);
          useArchStore.getState().setChaosNodeId(chaosId);
          setStatusMsg(
            chaosId
              ? `Chaos active: fault injected (${payload.trafficMultiplier}x load)`
              : `Traffic surge active: ${payload.trafficMultiplier}x load`
          );
          onRunSimulation?.({
            trafficMultiplier: payload.trafficMultiplier || 1.0,
            chaosNodeId: chaosId,
          });
          return;
        }

        if (eventType === 'meta') {
          prevGraphSnapshot = useArchStore.getState().graph;
          spatialStore.syncGraphTopology([], []);
          useArchStore.setState({ graph: { nodes: [], edges: [] }, simulating: false, simulationResult: null });
          clearedForStream = true;
          setStatusMsg(`Streaming ${payload.totalNodes} components...`);
          return;
        }

        if (eventType === 'node' && payload.node) {
          useArchStore.getState().streamAppendNode(payload.node);
          return;
        }

        if (eventType === 'edge' && payload.edge) {
          useArchStore.getState().streamAppendEdge(payload.edge);
          return;
        }

        if (eventType === 'done' && payload.mode === 'architecture' && payload.graph && clearedForStream) {
          // Commit final streamed graph into undoable Command History cleanly
          useArchStore.setState({ graph: prevGraphSnapshot });
          useArchStore.getState().replaceGraph(payload.graph, `AI: ${clean.slice(0, 32)}`);
          setStatusMsg('');
          setTimeout(() => {
            onFitView?.();
            onRunSimulation?.();
          }, 80);
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() || '';

        for (const block of blocks) {
          const lines = block.split('\n');
          let evt = 'message';
          let dataStr = '';
          for (const line of lines) {
            if (line.startsWith('event:')) evt = line.slice(6).trim();
            else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
          }
          if (dataStr) {
            handleEvent(evt, JSON.parse(dataStr));
          }
        }
      }
      setPrompt('');
    } catch (err) {
      setStatusMsg(err.message || 'AI request failed');
    } finally {
      useArchStore.getState().setAiStreaming(false);
    }
  };

  return (
    <div
      className="ai-prompt-dock"
      style={{
        bottom: simulating ? 64 : 16,
        transition: 'bottom 180ms ease',
      }}
    >
      <div className="ai-prompt-inner">
        {focused && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
            {AI_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setPrompt(preset);
                  runPrompt(preset);
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '3px 7px',
                  borderRadius: 5,
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface)',
                  color: 'var(--text-secondary)',
                  fontSize: 10.5,
                  cursor: 'pointer',
                }}
              >
                <Zap size={10} color="#38bdf8" />
                <span>{preset}</span>
              </button>
            ))}
          </div>
        )}

        {statusMsg && (
          <div className="metric-value" style={{ fontSize: 10.5, color: '#a5b4fc' }}>
            {statusMsg}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runPrompt();
          }}
          style={{ display: 'flex', alignItems: 'center', gap: 8 }}
        >
          <Sparkles size={14} color="#818cf8" style={{ flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            aria-label="AI prompt to architecture or chaos scenario"
            placeholder="Describe an architecture or chaos test..."
            value={prompt}
            onFocus={() => setFocused(true)}
            onBlur={() => setTimeout(() => setFocused(false), 150)}
            onChange={(e) => setPrompt(e.target.value)}
            style={{
              flex: 1,
              minWidth: 0,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: 'var(--text-primary)',
              fontSize: 12.5,
            }}
          />
          <kbd
            className="metric-value"
            style={{
              fontSize: 10,
              padding: '2px 5px',
              borderRadius: 4,
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            ⌘I
          </kbd>
          <button
            type="submit"
            disabled={streaming || !prompt.trim()}
            aria-label="Generate architecture"
            style={{
              width: 24,
              height: 24,
              borderRadius: 6,
              border: 'none',
              background: prompt.trim() ? '#fafafa' : 'var(--bg-surface)',
              color: prompt.trim() ? '#09090b' : 'var(--text-muted)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: prompt.trim() ? 'pointer' : 'default',
            }}
          >
            <ArrowUp size={13} />
          </button>
          <button
            type="button"
            aria-label="Collapse AI bar"
            onClick={() => useArchStore.getState().setAiPromptOpen(false)}
            className="studio-icon-btn"
            style={{ width: 22, height: 22 }}
          >
            <X size={12} />
          </button>
        </form>
      </div>
    </div>
  );
}
