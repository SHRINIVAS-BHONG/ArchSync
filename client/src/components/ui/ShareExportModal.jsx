import React, { useMemo, useState } from 'react';
import { X, Share2, Copy, Check, Download, FileCode2, GitFork } from 'lucide-react';
import { useArchStore } from '../../store/useArchStore.js';
import { generateDockerComposeYaml, generateMermaidDiagram } from '../../store/exporters.js';

export function ShareExportModal() {
  const open = useArchStore((s) => s.shareModalOpen);
  const activeWorkspace = useArchStore((s) => s.activeWorkspace);
  const graph = useArchStore((s) => s.graph);
  const simulationResult = useArchStore((s) => (s.simulating ? s.simulationResult : null));

  const [activeTab, setActiveTab] = useState('share');
  const [exportFormat, setExportFormat] = useState('compose');
  const [copiedKey, setCopiedKey] = useState('');

  const shareUrl = activeWorkspace
    ? `${window.location.origin}/?workspace=${activeWorkspace.id}`
    : window.location.href;

  const composeText = useMemo(() => generateDockerComposeYaml(graph), [graph]);
  const mermaidText = useMemo(
    () => generateMermaidDiagram(graph, simulationResult),
    [graph, simulationResult]
  );

  if (!open) return null;
  const close = () => useArchStore.getState().setShareModalOpen(false);

  const handleCopy = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownload = (content, filename, mime = 'text/plain') => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const currentExportContent = exportFormat === 'compose' ? composeText : mermaidText;
  const currentFilename =
    exportFormat === 'compose'
      ? 'docker-compose.yml'
      : `${(activeWorkspace?.name || 'archsync').toLowerCase().replace(/\s+/g, '-')}.mmd`;

  return (
    <div onClick={close} style={backdropStyle}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Share and Export Architecture"
        onClick={(e) => e.stopPropagation()}
        style={modalStyle}
      >
        <div style={headerStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Share2 size={15} color="#a1a1aa" />
            <span style={{ fontWeight: 600, fontSize: 13.5 }}>Share & Export</span>
          </div>
          <button type="button" onClick={close} className="studio-icon-btn" aria-label="Close modal">
            <X size={14} />
          </button>
        </div>

        {/* Main Modal Tabs */}
        <div style={{ display: 'flex', gap: 6, padding: '10px 14px 0', borderBottom: '1px solid var(--border-subtle)' }}>
          <button
            type="button"
            onClick={() => setActiveTab('share')}
            style={tabBtnStyle(activeTab === 'share')}
          >
            Share Link
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('export')}
            style={tabBtnStyle(activeTab === 'export')}
          >
            Export Code
          </button>
        </div>

        {activeTab === 'share' ? (
          <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Collaborate live in this workspace with real-time LERP cursors and per-property LWW state sync:
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                readOnly
                value={shareUrl}
                className="metric-value"
                style={{
                  flex: 1,
                  padding: '7px 10px',
                  borderRadius: 6,
                  border: '1px solid var(--border-subtle)',
                  background: '#18181b',
                  color: '#fafafa',
                  fontSize: 11.5,
                }}
              />
              <button
                type="button"
                onClick={() => handleCopy(shareUrl, 'link')}
                style={primaryBtnStyle}
              >
                {copiedKey === 'link' ? <Check size={13} /> : <Copy size={13} />}
                <span>{copiedKey === 'link' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  onClick={() => setExportFormat('compose')}
                  style={subPillStyle(exportFormat === 'compose')}
                >
                  <FileCode2 size={12} />
                  <span>docker-compose.yml</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExportFormat('mermaid')}
                  style={subPillStyle(exportFormat === 'mermaid')}
                >
                  <GitFork size={12} />
                  <span>Mermaid.js</span>
                </button>
              </div>

              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  onClick={() => handleCopy(currentExportContent, exportFormat)}
                  style={secondaryBtnStyle}
                >
                  {copiedKey === exportFormat ? <Check size={12} color="#22c55e" /> : <Copy size={12} />}
                  <span>{copiedKey === exportFormat ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload(currentExportContent, currentFilename)}
                  style={primaryBtnStyle}
                >
                  <Download size={12} />
                  <span>Download</span>
                </button>
              </div>
            </div>

            <pre
              className="metric-value"
              style={{
                margin: 0,
                padding: 12,
                borderRadius: 8,
                background: '#09090b',
                border: '1px solid var(--border-subtle)',
                color: '#d4d4d8',
                fontSize: 11,
                lineHeight: 1.5,
                maxHeight: 320,
                overflow: 'auto',
                whiteSpace: 'pre',
              }}
            >
              {currentExportContent}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}

const backdropStyle = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(0, 0, 0, 0.72)',
  backdropFilter: 'blur(4px)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 100,
};

const modalStyle = {
  width: 580,
  maxWidth: '94vw',
  borderRadius: 10,
  background: '#111113',
  border: '1px solid var(--border-strong)',
  boxShadow: '0 24px 60px rgba(0,0,0,0.75)',
  overflow: 'hidden',
};

const headerStyle = {
  padding: '12px 14px',
  borderBottom: '1px solid var(--border-subtle)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
};

const tabBtnStyle = (active) => ({
  padding: '7px 12px',
  border: 'none',
  borderBottom: active ? '2px solid #fafafa' : '2px solid transparent',
  background: 'transparent',
  color: active ? '#fafafa' : '#71717a',
  fontSize: 12.5,
  fontWeight: 600,
  cursor: 'pointer',
});

const subPillStyle = (active) => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 5,
  padding: '5px 9px',
  borderRadius: 6,
  border: '1px solid var(--border-subtle)',
  background: active ? '#27272a' : 'transparent',
  color: active ? '#fafafa' : '#a1a1aa',
  fontSize: 11.5,
  fontWeight: 500,
  cursor: 'pointer',
});

const primaryBtnStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 5,
  padding: '6px 11px',
  borderRadius: 6,
  border: 'none',
  background: '#fafafa',
  color: '#09090b',
  fontWeight: 600,
  fontSize: 12,
  cursor: 'pointer',
};

const secondaryBtnStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 5,
  padding: '6px 10px',
  borderRadius: 6,
  border: '1px solid var(--border-subtle)',
  background: '#18181b',
  color: '#fafafa',
  fontWeight: 500,
  fontSize: 12,
  cursor: 'pointer',
};
