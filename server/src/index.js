import http from 'node:http';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { initDb, closeDb } from './config/db.js';
import { initRedis, closeRedis } from './config/redis.js';
import { simulationWorkerPool } from './modules/simulation/workerPool.js';
import { writeBehindCache } from './realtime/writeBehindCache.js';
import { createSocketGateway } from './realtime/socketGateway.js';
import { createApp } from './app.js';

async function bootstrap() {
  await initDb();
  await initRedis();
  simulationWorkerPool.init();

  const app = createApp();
  const httpServer = http.createServer(app);
  const io = createSocketGateway(httpServer);

  httpServer.listen(env.PORT, () => {
    logger.info(
      {
        port: env.PORT,
        embeddedDevStore: Boolean(env.EMBEDDED_DEV_STORE),
        workerPoolSize: env.SIMULATION_POOL_SIZE,
      },
      `ArchSync server listening on http://localhost:${env.PORT}`
    );
  });

  let shuttingDown = false;
  async function gracefulShutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Graceful shutdown started');

    try {
      await writeBehindCache.flushAll();
      await new Promise((resolve) => io.close(() => resolve()));
      await new Promise((resolve) => httpServer.close(() => resolve()));
      await simulationWorkerPool.shutdown();
      await closeRedis();
      await closeDb();
      logger.info('Graceful shutdown completed');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Error during graceful shutdown');
      process.exit(1);
    }
  }

  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.fatal({ err }, 'Failed to start ArchSync server');
  process.exit(1);
});
