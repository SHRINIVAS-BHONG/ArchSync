import React, { useState, useRef, useEffect } from 'react';
import {
  Play,
  Square,
  Command,
  History,
  Share2,
  Plus,
  User,
  ChevronDown,
  Sparkles,
  Link,
  FileCode2,
  GitFork,
  Check,
  ExternalLink,
} from 'lucide-react';
import { useArchStore } from '../../store/useArchStore.js';
import { generateDockerComposeYaml, generateMermaidDiagram } from '../../store/exporters.js';
import { StudioSlider } from './StudioControls.jsx';

export function TopToolbar({
  onRunSimulation,
  onStopSimulation,
  onCreateWorkspace,
  onSelectWorkspace,
  onTrafficMultiplierChange,
}) {
  const activeWorkspace = useArchStore((s) => s.activeWorkspace);
  const workspaces = useArchStore((s) => s.workspaces);
  const user = useArchStore((s) => s.user);
  const collaborators = useArchStore((s) => s.collaborators);
  const cacheStats = useArchStore((s) => s.cacheStats);
  const simulating = useArchStore((s) => s.simulating);
  const simulationLoading = useArchStore((s) => s.simulationLoading);
  const trafficMultiplier = useArchStore((s) => s.trafficMultiplier);

  const [shareOpen, setShareOpen] = useState(false);
  const [copiedAction, setCopiedAction] = useState('');
  const shareMenuRef = useRef(null);

  useEffect(() => {
    if (!shareOpen) return;
    const onDocDown = (e) => {
      if (shareMenuRef.current && !shareMenuRef.current.contains(e.target)) {
        setShareOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDocDown);
    return () => document.removeEventListener('pointerdown', onDocDown);
  }, [shareOpen]);

  const copyQuick = async (text, actionKey) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAction(actionKey);
      setTimeout(() => {
        setCopiedAction('');
        setShareOpen(false);
      }, 900);
    } catch {
      // fallback: open full modal
      setShareOpen(false);
      useArchStore.getState().setShareModalOpen(true);
    }
  };

  return (
    <div
      style={{
        position: 'absolute',
        top: 14,
        left: 14,
        right: 14,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        pointerEvents: 'none',
        zIndex: 40,
      }}
    >
      {/* Top-Left Floating Pill: Custom Metallic Sheen Monogram + Workspace Selector */}
      <div style={{ ...pillStyle, pointerEvents: 'auto', padding: '5px 8px 5px 10px', gap: 8 }}>
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0 }}>
          <defs>
            <linearGradient id="as-sheen" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="48%" stopColor="#d4d4d8" />
              <stop offset="100%" stopColor="#71717a" />
            </linearGradient>
          </defs>
          <rect x="0.5" y="0.5" width="23" height="23" rx="6" fill="url(#as-sheen)" stroke="rgba(255,255,255,0.28)" />
          <text
            x="12"
            y="15.5"
            textAnchor="middle"
            fill="#09090b"
            fontSize="10.5"
            fontWeight="800"
            fontFamily="var(--font-sans)"
            letterSpacing="-0.04em"
          >
            AS
          </text>
        </svg>

        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <select
            aria-label="Active workspace"
            value={activeWorkspace?.id || ''}
            onChange={(e) => onSelectWorkspace?.(e.target.value)}
            style={{
              appearance: 'none',
              background: 'transparent',
              color: 'var(--text-primary)',
              border: 'none',
              padding: '3px 20px 3px 2px',
              fontSize: 12.5,
              fontWeight: 600,
              maxWidth: 190,
              cursor: 'pointer',
              outline: 'none',
            }}
          >
            {workspaces.map((ws) => (
              <option key={ws.id} value={ws.id} style={{ background: '#111113', color: '#fafafa' }}>
                {ws.name}
              </option>
            ))}
          </select>
          <ChevronDown
            size={13}
            style={{ position: 'absolute', right: 2, pointerEvents: 'none', color: 'var(--text-muted)' }}
          />
        </div>

        <button
          type="button"
          title="Create new workspace"
          aria-label="Create new workspace"
          onClick={onCreateWorkspace}
          className="studio-icon-btn"
        >
          <Plus size={14} />
        </button>
      </div>

      {/* Top-Center Floating Dock: Strictly Primary Simulate/Stop + Load Multiplier */}
      <div style={{ ...pillStyle, pointerEvents: 'auto', padding: '5px 8px', gap: 10 }}>
        <button
          type="button"
          data-testid="simulate-btn"
          disabled={simulationLoading}
          onClick={simulating ? onStopSimulation : onRunSimulation}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '5px 12px',
            borderRadius: 6,
            border: simulating ? '1px solid rgba(239, 68, 68, 0.35)' : 'none',
            fontWeight: 600,
            fontSize: 12,
            cursor: 'pointer',
            background: simulating ? 'rgba(239, 68, 68, 0.16)' : '#fafafa',
            color: simulating ? '#fca5a5' : '#09090b',
            transition: 'opacity 120ms ease',
          }}
        >
          {simulating ? (
            <Square size={11} fill="#fca5a5" />
          ) : (
            <Play size={11} fill="#09090b" />
          )}
          <span>{simulating ? 'Stop' : 'Simulate'}</span>
        </button>

        <div style={{ width: 1, height: 18, background: 'var(--border-subtle)' }} />

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingRight: 4 }}>
          <span className="metric-value" style={{ fontSize: 11.5, color: 'var(--text-secondary)', minWidth: 58 }}>
            Load {trafficMultiplier.toFixed(1)}x
          </span>
          <div style={{ width: 88 }}>
            <StudioSlider
              ariaLabel="Traffic multiplier"
              min={0.2}
              max={4.0}
              step={0.1}
              value={trafficMultiplier}
              onChange={onTrafficMultiplierChange}
            />
          </div>
        </div>
      </div>

      {/* Top-Right Floating Pill: Collaborators + AI/Command + Version History + Share/Export Dropdown + Account */}
      <div style={{ ...pillStyle, pointerEvents: 'auto', padding: '5px 8px', gap: 5 }}>
        {collaborators.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', paddingRight: 4 }}>
            {collaborators.slice(0, 4).map((c, idx) => (
              <div
                key={c.socketId || `${c.userId}-${idx}`}
                title={`${c.name} (online)`}
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: '50%',
                  background: c.avatarColor || '#e4e4e7',
                  color: '#09090b',
                  fontWeight: 700,
                  fontSize: 10,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  border: '2px solid #111113',
                  marginLeft: idx > 0 ? -6 : 0,
                }}
              >
                {(c.name || 'A')[0].toUpperCase()}
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={() =>
            useArchStore.getState().setAiPromptOpen(!useArchStore.getState().aiPromptOpen)
          }
          title="Toggle AI Architect Bar (Ctrl+I)"
          aria-label="Toggle AI Architect Bar"
          className="studio-icon-btn"
          style={{ width: 'auto', padding: '0 7px', gap: 4, fontSize: 11.5, color: '#c7d2fe' }}
        >
          <Sparkles size={12} color="#818cf8" />
          <span className="metric-value">⌘I</span>
        </button>

        <button
          type="button"
          onClick={() => useArchStore.getState().setCommandPaletteOpen(true)}
          title="Open Command Palette (Ctrl+K)"
          aria-label="Open Command Palette"
          className="studio-icon-btn"
          style={{ width: 'auto', padding: '0 7px', gap: 4, fontSize: 11.5 }}
        >
          <Command size={12} />
          <span className="metric-value">⌘K</span>
        </button>

        <button
          type="button"
          onClick={() => useArchStore.getState().setSnapshotModalOpen(true)}
          title={
            cacheStats.redisWrites > 0
              ? `Version History & Snapshots (DB Writes -${cacheStats.writeReductionPercent}%)`
              : 'Version History & Snapshots'
          }
          aria-label="Version History & Snapshots"
          className="studio-icon-btn"
        >
          <History size={14} />
        </button>

        {/* Combined Share & Export Dropdown */}
        <div ref={shareMenuRef} style={{ position: 'relative' }}>
          <button
            type="button"
            onClick={() => setShareOpen((o) => !o)}
            aria-expanded={shareOpen}
            aria-haspopup="menu"
            title="Share workspace or export docker-compose.yml / Mermaid.js"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: '4px 9px',
              borderRadius: 6,
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: 11.5,
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            <Share2 size={12} />
            <span>Share</span>
            <ChevronDown size={11} color="#71717a" />
          </button>

          {shareOpen && (
            <div
              role="menu"
              aria-label="Share and export options"
              style={{
                position: 'absolute',
                top: 'calc(100% + 6px)',
                right: 0,
                width: 224,
                padding: 5,
                borderRadius: 8,
                background: '#111113',
                border: '1px solid var(--border-strong)',
                boxShadow: '0 16px 40px rgba(0,0,0,0.72)',
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
                zIndex: 60,
              }}
            >
              <button
                type="button"
                role="menuitem"
                className="palette-item"
                style={{ cursor: 'pointer', fontSize: 12 }}
                onClick={() =>
                  copyQuick(
                    activeWorkspace
                      ? `${window.location.origin}/?workspace=${activeWorkspace.id}`
                      : window.location.href,
                    'link'
                  )
                }
              >
                {copiedAction === 'link' ? <Check size={13} color="#22c55e" /> : <Link size={13} />}
                <span>{copiedAction === 'link' ? 'Link Copied' : 'Copy Share Link'}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                className="palette-item"
                style={{ cursor: 'pointer', fontSize: 12 }}
                onClick={() =>
                  copyQuick(generateDockerComposeYaml(useArchStore.getState().graph), 'compose')
                }
              >
                {copiedAction === 'compose' ? (
                  <Check size={13} color="#22c55e" />
                ) : (
                  <FileCode2 size={13} />
                )}
                <span>
                  {copiedAction === 'compose' ? 'Copied YAML' : 'Export docker-compose.yml'}
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                className="palette-item"
                style={{ cursor: 'pointer', fontSize: 12 }}
                onClick={() => {
                  const s = useArchStore.getState();
                  copyQuick(
                    generateMermaidDiagram(s.graph, s.simulating ? s.simulationResult : null),
                    'mermaid'
                  );
                }}
              >
                {copiedAction === 'mermaid' ? (
                  <Check size={13} color="#22c55e" />
                ) : (
                  <GitFork size={13} />
                )}
                <span>{copiedAction === 'mermaid' ? 'Copied Mermaid' : 'Export Mermaid.js'}</span>
              </button>

              <div style={{ height: 1, background: 'var(--border-subtle)', margin: '3px 4px' }} />

              <button
                type="button"
                role="menuitem"
                className="palette-item"
                style={{ cursor: 'pointer', fontSize: 12 }}
                onClick={() => {
                  setShareOpen(false);
                  useArchStore.getState().setShareModalOpen(true);
                }}
              >
                <ExternalLink size={13} />
                <span>Preview & Download Code...</span>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => useArchStore.getState().setAuthModalOpen(true)}
          title={user?.name ? `Account: ${user.name}` : 'Account & Sign In'}
          aria-label="Account & Sign In"
          className="studio-icon-btn"
        >
          <User size={14} />
        </button>
      </div>
    </div>
  );
}

const pillStyle = {
  display: 'flex',
  alignItems: 'center',
  borderRadius: 9,
  background: 'var(--bg-panel)',
  backdropFilter: 'blur(12px)',
  border: '1px solid var(--border-subtle)',
  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
};
