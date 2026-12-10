import { Worker } from 'node:worker_threads';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKER_FILE = path.resolve(__dirname, '../../workers/trafficSimulator.worker.js');

/**
 * Fixed-size Node.js worker_threads pool that keeps the main Event Loop unblocked
 * during CPU-intensive discrete-event traffic simulations.
 */
class SimulationWorkerPool {
  constructor(size = env.SIMULATION_POOL_SIZE) {
    this.size = size;
    this.workers = [];
    this.idleWorkers = [];
    this.taskQueue = [];
    this.activeTasks = new Map();
    this.shuttingDown = false;
    this.completedCount = 0;
  }

  init() {
    if (this.workers.length > 0) return;
    this.shuttingDown = false;
    for (let i = 0; i < this.size; i++) {
      this._spawnWorker();
    }
    logger.info({ poolSize: this.size }, 'Simulation worker_threads pool initialized');
  }

  _spawnWorker() {
    const worker = new Worker(WORKER_FILE);
    const meta = { worker, busy: false, currentTaskId: null };

    worker.on('message', (msg) => {
      const pending = this.activeTasks.get(msg.taskId);
      if (!pending) return;

      clearTimeout(pending.timer);
      this.activeTasks.delete(msg.taskId);
      meta.busy = false;
      meta.currentTaskId = null;
      this.completedCount++;

      if (msg.ok) {
        pending.resolve(msg.result);
      } else {
        pending.reject(new Error(msg.error || 'Simulation worker failed'));
      }

      this._releaseWorker(meta);
    });

    worker.on('error', (err) => {
      logger.error({ err, threadId: worker.threadId }, 'Worker thread crashed');
      this._handleWorkerExit(meta, err);
    });

    worker.on('exit', (code) => {
      if (!this.shuttingDown && code !== 0) {
        logger.warn({ code, threadId: worker.threadId }, 'Worker thread exited unexpectedly, respawning');
        this._handleWorkerExit(meta, new Error(`Worker exited with code ${code}`));
      }
    });

    this.workers.push(meta);
    this.idleWorkers.push(meta);
  }

  _handleWorkerExit(meta, err) {
    if (meta.currentTaskId) {
      const pending = this.activeTasks.get(meta.currentTaskId);
      if (pending) {
        clearTimeout(pending.timer);
        this.activeTasks.delete(meta.currentTaskId);
        pending.reject(err);
      }
    }
    this.workers = this.workers.filter((w) => w !== meta);
    this.idleWorkers = this.idleWorkers.filter((w) => w !== meta);
    if (!this.shuttingDown) {
      this._spawnWorker();
      this._drainQueue();
    }
  }

  _releaseWorker(meta) {
    if (this.shuttingDown) return;
    this.idleWorkers.push(meta);
    this._drainQueue();
  }

  _drainQueue() {
    while (this.idleWorkers.length > 0 && this.taskQueue.length > 0) {
      const meta = this.idleWorkers.shift();
      const task = this.taskQueue.shift();
      this._dispatch(meta, task);
    }
  }

  _dispatch(meta, task) {
    meta.busy = true;
    meta.currentTaskId = task.taskId;
    const timer = setTimeout(() => {
      if (this.activeTasks.has(task.taskId)) {
        this.activeTasks.delete(task.taskId);
        task.reject(new Error(`Simulation timed out after ${env.SIMULATION_TIMEOUT_MS}ms`));
        meta.worker.terminate().catch(() => {});
      }
    }, env.SIMULATION_TIMEOUT_MS);

    this.activeTasks.set(task.taskId, {
      resolve: task.resolve,
      reject: task.reject,
      timer,
    });

    meta.worker.postMessage({ taskId: task.taskId, payload: task.payload });
  }

  run(payload) {
    if (this.workers.length === 0) {
      this.init();
    }
    return new Promise((resolve, reject) => {
      const task = {
        taskId: crypto.randomUUID(),
        payload,
        resolve,
        reject,
      };
      if (this.idleWorkers.length > 0) {
        const meta = this.idleWorkers.shift();
        this._dispatch(meta, task);
      } else {
        this.taskQueue.push(task);
      }
    });
  }

  getStats() {
    return {
      poolSize: this.workers.length,
      idleWorkers: this.idleWorkers.length,
      queuedTasks: this.taskQueue.length,
      activeTasks: this.activeTasks.size,
      completedSimulations: this.completedCount,
    };
  }

  async shutdown() {
    this.shuttingDown = true;
    for (const pending of this.activeTasks.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('Worker pool shutting down'));
    }
    this.activeTasks.clear();
    this.taskQueue = [];
    await Promise.all(this.workers.map((m) => m.worker.terminate()));
    this.workers = [];
    this.idleWorkers = [];
  }
}

export const simulationWorkerPool = new SimulationWorkerPool();
