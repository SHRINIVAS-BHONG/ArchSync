import Redis from 'ioredis';
import { EventEmitter } from 'node:events';
import { env } from './env.js';
import { logger } from './logger.js';

/**
 * In-memory Redis subset for EMBEDDED_DEV_STORE / unit tests when Redis server isn't running.
 * Implements the exact commands used by ArchSync (strings, hashes, sets, sorted sets, TTLs, ping).
 */
class EmbeddedRedisClient extends EventEmitter {
  constructor(sharedStore = null) {
    super();
    this.store = sharedStore || new Map();
    this.ttls = new Map();
    this.status = 'ready';
  }

  _isExpired(key) {
    const exp = this.ttls.get(key);
    if (exp && Date.now() > exp) {
      this.store.delete(key);
      this.ttls.delete(key);
      return true;
    }
    return false;
  }

  async ping() {
    return 'PONG';
  }

  async get(key) {
    if (this._isExpired(key)) return null;
    const val = this.store.get(key);
    return typeof val === 'string' ? val : null;
  }

  async set(key, value, ...args) {
    this.store.set(key, String(value));
    for (let i = 0; i < args.length; i += 2) {
      const flag = String(args[i]).toUpperCase();
      const ttlVal = Number(args[i + 1]);
      if (flag === 'EX' && Number.isFinite(ttlVal)) {
        this.ttls.set(key, Date.now() + ttlVal * 1000);
      } else if (flag === 'PX' && Number.isFinite(ttlVal)) {
        this.ttls.set(key, Date.now() + ttlVal);
      }
    }
    return 'OK';
  }

  async del(...keys) {
    let count = 0;
    for (const k of keys) {
      this.ttls.delete(k);
      if (this.store.delete(k)) count++;
    }
    return count;
  }

  async expire(key, seconds) {
    if (!this.store.has(key)) return 0;
    this.ttls.set(key, Date.now() + seconds * 1000);
    return 1;
  }

  async pexpire(key, ms) {
    if (!this.store.has(key)) return 0;
    this.ttls.set(key, Date.now() + ms);
    return 1;
  }

  _getHash(key) {
    if (this._isExpired(key)) return null;
    let map = this.store.get(key);
    if (!(map instanceof Map)) {
      map = new Map();
      this.store.set(key, map);
    }
    return map;
  }

  async hget(key, field) {
    if (this._isExpired(key)) return null;
    const map = this.store.get(key);
    if (!(map instanceof Map)) return null;
    return map.get(field) ?? null;
  }

  async hset(key, ...args) {
    const map = this._getHash(key);
    let added = 0;
    if (args.length === 1 && typeof args[0] === 'object') {
      for (const [f, v] of Object.entries(args[0])) {
        if (!map.has(f)) added++;
        map.set(f, String(v));
      }
    } else {
      for (let i = 0; i < args.length; i += 2) {
        const f = String(args[i]);
        const v = String(args[i + 1]);
        if (!map.has(f)) added++;
        map.set(f, v);
      }
    }
    return added;
  }

  async hgetall(key) {
    if (this._isExpired(key)) return {};
    const map = this.store.get(key);
    if (!(map instanceof Map)) return {};
    return Object.fromEntries(map.entries());
  }

  async hdel(key, ...fields) {
    const map = this.store.get(key);
    if (!(map instanceof Map)) return 0;
    let deleted = 0;
    for (const f of fields) {
      if (map.delete(f)) deleted++;
    }
    return deleted;
  }

  async sadd(key, ...members) {
    if (this._isExpired(key)) this.store.delete(key);
    let set = this.store.get(key);
    if (!(set instanceof Set)) {
      set = new Set();
      this.store.set(key, set);
    }
    let added = 0;
    for (const m of members) {
      if (!set.has(String(m))) {
        set.add(String(m));
        added++;
      }
    }
    return added;
  }

  async srem(key, ...members) {
    const set = this.store.get(key);
    if (!(set instanceof Set)) return 0;
    let removed = 0;
    for (const m of members) {
      if (set.delete(String(m))) removed++;
    }
    return removed;
  }

  async smembers(key) {
    if (this._isExpired(key)) return [];
    const set = this.store.get(key);
    return set instanceof Set ? Array.from(set) : [];
  }

  _getZSet(key) {
    if (this._isExpired(key)) this.store.delete(key);
    let zmap = this.store.get(key);
    if (!(zmap instanceof Map)) {
      zmap = new Map();
      this.store.set(key, zmap);
    }
    return zmap;
  }

  async zadd(key, score, member) {
    const zmap = this._getZSet(key);
    const existed = zmap.has(String(member));
    zmap.set(String(member), Number(score));
    return existed ? 0 : 1;
  }

  async zrem(key, ...members) {
    const zmap = this.store.get(key);
    if (!(zmap instanceof Map)) return 0;
    let removed = 0;
    for (const m of members) {
      if (zmap.delete(String(m))) removed++;
    }
    return removed;
  }

  async zremrangebyscore(key, min, max) {
    const zmap = this._getZSet(key);
    const minNum = min === '-inf' ? -Infinity : Number(min);
    const maxNum = max === '+inf' ? Infinity : Number(max);
    let removed = 0;
    for (const [member, score] of zmap.entries()) {
      if (score >= minNum && score <= maxNum) {
        zmap.delete(member);
        removed++;
      }
    }
    return removed;
  }

  async zcard(key) {
    if (this._isExpired(key)) return 0;
    const zmap = this.store.get(key);
    return zmap instanceof Map ? zmap.size : 0;
  }

  duplicate() {
    return new EmbeddedRedisClient(this.store);
  }

  multi() {
    const queue = [];
    const self = this;
    const chain = {
      zremrangebyscore(key, min, max) {
        queue.push(() => self.zremrangebyscore(key, min, max));
        return chain;
      },
      zadd(key, score, member) {
        queue.push(() => self.zadd(key, score, member));
        return chain;
      },
      zcard(key) {
        queue.push(() => self.zcard(key));
        return chain;
      },
      pexpire(key, ms) {
        queue.push(() => self.pexpire(key, ms));
        return chain;
      },
      hset(key, ...args) {
        queue.push(() => self.hset(key, ...args));
        return chain;
      },
      async exec() {
        const results = [];
        for (const fn of queue) {
          try {
            const val = await fn();
            results.push([null, val]);
          } catch (err) {
            results.push([err, null]);
          }
        }
        return results;
      },
    };
    return chain;
  }

  pipeline() {
    return this.multi();
  }

  async quit() {
    this.status = 'end';
    return 'OK';
  }
}

let primaryClient = null;
let pubClient = null;
let subClient = null;

export async function initRedis() {
  if (primaryClient) return { primary: primaryClient, pub: pubClient, sub: subClient };

  if (env.EMBEDDED_DEV_STORE) {
    primaryClient = new EmbeddedRedisClient();
    pubClient = primaryClient.duplicate();
    subClient = primaryClient.duplicate();
    logger.info({ mode: 'embedded-memory' }, 'Redis initialized (embedded dev adapter)');
    return { primary: primaryClient, pub: pubClient, sub: subClient };
  }

  const isTls = env.REDIS_URL.startsWith('rediss://');
  const baseOptions = {
    enableReadyCheck: !isTls,
    family: 0,
    ...(isTls ? { tls: { rejectUnauthorized: false } } : {}),
    retryStrategy(times) {
      return Math.min(times * 100, 3000);
    },
  };

  primaryClient = new Redis(env.REDIS_URL, {
    ...baseOptions,
    maxRetriesPerRequest: 3,
  });
  pubClient = new Redis(env.REDIS_URL, {
    ...baseOptions,
    maxRetriesPerRequest: null,
  });
  subClient = new Redis(env.REDIS_URL, {
    ...baseOptions,
    maxRetriesPerRequest: null,
  });

  for (const [label, client] of [
    ['primary', primaryClient],
    ['pub', pubClient],
    ['sub', subClient],
  ]) {
    client.on('error', (err) => {
      logger.error({ err, client: label }, 'Redis client error');
    });
  }

  await Promise.all([
    primaryClient.ping(),
    pubClient.ping(),
    subClient.ping(),
  ]);

  logger.info({ mode: 'redis' }, 'Redis initialized (primary, pub, sub)');
  return { primary: primaryClient, pub: pubClient, sub: subClient };
}

export function getRedis() {
  if (!primaryClient) {
    throw new Error('Redis not initialized. Call initRedis() first.');
  }
  return primaryClient;
}

export function getRedisPubSub() {
  if (!pubClient || !subClient) {
    throw new Error('Redis pub/sub clients not initialized.');
  }
  return { pubClient, subClient };
}

export async function checkRedisHealth() {
  const start = performance.now();
  try {
    const redis = getRedis();
    const pong = await redis.ping();
    return {
      status: pong === 'PONG' ? 'up' : 'down',
      mode: env.EMBEDDED_DEV_STORE ? 'embedded-memory' : 'redis',
      latencyMs: Number((performance.now() - start).toFixed(2)),
    };
  } catch (err) {
    return {
      status: 'down',
      mode: env.EMBEDDED_DEV_STORE ? 'embedded-memory' : 'redis',
      latencyMs: Number((performance.now() - start).toFixed(2)),
      error: err.message,
    };
  }
}

export async function closeRedis() {
  await Promise.all([
    primaryClient?.quit?.(),
    pubClient?.quit?.(),
    subClient?.quit?.(),
  ]);
  primaryClient = null;
  pubClient = null;
  subClient = null;
}
