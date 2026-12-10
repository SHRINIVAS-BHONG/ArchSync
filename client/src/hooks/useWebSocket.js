import { useEffect, useRef, useCallback } from 'react';
import { io } from 'socket.io-client';
import { useArchStore } from '../store/useArchStore.js';
import { cursorLerpEngine } from '../engine/cursorLerp.js';
import { spatialStore } from '../engine/spatialStore.js';

export function useWebSocket() {
  const accessToken = useArchStore((s) => s.accessToken);
  const activeWorkspaceId = useArchStore((s) => s.activeWorkspace?.id);
  const socketRef = useRef(null);
  const lastCursorSentRef = useRef(0);
  const lastDragSentRef = useRef(0);

  useEffect(() => {
    if (!accessToken) return;

    const socket = io('/', {
      auth: { token: accessToken },
      transports: ['websocket', 'polling'],
    });
    socketRef.current = socket;

    socket.on('presence:update', ({ users }) => {
      useArchStore.getState().setCollaborators(users || []);
    });

    socket.on('cursor:update', (payload) => {
      if (!payload?.socketId || payload.socketId === socket.id) return;
      cursorLerpEngine.updateTarget(payload.socketId, payload.x, payload.y);
    });

    socket.on('graph:mutated', ({ workspaceId, mutation, senderSocketId }) => {
      if (senderSocketId === socket.id) return;
      if (useArchStore.getState().activeWorkspace?.id !== workspaceId) return;
      useArchStore.getState().applyRemoteMutation(mutation);
    });

    socket.on('simulation:synced', ({ workspaceId, active, result }) => {
      if (useArchStore.getState().activeWorkspace?.id !== workspaceId) return;
      useArchStore.getState().setSimulationState({ simulating: active, result });
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [accessToken]);

  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !activeWorkspaceId) return;

    const joinRoom = () => {
      socket.emit('workspace:join', { workspaceId: activeWorkspaceId }, (res) => {
        if (res?.ok) {
          useArchStore.getState().setCollaborators(res.users || []);
          if (res.cacheStats) useArchStore.getState().setCacheStats(res.cacheStats);
          if (res.graph) {
            spatialStore.syncGraphTopology(res.graph.nodes, res.graph.edges);
            useArchStore.setState({ graph: res.graph });
          }
        }
      });
    };

    if (socket.connected) joinRoom();
    socket.on('connect', joinRoom);

    return () => {
      socket.off('connect', joinRoom);
      if (socket.connected) {
        socket.emit('workspace:leave', { workspaceId: activeWorkspaceId });
      }
    };
  }, [activeWorkspaceId, accessToken]);

  const emitMutations = useCallback((mutations) => {
    const socket = socketRef.current;
    const workspaceId = useArchStore.getState().activeWorkspace?.id;
    if (!socket || !socket.connected || !workspaceId) return;

    for (const mutation of mutations) {
      socket.emit('graph:mutate', { workspaceId, mutation }, (ack) => {
        if (ack?.ok && ack.cacheStats) {
          useArchStore.getState().setCacheStats(ack.cacheStats);
        }
      });
    }
  }, []);

  const emitSimulationSync = useCallback((active, result, options) => {
    const socket = socketRef.current;
    const workspaceId = useArchStore.getState().activeWorkspace?.id;
    if (!socket || !socket.connected || !workspaceId) return;
    socket.emit('simulation:sync', { workspaceId, active, result, options });
  }, []);

  useEffect(() => {
    useArchStore.getState().setRealtimeEmitters(emitMutations, emitSimulationSync);
  }, [emitMutations, emitSimulationSync]);

  const emitCursorMove = useCallback((worldX, worldY) => {
    const now = performance.now();
    if (now - lastCursorSentRef.current < 32) return; // ~30Hz cap
    lastCursorSentRef.current = now;

    const socket = socketRef.current;
    const workspaceId = useArchStore.getState().activeWorkspace?.id;
    if (!socket || !socket.connected || !workspaceId) return;
    socket.emit('cursor:move', { workspaceId, x: worldX, y: worldY });
  }, []);

  const emitDragDelta = useCallback((nodeId, x, y) => {
    const now = performance.now();
    if (now - lastDragSentRef.current < 40) return; // ~25Hz throttled delta
    lastDragSentRef.current = now;

    const socket = socketRef.current;
    const state = useArchStore.getState();
    const workspaceId = state.activeWorkspace?.id;
    if (!socket || !socket.connected || !workspaceId || state.role === 'viewer') return;

    socket.emit('graph:mutate', {
      workspaceId,
      mutation: {
        type: 'PATCH_NODE',
        nodeId,
        patch: { x: Math.round(x), y: Math.round(y) },
        logicalTs: state.nextLogicalTs(),
        clientId: state.clientId,
      },
    });
  }, []);

  return {
    socket: socketRef.current,
    emitCursorMove,
    emitDragDelta,
    emitSimulationSync,
  };
}
