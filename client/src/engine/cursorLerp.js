import { worldToScreen } from './camera.js';

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Non-React 60fps Remote Cursor Interpolator.
 * Receives throttled cursor packets and smoothly interpolates DOM transform positions
 * inside a requestAnimationFrame loop without triggering React re-renders.
 */
export class CursorLerpEngine {
  constructor() {
    this.cursors = new Map();
    this.rafId = null;
    this.lastTime = 0;
    this.cameraGetter = () => ({ x: 0, y: 0, zoom: 1 });
    this.viewportRectGetter = () => ({ left: 0, top: 0 });
  }

  setCameraAccessors(cameraGetter, viewportRectGetter) {
    this.cameraGetter = cameraGetter;
    this.viewportRectGetter = viewportRectGetter;
  }

  registerElement(socketId, el) {
    const entry = this.cursors.get(socketId);
    if (entry) {
      entry.el = el;
    } else if (el) {
      this.cursors.set(socketId, {
        targetX: 0,
        targetY: 0,
        currentX: 0,
        currentY: 0,
        initialized: false,
        el,
      });
    }
  }

  unregisterElement(socketId) {
    this.cursors.delete(socketId);
  }

  updateTarget(socketId, worldX, worldY) {
    let entry = this.cursors.get(socketId);
    if (!entry) {
      entry = {
        targetX: worldX,
        targetY: worldY,
        currentX: worldX,
        currentY: worldY,
        initialized: true,
        el: null,
      };
      this.cursors.set(socketId, entry);
    } else {
      entry.targetX = worldX;
      entry.targetY = worldY;
      if (!entry.initialized) {
        entry.currentX = worldX;
        entry.currentY = worldY;
        entry.initialized = true;
      }
    }
    this._ensureRunning();
  }

  _ensureRunning() {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, (now - this.lastTime) / 1000);
      this.lastTime = now;
      const factor = 1 - Math.exp(-18 * dt);
      const camera = this.cameraGetter();
      const rect = this.viewportRectGetter();

      let activeCount = 0;
      for (const entry of this.cursors.values()) {
        if (!entry.el || !entry.initialized) continue;
        entry.currentX = lerp(entry.currentX, entry.targetX, factor);
        entry.currentY = lerp(entry.currentY, entry.targetY, factor);

        const screen = worldToScreen(entry.currentX, entry.currentY, camera, rect);
        entry.el.style.transform = `translate3d(${(screen.x - rect.left).toFixed(1)}px, ${(screen.y - rect.top).toFixed(1)}px, 0)`;

        if (
          Math.abs(entry.targetX - entry.currentX) > 0.25 ||
          Math.abs(entry.targetY - entry.currentY) > 0.25
        ) {
          activeCount++;
        }
      }

      if (activeCount > 0 || this.cursors.size > 0) {
        this.rafId = requestAnimationFrame(tick);
      } else {
        this.rafId = null;
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  refreshAllImmediate() {
    const camera = this.cameraGetter();
    const rect = this.viewportRectGetter();
    for (const entry of this.cursors.values()) {
      if (!entry.el || !entry.initialized) continue;
      const screen = worldToScreen(entry.currentX, entry.currentY, camera, rect);
      entry.el.style.transform = `translate3d(${(screen.x - rect.left).toFixed(1)}px, ${(screen.y - rect.top).toFixed(1)}px, 0)`;
    }
  }

  stop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}

export const cursorLerpEngine = new CursorLerpEngine();
