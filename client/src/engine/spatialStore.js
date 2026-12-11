import { buildTransform3d } from './camera.js';
import { DEFAULT_NODE_WIDTH, DEFAULT_NODE_HEIGHT } from './culling.js';
import { SpatialHashGrid } from './spatialIndex.js';
import { cursorLerpEngine } from './cursorLerp.js';

export function evaluateCubicBezier(p0, p1, p2, p3, t = 0.5) {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return mt2 * mt * p0 + 3 * mt2 * t * p1 + 3 * mt * t2 * p2 + t2 * t * p3;
}

export function computeCubicBezierPath(
  sx,
  sy,
  tx,
  ty,
  nodeW = DEFAULT_NODE_WIDTH,
  nodeH = DEFAULT_NODE_HEIGHT,
  labelT = 0.5
) {
  const startX = sx + nodeW;
  const startY = sy + nodeH / 2;
  const endX = tx;
  const endY = ty + nodeH / 2;

  const dx = Math.abs(endX - startX);
  const cpOffset = Math.max(48, Math.min(200, dx * 0.45));

  const cp1x = startX + cpOffset;
  const cp1y = startY;
  const cp2x = endX - cpOffset;
  const cp2y = endY;

  const d = `M ${startX.toFixed(1)} ${startY.toFixed(1)} C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${endX.toFixed(1)} ${endY.toFixed(1)}`;
  const midX = evaluateCubicBezier(startX, cp1x, cp2x, endX, labelT);
  const midY = evaluateCubicBezier(startY, cp1y, cp2y, endY, labelT);
  const span = Math.hypot(endX - startX, endY - startY);

  return { d, midX, midY, span };
}

/**
 * High-Frequency Spatial Store outside React state.
 * Drives 60fps camera pan/zoom and node/edge dragging directly via DOM refs.
 */
class SpatialStore {
  constructor() {
    this.camera = { x: 280, y: 110, zoom: 0.78 };
    this.nodePositions = new Map();
    this.spatialIndex = new SpatialHashGrid(500);
    this.nodeElements = new Map();
    this.edgeElements = new Map();
    this.edgesByNode = new Map();
    this.allEdges = [];

    this.worldRef = null;
    this.gridRef = null;
    this.viewportEl = null;

    this.cameraListeners = new Set();
    this.lastNotifyTime = 0;
    this._notifyTimer = null;
    this._camAnimRaf = null;
  }

  attachCanvasRefs({ worldEl, gridEl, viewportEl }) {
    this.worldRef = worldEl;
    this.gridRef = gridEl;
    this.viewportEl = viewportEl;
    this.applyCameraToDom();
    cursorLerpEngine.setCameraAccessors(
      () => this.camera,
      () => this.viewportEl?.getBoundingClientRect() || { left: 0, top: 0 }
    );
  }

  setCamera(nextCamera, immediateNotify = false) {
    this.camera = nextCamera;
    this.applyCameraToDom();
    cursorLerpEngine.refreshAllImmediate();

    const notify = () => {
      this.lastNotifyTime = performance.now();
      for (const cb of this.cameraListeners) cb(this.camera);
    };

    if (this._notifyTimer) {
      clearTimeout(this._notifyTimer);
      this._notifyTimer = null;
    }

    const now = performance.now();
    if (immediateNotify || now - this.lastNotifyTime > 50) {
      notify();
    } else {
      // Ensure final wheel/pan state always flushes to React subscribers
      this._notifyTimer = setTimeout(notify, 60);
    }
  }

  animateCameraTo(targetCamera, durationMs = 190) {
    if (this._camAnimRaf !== null) {
      cancelAnimationFrame(this._camAnimRaf);
      this._camAnimRaf = null;
    }
    const start = { ...this.camera };
    const startTime = performance.now();

    const tick = (now) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      const ease = 1 - Math.pow(1 - t, 3); // cubic ease-out
      const next = {
        x: start.x + (targetCamera.x - start.x) * ease,
        y: start.y + (targetCamera.y - start.y) * ease,
        zoom: start.zoom + (targetCamera.zoom - start.zoom) * ease,
      };
      this.setCamera(next, t === 1);
      if (t < 1) {
        this._camAnimRaf = requestAnimationFrame(tick);
      } else {
        this._camAnimRaf = null;
      }
    };
    this._camAnimRaf = requestAnimationFrame(tick);
  }

  zoomByStep(factor) {
    const rect = this.viewportEl?.getBoundingClientRect() || {
      left: 0,
      top: 0,
      width: window.innerWidth,
      height: window.innerHeight,
    };
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const nextZoom = Math.min(2.6, Math.max(0.15, this.camera.zoom * factor));
    const ratio = nextZoom / this.camera.zoom;
    const localX = cx - rect.left;
    const localY = cy - rect.top;
    this.animateCameraTo({
      x: localX - (localX - this.camera.x) * ratio,
      y: localY - (localY - this.camera.y) * ratio,
      zoom: nextZoom,
    }, 140);
  }

  resetZoomTo100() {
    const rect = this.viewportEl?.getBoundingClientRect() || {
      left: 0,
      top: 0,
      width: window.innerWidth,
      height: window.innerHeight,
    };
    const localX = rect.width / 2;
    const localY = rect.height / 2;
    const ratio = 1.0 / this.camera.zoom;
    this.animateCameraTo({
      x: localX - (localX - this.camera.x) * ratio,
      y: localY - (localY - this.camera.y) * ratio,
      zoom: 1.0,
    }, 180);
  }

  applyCameraToDom() {
    if (this.worldRef) {
      this.worldRef.style.transform = buildTransform3d(this.camera);
    }
    if (this.gridRef) {
      const minor = (24 * this.camera.zoom).toFixed(2);
      const major = (120 * this.camera.zoom).toFixed(2);
      const px = this.camera.x.toFixed(1);
      const py = this.camera.y.toFixed(1);
      this.gridRef.style.backgroundSize = `100% 100%, ${major}px ${major}px, ${major}px ${major}px, ${minor}px ${minor}px`;
      this.gridRef.style.backgroundPosition = `center, ${px}px ${py}px, ${px}px ${py}px, ${px}px ${py}px`;
    }
  }

  subscribeCamera(cb) {
    this.cameraListeners.add(cb);
    return () => this.cameraListeners.delete(cb);
  }

  syncGraphTopology(nodes, edges) {
    const activeIds = new Set();
    for (const n of nodes) {
      activeIds.add(n.id);
      this.nodePositions.set(n.id, { x: n.x, y: n.y });
    }
    for (const id of this.nodePositions.keys()) {
      if (!activeIds.has(id)) this.nodePositions.delete(id);
    }
    this.spatialIndex.rebuild(nodes, this.nodePositions, DEFAULT_NODE_WIDTH, DEFAULT_NODE_HEIGHT);

    this.allEdges = edges;
    this.edgesByNode.clear();
    for (const edge of edges) {
      if (!this.edgesByNode.has(edge.source)) this.edgesByNode.set(edge.source, []);
      if (!this.edgesByNode.has(edge.target)) this.edgesByNode.set(edge.target, []);
      this.edgesByNode.get(edge.source).push(edge);
      this.edgesByNode.get(edge.target).push(edge);
    }
  }

  registerNodeElement(id, el) {
    if (el) {
      this.nodeElements.set(id, el);
      const pos = this.nodePositions.get(id);
      if (pos) {
        el.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0)`;
      }
    } else {
      this.nodeElements.delete(id);
    }
  }

  registerEdgeElement(id, refs) {
    if (refs) {
      this.edgeElements.set(id, refs);
    } else {
      this.edgeElements.delete(id);
    }
  }

  getNodePosition(id) {
    return this.nodePositions.get(id) || { x: 0, y: 0 };
  }

  /**
   * Moves a node and updates all connected cubic Bézier SVG paths directly in the DOM (0 React renders).
   */
  updateNodePositionImperative(nodeId, x, y) {
    this.nodePositions.set(nodeId, { x, y });
    this.spatialIndex.updateNode(nodeId, x, y, DEFAULT_NODE_WIDTH, DEFAULT_NODE_HEIGHT);
    const el = this.nodeElements.get(nodeId);
    if (el) {
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }

    const connected = this.edgesByNode.get(nodeId) || [];
    for (const edge of connected) {
      const refs = this.edgeElements.get(edge.id);
      if (!refs) continue;
      const srcPos = this.nodePositions.get(edge.source);
      const tgtPos = this.nodePositions.get(edge.target);
      if (!srcPos || !tgtPos) continue;

      const { d, midX, midY } = computeCubicBezierPath(
        srcPos.x,
        srcPos.y,
        tgtPos.x,
        tgtPos.y,
        DEFAULT_NODE_WIDTH,
        DEFAULT_NODE_HEIGHT,
        refs.labelT ?? 0.5
      );
      if (refs.pathEl) refs.pathEl.setAttribute('d', d);
      if (refs.glowEl) refs.glowEl.setAttribute('d', d);
      if (refs.hitEl) refs.hitEl.setAttribute('d', d);
      if (refs.labelEl) {
        refs.labelEl.setAttribute('transform', `translate(${midX.toFixed(1)}, ${midY.toFixed(1)})`);
      }
    }
  }
}

export const spatialStore = new SpatialStore();
