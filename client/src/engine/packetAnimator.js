/**
 * GPU-Friendly SVG Traffic Packet Particle Animator.
 * Drives glowing particles along cubic Bézier <path> elements using SVGPathElement.getPointAtLength()
 * inside a single requestAnimationFrame loop, dynamically shifting speed and color by load.
 */

const HEALTH_COLORS = {
  healthy: '#22c55e',
  degraded: '#eab308',
  critical: '#ef4444',
};

class PacketAnimator {
  constructor() {
    this.edges = new Map();
    this.rafId = null;
    this.lastTime = 0;
    this.active = false;
  }

  registerEdge(edgeId, { pathEl, particles = [], health = 'healthy', rps = 0 }) {
    if (!pathEl) {
      this.edges.delete(edgeId);
      return;
    }
    this.edges.set(edgeId, {
      pathEl,
      particles,
      health,
      rps,
      cachedLength: 0,
      lastPathD: '',
      phase: (Math.random() * 1) % 1,
    });
    if (this.active) this._ensureLoop();
  }

  unregisterEdge(edgeId) {
    this.edges.delete(edgeId);
  }

  setSimulationActive(isActive) {
    this.active = isActive;
    if (isActive) {
      this._ensureLoop();
    } else if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  _ensureLoop() {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();

    const tick = (now) => {
      if (!this.active) {
        this.rafId = null;
        return;
      }
      const dt = Math.min(0.05, (now - this.lastTime) / 1000);
      this.lastTime = now;

      for (const entry of this.edges.values()) {
        const { pathEl, particles, health, rps } = entry;
        if (!pathEl || particles.length === 0 || rps <= 0.5) continue;

        const currentD = pathEl.getAttribute('d') || '';
        if (currentD !== entry.lastPathD || entry.cachedLength === 0) {
          try {
            entry.cachedLength = pathEl.getTotalLength();
            entry.lastPathD = currentD;
          } catch {
            continue;
          }
        }
        const totalLen = entry.cachedLength;
        if (!totalLen || totalLen < 4) continue;

        // Critical overloaded links pulse faster to highlight congestion
        const speedBase = health === 'critical' ? 0.95 : health === 'degraded' ? 0.65 : 0.48;
        const rpsBoost = Math.min(0.55, Math.log10(Math.max(10, rps)) * 0.12);
        entry.phase = (entry.phase + dt * (speedBase + rpsBoost)) % 1;

        const color = HEALTH_COLORS[health] || HEALTH_COLORS.healthy;

        for (let i = 0; i < particles.length; i++) {
          const pEl = particles[i];
          if (!pEl) continue;
          const progress = (entry.phase + i / particles.length) % 1;
          try {
            const pt = pathEl.getPointAtLength(progress * totalLen);
            pEl.setAttribute('cx', pt.x.toFixed(1));
            pEl.setAttribute('cy', pt.y.toFixed(1));
            pEl.setAttribute('fill', color);
          } catch {
            // path detached during unmount
          }
        }
      }

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }
}

export const packetAnimator = new PacketAnimator();
