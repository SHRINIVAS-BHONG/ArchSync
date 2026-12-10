import { env } from '../config/env.js';
import { getRedis } from '../config/redis.js';
import { logger } from '../config/logger.js';
import { workspaceRepository } from '../modules/workspace/workspace.repository.js';
import { applyLwwMutation } from './lwwEngine.js';

const ROOM_TTL_SECONDS = 3600;

function stateKey(workspaceId) {
  return `archsync:ws:${workspaceId}:state`;
}

function lwwKey(workspaceId) {
  return `archsync:ws:${workspaceId}:lww`;
}

class WriteBehindCache {
  constructor() {
    this.flushTimers = new Map();
    this.dirtyWorkspaces = new Set();
    this.metrics = {
      redisWrites: 0,
      dbFlushes: 0,
      mutationsReceived: 0,
      mutationsMerged: 0,
    };
  }

  /**
   * Loads active diagram from Redis; on cache miss, hydrates from PostgreSQL.
   */
  async getOrHydrateGraph(workspaceId) {
    const redis = getRedis();
    const cached = await redis.get(stateKey(workspaceId));
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch {
        // Corrupted cache entry; fall through to DB hydration
      }
    }

    const ws = await workspaceRepository.findById(workspaceId);
    if (!ws) return null;

    const graph = ws.graphJson || { nodes: [], edges: [] };
    await redis.set(stateKey(workspaceId), JSON.stringify(graph), 'EX', ROOM_TTL_SECONDS);
    return graph;
  }

  /**
   * Applies an LWW mutation in Redis immediately (sub-ms) and schedules a debounced DB write.
   * Reduces PostgreSQL write load by batching bursts of node drags/edits into periodic snapshots.
   */
  async applyMutation(workspaceId, mutation) {
    this.metrics.mutationsReceived++;
    const redis = getRedis();
    const currentGraph = await this.getOrHydrateGraph(workspaceId);
    if (!currentGraph) return null;

    const currentLwwMap = await redis.hgetall(lwwKey(workspaceId));
    const { graph, lwwMap, applied } = applyLwwMutation(currentGraph, currentLwwMap, mutation);

    if (!applied) {
      return { graph: currentGraph, applied: false };
    }

    this.metrics.mutationsMerged++;
    this.metrics.redisWrites++;

    await redis.set(stateKey(workspaceId), JSON.stringify(graph), 'EX', ROOM_TTL_SECONDS);
    if (Object.keys(lwwMap).length > 0) {
      await redis.hset(lwwKey(workspaceId), lwwMap);
      await redis.expire(lwwKey(workspaceId), ROOM_TTL_SECONDS);
    }

    this.scheduleFlush(workspaceId);
    return { graph, applied: true };
  }

  /**
   * Resets the debounced PostgreSQL flush timer (default 5000ms).
   */
  scheduleFlush(workspaceId) {
    this.dirtyWorkspaces.add(workspaceId);
    const existing = this.flushTimers.get(workspaceId);
    if (existing) clearTimeout(existing);

    const timer = setTimeout(() => {
      this.flushTimers.delete(workspaceId);
      this.flushWorkspace(workspaceId).catch((err) => {
        logger.error({ err, workspaceId }, 'Debounced PostgreSQL flush failed');
      });
    }, env.WRITE_BEHIND_DEBOUNCE_MS);

    if (typeof timer.unref === 'function') timer.unref();
    this.flushTimers.set(workspaceId, timer);
  }

  /**
   * Persists the current Redis workspace state into PostgreSQL immediately.
   */
  async flushWorkspace(workspaceId) {
    const existingTimer = this.flushTimers.get(workspaceId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.flushTimers.delete(workspaceId);
    }

    if (!this.dirtyWorkspaces.has(workspaceId)) return null;

    const redis = getRedis();
    const cached = await redis.get(stateKey(workspaceId));
    if (!cached) {
      this.dirtyWorkspaces.delete(workspaceId);
      return null;
    }

    const graph = JSON.parse(cached);
    this.dirtyWorkspaces.delete(workspaceId);

    const updated = await workspaceRepository.persistGraphSnapshot(workspaceId, graph);
    this.metrics.dbFlushes++;

    logger.debug(
      { workspaceId, dbFlushes: this.metrics.dbFlushes, redisWrites: this.metrics.redisWrites },
      'Flushed write-behind cache to PostgreSQL'
    );
    return updated;
  }

  /**
   * Called when all users disconnect from a room so idle rooms persist immediately.
   */
  async onRoomIdle(workspaceId) {
    if (this.dirtyWorkspaces.has(workspaceId)) {
      await this.flushWorkspace(workspaceId);
    }
  }

  /**
   * Flushes every dirty workspace on server shutdown.
   */
  async flushAll() {
    const ids = Array.from(this.dirtyWorkspaces);
    await Promise.all(ids.map((id) => this.flushWorkspace(id)));
  }

  async invalidateWorkspace(workspaceId, newGraph = null) {
    const existingTimer = this.flushTimers.get(workspaceId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.flushTimers.delete(workspaceId);
    }
    this.dirtyWorkspaces.delete(workspaceId);

    const redis = getRedis();
    if (newGraph) {
      await redis.set(stateKey(workspaceId), JSON.stringify(newGraph), 'EX', ROOM_TTL_SECONDS);
    } else {
      await redis.del(stateKey(workspaceId));
    }
    await redis.del(lwwKey(workspaceId));
  }

  getStats() {
    const { redisWrites, dbFlushes, mutationsReceived, mutationsMerged } = this.metrics;
    const writeReductionPercent =
      redisWrites > 0 ? Number((((redisWrites - dbFlushes) / redisWrites) * 100).toFixed(1)) : 0;
    return {
      redisWrites,
      dbFlushes,
      mutationsReceived,
      mutationsMerged,
      dirtyWorkspaces: this.dirtyWorkspaces.size,
      writeReductionPercent: Math.max(0, writeReductionPercent),
    };
  }
}

export const writeBehindCache = new WriteBehindCache();
