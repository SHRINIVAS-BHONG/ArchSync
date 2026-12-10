import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Play, Download, Layers, PlusCircle, RotateCcw, RotateCw, Maximize2, Sparkles, AlertTriangle } from 'lucide-react';
import { useArchStore } from '../../store/useArchStore.js';
import {
  COMPONENT_CATALOG,
  ARCHITECTURE_TEMPLATES,
  createNodeFromType,
} from '../../store/templates.js';
import { spatialStore } from '../../engine/spatialStore.js';
import { screenToWorld } from '../../engine/camera.js';

export function fuzzyScore(query, text) {
  if (!query) return 1;
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (t.includes(q)) return 100 - t.indexOf(q);

  let qi = 0;
  let score = 0;
  let consecutive = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      qi++;
      consecutive++;
      score += 5 + consecutive * 3;
    } else {
      consecutive = 0;
    }
  }
  return qi === q.length ? score : -1;
}

export function CommandPalette({ onRunSimulation, onFitView }) {
  const open = useArchStore((s) => s.commandPaletteOpen);
  const simulating = useArchStore((s) => s.simulating);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const modalRef = useRef(null);
  const inputRef = useRef(null);
  const previousFocusRef = useRef(null);

  useEffect(() => {
    if (open) {
      previousFocusRef.current = document.activeElement;
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    } else if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [open]);

  const actions = useMemo(() => {
    const list = [
      {
        id: 'sim-toggle',
        category: 'Simulation',
        title: simulating ? 'Stop Traffic Simulation' : 'Simulate Traffic',
        keywords: 'run start stop simulate traffic rps',
        icon: Play,
        run: () => onRunSimulation?.(),
      },
      {
        id: 'ai-bar',
        category: 'AI',
        title: 'Toggle AI Architect Prompt Bar (Ctrl+I)',
        keywords: 'ai prompt generate architect stream',
        icon: Sparkles,
        run: () => useArchStore.getState().setAiPromptOpen(true),
      },
      {
        id: 'chaos-az',
        category: 'AI Chaos',
        title: 'Simulate AWS us-east-1 AZ outage',
        keywords: 'chaos fault outage kill node az region',
        icon: AlertTriangle,
        run: () => {
          const svc = useArchStore.getState().graph.nodes.find((n) => n.type === 'microservice');
          useArchStore.getState().setChaosNodeId(svc?.id || null);
          onRunSimulation?.({ chaosNodeId: svc?.id || null });
        },
      },
      {
        id: 'chaos-spike',
        category: 'AI Chaos',
        title: 'Inject 10x Black Friday flash spike',
        keywords: 'chaos spike black friday 10x load surge',
        icon: AlertTriangle,
        run: () => {
          useArchStore.getState().setTrafficMultiplier(4.0);
          onRunSimulation?.({ trafficMultiplier: 4.0 });
        },
      },
      {
        id: 'fit-view',
        category: 'Canvas',
        title: 'Fit Diagram to Screen',
        keywords: 'zoom fit center camera',
        icon: Maximize2,
        run: () => onFitView?.(),
      },
      {
        id: 'undo',
        category: 'Edit',
        title: 'Undo Last Action (Ctrl+Z)',
        keywords: 'undo revert history',
        icon: RotateCcw,
        run: () => useArchStore.getState().undo(),
      },
      {
        id: 'redo',
        category: 'Edit',
        title: 'Redo Action (Ctrl+Y)',
        keywords: 'redo forward history',
        icon: RotateCw,
        run: () => useArchStore.getState().redo(),
      },
      {
        id: 'export-compose',
        category: 'Export',
        title: 'Export docker-compose.yml & Mermaid.js',
        keywords: 'export docker compose mermaid yaml diagram',
        icon: Download,
        run: () => useArchStore.getState().setShareModalOpen(true),
      },
      {
        id: 'export-json',
        category: 'Export',
        title: 'Export Architecture as JSON',
        keywords: 'export download json backup',
        icon: Download,
        run: () => {
          const graph = useArchStore.getState().graph;
          const blob = new Blob([JSON.stringify(graph, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${useArchStore.getState().activeWorkspace?.name || 'archsync'}.json`;
          a.click();
          URL.revokeObjectURL(url);
        },
      },
      ...COMPONENT_CATALOG.map((c) => ({
        id: `add-${c.type}`,
        category: 'Insert Node',
        title: `Insert ${c.title}`,
        keywords: `add insert node ${c.type} ${c.shortLabel} ${c.description}`,
        icon: PlusCircle,
        run: () => {
          const pt = screenToWorld(window.innerWidth / 2, window.innerHeight / 2, spatialStore.camera);
          useArchStore.getState().addNode(createNodeFromType(c.type, pt.x - 120, pt.y - 49));
        },
      })),
      ...ARCHITECTURE_TEMPLATES.map((tpl) => ({
        id: `tpl-${tpl.id}`,
        category: 'Template',
        title: `Load Blueprint: ${tpl.name}`,
        keywords: `template blueprint ${tpl.description}`,
        icon: Layers,
        run: () => {
          useArchStore.getState().replaceGraph(tpl.build(), `Load ${tpl.name}`);
          setTimeout(() => onFitView?.(), 40);
        },
      })),
    ];

    return list
      .map((item) => ({
        ...item,
        score: fuzzyScore(query, `${item.category} ${item.title} ${item.keywords}`),
      }))
      .filter((item) => item.score >= 0)
      .sort((a, b) => b.score - a.score);
  }, [query, simulating, onRunSimulation, onFitView]);

  if (!open) return null;

  const close = () => useArchStore.getState().setCommandPaletteOpen(false);

  const executeSelected = (item) => {
    if (!item) return;
    close();
    item.run();
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(actions.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeSelected(actions[activeIndex]);
    } else if (e.key === 'Tab') {
      // Focus trap within modal
      const focusables = modalRef.current?.querySelectorAll(
        'input, button, [tabindex]:not([tabindex="-1"])'
      );
      if (focusables && focusables.length > 0) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
  };

  return (
    <div
      onClick={close}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.68)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: 96,
        zIndex: 100,
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-label="ArchSync Command Palette"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        style={{
          width: 520,
          maxWidth: '92vw',
          borderRadius: 10,
          background: '#111113',
          border: '1px solid var(--border-strong)',
          boxShadow: '0 24px 60px rgba(0,0,0,0.72)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 14px',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <Search size={15} color="#a1a1aa" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-listbox"
            aria-activedescendant={actions[activeIndex] ? `cmd-${actions[activeIndex].id}` : undefined}
            aria-label="Search commands"
            placeholder="Type a command, component, or blueprint..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: '#fafafa',
              fontSize: 13.5,
            }}
          />
          <button
            type="button"
            onClick={close}
            style={{
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-surface)',
              color: 'var(--text-muted)',
              fontSize: 10.5,
              borderRadius: 5,
              padding: '2px 6px',
              cursor: 'pointer',
            }}
          >
            Esc
          </button>
        </div>

        <ul
          id="command-palette-listbox"
          role="listbox"
          aria-label="Matching commands"
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 6,
            maxHeight: 340,
            overflowY: 'auto',
          }}
        >
          {actions.length === 0 ? (
            <li style={{ padding: 16, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5 }}>
              No matching commands found.
            </li>
          ) : (
            actions.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === activeIndex;
              return (
                <li
                  key={item.id}
                  id={`cmd-${item.id}`}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => executeSelected(item)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 10px',
                    borderRadius: 6,
                    background: isSelected ? 'var(--bg-hover)' : 'transparent',
                    color: isSelected ? '#fafafa' : '#a1a1aa',
                    cursor: 'pointer',
                    fontSize: 12.5,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Icon size={14} color={isSelected ? '#fafafa' : '#71717a'} />
                    <span>{item.title}</span>
                  </div>
                  <span className="metric-value" style={{ fontSize: 10.5, color: '#71717a' }}>
                    {item.category}
                  </span>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </div>
  );
}
