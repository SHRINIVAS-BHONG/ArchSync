import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import { env } from './config/env.js';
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

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: env.CLIENT_ORIGIN.split(',').map((s) => s.trim()),
      credentials: true,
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
        ignore: (req) => req.url === '/health',
      },
    })
  );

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

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
