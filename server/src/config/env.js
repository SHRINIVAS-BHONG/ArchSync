import 'dotenv/config';
import { z } from 'zod';
import os from 'node:os';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().default('postgresql://archsync:archsync_dev@localhost:5432/archsync'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  JWT_ACCESS_SECRET: z
    .string()
    .min(16)
    .default('archsync_dev_access_secret_min_32_chars_long_2026'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16)
    .default('archsync_dev_refresh_secret_min_32_chars_long_2026'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(7),
  WRITE_BEHIND_DEBOUNCE_MS: z.coerce.number().int().min(100).default(5000),
  SIMULATION_POOL_SIZE: z.coerce
    .number()
    .int()
    .min(1)
    .max(16)
    .default(Math.max(2, Math.min(4, os.cpus().length - 1))),
  SIMULATION_TIMEOUT_MS: z.coerce.number().int().min(500).default(5000),
  EMBEDDED_DEV_STORE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  PGLITE_DATA_DIR: z.string().optional(),
  RENDER_EXTERNAL_URL: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

export function getAllowedOrigins() {
  const origins = env.CLIENT_ORIGIN.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (env.RENDER_EXTERNAL_URL && !origins.includes(env.RENDER_EXTERNAL_URL)) {
    origins.push(env.RENDER_EXTERNAL_URL);
  }
  return origins;
}
