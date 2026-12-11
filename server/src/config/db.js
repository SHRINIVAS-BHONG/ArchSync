import pg from 'pg';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { env } from './env.js';
import { logger } from './logger.js';
import * as schema from './db.schema.js';

const { Pool } = pg;

let dbInstance = null;
let poolInstance = null;
let pgliteInstance = null;

const INIT_DDL = `
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) NOT NULL,
  name VARCHAR(120) NOT NULL,
  password_hash TEXT NOT NULL,
  avatar_color VARCHAR(16) NOT NULL DEFAULT '#38bdf8',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_idx ON users (email);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash VARCHAR(128) NOT NULL,
  family_id UUID NOT NULL,
  revoked_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS refresh_tokens_hash_idx ON refresh_tokens (token_hash);
CREATE INDEX IF NOT EXISTS refresh_tokens_family_idx ON refresh_tokens (family_id);

CREATE TABLE IF NOT EXISTS workspaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(160) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  graph_json JSONB NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS workspaces_owner_idx ON workspaces (owner_id);

CREATE TABLE IF NOT EXISTS workspace_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(24) NOT NULL DEFAULT 'editor',
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS workspace_members_unique_idx ON workspace_members (workspace_id, user_id);

CREATE TABLE IF NOT EXISTS architecture_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  label VARCHAR(160) NOT NULL,
  graph_json JSONB NOT NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS snapshots_workspace_version_idx ON architecture_snapshots (workspace_id, version);
`;

export async function initDb() {
  if (dbInstance) return dbInstance;

  if (env.EMBEDDED_DEV_STORE) {
    const dataDir = env.PGLITE_DATA_DIR || (env.NODE_ENV === 'test' ? undefined : './.pglite');
    pgliteInstance = new PGlite(dataDir);
    await pgliteInstance.waitReady;
    await pgliteInstance.exec(INIT_DDL);
    dbInstance = drizzlePglite(pgliteInstance, { schema });
    logger.info({ mode: 'pglite', dataDir: dataDir || 'memory' }, 'Database initialized (embedded PostgreSQL)');
    return dbInstance;
  }

  const requiresSsl =
    env.DATABASE_URL.includes('sslmode=require') || env.DATABASE_URL.includes('neon.tech');

  poolInstance = new Pool({
    connectionString: env.DATABASE_URL,
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
    ...(requiresSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  });

  poolInstance.on('error', (err) => {
    logger.error({ err }, 'Unexpected PostgreSQL pool error');
  });

  await poolInstance.query(INIT_DDL);
  dbInstance = drizzlePg(poolInstance, { schema });
  logger.info({ mode: 'postgres' }, 'Database initialized (PostgreSQL pool)');
  return dbInstance;
}

export function getDb() {
  if (!dbInstance) {
    throw new Error('Database not initialized. Call initDb() first.');
  }
  return dbInstance;
}

export async function checkDbHealth() {
  const start = performance.now();
  try {
    const db = getDb();
    await db.execute(sql`SELECT 1`);
    return {
      status: 'up',
      mode: env.EMBEDDED_DEV_STORE ? 'embedded-pglite' : 'postgresql',
      latencyMs: Number((performance.now() - start).toFixed(2)),
    };
  } catch (err) {
    return {
      status: 'down',
      mode: env.EMBEDDED_DEV_STORE ? 'embedded-pglite' : 'postgresql',
      latencyMs: Number((performance.now() - start).toFixed(2)),
      error: err.message,
    };
  }
}

export async function closeDb() {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
  }
  if (pgliteInstance) {
    await pgliteInstance.close();
    pgliteInstance = null;
  }
  dbInstance = null;
}
