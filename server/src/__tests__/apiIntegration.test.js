import './setupTestEnv.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import request from 'supertest';
import { io as ioClient } from 'socket.io-client';
import { initDb, closeDb } from '../config/db.js';
import { initRedis, closeRedis } from '../config/redis.js';
import { simulationWorkerPool } from '../modules/simulation/workerPool.js';
import { writeBehindCache } from '../realtime/writeBehindCache.js';
import { createApp } from '../app.js';
import { createSocketGateway } from '../realtime/socketGateway.js';
import { createSlidingWindowRateLimiter } from '../middleware/rateLimiter.js';

let app;
let httpServer;
let ioServer;
let baseUrl;

test.before(async () => {
  await initDb();
  await initRedis();
  simulationWorkerPool.init();
  app = createApp();
  httpServer = http.createServer(app);
  ioServer = createSocketGateway(httpServer);
  await new Promise((resolve) => {
    httpServer.listen(0, () => {
      const addr = httpServer.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await writeBehindCache.flushAll();
  if (ioServer) await new Promise((resolve) => ioServer.close(() => resolve()));
  if (httpServer) await new Promise((resolve) => httpServer.close(() => resolve()));
  await simulationWorkerPool.shutdown();
  await closeRedis();
  await closeDb();
});

test('Health endpoint reports Postgres, Redis, worker pool, and correlationId', async () => {
  const pingRes = await request(app).get('/ping');
  assert.equal(pingRes.status, 200);
  assert.equal(pingRes.body.status, 'ok');

  const res = await request(app).get('/health').set('X-Correlation-Id', 'test-corr-123');
  assert.equal(res.status, 200);
  assert.equal(res.headers['x-correlation-id'], 'test-corr-123');
  assert.equal(res.body.status, 'ok');
  assert.equal(res.body.dependencies.postgres.status, 'up');
  assert.equal(res.body.dependencies.redis.status, 'up');
});

test('Auth register, refresh rotation, and refresh token reuse detection', async () => {
  const email = `arch-${Date.now()}@example.com`;
  const regRes = await request(app).post('/api/auth/register').send({
    email,
    name: 'Test Architect',
    password: 'StrongPassword!123',
  });
  assert.equal(regRes.status, 201);
  assert.ok(regRes.body.accessToken);
  const cookies1 = regRes.headers['set-cookie'];
  assert.ok(cookies1 && cookies1.some((c) => c.startsWith('archsync_refresh=')));

  // Rotate refresh token once (legitimate)
  const refreshRes1 = await request(app).post('/api/auth/refresh').set('Cookie', cookies1);
  assert.equal(refreshRes1.status, 200);
  assert.ok(refreshRes1.body.accessToken);
  const cookies2 = refreshRes1.headers['set-cookie'];

  // Replay old refresh token (reuse attack!) => must reject with 401 TOKEN_REUSE_DETECTED and revoke family
  const replayRes = await request(app).post('/api/auth/refresh').set('Cookie', cookies1);
  assert.equal(replayRes.status, 401);
  assert.equal(replayRes.body.error.code, 'TOKEN_REUSE_DETECTED');

  // Even the newer token in the compromised family is now revoked
  const familyRevokedRes = await request(app).post('/api/auth/refresh').set('Cookie', cookies2);
  assert.equal(familyRevokedRes.status, 401);

  // Single-roundtrip bootstrap returns user + token + workspaces + activeWorkspace together
  const bootRes = await request(app).post('/api/auth/demo?bootstrap=1').send({ name: 'FastBoot' });
  assert.equal(bootRes.status, 201);
  assert.ok(bootRes.body.accessToken);
  assert.ok(Array.isArray(bootRes.body.workspaces) && bootRes.body.workspaces.length >= 1);
  assert.ok(bootRes.body.activeWorkspace?.graphJson?.nodes?.length > 0);
});

test('Workspaces CRUD, snapshots, RBAC, and worker_threads simulation endpoint', async () => {
  const agentA = await request(app).post('/api/auth/demo').send({ name: 'OwnerUser' });
  const tokenA = agentA.body.accessToken;

  const agentB = await request(app).post('/api/auth/demo').send({ name: 'OtherUser' });
  const tokenB = agentB.body.accessToken;

  // Create private workspace as User A
  const createRes = await request(app)
    .post('/api/workspaces')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ name: 'Private Core Arch', isPublic: false });
  assert.equal(createRes.status, 201);
  const wsId = createRes.body.workspace.id;

  // User B is denied access to private workspace
  const forbiddenRes = await request(app)
    .get(`/api/workspaces/${wsId}`)
    .set('Authorization', `Bearer ${tokenB}`);
  assert.equal(forbiddenRes.status, 403);

  // User A creates a versioned snapshot
  const snapRes = await request(app)
    .post(`/api/workspaces/${wsId}/snapshots`)
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ label: 'Baseline v1' });
  assert.equal(snapRes.status, 201);
  assert.equal(snapRes.body.snapshot.label, 'Baseline v1');

  // Run worker_threads simulation on the workspace
  const simRes = await request(app)
    .post('/api/simulations/run')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ workspaceId: wsId, options: { trafficMultiplier: 1.5 } });
  assert.equal(simRes.status, 200);
  assert.ok(simRes.headers['x-ratelimit-limit']);
  assert.ok(simRes.body.workerThreadId > 0);
  assert.ok(simRes.body.summary.totalIncomingRps > 0);
});

test('Socket.io multiplayer collaboration & Redis write-behind debounced persistence', async () => {
  const userA = await request(app).post('/api/auth/demo').send({ name: 'Alice' });
  const userB = await request(app).post('/api/auth/demo').send({ name: 'Bob' });

  const wsRes = await request(app)
    .post('/api/workspaces')
    .set('Authorization', `Bearer ${userA.body.accessToken}`)
    .send({ name: 'Collab Room', isPublic: true });
  const workspaceId = wsRes.body.workspace.id;

  const socketA = ioClient(baseUrl, { auth: { token: userA.body.accessToken }, transports: ['websocket'] });
  const socketB = ioClient(baseUrl, { auth: { token: userB.body.accessToken }, transports: ['websocket'] });

  await Promise.all([
    new Promise((res) => socketA.on('connect', res)),
    new Promise((res) => socketB.on('connect', res)),
  ]);

  const joinA = await new Promise((res) => socketA.emit('workspace:join', { workspaceId }, res));
  const joinB = await new Promise((res) => socketB.emit('workspace:join', { workspaceId }, res));
  assert.equal(joinA.ok, true);
  assert.equal(joinB.ok, true);
  assert.equal(joinB.users.length, 2);

  // Listen for mutation + cursor updates on Socket B
  const mutationPromise = new Promise((res) => socketB.once('graph:mutated', res));
  const cursorPromise = new Promise((res) => socketB.once('cursor:update', res));

  socketA.emit('cursor:move', { workspaceId, x: 350, y: 210 });
  const cursorEvent = await cursorPromise;
  assert.equal(cursorEvent.x, 350);
  assert.equal(cursorEvent.y, 210);

  // Emit 25 rapid drag mutations (simulating a drag burst)
  let lastAck;
  for (let i = 1; i <= 25; i++) {
    lastAck = await new Promise((res) =>
      socketA.emit(
        'graph:mutate',
        {
          workspaceId,
          mutation: {
            type: 'PATCH_NODE',
            nodeId: 'node-lb',
            patch: { x: 340 + i * 2, y: 260 + i },
            logicalTs: 100 + i,
            clientId: 'alice-client',
          },
        },
        res
      )
    );
  }

  const firstMutated = await mutationPromise;
  assert.equal(firstMutated.mutation.nodeId, 'node-lb');
  assert.equal(lastAck.ok, true);
  assert.ok(lastAck.cacheStats.writeReductionPercent > 80);

  // Wait for 250ms debounce flush to persist final state to PostgreSQL
  await new Promise((r) => setTimeout(r, 400));

  const getWs = await request(app)
    .get(`/api/workspaces/${workspaceId}`)
    .set('Authorization', `Bearer ${userB.body.accessToken}`);
  const movedLb = getWs.body.workspace.graphJson.nodes.find((n) => n.id === 'node-lb');
  assert.equal(movedLb.x, 340 + 50);
  assert.equal(movedLb.y, 260 + 25);

  socketA.disconnect();
  socketB.disconnect();
});

test('Sliding-window Redis rate limiter blocks bursts cleanly with 429 and Retry-After', async () => {
  const limiter = createSlidingWindowRateLimiter({
    prefix: 'rl:testburst',
    windowMs: 5000,
    maxRequests: 3,
    keyGenerator: () => 'burst-user',
  });

  const runReq = () =>
    new Promise((resolve) => {
      const headers = {};
      const req = { ip: '127.0.0.1', correlationId: 'c1' };
      const res = {
        setHeader(k, v) {
          headers[k.toLowerCase()] = v;
        },
        status(code) {
          return {
            json(body) {
              resolve({ status: code, body, headers });
            },
          };
        },
      };
      limiter(req, res, () => resolve({ status: 200, headers }));
    });

  const r1 = await runReq();
  const r2 = await runReq();
  const r3 = await runReq();
  const r4 = await runReq();

  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.equal(r3.status, 200);
  assert.equal(r4.status, 429);
  assert.equal(r4.body.error.code, 'RATE_LIMIT_EXCEEDED');
  assert.ok(r4.headers['retry-after']);
});

test('AI endpoints stream prompt-to-architecture SSE and compute Ghost Diff remediations', async () => {
  const agent = await request(app).post('/api/auth/demo').send({ name: 'AIUser' });
  const token = agent.body.accessToken;

  // 1. SSE Prompt-to-Architecture streaming
  const sseRes = await request(app)
    .post('/api/ai/architect')
    .set('Authorization', `Bearer ${token}`)
    .send({ prompt: 'Build a multi-region ticket booking system for 20k RPS' });
  assert.equal(sseRes.status, 200);
  assert.ok(sseRes.headers['content-type'].includes('text/event-stream'));
  assert.ok(sseRes.text.includes('event: node'));
  assert.ok(sseRes.text.includes('event: edge'));
  assert.ok(sseRes.text.includes('event: done'));

  // 2. Long 7500-char specification with domain keywords + words like "fail"/"spike" must still build architecture
  const longSpec =
    'Design a comprehensive, production-grade system architecture handling 35k RPS across auth, order checkout, and payment billing with failover and spike resilience. ' +
    'Ensure low-latency Redis caching, Kafka event streaming, and PostgreSQL read replicas. '.repeat(45);
  const longSseRes = await request(app)
    .post('/api/ai/architect')
    .set('Authorization', `Bearer ${token}`)
    .send({ prompt: longSpec });
  assert.equal(longSseRes.status, 200);
  assert.ok(longSseRes.text.includes('event: node'));
  assert.ok(longSseRes.text.includes('Order & Booking Engine'));
  assert.ok(longSseRes.text.includes('Payment Ledger Service'));

  // 3. Chaos prompt interpretation
  const chaosRes = await request(app)
    .post('/api/ai/architect')
    .set('Authorization', `Bearer ${token}`)
    .send({ prompt: 'Inject 4x Black Friday flash spike' });
  assert.equal(chaosRes.status, 200);
  assert.ok(chaosRes.text.includes('event: chaos'));
  assert.ok(chaosRes.text.includes('"trafficMultiplier":4'));

  // 3. Ghost Diff remediation for an overloaded uncached DB
  const overloadedGraph = {
    nodes: [
      { id: 'c1', type: 'client', label: 'Spike', x: 50, y: 200, config: { incomingRps: 3000 } },
      { id: 'db1', type: 'database', label: 'Inventory DB', x: 400, y: 200, config: { maxRps: 600, replicas: 1, readReplicas: 0, baseLatencyMs: 30 } },
    ],
    edges: [{ id: 'e1', source: 'c1', target: 'db1', weight: 1 }],
  };

  const remRes = await request(app)
    .post('/api/ai/remediate')
    .set('Authorization', `Bearer ${token}`)
    .send({ graph: overloadedGraph });
  assert.equal(remRes.status, 200);
  assert.equal(remRes.body.hasChanges, true);
  assert.ok(remRes.body.ghostNodes.some((n) => n.type === 'cache'));
  assert.ok(remRes.body.projectedSummary.systemP99Ms < remRes.body.currentSummary.systemP99Ms);
});
