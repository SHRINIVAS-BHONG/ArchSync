import { AsyncLocalStorage } from 'node:async_hooks';
import pino from 'pino';
import { env } from './env.js';

export const correlationStorage = new AsyncLocalStorage();

export function getCorrelationId() {
  return correlationStorage.getStore()?.correlationId;
}

export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.NODE_ENV === 'production' ? 'info' : 'debug',
  base: {
    service: 'archsync-server',
    env: env.NODE_ENV,
  },
  mixin() {
    const correlationId = getCorrelationId();
    return correlationId ? { correlationId } : {};
  },
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', 'password', 'passwordHash'],
    censor: '[REDACTED]',
  },
  timestamp: pino.stdTimeFunctions.isoTime,
});
