import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import { env, getAllowedOrigins } from './config/env.js';
import { logger } from './config/logger.js';
import { checkDbHealth } from './config/db.js';
import { checkRedisHealth } from './config/redis.js';
import { correlationIdMiddleware } from './middleware/correlationId.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { workspaceRoutes } from './modules/workspace/workspace.routes.js';
import { simulationRoutes } from './modules/simulation/simulation.routes.js';
import { aiRoutes } from './modules/ai/ai.routes.js';
import { simulationWorkerPool } from './modules/simulation/workerPool.js';
import { writeBehindCache } from './realtime/writeBehindCache.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST_DIR = path.resolve(__dirname, '../../client/dist');

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'", 'ws:', 'wss:'],
        },
      },
    })
  );
  app.use(
    cors({
      origin: getAllowedOrigins(),
      credentials: true,
    })
  );
  app.use(
    compression({
      // Do not buffer SSE streams
      filter: (req, res) => {
        if (req.path.startsWith('/api/ai/architect')) return false;
        return compression.filter(req, res);
      },
    })
  );
  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());
  app.use(correlationIdMiddleware);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.correlationId,
      autoLogging: {
        ignore: (req) => req.url === '/health' || req.url === '/ping',
      },
    })
  );

  // Lightweight keep-alive probe for Render (avoids waking Neon Postgres compute hours when idle)
  app.get('/ping', (_req, res) => {
    res.status(200).json({ status: 'ok', uptimeSec: Math.round(process.uptime()) });
  });

  app.get('/health', async (_req, res) => {
    const [db, redis] = await Promise.all([checkDbHealth(), checkRedisHealth()]);
    const healthy = db.status === 'up' && redis.status === 'up';

    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      dependencies: {
        postgres: db,
        redis,
      },
      workerPool: simulationWorkerPool.getStats(),
      writeBehindCache: writeBehindCache.getStats(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/workspaces', workspaceRoutes);
  app.use('/api/simulations', simulationRoutes);
  app.use('/api/ai', aiRoutes);

  // Single-origin production SPA serving with 1y immutable hashed assets + no-cache HTML
  if (env.NODE_ENV === 'production' && fs.existsSync(CLIENT_DIST_DIR)) {
    app.use(
      '/assets',
      express.static(path.join(CLIENT_DIST_DIR, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(
      express.static(CLIENT_DIST_DIR, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get(/^(?!\/(?:api|health|ping|socket\.io)(?:\/|$)).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
