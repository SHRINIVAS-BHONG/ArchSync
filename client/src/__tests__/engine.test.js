import { describe, it, expect } from 'vitest';
import { screenToWorld, worldToScreen, zoomCameraAt, computeFitCamera, computeWheelZoomFactor } from '../engine/camera.js';
import { cullNodes, getVisibleWorldBounds, shouldRecomputeCulling } from '../engine/culling.js';
import { SpatialHashGrid } from '../engine/spatialIndex.js';
import {
  INTERACTION_STATES,
  INITIAL_INTERACTION_STATE,
  interactionReducer,
  findNearestInputPort,
} from '../engine/interactionFSM.js';
import { findMagneticAlignment, stepDampedSpring } from '../engine/snapping.js';
import { lerp } from '../engine/cursorLerp.js';
import { runOptimisticSimulation } from '../engine/localSimulator.js';
import { build500NodeStressTemplate, ARCHITECTURE_TEMPLATES } from '../store/templates.js';

describe('ArchSync 60fps Spatial Engine', () => {
  it('converts between screen and world coordinates accurately and zooms around cursor', () => {
    const cam = { x: 100, y: 50, zoom: 1.5 };
    const worldPt = screenToWorld(400, 350, cam);
    const roundTrip = worldToScreen(worldPt.x, worldPt.y, cam);
    expect(roundTrip.x).toBeCloseTo(400, 5);
    expect(roundTrip.y).toBeCloseTo(350, 5);

    // Zooming around (400, 350) must keep worldPt pinned under (400, 350)
    const zoomed = zoomCameraAt(cam, 1.25, 400, 350);
    const afterWorld = screenToWorld(400, 350, zoomed);
    expect(afterWorld.x).toBeCloseTo(worldPt.x, 4);
    expect(afterWorld.y).toBeCloseTo(worldPt.y, 4);

    // Trackpad pinch micro-deltas stay gentle (< 4% per tiny tick) while stepped mouse wheel scales smoothly
    const pinchMicro = computeWheelZoomFactor(-3, 0, true);
    expect(pinchMicro).toBeGreaterThan(1.0);
    expect(pinchMicro).toBeLessThan(1.05);
    const mouseNotch = computeWheelZoomFactor(100, 0, false);
    expect(mouseNotch).toBeLessThan(0.9);
    expect(mouseNotch).toBeGreaterThan(0.75);
  });

  it('culls 500-node stress architecture to only viewport-intersecting nodes', () => {
    const { nodes } = build500NodeStressTemplate();
    expect(nodes.length).toBe(500);

    const camera = { x: 0, y: 0, zoom: 1 };
    const bounds = getVisibleWorldBounds(camera, 1280, 720, 200);
    const t0 = performance.now();
    const { visibleNodes } = cullNodes(nodes, null, bounds);
    const elapsed = performance.now() - t0;

    expect(visibleNodes.length).toBeGreaterThan(0);
    expect(visibleNodes.length).toBeLessThan(80);
    expect(elapsed).toBeLessThan(15);

    // Hysteresis avoids recomputing culling on small pans inside overscan buffer
    expect(shouldRecomputeCulling({ x: -30, y: -20, zoom: 1 }, camera, 180)).toBe(false);
    expect(shouldRecomputeCulling({ x: -240, y: 0, zoom: 1 }, camera, 180)).toBe(true);
  });

  it('snaps dragged nodes with magnetic alignment guides and damped spring physics', () => {
    const nodes = [
      { id: 'n1', x: 300, y: 200 },
      { id: 'n2', x: 900, y: 700 },
    ];
    const align = findMagneticAlignment({
      draggedId: 'n2',
      rawX: 308,
      rawY: 420,
      nodes,
    });
    expect(align.hasSnapX).toBe(true);
    expect(align.snappedX).toBe(300);
    expect(align.guides.length).toBe(1);
    expect(align.guides[0].axis).toBe('x');

    // Step spring toward target 300 from 308
    let pos = 308;
    let vel = 0;
    for (let i = 0; i < 30; i++) {
      const next = stepDampedSpring(pos, 300, vel, 0.016, 400, 30);
      pos = next.value;
      vel = next.velocity;
    }
    expect(pos).toBeCloseTo(300, 0);
  });

  it('interpolates remote cursors smoothly with LERP', () => {
    expect(lerp(0, 100, 0.25)).toBe(25);
    expect(lerp(25, 100, 0.5)).toBe(62.5);
  });

  it('frames diagram with >=272px left clearance so floating sidebar never occludes leftmost node', () => {
    const nodes = [
      { id: 'left', x: 80, y: 260 },
      { id: 'right', x: 1480, y: 260 },
    ];
    const cam = computeFitCamera(nodes, 1440, 900);
    const leftmostScreenX = nodes[0].x * cam.zoom + cam.x;
    expect(leftmostScreenX).toBeGreaterThanOrEqual(272);
  });

  it('culls 1000+ nodes in O(1) using 500x500 SpatialHashGrid buckets', () => {
    const nodes = [];
    for (let i = 0; i < 1000; i++) {
      nodes.push({ id: `n-${i}`, x: (i % 40) * 320, y: Math.floor(i / 40) * 180 });
    }
    const grid = new SpatialHashGrid(500);
    grid.rebuild(nodes);
    const lookup = new Map(nodes.map((n) => [n.id, n]));
    const bounds = getVisibleWorldBounds({ x: 0, y: 0, zoom: 1 }, 1280, 720, 200);

    const { visibleNodes } = cullNodes(nodes, null, bounds, 240, 98, grid, lookup);
    expect(visibleNodes.length).toBeGreaterThan(0);
    expect(visibleNodes.length).toBeLessThan(60);
  });

  it('transitions interaction FSM deterministically without stuck states and snaps wiring within 18px', () => {
    let s = interactionReducer(INITIAL_INTERACTION_STATE, {
      type: 'START_PAN',
      clientX: 100,
      clientY: 100,
      camX: 0,
      camY: 0,
    });
    expect(s.mode).toBe(INTERACTION_STATES.PANNING);

    // Concurrent START_WIRING ignored while PANNING (prevents race condition)
    s = interactionReducer(s, { type: 'START_WIRING', sourceNodeId: 'n1' });
    expect(s.mode).toBe(INTERACTION_STATES.PANNING);

    // Window blur recovers cleanly back to IDLE
    s = interactionReducer(s, { type: 'WINDOW_BLUR' });
    expect(s.mode).toBe(INTERACTION_STATES.IDLE);

    // 18px input port magnetic snap check
    const nodes = [
      { id: 'n1', x: 0, y: 100 },
      { id: 'n2', x: 300, y: 100 }, // left port is at (300, 149)
    ];
    expect(findNearestInputPort(310, 155, nodes, null, 'n1', 18, 98)).toBe('n2');
    expect(findNearestInputPort(340, 155, nodes, null, 'n1', 18, 98)).toBeNull();
  });

  it('computes 0ms optimistic traffic simulation preview locally before server worker finishes', () => {
    const graph = ARCHITECTURE_TEMPLATES[1].build(); // Flash Sale Spike
    const t0 = performance.now();
    const res = runOptimisticSimulation({ graph, options: { trafficMultiplier: 3.0 } });
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(15);
    expect(res.optimistic).toBe(true);
    expect(res.bottlenecks.length).toBeGreaterThan(0);
    expect(res.summary.totalIncomingRps).toBeGreaterThan(5000);
  });
});
