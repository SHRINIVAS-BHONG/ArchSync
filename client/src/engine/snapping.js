/**
 * Spring-Physics Magnetic Alignment & Snapping Engine.
 * Detects X/Y center & edge alignment with nearby nodes, generates crisp dashed guide segments,
 * and integrates a damped harmonic spring (stiffness: 400, damping: 30) for tactile snap feel.
 */

export const SNAP_STIFFNESS = 400;
export const SNAP_DAMPING = 30;
export const SNAP_THRESHOLD_PX = 14;

export function stepDampedSpring(current, target, velocity, dtSec, stiffness = SNAP_STIFFNESS, damping = SNAP_DAMPING) {
  const dt = Math.min(0.033, Math.max(0.001, dtSec));
  const force = -stiffness * (current - target) - damping * velocity;
  const nextVel = velocity + force * dt;
  const nextPos = current + nextVel * dt;

  if (Math.abs(nextPos - target) < 0.15 && Math.abs(nextVel) < 0.5) {
    return { value: target, velocity: 0 };
  }
  return { value: nextPos, velocity: nextVel };
}

export function findMagneticAlignment({
  draggedId,
  rawX,
  rawY,
  nodes,
  spatialPositions,
  nodeWidth = 240,
  nodeHeight = 98,
  threshold = SNAP_THRESHOLD_PX,
}) {
  let bestDx = Infinity;
  let bestDy = Infinity;
  let targetX = rawX;
  let targetY = rawY;
  let guideX = null;
  let guideY = null;

  const dragAnchorsX = [
    { offset: 0, val: rawX },
    { offset: nodeWidth / 2, val: rawX + nodeWidth / 2 },
    { offset: nodeWidth, val: rawX + nodeWidth },
  ];
  const dragAnchorsY = [
    { offset: 0, val: rawY },
    { offset: nodeHeight / 2, val: rawY + nodeHeight / 2 },
    { offset: nodeHeight, val: rawY + nodeHeight },
  ];

  for (let i = 0; i < nodes.length; i++) {
    const other = nodes[i];
    if (other.id === draggedId) continue;

    const pos = spatialPositions?.get(other.id);
    const ox = pos ? pos.x : other.x;
    const oy = pos ? pos.y : other.y;

    // Skip very distant nodes (> 1800px away) for alignment cleanliness
    if (Math.abs(ox - rawX) > 1800 || Math.abs(oy - rawY) > 1800) continue;

    const otherAnchorsX = [ox, ox + nodeWidth / 2, ox + nodeWidth];
    const otherAnchorsY = [oy, oy + nodeHeight / 2, oy + nodeHeight];

    for (const da of dragAnchorsX) {
      for (const oa of otherAnchorsX) {
        const diff = oa - da.val;
        const absDiff = Math.abs(diff);
        if (absDiff < threshold && absDiff < bestDx) {
          bestDx = absDiff;
          targetX = rawX + diff;
          guideX = {
            axis: 'x',
            pos: oa,
            start: Math.min(rawY, oy) - 36,
            end: Math.max(rawY + nodeHeight, oy + nodeHeight) + 36,
          };
        }
      }
    }

    for (const da of dragAnchorsY) {
      for (const oa of otherAnchorsY) {
        const diff = oa - da.val;
        const absDiff = Math.abs(diff);
        if (absDiff < threshold && absDiff < bestDy) {
          bestDy = absDiff;
          targetY = rawY + diff;
          guideY = {
            axis: 'y',
            pos: oa,
            start: Math.min(rawX, ox) - 36,
            end: Math.max(rawX + nodeWidth, ox + nodeWidth) + 36,
          };
        }
      }
    }
  }

  const guides = [];
  if (guideX) guides.push(guideX);
  if (guideY) guides.push(guideY);

  return {
    snappedX: bestDx < threshold ? targetX : rawX,
    snappedY: bestDy < threshold ? targetY : rawY,
    hasSnapX: bestDx < threshold,
    hasSnapY: bestDy < threshold,
    guides,
  };
}
