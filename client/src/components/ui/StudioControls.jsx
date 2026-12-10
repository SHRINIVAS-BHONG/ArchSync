import React, { useRef } from 'react';

export function StudioSlider({
  value,
  min,
  max,
  step = 1,
  onChange,
  ariaLabel,
  width = '100%',
}) {
  const pct = Math.min(100, Math.max(0, ((value - min) / Math.max(0.0001, max - min)) * 100));

  return (
    <input
      type="range"
      className="studio-slider"
      aria-label={ariaLabel}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      style={{
        width,
        background: `linear-gradient(to right, #fafafa 0%, #fafafa ${pct}%, #27272a ${pct}%, #27272a 100%)`,
      }}
    />
  );
}

export function ScrubNumberInput({
  label,
  value,
  min = 1,
  max = 50000,
  step = 10,
  unit = '',
  onChange,
}) {
  const dragRef = useRef(null);

  const handleLabelPointerDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startVal = Number(value) || 0;
    dragRef.current = { startX, startVal };

    const onMove = (moveEvt) => {
      if (!dragRef.current) return;
      const dx = moveEvt.clientX - dragRef.current.startX;
      const delta = Math.round((dx / 4) * step);
      const next = Math.min(max, Math.max(min, dragRef.current.startVal + delta));
      onChange(next);
    };

    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      <div
        onPointerDown={handleLabelPointerDown}
        title="Click and drag horizontally to scrub value"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 11.5,
          color: 'var(--text-secondary)',
          cursor: 'ew-resize',
          userSelect: 'none',
        }}
      >
        <span>{label}</span>
        {unit && (
          <span className="metric-value" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
            drag ↔ {unit}
          </span>
        )}
      </div>
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => {
          const parsed = Number(e.target.value);
          if (Number.isFinite(parsed)) onChange(Math.min(max, Math.max(min, parsed)));
        }}
        className="metric-value"
        style={{
          width: '100%',
          padding: '6px 9px',
          borderRadius: 6,
          border: '1px solid var(--border-subtle)',
          background: 'var(--bg-surface)',
          color: 'var(--text-primary)',
          fontSize: 12.5,
          outline: 'none',
        }}
      />
    </div>
  );
}
