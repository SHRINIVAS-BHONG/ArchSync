import { spawn } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const procs = [
  {
    name: 'server',
    cwd: path.join(rootDir, 'server'),
    args: ['--watch', 'src/index.js'],
    color: '\x1b[36m',
  },
  {
    name: 'client',
    cwd: path.join(rootDir, 'client'),
    args: [path.join(rootDir, 'node_modules/vite/bin/vite.js')],
    color: '\x1b[35m',
  },
];

const children = [];

for (const p of procs) {
  const child = spawn(process.execPath, p.args, {
    cwd: p.cwd,
    stdio: ['inherit', 'pipe', 'pipe'],
    env: {
      ...process.env,
      EMBEDDED_DEV_STORE: process.env.EMBEDDED_DEV_STORE ?? 'true',
    },
  });

  const prefix = `${p.color}[${p.name}]\x1b[0m `;
  child.stdout.on('data', (chunk) => {
    for (const line of chunk.toString().split('\n')) {
      if (line.trim()) process.stdout.write(prefix + line + '\n');
    }
  });
  child.stderr.on('data', (chunk) => {
    for (const line of chunk.toString().split('\n')) {
      if (line.trim()) process.stderr.write(prefix + line + '\n');
    }
  });
  child.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      console.error(`${prefix}exited with code ${code}`);
    }
  });
  children.push(child);
}

function shutdown() {
  for (const c of children) {
    try {
      c.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
