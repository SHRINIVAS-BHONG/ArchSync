import crypto from 'node:crypto';
import { correlationStorage } from '../config/logger.js';

export function correlationIdMiddleware(req, res, next) {
  const incoming = req.headers['x-correlation-id'];
  const correlationId =
    typeof incoming === 'string' && incoming.trim().length > 0 && incoming.length <= 128
      ? incoming.trim()
      : crypto.randomUUID();

  req.correlationId = correlationId;
  res.setHeader('X-Correlation-Id', correlationId);

  correlationStorage.run({ correlationId }, () => {
    next();
  });
}
