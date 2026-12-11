export const MIN_ZOOM = 0.15;
export const MAX_ZOOM = 2.6;

export function clampZoom(zoom) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function screenToWorld(screenX, screenY, camera, viewportRect = { left: 0, top: 0 }) {
  const localX = screenX - viewportRect.left;
  const localY = screenY - viewportRect.top;
  return {
    x: (localX - camera.x) / camera.zoom,
    y: (localY - camera.y) / camera.zoom,
  };
}

export function worldToScreen(worldX, worldY, camera, viewportRect = { left: 0, top: 0 }) {
  return {
    x: worldX * camera.zoom + camera.x + viewportRect.left,
    y: worldY * camera.zoom + camera.y + viewportRect.top,
  };
}

export function zoomCameraAt(camera, factor, clientX, clientY, viewportRect = { left: 0, top: 0 }) {
  const nextZoom = clampZoom(camera.zoom * factor);
  const ratio = nextZoom / camera.zoom;
  const localX = clientX - viewportRect.left;
  const localY = clientY - viewportRect.top;

  return {
    x: localX - (localX - camera.x) * ratio,
    y: localY - (localY - camera.y) * ratio,
    zoom: nextZoom,
  };
}

/**
 * Computes a smooth, hardware-normalized zoom multiplier from WheelEvent deltas
 * so both laptop trackpad pinch gestures and stepped mouse scroll wheels feel natural.
 */
export function computeWheelZoomFactor(deltaY, deltaMode = 0, isPinch = false) {
  let dy = deltaY;
  if (deltaMode === 1) dy *= 16; // DOM_DELTA_LINE
  else if (deltaMode === 2) dy *= 400; // DOM_DELTA_PAGE

  const clampedDy = Math.max(-140, Math.min(140, dy));
  const sensitivity = isPinch ? 0.0085 : 0.0018;
  return Math.min(1.35, Math.max(0.72, Math.exp(-clampedDy * sensitivity)));
}

export function buildTransform3d(camera) {
  return `translate3d(${camera.x.toFixed(2)}px, ${camera.y.toFixed(2)}px, 0) scale(${camera.zoom.toFixed(4)})`;
}

/**
 * Computes camera framing inside the unobstructed canvas box,
 * clearing the 240px floating left sidebar (+ 32px margin), top bar, and bottom AI/telemetry docks.
 */
export function computeFitCamera(
  nodesInput,
  viewportWidth,
  viewportHeight,
  nodeWidth = 240,
  nodeHeight = 98
) {
  const nodes = Array.isArray(nodesInput) ? nodesInput : Object.values(nodesInput || {});
  if (!nodes || nodes.length === 0 || !viewportWidth || !viewportHeight) {
    return { x: 280, y: 110, zoom: 0.8 };
  }

  const LEFT_OFFSET = 272; // Clears floating left sidebar (14px + 196px + safety) + padding
  const RIGHT_OFFSET = 32;
  const TOP_OFFSET = 76; // Clears floating top pills
  const BOTTOM_OFFSET = 115; // Clears bottom AI dock & telemetry bar

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + nodeWidth > maxX) maxX = n.x + nodeWidth;
    if (n.y + nodeHeight > maxY) maxY = n.y + nodeHeight;
  }

  const graphW = Math.max(1, maxX - minX);
  const graphH = Math.max(1, maxY - minY);
  const usableW = Math.max(200, viewportWidth - LEFT_OFFSET - RIGHT_OFFSET);
  const usableH = Math.max(200, viewportHeight - TOP_OFFSET - BOTTOM_OFFSET);

  const zoom = Number(
    Math.min(1.0, Math.max(0.35, Math.min(usableW / graphW, usableH / graphH))).toFixed(2)
  );

  const x = Math.round(LEFT_OFFSET + (usableW - graphW * zoom) / 2 - minX * zoom);
  const y = Math.round(TOP_OFFSET + (usableH - graphH * zoom) / 2 - minY * zoom);

  return { x, y, zoom };
}
