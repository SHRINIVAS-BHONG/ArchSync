import React, { useState } from 'react';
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
import {
  COMPONENT_CATALOG,
  ARCHITECTURE_TEMPLATES,
  createNodeFromType,
} from '../../store/templates.js';
import { useArchStore } from '../../store/useArchStore.js';
import { spatialStore } from '../../engine/spatialStore.js';
import { screenToWorld } from '../../engine/camera.js';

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
  client: '#38bdf8',
  cdn: '#38bdf8',
  api_gateway: '#38bdf8',
  load_balancer: '#818cf8',
  microservice: '#818cf8',
  cache: '#fbbf24',
  queue: '#fb7185',
  database: '#34d399',
};

function BlueprintThumbnail({ templateId }) {
  if (templateId === 'stress-500') {
    return (
      <svg width="100%" height="44" viewBox="0 0 160 44" style={{ display: 'block', borderRadius: 5, background: '#09090b' }}>
        {Array.from({ length: 4 }).map((_, r) =>
          Array.from({ length: 9 }).map((__, c) => (
            <rect
              key={`${r}-${c}`}
              x={8 + c * 17}
              y={6 + r * 9}
              width={8}
              height={4}
              rx={1}
              fill={c < 2 ? '#38bdf8' : c < 5 ? '#818cf8' : c < 7 ? '#fbbf24' : '#34d399'}
              opacity={0.75}
            />
          ))
        )}
      </svg>
    );
  }
  if (templateId === 'high-load-bottleneck') {
    return (
      <svg width="100%" height="44" viewBox="0 0 160 44" style={{ display: 'block', borderRadius: 5, background: '#09090b' }}>
        <path d="M 22 22 L 54 22 L 86 12 L 136 22 M 54 22 L 86 32 L 136 22" stroke="rgba(239,68,68,0.45)" strokeWidth="1.2" fill="none" />
        <rect x="10" y="18" width="16" height="8" rx="2" fill="#38bdf8" opacity="0.85" />
        <rect x="44" y="18" width="16" height="8" rx="2" fill="#818cf8" opacity="0.85" />
        <rect x="78" y="8" width="16" height="8" rx="2" fill="#818cf8" opacity="0.85" />
        <rect x="78" y="28" width="16" height="8" rx="2" fill="#818cf8" opacity="0.85" />
        <rect x="128" y="17" width="18" height="10" rx="2" fill="#ef4444" opacity="0.9" />
      </svg>
    );
  }
  return (
    <svg width="100%" height="44" viewBox="0 0 160 44" style={{ display: 'block', borderRadius: 5, background: '#09090b' }}>
      <path d="M 24 22 L 54 22 L 86 12 L 116 12 L 140 22 M 54 22 L 86 32 L 140 22" stroke="rgba(56,189,248,0.4)" strokeWidth="1.2" fill="none" />
      <rect x="10" y="18" width="16" height="8" rx="2" fill="#38bdf8" opacity="0.85" />
      <rect x="44" y="18" width="16" height="8" rx="2" fill="#818cf8" opacity="0.85" />
      <rect x="76" y="8" width="16" height="8" rx="2" fill="#818cf8" opacity="0.85" />
      <rect x="76" y="28" width="16" height="8" rx="2" fill="#818cf8" opacity="0.85" />
      <rect x="108" y="8" width="14" height="8" rx="2" fill="#fbbf24" opacity="0.9" />
      <rect x="132" y="18" width="16" height="8" rx="2" fill="#34d399" opacity="0.9" />
    </svg>
  );
}

export function ComponentPalette({ onFitView }) {
  const [hoveredTpl, setHoveredTpl] = useState(null);

  const handleQuickInsert = (type) => {
    const vpCenter = screenToWorld(
      window.innerWidth / 2 + (Math.random() - 0.5) * 80,
      window.innerHeight / 2 + (Math.random() - 0.5) * 60,
      spatialStore.camera
    );
    const node = createNodeFromType(type, vpCenter.x - 120, vpCenter.y - 49);
    useArchStore.getState().addNode(node);
  };

  const handleLoadTemplate = (template) => {
    const graph = template.build();
    useArchStore.getState().replaceGraph(graph, `Load ${template.name}`);
    setTimeout(() => onFitView?.(), 40);
  };

  return (
    <aside
      aria-label="System components palette"
      style={{
        position: 'absolute',
        left: 14,
        top: 62,
        width: 196,
        maxHeight: 'calc(100% - 124px)',
        overflowY: 'auto',
        borderRadius: 9,
        background: 'var(--bg-panel)',
        backdropFilter: 'blur(12px)',
        border: '1px solid var(--border-subtle)',
        padding: 8,
        zIndex: 30,
        boxShadow: '0 10px 28px rgba(0, 0, 0, 0.45)',
      }}
    >
      <div
        style={{
          padding: '4px 8px 6px',
          fontSize: 10.5,
          fontWeight: 600,
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
          color: 'var(--text-muted)',
        }}
      >
        Components
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        {COMPONENT_CATALOG.map((item) => {
          const Icon = ICONS[item.type] || Cpu;
          const accent = TIER_COLORS[item.type] || '#818cf8';
          return (
            <button
              key={item.type}
              type="button"
              draggable
              className="palette-item"
              onDragStart={(e) => {
                e.dataTransfer.setData('application/archsync-node', item.type);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => handleQuickInsert(item.type)}
              title={item.description}
            >
              <span
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 5,
                  display: 'grid',
                  placeItems: 'center',
                  background: `${accent}1c`,
                  color: accent,
                  flexShrink: 0,
                }}
              >
                <Icon size={12.5} strokeWidth={1.85} />
              </span>
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {item.title}
              </span>
            </button>
          );
        })}
      </div>

      <div
        style={{
          marginTop: 8,
          paddingTop: 8,
          borderTop: '1px solid var(--border-subtle)',
        }}
      >
        <div
          style={{
            padding: '2px 8px 6px',
            fontSize: 10.5,
            fontWeight: 600,
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
            color: 'var(--text-muted)',
          }}
        >
          Blueprints
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {ARCHITECTURE_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className="palette-item"
              onMouseEnter={() => setHoveredTpl(tpl.id)}
              onMouseLeave={() => setHoveredTpl(null)}
              onClick={() => handleLoadTemplate(tpl)}
              title={tpl.description}
              style={{
                flexDirection: 'column',
                alignItems: 'stretch',
                gap: 5,
                fontSize: 11.5,
                padding: '6px 7px',
                cursor: 'pointer',
                background: hoveredTpl === tpl.id ? 'var(--bg-surface)' : 'transparent',
              }}
            >
              <BlueprintThumbnail templateId={tpl.id} />
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {tpl.name}
              </span>
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
}
