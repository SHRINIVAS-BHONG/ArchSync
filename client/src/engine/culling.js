export const DEFAULT_NODE_WIDTH = 240;
export const DEFAULT_NODE_HEIGHT = 98;

/**
 * Computes the world-space visible bounding box expanded by an overscan margin
 * so panning inside the margin avoids React culling re-renders.
 */
export function getVisibleWorldBounds(camera, viewportWidth, viewportHeight, overscanScreenPx = 320) {
  const marginWorld = overscanScreenPx / Math.max(0.15, camera.zoom);
  const left = -camera.x / camera.zoom - marginWorld;
  const top = -camera.y / camera.zoom - marginWorld;
  const right = (viewportWidth - camera.x) / camera.zoom + marginWorld;
  const bottom = (viewportHeight - camera.y) / camera.zoom + marginWorld;
  return { left, top, right, bottom };
}

export function intersectsAABB(nodeX, nodeY, nodeW, nodeH, bounds) {
  return (
    nodeX + nodeW >= bounds.left &&
    nodeX <= bounds.right &&
    nodeY + nodeH >= bounds.top &&
    nodeY <= bounds.bottom
  );
}

/**
 * Culls nodes using O(1) SpatialHashGrid cell lookups when provided,
 * falling back to linear AABB scan if no spatialIndex is passed.
 */
export function cullNodes(
  nodes,
  spatialPositions,
  bounds,
  nodeW = DEFAULT_NODE_WIDTH,
  nodeH = DEFAULT_NODE_HEIGHT,
  spatialIndex = null,
  nodeLookup = null
) {
  const visibleNodes = [];
  const visibleIds = new Set();

  if (spatialIndex && nodeLookup) {
    const candidates = spatialIndex.queryBounds(bounds);
    for (const id of candidates) {
      const node = nodeLookup.get(id);
      if (!node) continue;
      const pos = spatialPositions?.get(id);
      const x = pos ? pos.x : node.x;
      const y = pos ? pos.y : node.y;
      if (intersectsAABB(x, y, nodeW, nodeH, bounds)) {
        visibleNodes.push(node);
        visibleIds.add(id);
      }
    }
    return { visibleNodes, visibleIds };
  }

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const pos = spatialPositions?.get(node.id);
    const x = pos ? pos.x : node.x;
    const y = pos ? pos.y : node.y;

    if (intersectsAABB(x, y, nodeW, nodeH, bounds)) {
      visibleNodes.push(node);
      visibleIds.add(node.id);
    }
  }

  return { visibleNodes, visibleIds };
}

/**
 * Returns true only when camera displacement exceeds hysteresis threshold,
 * keeping 60fps panning free of React state updates.
 */
export function shouldRecomputeCulling(currentCamera, lastCulledCamera, hysteresisScreenPx = 180) {
  if (!lastCulledCamera) return true;
  const dx = Math.abs(currentCamera.x - lastCulledCamera.x);
  const dy = Math.abs(currentCamera.y - lastCulledCamera.y);
  const dz = Math.abs(currentCamera.zoom - lastCulledCamera.zoom) / Math.max(0.15, lastCulledCamera.zoom);
  return dx > hysteresisScreenPx || dy > hysteresisScreenPx || dz > 0.12;
}
