import React, { useEffect, useRef } from 'react';
import { cursorLerpEngine } from '../../engine/cursorLerp.js';

export const LiveCursor = React.memo(function LiveCursor({ collaborator }) {
  const cursorRef = useRef(null);

  useEffect(() => {
    cursorLerpEngine.registerElement(collaborator.socketId, cursorRef.current);
    return () => cursorLerpEngine.unregisterElement(collaborator.socketId);
  }, [collaborator.socketId]);

  const color = collaborator.avatarColor || '#38bdf8';

  return (
    <div
      ref={cursorRef}
      aria-hidden="true"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        pointerEvents: 'none',
        willChange: 'transform',
        transform: 'translate3d(-200px, -200px, 0)',
        zIndex: 60,
      }}
    >
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
        <path
          d="M2.5 2.5L8.2 17.5L10.7 11.2L17 8.7L2.5 2.5Z"
          fill={color}
          stroke="#070b14"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
      <div
        style={{
          marginLeft: 14,
          marginTop: -4,
          padding: '2px 8px',
          borderRadius: 999,
          background: color,
          color: '#070b14',
          fontSize: 11,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          boxShadow: '0 4px 12px rgba(0,0,0,0.45)',
        }}
      >
        {collaborator.name}
      </div>
    </div>
  );
});
