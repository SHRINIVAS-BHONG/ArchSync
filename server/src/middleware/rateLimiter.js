import crypto from 'node:crypto';
import { getRedis } from '../config/redis.js';
import { logger } from '../config/logger.js';

/**
 * Redis-backed Sliding-Window Rate Limiter using Sorted Sets (ZSET).
 * Eliminates boundary-burst spikes present in fixed-window counters.
 */
export function createSlidingWindowRateLimiter({
  prefix = 'rl',
  windowMs = 60_000,
  maxRequests = 60,
  keyGenerator = (req) => req.user?.id || req.ip || 'anonymous',
}) {
  return async function slidingWindowRateLimiter(req, res, next) {
    try {
      const redis = getRedis();
      const now = Date.now();
      const windowStart = now - windowMs;
      const member = `${now}:${crypto.randomUUID()}`;
      const key = `archsync:${prefix}:${keyGenerator(req)}`;

      const results = await redis
        .multi()
        .zremrangebyscore(key, '-inf', windowStart)
        .zadd(key, now, member)
        .zcard(key)
        .pexpire(key, windowMs)
        .exec();

      const currentCount = Number(results?.[2]?.[1] ?? 0);
      const remaining = Math.max(0, maxRequests - currentCount);
      const resetEpochSec = Math.ceil((now + windowMs) / 1000);

      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(remaining));
      res.setHeader('X-RateLimit-Reset', String(resetEpochSec));

      if (currentCount > maxRequests) {
        // Remove the tentative request so denied bursts do not extend lockout unfairly
        await redis.zrem(key, member);
        res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
        return res.status(429).json({
          error: {
            code: 'RATE_LIMIT_EXCEEDED',
            message: `Rate limit exceeded. Max ${maxRequests} requests per ${Math.round(windowMs / 1000)}s window.`,
            correlationId: req.correlationId,
          },
        });
      }

      next();
    } catch (err) {
      // Fail open on transient Redis issues rather than breaking all traffic, while logging
      logger.warn({ err }, 'Rate limiter failed open due to Redis error');
      next();
    }
  };
}
