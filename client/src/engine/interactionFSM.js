import { DEFAULT_NODE_HEIGHT } from './culling.js';

/**
 * Deterministic Finite State Machine (FSM) for Canvas Interactions.
 * Eliminates overlapping boolean race conditions (stuck drags/pans) across pointer and keyboard events.
 */
export const INTERACTION_STATES = {
  IDLE: 'IDLE',
  PANNING: 'PANNING',
  DRAGGING_NODES: 'DRAGGING_NODES',
  WIRING_EDGE: 'WIRING_EDGE',
  MARQUEE_SELECTING: 'MARQUEE_SELECTING',
};

export const INITIAL_INTERACTION_STATE = {
  mode: INTERACTION_STATES.IDLE,
  payload: null,
};

export function interactionReducer(state, event) {
  switch (event.type) {
    case 'START_PAN':
      if (state.mode !== INTERACTION_STATES.IDLE) return state;
      return {
        mode: INTERACTION_STATES.PANNING,
        payload: {
          startClientX: event.clientX,
          startClientY: event.clientY,
          startCamX: event.camX,
          startCamY: event.camY,
          didMove: false,
        },
      };

    case 'MARK_PAN_MOVED':
      if (state.mode !== INTERACTION_STATES.PANNING) return state;
      return {
        ...state,
        payload: { ...state.payload, didMove: true },
      };

    case 'START_DRAG_NODES':
      if (state.mode !== INTERACTION_STATES.IDLE) return state;
      return {
        mode: INTERACTION_STATES.DRAGGING_NODES,
        payload: {
          primaryNodeId: event.primaryNodeId,
          offsetX: event.offsetX,
          offsetY: event.offsetY,
          initialPositions: event.initialPositions, // Map/Object of nodeId -> { x, y }
          curX: event.startX,
          curY: event.startY,
          targetX: event.startX,
          targetY: event.startY,
          vx: 0,
          vy: 0,
        },
      };

    case 'START_WIRING':
      if (state.mode !== INTERACTION_STATES.IDLE) return state;
      return {
        mode: INTERACTION_STATES.WIRING_EDGE,
        payload: {
          sourceNodeId: event.sourceNodeId,
          snappedTargetId: null,
        },
      };

    case 'UPDATE_WIRE_TARGET':
      if (state.mode !== INTERACTION_STATES.WIRING_EDGE) return state;
      return {
        ...state,
        payload: { ...state.payload, snappedTargetId: event.targetNodeId || null },
      };

    case 'START_MARQUEE':
      if (state.mode !== INTERACTION_STATES.IDLE) return state;
      return {
        mode: INTERACTION_STATES.MARQUEE_SELECTING,
        payload: {
          startWorldX: event.worldX,
          startWorldY: event.worldY,
          curWorldX: event.worldX,
          curWorldY: event.worldY,
        },
      };

    case 'UPDATE_MARQUEE':
      if (state.mode !== INTERACTION_STATES.MARQUEE_SELECTING) return state;
      return {
        ...state,
        payload: {
          ...state.payload,
          curWorldX: event.worldX,
          curWorldY: event.worldY,
        },
      };

    case 'END_INTERACTION':
    case 'CANCEL':
    case 'WINDOW_BLUR':
      return INITIAL_INTERACTION_STATE;

    default:
      return state;
  }
}

/**
 * Finds the closest node input port (left edge center) within snapRadius (default 18px in world units).
 */
export function findNearestInputPort(
  worldX,
  worldY,
  nodes,
  spatialPositions,
  excludeNodeId,
  snapRadius = 18,
  nodeHeight = DEFAULT_NODE_HEIGHT
) {
  let bestId = null;
  let bestDist = snapRadius;

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.id === excludeNodeId) continue;
    const pos = spatialPositions?.get(n.id);
    const portX = pos ? pos.x : n.x;
    const portY = (pos ? pos.y : n.y) + nodeHeight / 2;
    const dist = Math.hypot(worldX - portX, worldY - portY);
    if (dist <= bestDist) {
      bestDist = dist;
      bestId = n.id;
    }
  }
  return bestId;
}
