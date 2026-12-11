import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  Undo2,
  Redo2,
  Magnet,
  Grid,
  Maximize2,
  ZoomIn,
  ZoomOut,
  AlignCenterHorizontal,
  AlignCenterVertical,
} from 'lucide-react';
import { useArchStore } from '../../store/useArchStore.js';
import { createNodeFromType } from '../../store/templates.js';
import { spatialStore, computeCubicBezierPath } from '../../engine/spatialStore.js';
import {
  screenToWorld,
  zoomCameraAt,
  computeFitCamera,
  computeWheelZoomFactor,
} from '../../engine/camera.js';
import {
  cullNodes,
  getVisibleWorldBounds,
  shouldRecomputeCulling,
  intersectsAABB,
  DEFAULT_NODE_WIDTH,
  DEFAULT_NODE_HEIGHT,
} from '../../engine/culling.js';
import { findMagneticAlignment, stepDampedSpring } from '../../engine/snapping.js';
import {
  INTERACTION_STATES,
  INITIAL_INTERACTION_STATE,
  interactionReducer,
  findNearestInputPort,
} from '../../engine/interactionFSM.js';
import { packetAnimator } from '../../engine/packetAnimator.js';
import { NodeCard } from './NodeCard.jsx';
import { AnimatedEdge } from './AnimatedEdge.jsx';
import { LiveCursor } from './LiveCursor.jsx';

export function InfiniteViewport({
  emitCursorMove,
  emitDragDelta,
  onExposeFitView,
  isPanHoldActiveRef,
}) {
  const graph = useArchStore((s) => s.graph);
  const selectedNodeId = useArchStore((s) => s.selectedNodeId);
  const selectedNodeIds = useArchStore((s) => s.selectedNodeIds);
  const selectedEdgeId = useArchStore((s) => s.selectedEdgeId);
  const connectFromNodeId = useArchStore((s) => s.connectFromNodeId);
  const snapEnabled = useArchStore((s) => s.snapEnabled);
  const showGrid = useArchStore((s) => s.showGrid);
  const simulating = useArchStore((s) => s.simulating);
  const simulationResult = useArchStore((s) => s.simulationResult);
  const chaosNodeId = useArchStore((s) => s.chaosNodeId);
  const ghostDiffPlan = useArchStore((s) => s.ghostDiffPlan);
  const ghostPreviewActive = useArchStore((s) => s.ghostPreviewActive);
  const collaborators = useArchStore((s) => s.collaborators);
  const currentUserId = useArchStore((s) => s.user?.id);
  const pastCount = useArchStore((s) => s.history.past.length);
  const futureCount = useArchStore((s) => s.history.future.length);

  const viewportRef = useRef(null);
  const worldRef = useRef(null);
  const gridRef = useRef(null);
  const guidesSvgRef = useRef(null);
  const draftWireRef = useRef(null);
  const marqueeRef = useRef(null);

  const [culledCamera, setCulledCamera] = useState(() => spatialStore.camera);
  const culledCameraRef = useRef(culledCamera);
  culledCameraRef.current = culledCamera;
  const [liveZoom, setLiveZoom] = useState(() => spatialStore.camera.zoom);
  const [viewportSize, setViewportSize] = useState({ width: 1280, height: 800 });
  const [hoveredNodeId, setHoveredNodeId] = useState(null);
  const [snappedWireTargetId, setSnappedWireTargetId] = useState(null);

  // Single Deterministic Interaction Finite State Machine (no overlapping boolean flags!)
  const fsmRef = useRef(INITIAL_INTERACTION_STATE);
  const springRafRef = useRef(null);
  const spacePressedRef = useRef(false);

  const dispatchFsm = useCallback((event) => {
    fsmRef.current = interactionReducer(fsmRef.current, event);
    return fsmRef.current;
  }, []);

  useEffect(() => {
    packetAnimator.setSimulationActive(simulating);
  }, [simulating]);

  useEffect(() => {
    const vpEl = viewportRef.current;
    if (!vpEl) return;

    spatialStore.attachCanvasRefs({
      worldEl: worldRef.current,
      gridEl: gridRef.current,
      viewportEl: vpEl,
    });

    const updateSize = () => {
      setViewportSize({ width: vpEl.clientWidth || 1280, height: vpEl.clientHeight || 800 });
    };
    updateSize();

    const ro = new ResizeObserver(updateSize);
    ro.observe(vpEl);

    const onNativeWheel = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = vpEl.getBoundingClientRect();

      // Trackpad two-finger horizontal+vertical pan when deltaX is present without Ctrl/Meta
      if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaX) > 2) {
        spatialStore.setCamera({
          x: spatialStore.camera.x - e.deltaX,
          y: spatialStore.camera.y - e.deltaY,
          zoom: spatialStore.camera.zoom,
        });
        return;
      }

      const zoomFactor = computeWheelZoomFactor(
        e.deltaY,
        e.deltaMode,
        Boolean(e.ctrlKey || e.metaKey)
      );
      const nextCam = zoomCameraAt(spatialStore.camera, zoomFactor, e.clientX, e.clientY, rect);
      spatialStore.setCamera(nextCam);
    };

    vpEl.addEventListener('wheel', onNativeWheel, { passive: false });

    const unsubCam = spatialStore.subscribeCamera((cam) => {
      setLiveZoom(cam.zoom);
      if (shouldRecomputeCulling(cam, culledCameraRef.current, 160)) {
        const next = { ...cam };
        culledCameraRef.current = next;
        setCulledCamera(next);
      }
    });

    return () => {
      vpEl.removeEventListener('wheel', onNativeWheel);
      ro.disconnect();
      unsubCam();
    };
  }, []);

  const fitView = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const nodes = useArchStore.getState().graph.nodes;
    const cam = computeFitCamera(nodes, vp.clientWidth || 1280, vp.clientHeight || 800);
    spatialStore.animateCameraTo(cam, 180);
    setCulledCamera(cam);
    setLiveZoom(cam.zoom);
  }, []);

  useEffect(() => {
    onExposeFitView?.(fitView);
  }, [fitView, onExposeFitView]);

  const renderAlignmentGuides = useCallback((guides) => {
    const svg = guidesSvgRef.current;
    if (!svg) return;
    if (!guides || guides.length === 0) {
      svg.innerHTML = '';
      return;
    }
    svg.innerHTML = guides
      .map((g) =>
        g.axis === 'x'
          ? `<line x1="${g.pos}" y1="${g.start}" x2="${g.pos}" y2="${g.end}" stroke="rgba(250, 250, 250, 0.45)" stroke-width="1" stroke-dasharray="4 4" />`
          : `<line x1="${g.start}" y1="${g.pos}" x2="${g.end}" y2="${g.pos}" stroke="rgba(250, 250, 250, 0.45)" stroke-width="1" stroke-dasharray="4 4" />`
      )
      .join('');
  }, []);

  const clearTransientOverlays = useCallback(() => {
    if (springRafRef.current !== null) {
      cancelAnimationFrame(springRafRef.current);
      springRafRef.current = null;
    }
    if (draftWireRef.current) draftWireRef.current.setAttribute('d', '');
    if (marqueeRef.current) marqueeRef.current.style.display = 'none';
    renderAlignmentGuides([]);
    setSnappedWireTargetId(null);
    useArchStore.getState().setConnectFromNodeId(null);
  }, [renderAlignmentGuides]);

  useEffect(() => {
    const down = (e) => {
      if (e.code === 'Space' && !e.target?.closest?.('input,textarea,select')) {
        spacePressedRef.current = true;
      }
      if (e.key === 'Escape') {
        dispatchFsm({ type: 'CANCEL' });
        clearTransientOverlays();
      }
    };
    const up = (e) => {
      if (e.code === 'Space') {
        spacePressedRef.current = false;
        setTimeout(() => {
          if (isPanHoldActiveRef) isPanHoldActiveRef.current = false;
        }, 0);
      }
    };
    const onBlur = () => {
      spacePressedRef.current = false;
      if (isPanHoldActiveRef) isPanHoldActiveRef.current = false;
      dispatchFsm({ type: 'WINDOW_BLUR' });
      clearTransientOverlays();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', onBlur);
    };
  }, [dispatchFsm, clearTransientOverlays, isPanHoldActiveRef]);

  const nodeLookup = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph.nodes]);

  // O(1) Spatial Grid Hash Viewport Culling
  const { visibleNodes, visibleEdges } = useMemo(() => {
    if (spatialStore.spatialIndex.nodeCells.size !== graph.nodes.length && graph.nodes.length > 0) {
      spatialStore.syncGraphTopology(graph.nodes, graph.edges);
    }
    const bounds = getVisibleWorldBounds(culledCamera, viewportSize.width, viewportSize.height, 340);
    const { visibleNodes: vNodes, visibleIds } = cullNodes(
      graph.nodes,
      spatialStore.nodePositions,
      bounds,
      DEFAULT_NODE_WIDTH,
      DEFAULT_NODE_HEIGHT,
      spatialStore.spatialIndex,
      nodeLookup
    );
    const vEdges = graph.edges.filter(
      (e) => visibleIds.has(e.source) || visibleIds.has(e.target)
    );
    return { visibleNodes: vNodes, visibleEdges: vEdges };
  }, [graph.nodes, graph.edges, nodeLookup, culledCamera, viewportSize]);

  const highlightedSet = useMemo(() => {
    if (!hoveredNodeId) return null;
    const activeNodes = new Set([hoveredNodeId]);
    const activeEdges = new Set();

    for (const edge of graph.edges) {
      if (edge.source === hoveredNodeId || edge.target === hoveredNodeId) {
        activeEdges.add(edge.id);
        activeNodes.add(edge.source);
        activeNodes.add(edge.target);
      }
    }
    return { activeNodes, activeEdges };
  }, [hoveredNodeId, graph.edges]);

  const edgeLabelTMap = useMemo(() => {
    const map = new Map();
    const bySource = new Map();
    for (const edge of graph.edges) {
      if (!bySource.has(edge.source)) bySource.set(edge.source, []);
      bySource.get(edge.source).push(edge);
    }

    for (const group of bySource.values()) {
      if (group.length <= 1) {
        if (group[0]) map.set(group[0].id, 0.5);
        continue;
      }
      const sorted = [...group].sort((a, b) => {
        const ay = nodeLookup.get(a.target)?.y ?? 0;
        const by = nodeLookup.get(b.target)?.y ?? 0;
        return ay - by;
      });
      sorted.forEach((edge, idx) => {
        const frac =
          sorted.length === 2
            ? idx === 0
              ? 0.42
              : 0.58
            : 0.36 + (idx / (sorted.length - 1)) * 0.28;
        map.set(edge.id, frac);
      });
    }
    return map;
  }, [graph.edges, nodeLookup]);

  const startSpringLoop = useCallback(() => {
    if (springRafRef.current !== null) return;
    let lastTs = performance.now();

    const step = (now) => {
      if (fsmRef.current.mode !== INTERACTION_STATES.DRAGGING_NODES) {
        springRafRef.current = null;
        return;
      }
      const ds = fsmRef.current.payload;
      const dt = (now - lastTs) / 1000;
      lastTs = now;

      const sx = stepDampedSpring(ds.curX, ds.targetX, ds.vx, dt);
      const sy = stepDampedSpring(ds.curY, ds.targetY, ds.vy, dt);
      ds.curX = sx.value;
      ds.curY = sy.value;
      ds.vx = sx.velocity;
      ds.vy = sy.velocity;

      const primaryStart = ds.initialPositions[ds.primaryNodeId];
      const deltaX = ds.curX - primaryStart.x;
      const deltaY = ds.curY - primaryStart.y;

      for (const [id, initPos] of Object.entries(ds.initialPositions)) {
        const nx = initPos.x + deltaX;
        const ny = initPos.y + deltaY;
        spatialStore.updateNodePositionImperative(id, nx, ny);
        emitDragDelta?.(id, nx, ny);
      }

      if (
        Math.abs(ds.curX - ds.targetX) > 0.1 ||
        Math.abs(ds.curY - ds.targetY) > 0.1 ||
        Math.abs(ds.vx) > 0.5 ||
        Math.abs(ds.vy) > 0.5
      ) {
        springRafRef.current = requestAnimationFrame(step);
      } else {
        springRafRef.current = null;
      }
    };

    springRafRef.current = requestAnimationFrame(step);
  }, [emitDragDelta]);

  const handleStartNodeDrag = useCallback(
    (e, node) => {
      if (useArchStore.getState().role === 'viewer') return;
      const rect = viewportRef.current.getBoundingClientRect();
      const worldPt = screenToWorld(e.clientX, e.clientY, spatialStore.camera, rect);
      const pos = spatialStore.getNodePosition(node.id);

      const currentMulti = useArchStore.getState().selectedNodeIds;
      const dragIds =
        currentMulti.length > 1 && currentMulti.includes(node.id) ? currentMulti : [node.id];

      const initialPositions = {};
      for (const id of dragIds) {
        initialPositions[id] = { ...spatialStore.getNodePosition(id) };
      }

      dispatchFsm({
        type: 'START_DRAG_NODES',
        primaryNodeId: node.id,
        offsetX: worldPt.x - pos.x,
        offsetY: worldPt.y - pos.y,
        startX: pos.x,
        startY: pos.y,
        initialPositions,
      });
    },
    [dispatchFsm]
  );

  const handleStartConnect = useCallback(
    (e, sourceNodeId) => {
      if (useArchStore.getState().role === 'viewer') return;
      dispatchFsm({ type: 'START_WIRING', sourceNodeId });
      useArchStore.getState().setConnectFromNodeId(sourceNodeId);
      const rect = viewportRef.current.getBoundingClientRect();
      const worldPt = screenToWorld(e.clientX, e.clientY, spatialStore.camera, rect);
      const srcPos = spatialStore.getNodePosition(sourceNodeId);
      if (draftWireRef.current) {
        const { d } = computeCubicBezierPath(
          srcPos.x,
          srcPos.y,
          worldPt.x,
          worldPt.y - DEFAULT_NODE_HEIGHT / 2,
          DEFAULT_NODE_WIDTH,
          DEFAULT_NODE_HEIGHT
        );
        draftWireRef.current.setAttribute('d', d);
      }
    },
    [dispatchFsm]
  );

  const handleCompleteConnect = useCallback(
    (targetNodeId) => {
      const sourceId =
        fsmRef.current.mode === INTERACTION_STATES.WIRING_EDGE
          ? fsmRef.current.payload.sourceNodeId
          : useArchStore.getState().connectFromNodeId;
      if (sourceId && targetNodeId && sourceId !== targetNodeId) {
        useArchStore.getState().connectNodes(sourceId, targetNodeId);
      }
      dispatchFsm({ type: 'END_INTERACTION' });
      clearTransientOverlays();
    },
    [dispatchFsm, clearTransientOverlays]
  );

  const handlePointerDown = (e) => {
    const rect = viewportRef.current.getBoundingClientRect();
    const isBackground = e.target === viewportRef.current || e.target === gridRef.current;

    if (e.button === 0 && e.shiftKey && isBackground) {
      const worldPt = screenToWorld(e.clientX, e.clientY, spatialStore.camera, rect);
      dispatchFsm({ type: 'START_MARQUEE', worldX: worldPt.x, worldY: worldPt.y });
      if (marqueeRef.current) {
        marqueeRef.current.style.display = 'block';
        marqueeRef.current.style.transform = `translate3d(${worldPt.x}px, ${worldPt.y}px, 0)`;
        marqueeRef.current.style.width = '0px';
        marqueeRef.current.style.height = '0px';
      }
      return;
    }

    if (e.button === 1 || spacePressedRef.current || isBackground) {
      if (spacePressedRef.current && isPanHoldActiveRef) {
        isPanHoldActiveRef.current = true;
      }
      if (e.button === 0 && !spacePressedRef.current) {
        useArchStore.getState().setSelectedNodeId(null);
        useArchStore.getState().setSelectedEdgeId(null);
        if (fsmRef.current.mode === INTERACTION_STATES.WIRING_EDGE) {
          dispatchFsm({ type: 'CANCEL' });
          clearTransientOverlays();
        }
      }
      dispatchFsm({
        type: 'START_PAN',
        clientX: e.clientX,
        clientY: e.clientY,
        camX: spatialStore.camera.x,
        camY: spatialStore.camera.y,
      });
    }
  };

  const handlePointerMove = (e) => {
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return;
    const worldPt = screenToWorld(e.clientX, e.clientY, spatialStore.camera, rect);
    emitCursorMove?.(worldPt.x, worldPt.y);

    const fsm = fsmRef.current;

    if (fsm.mode === INTERACTION_STATES.PANNING) {
      dispatchFsm({ type: 'MARK_PAN_MOVED' });
      const dx = e.clientX - fsm.payload.startClientX;
      const dy = e.clientY - fsm.payload.startClientY;
      spatialStore.setCamera({
        x: fsm.payload.startCamX + dx,
        y: fsm.payload.startCamY + dy,
        zoom: spatialStore.camera.zoom,
      });
      return;
    }

    if (fsm.mode === INTERACTION_STATES.MARQUEE_SELECTING) {
      dispatchFsm({ type: 'UPDATE_MARQUEE', worldX: worldPt.x, worldY: worldPt.y });
      const { startWorldX, startWorldY } = fsm.payload;
      const left = Math.min(startWorldX, worldPt.x);
      const top = Math.min(startWorldY, worldPt.y);
      const width = Math.abs(worldPt.x - startWorldX);
      const height = Math.abs(worldPt.y - startWorldY);
      if (marqueeRef.current) {
        marqueeRef.current.style.transform = `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`;
        marqueeRef.current.style.width = `${width.toFixed(1)}px`;
        marqueeRef.current.style.height = `${height.toFixed(1)}px`;
      }
      return;
    }

    if (fsm.mode === INTERACTION_STATES.WIRING_EDGE && draftWireRef.current) {
      const sourceId = fsm.payload.sourceNodeId;
      const srcPos = spatialStore.getNodePosition(sourceId);
      const nearestTargetId = findNearestInputPort(
        worldPt.x,
        worldPt.y,
        graph.nodes,
        spatialStore.nodePositions,
        sourceId,
        18,
        DEFAULT_NODE_HEIGHT
      );

      if (nearestTargetId !== fsm.payload.snappedTargetId) {
        dispatchFsm({ type: 'UPDATE_WIRE_TARGET', targetNodeId: nearestTargetId });
        setSnappedWireTargetId(nearestTargetId);
      }

      let endX = worldPt.x;
      let endY = worldPt.y - DEFAULT_NODE_HEIGHT / 2;
      if (nearestTargetId) {
        const tgtPos = spatialStore.getNodePosition(nearestTargetId);
        endX = tgtPos.x;
        endY = tgtPos.y;
      }

      const { d } = computeCubicBezierPath(
        srcPos.x,
        srcPos.y,
        endX,
        endY,
        DEFAULT_NODE_WIDTH,
        DEFAULT_NODE_HEIGHT
      );
      draftWireRef.current.setAttribute('d', d);
      return;
    }

    if (fsm.mode === INTERACTION_STATES.DRAGGING_NODES) {
      const ds = fsm.payload;
      const rawX = worldPt.x - ds.offsetX;
      const rawY = worldPt.y - ds.offsetY;

      if (snapEnabled) {
        const align = findMagneticAlignment({
          draggedId: ds.primaryNodeId,
          rawX,
          rawY,
          nodes: graph.nodes,
          spatialPositions: spatialStore.nodePositions,
        });
        ds.targetX = align.snappedX;
        ds.targetY = align.snappedY;
        renderAlignmentGuides(align.guides);
        startSpringLoop();
      } else {
        ds.curX = rawX;
        ds.curY = rawY;
        ds.targetX = rawX;
        ds.targetY = rawY;
        renderAlignmentGuides([]);
        const primaryStart = ds.initialPositions[ds.primaryNodeId];
        const dx = rawX - primaryStart.x;
        const dy = rawY - primaryStart.y;
        for (const [id, initPos] of Object.entries(ds.initialPositions)) {
          spatialStore.updateNodePositionImperative(id, initPos.x + dx, initPos.y + dy);
          emitDragDelta?.(id, initPos.x + dx, initPos.y + dy);
        }
      }
    }
  };

  const handlePointerUp = () => {
    const fsm = fsmRef.current;

    if (fsm.mode === INTERACTION_STATES.PANNING) {
      dispatchFsm({ type: 'END_INTERACTION' });
      setCulledCamera({ ...spatialStore.camera });
      return;
    }

    if (fsm.mode === INTERACTION_STATES.MARQUEE_SELECTING) {
      const { startWorldX, startWorldY, curWorldX, curWorldY } = fsm.payload;
      const box = {
        left: Math.min(startWorldX, curWorldX),
        top: Math.min(startWorldY, curWorldY),
        right: Math.max(startWorldX, curWorldX),
        bottom: Math.max(startWorldY, curWorldY),
      };
      const hitIds = [];
      for (const n of graph.nodes) {
        const pos = spatialStore.getNodePosition(n.id);
        if (intersectsAABB(pos.x, pos.y, DEFAULT_NODE_WIDTH, DEFAULT_NODE_HEIGHT, box)) {
          hitIds.push(n.id);
        }
      }
      useArchStore.getState().setSelectedNodeIds(hitIds);
      dispatchFsm({ type: 'END_INTERACTION' });
      if (marqueeRef.current) marqueeRef.current.style.display = 'none';
      return;
    }

    if (fsm.mode === INTERACTION_STATES.WIRING_EDGE) {
      const { sourceNodeId, snappedTargetId } = fsm.payload;
      if (snappedTargetId && snappedTargetId !== sourceNodeId) {
        useArchStore.getState().connectNodes(sourceNodeId, snappedTargetId);
        dispatchFsm({ type: 'END_INTERACTION' });
        clearTransientOverlays();
      }
      // If released on empty space without snap, stay in click-to-connect mode or clear?
      // Keeping click-to-connect fallback only if not dragged far; or allow clicking target port cleanly.
      return;
    }

    if (fsm.mode === INTERACTION_STATES.DRAGGING_NODES) {
      const ds = fsm.payload;
      if (springRafRef.current !== null) {
        cancelAnimationFrame(springRafRef.current);
        springRafRef.current = null;
      }

      const primaryStart = ds.initialPositions[ds.primaryNodeId];
      const dx = ds.targetX - primaryStart.x;
      const dy = ds.targetY - primaryStart.y;

      const moves = Object.entries(ds.initialPositions).map(([id, initPos]) => {
        const toX = Math.round(initPos.x + dx);
        const toY = Math.round(initPos.y + dy);
        spatialStore.updateNodePositionImperative(id, initPos.x + dx, initPos.y + dy);
        return {
          nodeId: id,
          fromPos: { x: Math.round(initPos.x), y: Math.round(initPos.y) },
          toPos: { x: toX, y: toY },
        };
      });

      dispatchFsm({ type: 'END_INTERACTION' });
      renderAlignmentGuides([]);
      useArchStore.getState().moveNodesBatch(moves);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    const type = e.dataTransfer.getData('application/archsync-node');
    if (!type) return;
    const rect = viewportRef.current.getBoundingClientRect();
    const pt = screenToWorld(e.clientX, e.clientY, spatialStore.camera, rect);
    const node = createNodeFromType(
      type,
      pt.x - DEFAULT_NODE_WIDTH / 2,
      pt.y - DEFAULT_NODE_HEIGHT / 2
    );
    useArchStore.getState().addNode(node);
  };

  const remoteCollaborators = collaborators.filter((c) => c.userId !== currentUserId);
  const showGhostDiff = Boolean(ghostPreviewActive && ghostDiffPlan?.hasChanges);
  const patchedIds = useMemo(
    () => new Set((ghostDiffPlan?.patchedNodes || []).map((n) => n.id)),
    [ghostDiffPlan]
  );
  const selectedSet = useMemo(() => new Set(selectedNodeIds), [selectedNodeIds]);

  return (
    <div
      ref={viewportRef}
      data-testid="infinite-viewport"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        backgroundColor: 'var(--bg-canvas)',
        touchAction: 'none',
        cursor: spacePressedRef.current ? 'grab' : connectFromNodeId ? 'crosshair' : 'default',
      }}
    >
      <div
        ref={gridRef}
        className="arch-viewport-grid"
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          opacity: showGrid ? 1 : 0,
        }}
      />

      <div
        ref={worldRef}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          transformOrigin: '0 0',
          willChange: 'transform',
        }}
      >
        <svg
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: 1,
            height: 1,
            overflow: 'visible',
            pointerEvents: 'auto',
          }}
        >
          <defs>
            <linearGradient id="beam-healthy" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#22c55e" stopOpacity="0.1" />
              <stop offset="50%" stopColor="#22c55e" stopOpacity="0.7" />
              <stop offset="100%" stopColor="#22c55e" stopOpacity="0.15" />
            </linearGradient>
            <linearGradient id="beam-degraded" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#eab308" stopOpacity="0.1" />
              <stop offset="50%" stopColor="#eab308" stopOpacity="0.75" />
              <stop offset="100%" stopColor="#eab308" stopOpacity="0.15" />
            </linearGradient>
            <linearGradient id="beam-critical" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#ef4444" stopOpacity="0.15" />
              <stop offset="50%" stopColor="#ef4444" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#ef4444" stopOpacity="0.2" />
            </linearGradient>
            <marker id="arrow-idle" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="rgba(255,255,255,0.3)" />
            </marker>
            <marker id="arrow-selected" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#fafafa" />
            </marker>
            <marker id="arrow-ghost" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#818cf8" />
            </marker>
            <marker id="arrow-healthy" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#22c55e" />
            </marker>
            <marker id="arrow-degraded" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#eab308" />
            </marker>
            <marker id="arrow-critical" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#ef4444" />
            </marker>
          </defs>

          {visibleEdges.map((edge) => (
            <AnimatedEdge
              key={edge.id}
              edge={edge}
              sourceNode={nodeLookup.get(edge.source)}
              targetNode={nodeLookup.get(edge.target)}
              selected={selectedEdgeId === edge.id}
              dimmed={Boolean(highlightedSet && !highlightedSet.activeEdges.has(edge.id))}
              highlighted={Boolean(highlightedSet && highlightedSet.activeEdges.has(edge.id))}
              simulating={simulating}
              labelT={edgeLabelTMap.get(edge.id) ?? 0.5}
              edgeMetric={simulationResult?.edgeMetrics?.[edge.id]}
              onSelect={(id) => useArchStore.getState().setSelectedEdgeId(id)}
            />
          ))}

          {showGhostDiff &&
            (ghostDiffPlan.ghostEdges || []).map((gEdge) => {
              const gMap = new Map([
                ...nodeLookup.entries(),
                ...(ghostDiffPlan.ghostNodes || []).map((gn) => [gn.id, gn]),
              ]);
              return (
                <AnimatedEdge
                  key={gEdge.id}
                  edge={gEdge}
                  sourceNode={gMap.get(gEdge.source)}
                  targetNode={gMap.get(gEdge.target)}
                  isGhost={true}
                />
              );
            })}

          <path
            ref={draftWireRef}
            d=""
            fill="none"
            stroke="rgba(250, 250, 250, 0.55)"
            strokeWidth="1.75"
            strokeDasharray="5 4"
            pointerEvents="none"
          />

          <g ref={guidesSvgRef} pointerEvents="none" />
        </svg>

        {visibleNodes.map((node) => (
          <NodeCard
            key={node.id}
            node={node}
            selected={selectedNodeId === node.id || selectedSet.has(node.id)}
            dimmed={Boolean(highlightedSet && !highlightedSet.activeNodes.has(node.id))}
            isConnectingTarget={
              snappedWireTargetId === node.id ||
              Boolean(connectFromNodeId && connectFromNodeId !== node.id)
            }
            isChaosTarget={chaosNodeId === node.id}
            isPatchedPreview={showGhostDiff && patchedIds.has(node.id)}
            simMetric={simulating ? simulationResult?.nodeMetrics?.[node.id] : null}
            zoom={liveZoom}
            onSelect={(id) => useArchStore.getState().setSelectedNodeId(id)}
            onStartDrag={handleStartNodeDrag}
            onStartConnect={handleStartConnect}
            onCompleteConnect={handleCompleteConnect}
            onHoverStart={(id) => setHoveredNodeId(id)}
            onHoverEnd={() => setHoveredNodeId((prev) => (prev === node.id ? null : prev))}
          />
        ))}

        {showGhostDiff &&
          (ghostDiffPlan.ghostNodes || []).map((gNode) => (
            <NodeCard key={gNode.id} node={gNode} isGhost={true} zoom={liveZoom} />
          ))}

        {/* Marquee Multi-Select Box */}
        <div
          ref={marqueeRef}
          style={{
            display: 'none',
            position: 'absolute',
            top: 0,
            left: 0,
            border: '1px solid rgba(56, 189, 248, 0.75)',
            background: 'rgba(56, 189, 248, 0.1)',
            borderRadius: 4,
            pointerEvents: 'none',
            zIndex: 45,
          }}
        />
      </div>

      {remoteCollaborators.map((c) => (
        <LiveCursor key={c.socketId} collaborator={c} />
      ))}

      {/* Bottom-Left Floating Canvas Controls (plus Multi-Select Bulk Align when >1 node selected) */}
      <div
        style={{
          position: 'absolute',
          left: 14,
          bottom: 14,
          padding: '4px 8px',
          borderRadius: 9,
          background: 'var(--bg-panel)',
          backdropFilter: 'blur(12px)',
          border: '1px solid var(--border-subtle)',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
          display: 'flex',
          alignItems: 'center',
          gap: 3,
          zIndex: 30,
        }}
      >
        <button
          type="button"
          disabled={pastCount === 0}
          onClick={() => useArchStore.getState().undo()}
          title="Undo (Ctrl+Z)"
          aria-label="Undo"
          className="studio-icon-btn"
        >
          <Undo2 size={14} />
        </button>
        <button
          type="button"
          disabled={futureCount === 0}
          onClick={() => useArchStore.getState().redo()}
          title="Redo (Ctrl+Y)"
          aria-label="Redo"
          className="studio-icon-btn"
        >
          <Redo2 size={14} />
        </button>

        <div style={{ width: 1, height: 16, background: 'var(--border-subtle)', margin: '0 3px' }} />

        <button
          type="button"
          onClick={() => useArchStore.getState().toggleSnap()}
          title="Toggle magnetic spring snapping"
          aria-label="Toggle magnetic snapping"
          aria-pressed={snapEnabled}
          className="studio-icon-btn"
          style={{
            color: snapEnabled ? 'var(--text-primary)' : 'var(--text-muted)',
            background: snapEnabled ? 'var(--bg-surface)' : 'transparent',
          }}
        >
          <Magnet size={13} />
        </button>
        <button
          type="button"
          onClick={() => useArchStore.getState().toggleGrid()}
          title="Toggle blueprint grid"
          aria-label="Toggle blueprint grid"
          aria-pressed={showGrid}
          className="studio-icon-btn"
          style={{
            color: showGrid ? 'var(--text-primary)' : 'var(--text-muted)',
            background: showGrid ? 'var(--bg-surface)' : 'transparent',
          }}
        >
          <Grid size={13} />
        </button>
        <button
          type="button"
          onClick={fitView}
          title="Fit architecture to screen (F)"
          aria-label="Fit view"
          className="studio-icon-btn"
        >
          <Maximize2 size={13} />
        </button>

        {selectedNodeIds.length > 1 && (
          <>
            <div style={{ width: 1, height: 16, background: 'var(--border-subtle)', margin: '0 3px' }} />
            <button
              type="button"
              onClick={() => useArchStore.getState().alignSelectedNodes('x')}
              title={`Align ${selectedNodeIds.length} selected nodes horizontally (X)`}
              aria-label="Align selected nodes horizontally"
              className="studio-icon-btn"
            >
              <AlignCenterHorizontal size={13} />
            </button>
            <button
              type="button"
              onClick={() => useArchStore.getState().alignSelectedNodes('y')}
              title={`Align ${selectedNodeIds.length} selected nodes vertically (Y)`}
              aria-label="Align selected nodes vertically"
              className="studio-icon-btn"
            >
              <AlignCenterVertical size={13} />
            </button>
          </>
        )}

        <div style={{ width: 1, height: 16, background: 'var(--border-subtle)', margin: '0 4px' }} />

        <button
          type="button"
          onClick={() => spatialStore.zoomByStep(0.82)}
          title="Zoom out (-)"
          aria-label="Zoom out"
          className="studio-icon-btn"
          style={{ width: 24, height: 24 }}
        >
          <ZoomOut size={13} />
        </button>

        <button
          type="button"
          onClick={() => spatialStore.resetZoomTo100()}
          title="Reset zoom to 100%"
          aria-label={`Zoom ${Math.round(liveZoom * 100)}%, click to reset to 100%`}
          className="metric-value studio-icon-btn"
          style={{
            width: 'auto',
            height: 24,
            fontSize: 11,
            color: 'var(--text-secondary)',
            padding: '0 5px',
          }}
        >
          {Math.round(liveZoom * 100)}%
        </button>

        <button
          type="button"
          onClick={() => spatialStore.zoomByStep(1.22)}
          title="Zoom in (+)"
          aria-label="Zoom in"
          className="studio-icon-btn"
          style={{ width: 24, height: 24 }}
        >
          <ZoomIn size={13} />
        </button>

        <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>·</span>
        <span className="metric-value" style={{ fontSize: 11, color: 'var(--text-muted)', padding: '0 4px' }}>
          Rendered: <strong style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{visibleNodes.length}</strong>/{graph.nodes.length}
        </span>

        {connectFromNodeId && (
          <span style={{ fontSize: 11, color: 'var(--text-primary)', marginLeft: 6 }}>
            Drop or click target port
          </span>
        )}
      </div>
    </div>
  );
}
