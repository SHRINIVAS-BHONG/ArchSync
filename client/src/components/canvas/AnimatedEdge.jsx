import React, { useEffect, useRef, useState } from 'react';
import { computeCubicBezierPath, spatialStore } from '../../engine/spatialStore.js';
import { packetAnimator } from '../../engine/packetAnimator.js';
import { DEFAULT_NODE_WIDTH, DEFAULT_NODE_HEIGHT } from '../../engine/culling.js';

const HEALTH_COLORS = {
  healthy: '#22c55e',
  degraded: '#eab308',
  critical: '#ef4444',
};

const TIER_EDGE_TINTS = {
  client: 'rgba(56, 189, 248, 0.34)',
  cdn: 'rgba(56, 189, 248, 0.34)',
  api_gateway: 'rgba(56, 189, 248, 0.34)',
  load_balancer: 'rgba(129, 140, 248, 0.34)',
  microservice: 'rgba(129, 140, 248, 0.34)',
  cache: 'rgba(251, 191, 36, 0.36)',
  queue: 'rgba(251, 113, 133, 0.36)',
  database: 'rgba(52, 211, 153, 0.34)',
};

export const AnimatedEdge = React.memo(function AnimatedEdge({
  edge,
  sourceNode,
  targetNode,
  selected,
  dimmed = false,
  highlighted = false,
  simulating,
  isGhost = false,
  labelT = 0.5,
  edgeMetric,
  onSelect,
}) {
  const pathRef = useRef(null);
  const glowRef = useRef(null);
  const hitRef = useRef(null);
  const labelRef = useRef(null);
  const p0Ref = useRef(null);
  const p1Ref = useRef(null);
  const p2Ref = useRef(null);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (isGhost) return;
    spatialStore.registerEdgeElement(edge.id, {
      pathEl: pathRef.current,
      glowEl: glowRef.current,
      hitEl: hitRef.current,
      labelEl: labelRef.current,
      labelT,
    });
    return () => spatialStore.registerEdgeElement(edge.id, null);
  }, [edge.id, isGhost, labelT]);

  const health = edgeMetric?.health || 'healthy';
  const rps = edgeMetric?.rps ?? 0;

  useEffect(() => {
    if (!isGhost && simulating && rps > 0.5 && pathRef.current) {
      packetAnimator.registerEdge(edge.id, {
        pathEl: pathRef.current,
        particles: [p0Ref.current, p1Ref.current, p2Ref.current],
        health,
        rps,
      });
    } else {
      packetAnimator.unregisterEdge(edge.id);
    }
    return () => packetAnimator.unregisterEdge(edge.id);
  }, [edge.id, isGhost, simulating, health, rps]);

  if (!sourceNode || !targetNode) return null;

  const { d, midX, midY, span } = computeCubicBezierPath(
    sourceNode.x,
    sourceNode.y,
    targetNode.x,
    targetNode.y,
    DEFAULT_NODE_WIDTH,
    DEFAULT_NODE_HEIGHT,
    labelT
  );

  const idleColor = TIER_EDGE_TINTS[sourceNode.type] || 'rgba(255, 255, 255, 0.24)';
  const strokeColor = isGhost
    ? '#818cf8'
    : selected
      ? '#fafafa'
      : simulating && rps > 0.5
        ? HEALTH_COLORS[health]
        : idleColor;

  const showLabel = !isGhost && simulating && rps > 0.5 && span >= 82;
  const rpsText = rps >= 1000 ? `${(rps / 1000).toFixed(1)}k` : `${Math.round(rps)}`;
  const pillText =
    hovered && edgeMetric?.latencyMs
      ? `${rpsText}/s · ${Math.round(edgeMetric.latencyMs)}ms`
      : `${rpsText}/s`;
  const pillWidth = hovered && edgeMetric?.latencyMs ? 94 : 52;

  return (
    <g
      className={`arch-edge ${dimmed ? 'is-dimmed' : ''} ${highlighted ? 'is-highlighted' : ''}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={
        isGhost
          ? undefined
          : (e) => {
              e.stopPropagation();
              onSelect(edge.id);
            }
      }
      style={{ cursor: isGhost ? 'default' : 'pointer' }}
    >
      {!isGhost && <path ref={hitRef} d={d} fill="none" stroke="transparent" strokeWidth={18} />}

      {(selected || (simulating && rps > 0.5) || isGhost) && (
        <path
          ref={glowRef}
          d={d}
          fill="none"
          stroke={
            simulating && rps > 0.5 && !selected && !isGhost
              ? `url(#beam-${health})`
              : strokeColor
          }
          strokeWidth={selected ? 5 : 4}
          strokeOpacity={isGhost ? 0.25 : selected ? 0.16 : 0.32}
        />
      )}

      <path
        ref={pathRef}
        data-edge-main="true"
        d={d}
        fill="none"
        stroke={strokeColor}
        strokeWidth={isGhost ? 1.8 : selected || highlighted ? 2.4 : 1.5}
        strokeDasharray={isGhost ? '5 4' : undefined}
        className={
          !isGhost && simulating && rps > 0.5
            ? health === 'critical'
              ? 'edge-flow-animated-fast'
              : 'edge-flow-animated'
            : undefined
        }
        markerEnd={
          isGhost
            ? 'url(#arrow-ghost)'
            : selected
              ? 'url(#arrow-selected)'
              : simulating && rps > 0.5
                ? `url(#arrow-${health})`
                : 'url(#arrow-idle)'
        }
      />

      {!isGhost && simulating && rps > 0.5 && (
        <>
          <circle ref={p0Ref} r={3.6} fill={strokeColor} opacity={0.96} />
          <circle ref={p1Ref} r={2.8} fill={strokeColor} opacity={0.78} />
          <circle ref={p2Ref} r={2.2} fill={strokeColor} opacity={0.55} />
        </>
      )}

      {showLabel && (
        <g ref={labelRef} transform={`translate(${midX.toFixed(1)}, ${midY.toFixed(1)})`}>
          <rect
            x={-pillWidth / 2}
            y={-9.5}
            width={pillWidth}
            height={19}
            rx={5}
            fill="#09090b"
            stroke={hovered ? 'rgba(255, 255, 255, 0.32)' : 'rgba(255, 255, 255, 0.14)'}
            strokeWidth={1}
          />
          <text
            x={0}
            y={3.2}
            textAnchor="middle"
            fill="#e4e4e7"
            fontSize="9.5"
            fontFamily="var(--font-mono)"
            fontWeight="500"
            style={{ fontVariantNumeric: 'tabular-nums' }}
          >
            {pillText}
          </text>
        </g>
      )}
    </g>
  );
});
