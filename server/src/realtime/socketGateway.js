import { Server } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { getRedisPubSub } from '../config/redis.js';
import { verifyAccessToken } from '../middleware/authGuard.js';
import { workspaceService } from '../modules/workspace/workspace.service.js';
import { presenceManager } from './presenceManager.js';
import { writeBehindCache } from './writeBehindCache.js';

function roomName(workspaceId) {
  return `ws:${workspaceId}`;
}

export function createSocketGateway(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: env.CLIENT_ORIGIN.split(',').map((s) => s.trim()),
      credentials: true,
    },
    transports: ['websocket', 'polling'],
    pingInterval: 15000,
    pingTimeout: 10000,
  });

  if (!env.EMBEDDED_DEV_STORE) {
    const { pubClient, subClient } = getRedisPubSub();
    io.adapter(createAdapter(pubClient, subClient));
    logger.info('Socket.io attached @socket.io/redis-adapter for horizontal scaling');
  } else {
    logger.info('Socket.io running with single-node adapter (embedded dev mode)');
  }

  // Authenticate WebSocket handshake via JWT access token
  io.use((socket, next) => {
    const rawToken =
      socket.handshake.auth?.token ||
      (socket.handshake.headers?.authorization?.startsWith('Bearer ')
        ? socket.handshake.headers.authorization.slice(7).trim()
        : null);

    if (!rawToken) {
      return next(new Error('UNAUTHORIZED'));
    }

    const user = verifyAccessToken(rawToken);
    if (!user) {
      return next(new Error('INVALID_TOKEN'));
    }

    socket.data.user = user;
    socket.data.workspaces = new Set();
    next();
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    logger.debug({ socketId: socket.id, userId: user.id }, 'Socket connected');

    socket.on('workspace:join', async ({ workspaceId }, ack) => {
      try {
        if (!workspaceId) throw new Error('workspaceId is required');
        const { role } = await workspaceService.assertAccess(workspaceId, user.id, [
          'owner',
          'editor',
          'viewer',
        ]);

        // Leave previous rooms if switching workspaces
        for (const prevWs of socket.data.workspaces) {
          if (prevWs !== workspaceId) {
            await handleLeaveWorkspace(io, socket, prevWs);
          }
        }

        const room = roomName(workspaceId);
        await socket.join(room);
        socket.data.workspaces.add(workspaceId);
        socket.data.role = role;

        const [graph, users] = await Promise.all([
          writeBehindCache.getOrHydrateGraph(workspaceId),
          presenceManager.joinRoom(workspaceId, socket.id, user),
        ]);

        socket.to(room).emit('presence:update', { users });

        const payload = {
          workspaceId,
          role,
          graph,
          users,
          cacheStats: writeBehindCache.getStats(),
        };
        if (typeof ack === 'function') ack({ ok: true, ...payload });
        else socket.emit('workspace:state', payload);
      } catch (err) {
        logger.warn({ err, workspaceId, userId: user.id }, 'Failed workspace:join');
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('workspace:leave', async ({ workspaceId }) => {
      if (workspaceId) {
        await handleLeaveWorkspace(io, socket, workspaceId);
      }
    });

    socket.on('cursor:move', ({ workspaceId, x, y }) => {
      if (!workspaceId || !socket.data.workspaces.has(workspaceId)) return;
      if (typeof x !== 'number' || typeof y !== 'number') return;

      // Volatile emission drops stale cursor frames under backpressure instead of buffering
      socket.to(roomName(workspaceId)).volatile.emit('cursor:update', {
        socketId: socket.id,
        userId: user.id,
        name: user.name,
        color: user.avatarColor,
        x,
        y,
        ts: Date.now(),
      });
    });

    socket.on('graph:mutate', async ({ workspaceId, mutation }, ack) => {
      try {
        if (!workspaceId || !socket.data.workspaces.has(workspaceId)) {
          throw new Error('Not joined to workspace');
        }
        if (socket.data.role === 'viewer') {
          throw new Error('Viewers cannot mutate the workspace');
        }
        if (!mutation || typeof mutation !== 'object') {
          throw new Error('Invalid mutation payload');
        }

        const result = await writeBehindCache.applyMutation(workspaceId, mutation);
        if (!result) {
          throw new Error('Workspace not found');
        }

        if (result.applied) {
          socket.to(roomName(workspaceId)).emit('graph:mutated', {
            workspaceId,
            mutation,
            senderSocketId: socket.id,
            senderUserId: user.id,
          });
        }

        if (typeof ack === 'function') {
          ack({
            ok: true,
            applied: result.applied,
            cacheStats: writeBehindCache.getStats(),
          });
        }
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('simulation:sync', ({ workspaceId, active, result, options }) => {
      if (!workspaceId || !socket.data.workspaces.has(workspaceId)) return;
      socket.to(roomName(workspaceId)).emit('simulation:synced', {
        workspaceId,
        active: Boolean(active),
        result: result || null,
        options: options || {},
        triggeredBy: user.name,
      });
    });

    socket.on('disconnect', async () => {
      const rooms = Array.from(socket.data.workspaces);
      for (const workspaceId of rooms) {
        await handleLeaveWorkspace(io, socket, workspaceId);
      }
      logger.debug({ socketId: socket.id, userId: user.id }, 'Socket disconnected');
    });
  });

  return io;
}

async function handleLeaveWorkspace(io, socket, workspaceId) {
  const room = roomName(workspaceId);
  socket.data.workspaces.delete(workspaceId);
  await socket.leave(room);

  const users = await presenceManager.leaveRoom(workspaceId, socket.id);
  io.to(room).emit('presence:update', { users });

  if (users.length === 0) {
    await writeBehindCache.onRoomIdle(workspaceId);
  }
}
