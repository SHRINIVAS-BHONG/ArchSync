import React, { useEffect, useState } from 'react';
import { X, History, RotateCcw, Save } from 'lucide-react';
import { useArchStore } from '../../store/useArchStore.js';
import { spatialStore } from '../../engine/spatialStore.js';

export function SnapshotModal({ apiFetch }) {
  const open = useArchStore((s) => s.snapshotModalOpen);
  const workspaceId = useArchStore((s) => s.activeWorkspace?.id);
  const [snapshots, setSnapshots] = useState([]);
  const [label, setLabel] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !workspaceId) return;
    setLoading(true);
    apiFetch(`/api/workspaces/${workspaceId}/snapshots`)
      .then((r) => (r.ok ? r.json() : { snapshots: [] }))
      .then((data) => setSnapshots(data.snapshots || []))
      .finally(() => setLoading(false));
  }, [open, workspaceId, apiFetch]);

  if (!open) return null;

  const close = () => useArchStore.getState().setSnapshotModalOpen(false);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!label.trim() || !workspaceId) return;
    const res = await apiFetch(`/api/workspaces/${workspaceId}/snapshots`, {
      method: 'POST',
      body: JSON.stringify({ label: label.trim() }),
    });
    if (res.ok) {
      const { snapshot } = await res.json();
      setSnapshots((prev) => [snapshot, ...prev]);
      setLabel('');
    }
  };

  const handleRestore = async (snapId) => {
    const res = await apiFetch(`/api/workspaces/${workspaceId}/snapshots/${snapId}/restore`, {
      method: 'POST',
    });
    if (res.ok) {
      const { workspace } = await res.json();
      spatialStore.syncGraphTopology(workspace.graphJson.nodes, workspace.graphJson.edges);
      useArchStore.getState().replaceGraph(workspace.graphJson, 'Restore snapshot');
      close();
    }
  };

  return (
    <div onClick={close} style={backdropStyle}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Versioned Architecture Snapshots"
        onClick={(e) => e.stopPropagation()}
        style={modalStyle}
      >
        <div style={headerStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <History size={16} color="#38bdf8" />
            <span style={{ fontWeight: 700, fontSize: 14 }}>PostgreSQL Version Snapshots</span>
          </div>
          <button type="button" onClick={close} style={closeBtnStyle}>
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSave} style={{ padding: 14, display: 'flex', gap: 8, borderBottom: '1px solid var(--border-subtle)' }}>
          <input
            type="text"
            placeholder="Snapshot label (e.g. Pre-Redis Cache Baseline)"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            style={inputStyle}
          />
          <button type="submit" style={primaryBtnStyle}>
            <Save size={14} />
            <span>Save</span>
          </button>
        </form>

        <div style={{ padding: 14, maxHeight: 300, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {loading ? (
            <div style={{ fontSize: 12.5, color: '#94a3b8' }}>Loading snapshots...</div>
          ) : snapshots.length === 0 ? (
            <div style={{ fontSize: 12.5, color: '#64748b' }}>
              No saved snapshots yet. Save your current architecture above.
            </div>
          ) : (
            snapshots.map((s) => (
              <div
                key={s.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '9px 11px',
                  borderRadius: 8,
                  background: 'rgba(30, 41, 59, 0.5)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{s.label}</div>
                  <div style={{ fontSize: 11, color: '#64748b', fontFamily: 'var(--font-mono)' }}>
                    v{s.version} · {new Date(s.createdAt).toLocaleString()}
                  </div>
                </div>
                <button type="button" onClick={() => handleRestore(s.id)} style={restoreBtnStyle}>
                  <RotateCcw size={13} />
                  <span>Restore</span>
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

const backdropStyle = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(2, 6, 23, 0.72)',
  backdropFilter: 'blur(4px)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 100,
};

const modalStyle = {
  width: 460,
  maxWidth: '92vw',
  borderRadius: 10,
  background: '#111113',
  border: '1px solid var(--border-strong)',
  boxShadow: '0 24px 60px rgba(0,0,0,0.72)',
  overflow: 'hidden',
};

const headerStyle = {
  padding: '12px 14px',
  borderBottom: '1px solid var(--border-subtle)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
};

const closeBtnStyle = {
  background: 'none',
  border: 'none',
  color: '#a1a1aa',
  cursor: 'pointer',
};

const inputStyle = {
  flex: 1,
  padding: '7px 10px',
  borderRadius: 6,
  border: '1px solid var(--border-subtle)',
  background: '#18181b',
  color: '#fafafa',
  fontSize: 12.5,
  outline: 'none',
};

const primaryBtnStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 5,
  padding: '7px 12px',
  borderRadius: 6,
  border: 'none',
  background: '#fafafa',
  color: '#09090b',
  fontWeight: 600,
  fontSize: 12.5,
  cursor: 'pointer',
};

const restoreBtnStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 5,
  padding: '5px 9px',
  borderRadius: 6,
  border: '1px solid var(--border-subtle)',
  background: '#18181b',
  color: '#fafafa',
  fontSize: 11.5,
  fontWeight: 500,
  cursor: 'pointer',
};
