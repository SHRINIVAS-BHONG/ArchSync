import { getRedis } from '../config/redis.js';

function presenceKey(workspaceId) {
  return `archsync:ws:${workspaceId}:presence`;
}

export const presenceManager = {
  async joinRoom(workspaceId, socketId, user) {
    const redis = getRedis();
    const entry = JSON.stringify({
      socketId,
      userId: user.id,
      name: user.name,
      avatarColor: user.avatarColor || '#38bdf8',
      joinedAt: Date.now(),
    });
    await redis.hset(presenceKey(workspaceId), socketId, entry);
    await redis.expire(presenceKey(workspaceId), 3600);
    return this.getRoomUsers(workspaceId);
  },

  async leaveRoom(workspaceId, socketId) {
    const redis = getRedis();
    await redis.hdel(presenceKey(workspaceId), socketId);
    return this.getRoomUsers(workspaceId);
  },

  async getRoomUsers(workspaceId) {
    const redis = getRedis();
    const rawMap = await redis.hgetall(presenceKey(workspaceId));
    const users = [];
    for (const raw of Object.values(rawMap)) {
      try {
        users.push(JSON.parse(raw));
      } catch {
        // ignore malformed entry
      }
    }
    return users;
  },
};
