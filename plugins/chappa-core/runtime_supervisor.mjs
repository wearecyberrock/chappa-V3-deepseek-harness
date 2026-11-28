/**
 * Cross-platform zero-root Runtime Supervisor for Chappa V3's full upstream apps:
 *   - Full God's Eye View (wearecyberrock/gods-eye-view: photorealistic 3D Cesium globe + 30 MCP tools)
 *   - Full Vigil AI SOC (wearecyberrock/vigil: FastAPI + React SOC console + 35 MCP tools)
 *   - Local zero-root PostgreSQL & Redis stores (~/.chappa/pgdata, ~/.chappa/redis)
 *
 * Works on Ubuntu/Linux, macOS, and Windows (including WSL) with zero external npm dependencies.
 *
 * @module @chappa/core/runtime_supervisor
 */

import { execFileSync, spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chappaHomeDir } from './hud_bus.mjs';

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url));
const PLUGINS_ROOT = path.resolve(PLUGIN_DIR, '..');

export const SERVICE_DEFAULTS = Object.freeze({
  pgHost: process.env.CHAPPA_PG_HOST || '127.0.0.1',
  pgPort: Number(process.env.CHAPPA_PG_PORT || 15432),
  pgDb: process.env.CHAPPA_PG_DB || 'deeptempo_soc',
  pgUser: process.env.CHAPPA_PG_USER || 'deeptempo',
  pgPassword: process.env.CHAPPA_PG_PASSWORD || 'deeptempo_secure_password_change_me',
  redisHost: process.env.CHAPPA_REDIS_HOST || '127.0.0.1',
  redisPort: Number(process.env.CHAPPA_REDIS_PORT || 16379),
  vigilHost: process.env.CHAPPA_VIGIL_HOST || '127.0.0.1',
  vigilPort: Number(process.env.CHAPPA_VIGIL_PORT || 16987),
  godsEyeHost: process.env.CHAPPA_GODSEYE_HOST || '127.0.0.1',
  godsEyePort: Number(process.env.CHAPPA_GODSEYE_PORT || 14173),
});

function logsDir() {
  const dir = path.join(chappaHomeDir(), 'logs');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function whichBin(name) {
  const pathEnv = process.env.PATH || '';
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const full = path.join(dir, `${name}${ext}`);
      if (existsSync(full)) return full;
    }
  }
  return null;
}

function findPgBin(name) {
  const direct = whichBin(name);
  if (direct) return direct;
  const roots = ['/usr/lib/postgresql', '/opt/homebrew/opt', '/usr/local/opt'];
  for (const r of roots) {
    if (!existsSync(r)) continue;
    try {
      const entries = readdirSync(r).sort().reverse();
      for (const e of entries) {
        const candidate = path.join(r, e, 'bin', name);
        if (existsSync(candidate)) return candidate;
      }
    } catch {
      // Unreadable system directory; continue probing.
    }
  }
  return null;
}

/**
 * Probe whether a loopback TCP port is accepting connections.
 * @param {string} host
 * @param {number} port
 * @param {number} [timeoutMs]
 * @returns {Promise<boolean>}
 */
export function tcpOpen(host, port, timeoutMs = 300) {
  return new Promise((resolve) => {
    const sock = net.createConnection({ host, port });
    const done = (ok) => {
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(timeoutMs);
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
    sock.once('timeout', () => done(false));
  });
}

/**
 * Probe whether an HTTP loopback endpoint returns < 500.
 * @param {string} url
 * @param {number} [timeoutMs]
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<boolean>}
 */
export async function httpAlive(url, timeoutMs = 650, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(url, { method: 'GET', signal: AbortSignal.timeout(timeoutMs) });
    return res.status >= 200 && res.status < 500;
  } catch {
    // Endpoint offline or timed out.
    return false;
  }
}

/**
 * Locate the full upstream God's Eye View checkout directory.
 * @returns {string} Absolute path, or empty string when not installed yet.
 */
export function locateGodsEyeDir() {
  const candidates = [
    process.env.GODSEYE_DIR || '',
    path.join(PLUGINS_ROOT, 'gods-eye-view', 'app'),
    path.resolve(PLUGINS_ROOT, '..', '..', 'chappa-v2', 'apps', 'gods-eye-view'),
    path.join(os.homedir(), 'wearecyberrock', 'gods-eye-view'),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (existsSync(path.join(dir, 'package.json'))) return dir;
  }
  return '';
}

/**
 * Locate the full upstream Vigil AI SOC checkout directory.
 * @returns {string} Absolute path, or empty string when not installed yet.
 */
export function locateVigilDir() {
  const candidates = [
    process.env.VIGIL_APP_DIR || '',
    path.join(PLUGINS_ROOT, 'vigil', 'app'),
    path.resolve(PLUGINS_ROOT, '..', '..', 'chappa-v2', 'apps', 'vigil'),
    path.join(os.homedir(), 'wearecyberrock', 'vigil'),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (existsSync(path.join(dir, 'services', 'api', 'main.py')) || existsSync(path.join(dir, 'tools', 'mcp', 'vigil.py'))) {
      return dir;
    }
  }
  return '';
}

function resolveGodsEyeCmd(appDir, host, port) {
  const hasDist = existsSync(path.join(appDir, 'dist', 'index.html'));
  const args = hasDist
    ? ['preview', '--host', host, '--port', String(port), '--strictPort']
    : ['--host', host, '--port', String(port), '--strictPort'];
  const viteJs = path.join(appDir, 'node_modules', 'vite', 'bin', 'vite.js');
  if (existsSync(viteJs)) {
    return { command: process.execPath, args: [viteJs, ...args], built: hasDist };
  }
  return { command: process.platform === 'win32' ? 'npx.cmd' : 'npx', args: ['vite', ...args], built: hasDist };
}

function resolveVigilPython(appDir) {
  const candidates = [
    path.join(appDir, '.venv', 'bin', 'python'),
    path.join(appDir, '.venv', 'bin', 'python3'),
    path.join(appDir, '.venv', 'Scripts', 'python.exe'),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return whichBin('python3') || whichBin('python') || '';
}

/**
 * Create a RuntimeSupervisor instance managing local God's Eye View, Vigil AI SOC, PostgreSQL, and Redis.
 * @param {{ fetchImpl?: typeof fetch }} [opts]
 */
export function createRuntimeSupervisor(opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const procs = new Map();
  const booting = new Set();
  const errors = new Map();
  let activeGodsUrl = `http://${SERVICE_DEFAULTS.godsEyeHost}:${SERVICE_DEFAULTS.godsEyePort}`;
  let activeVigilUrl = `http://${SERVICE_DEFAULTS.vigilHost}:${SERVICE_DEFAULTS.vigilPort}`;

  async function ensurePostgres() {
    if (await tcpOpen(SERVICE_DEFAULTS.pgHost, SERVICE_DEFAULTS.pgPort)) {
      errors.delete('postgres');
      return true;
    }
    const pgCtl = findPgBin('pg_ctl');
    const initdb = findPgBin('initdb');
    const psql = findPgBin('psql');
    if (!pgCtl) {
      errors.set('postgres', 'PostgreSQL (pg_ctl) not installed yet — install postgresql or run install-chappa-v3.sh');
      return false;
    }
    const home = chappaHomeDir();
    const pgdata = path.join(home, 'pgdata');
    const pgrun = path.join(home, 'pgrun');
    const pgLog = path.join(logsDir(), 'postgres.log');
    mkdirSync(pgdata, { recursive: true, mode: 0o700 });
    mkdirSync(pgrun, { recursive: true, mode: 0o700 });
    try {
      if (!existsSync(path.join(pgdata, 'PG_VERSION'))) {
        if (!initdb) throw new Error('initdb binary not found');
        execFileSync(initdb, ['-D', pgdata, '-A', 'trust', '-E', 'UTF8', '--no-locale'], { stdio: 'ignore' });
      }
      const pgOpts = `-h ${SERVICE_DEFAULTS.pgHost} -p ${SERVICE_DEFAULTS.pgPort} -k ${pgrun}`;
      try {
        execFileSync(pgCtl, ['-D', pgdata, '-l', pgLog, '-o', pgOpts, 'start'], { stdio: 'ignore' });
      } catch {
        // pg_ctl may return non-zero if already starting; verify port below.
      }
      for (let i = 0; i < 25; i++) {
        if (await tcpOpen(SERVICE_DEFAULTS.pgHost, SERVICE_DEFAULTS.pgPort)) break;
        await new Promise((r) => setTimeout(r, 200));
      }
      if (!(await tcpOpen(SERVICE_DEFAULTS.pgHost, SERVICE_DEFAULTS.pgPort))) {
        errors.set('postgres', `PostgreSQL did not bind ${SERVICE_DEFAULTS.pgHost}:${SERVICE_DEFAULTS.pgPort}`);
        return false;
      }
      if (psql) {
        const roleSql = `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${SERVICE_DEFAULTS.pgUser}') THEN CREATE ROLE ${SERVICE_DEFAULTS.pgUser} WITH LOGIN SUPERUSER PASSWORD '${SERVICE_DEFAULTS.pgPassword}'; END IF; END $$;`;
        try {
          execFileSync(psql, ['-h', SERVICE_DEFAULTS.pgHost, '-p', String(SERVICE_DEFAULTS.pgPort), '-d', 'postgres', '-c', roleSql], { stdio: 'ignore' });
          const check = execFileSync(psql, ['-h', SERVICE_DEFAULTS.pgHost, '-p', String(SERVICE_DEFAULTS.pgPort), '-d', 'postgres', '-tAc', `SELECT 1 FROM pg_database WHERE datname='${SERVICE_DEFAULTS.pgDb}'`], { encoding: 'utf8' });
          if (!check.includes('1')) {
            execFileSync(psql, ['-h', SERVICE_DEFAULTS.pgHost, '-p', String(SERVICE_DEFAULTS.pgPort), '-d', 'postgres', '-c', `CREATE DATABASE ${SERVICE_DEFAULTS.pgDb} OWNER ${SERVICE_DEFAULTS.pgUser};`], { stdio: 'ignore' });
          }
        } catch {
          // Role/DB creation best-effort if already provisioned.
        }
      }
      errors.delete('postgres');
      return true;
    } catch (err) {
      errors.set('postgres', err?.message || String(err));
      return false;
    }
  }

  async function ensureRedis() {
    if (await tcpOpen(SERVICE_DEFAULTS.redisHost, SERVICE_DEFAULTS.redisPort)) {
      errors.delete('redis');
      return true;
    }
    const redisBin = whichBin('redis-server');
    if (!redisBin) {
      errors.set('redis', 'redis-server optional (not installed)');
      return false;
    }
    const rdir = path.join(chappaHomeDir(), 'redis');
    mkdirSync(rdir, { recursive: true, mode: 0o700 });
    try {
      const logFd = openSync(path.join(logsDir(), 'redis.log'), 'a');
      const child = spawn(redisBin, ['--bind', SERVICE_DEFAULTS.redisHost, '--port', String(SERVICE_DEFAULTS.redisPort), '--dir', rdir, '--save', '', '--appendonly', 'no'], {
        stdio: ['ignore', logFd, logFd],
        windowsHide: true,
      });
      closeSync(logFd);
      procs.set('redis', child);
      child.once('exit', () => { if (procs.get('redis') === child) procs.delete('redis'); });
      for (let i = 0; i < 15; i++) {
        if (await tcpOpen(SERVICE_DEFAULTS.redisHost, SERVICE_DEFAULTS.redisPort)) break;
        await new Promise((r) => setTimeout(r, 150));
      }
      errors.delete('redis');
      return await tcpOpen(SERVICE_DEFAULTS.redisHost, SERVICE_DEFAULTS.redisPort);
    } catch (err) {
      errors.set('redis', err?.message || String(err));
      return false;
    }
  }

  async function resolveGodsEyeLiveUrl() {
    const candidates = Array.from(new Set([
      activeGodsUrl,
      `http://${SERVICE_DEFAULTS.godsEyeHost}:${SERVICE_DEFAULTS.godsEyePort}`,
      'http://127.0.0.1:4173',
      'http://127.0.0.1:14173',
    ]));
    for (const u of candidates) {
      if (await httpAlive(u, 450, fetchImpl)) {
        activeGodsUrl = u;
        return u;
      }
    }
    return '';
  }

  async function resolveVigilLiveUrl() {
    const candidates = Array.from(new Set([
      activeVigilUrl,
      `http://${SERVICE_DEFAULTS.vigilHost}:${SERVICE_DEFAULTS.vigilPort}`,
      'http://127.0.0.1:6987',
      'http://127.0.0.1:16987',
    ]));
    for (const u of candidates) {
      if (await httpAlive(`${u}/api/health`, 450, fetchImpl) || await httpAlive(u, 450, fetchImpl)) {
        activeVigilUrl = u;
        return u;
      }
    }
    return '';
  }

  async function startGodsEye() {
    const existing = await resolveGodsEyeLiveUrl();
    if (existing) {
      errors.delete('godseye');
      return { ok: true, live: true, url: existing };
    }
    if (booting.has('godseye')) return { ok: true, booting: true, url: activeGodsUrl };
    const appDir = locateGodsEyeDir();
    if (!appDir) {
      const msg = "God's Eye View submodule not initialized yet — run ./plugins/gods-eye-view/install.sh";
      errors.set('godseye', msg);
      return { ok: false, error: msg };
    }
    if (!existsSync(path.join(appDir, 'node_modules'))) {
      const msg = "God's Eye View dependencies not installed yet — run ./plugins/gods-eye-view/install.sh";
      errors.set('godseye', msg);
      return { ok: false, error: msg };
    }
    booting.add('godseye');
    errors.delete('godseye');
    const targetUrl = `http://${SERVICE_DEFAULTS.godsEyeHost}:${SERVICE_DEFAULTS.godsEyePort}`;
    activeGodsUrl = targetUrl;
    try {
      const launch = resolveGodsEyeCmd(appDir, SERVICE_DEFAULTS.godsEyeHost, SERVICE_DEFAULTS.godsEyePort);
      const logFd = openSync(path.join(logsDir(), 'godseye.log'), 'a');
      const child = spawn(launch.command, launch.args, {
        cwd: appDir,
        env: { ...process.env, HOST: SERVICE_DEFAULTS.godsEyeHost, PORT: String(SERVICE_DEFAULTS.godsEyePort) },
        stdio: ['ignore', logFd, logFd],
        windowsHide: true,
      });
      closeSync(logFd);
      procs.set('godseye', child);
      child.once('exit', (code) => {
        if (procs.get('godseye') === child) procs.delete('godseye');
        booting.delete('godseye');
        if (code && code !== 0) errors.set('godseye', `God's Eye View exited with code ${code} (see ~/.chappa/logs/godseye.log)`);
      });
      // Poll briefly in background until ready
      (async () => {
        for (let i = 0; i < 60; i++) {
          if (!procs.has('godseye')) break;
          if (await httpAlive(targetUrl, 500, fetchImpl)) break;
          await new Promise((r) => setTimeout(r, 400));
        }
        booting.delete('godseye');
      })();
      return { ok: true, booting: true, url: targetUrl };
    } catch (err) {
      booting.delete('godseye');
      errors.set('godseye', err?.message || String(err));
      return { ok: false, error: err?.message || String(err) };
    }
  }

  async function startVigil() {
    const existing = await resolveVigilLiveUrl();
    if (existing) {
      errors.delete('vigil');
      return { ok: true, live: true, url: existing };
    }
    if (booting.has('vigil')) return { ok: true, booting: true, url: activeVigilUrl };
    const appDir = locateVigilDir();
    if (!appDir) {
      const msg = 'Vigil AI SOC submodule not initialized yet — run ./plugins/vigil/install.sh';
      errors.set('vigil', msg);
      return { ok: false, error: msg };
    }
    const pyBin = resolveVigilPython(appDir);
    if (!pyBin) {
      const msg = 'Python 3.11+ not found for Vigil AI SOC — run ./plugins/vigil/install.sh';
      errors.set('vigil', msg);
      return { ok: false, error: msg };
    }
    booting.add('vigil');
    errors.delete('vigil');
    const targetUrl = `http://${SERVICE_DEFAULTS.vigilHost}:${SERVICE_DEFAULTS.vigilPort}`;
    activeVigilUrl = targetUrl;

    const pgReady = await ensurePostgres();
    const redisReady = await ensureRedis();
    if (!pgReady) {
      booting.delete('vigil');
      const msg = errors.get('postgres') || 'PostgreSQL required for Full Vigil AI SOC';
      errors.set('vigil', msg);
      return { ok: false, error: msg };
    }

    const vigilEnv = {
      ...process.env,
      POSTGRES_HOST: SERVICE_DEFAULTS.pgHost,
      POSTGRES_PORT: String(SERVICE_DEFAULTS.pgPort),
      POSTGRES_DB: SERVICE_DEFAULTS.pgDb,
      POSTGRES_USER: SERVICE_DEFAULTS.pgUser,
      POSTGRES_PASSWORD: SERVICE_DEFAULTS.pgPassword,
      DEV_MODE: 'true',
      VIGIL_DEV_MODE: 'true',
      VIGIL_MCP_ENABLED: 'true',
      VIGIL_CSRF_ENABLED: 'false',
      AGENT_INTERNAL_TOKEN: process.env.AGENT_INTERNAL_TOKEN || 'dsh-vigil-local-agent-token',
      PYTHONUNBUFFERED: '1',
      PYTHONPATH: process.env.PYTHONPATH ? `${appDir}${path.delimiter}${process.env.PYTHONPATH}` : appDir,
    };
    if (redisReady) {
      vigilEnv.REDIS_URL = process.env.VIGIL_REDIS_URL || `redis://${SERVICE_DEFAULTS.redisHost}:${SERVICE_DEFAULTS.redisPort}/0`;
    }

    const targetApp = existsSync(path.join(appDir, 'services', 'api', 'main.py'))
      ? 'services.api.main:app'
      : 'app.main:app';

    try {
      const logFd = openSync(path.join(logsDir(), 'vigil.log'), 'a');
      const child = spawn(pyBin, ['-m', 'uvicorn', targetApp, '--host', SERVICE_DEFAULTS.vigilHost, '--port', String(SERVICE_DEFAULTS.vigilPort)], {
        cwd: appDir,
        env: vigilEnv,
        stdio: ['ignore', logFd, logFd],
        windowsHide: true,
      });
      closeSync(logFd);
      procs.set('vigil', child);
      child.once('exit', (code) => {
        if (procs.get('vigil') === child) procs.delete('vigil');
        booting.delete('vigil');
        if (code && code !== 0) errors.set('vigil', `Vigil AI SOC exited with code ${code} (see ~/.chappa/logs/vigil.log)`);
      });
      (async () => {
        for (let i = 0; i < 75; i++) {
          if (!procs.has('vigil')) break;
          if (await httpAlive(`${targetUrl}/api/health`, 500, fetchImpl) || await httpAlive(targetUrl, 500, fetchImpl)) break;
          await new Promise((r) => setTimeout(r, 400));
        }
        booting.delete('vigil');
      })();
      return { ok: true, booting: true, url: targetUrl };
    } catch (err) {
      booting.delete('vigil');
      errors.set('vigil', err?.message || String(err));
      return { ok: false, error: err?.message || String(err) };
    }
  }

  async function stopService(name) {
    const key = String(name || '').toLowerCase();
    const child = procs.get(key);
    if (child && !child.killed) {
      try { child.kill('SIGTERM'); } catch { /* ignore */ }
      procs.delete(key);
    }
    booting.delete(key);
    if (key === 'postgres') {
      const pgCtl = findPgBin('pg_ctl');
      const pgdata = path.join(chappaHomeDir(), 'pgdata');
      if (pgCtl && existsSync(path.join(pgdata, 'PG_VERSION'))) {
        try { execFileSync(pgCtl, ['-D', pgdata, 'stop', '-m', 'fast'], { stdio: 'ignore' }); } catch { /* already stopped */ }
      }
    }
    return { ok: true, stopped: key };
  }

  async function startService(name) {
    const key = String(name || '').toLowerCase();
    if (key === 'godseye') return startGodsEye();
    if (key === 'vigil') return startVigil();
    if (key === 'postgres') return { ok: await ensurePostgres() };
    if (key === 'redis') return { ok: await ensureRedis() };
    return { ok: false, error: `Unknown service: ${key}` };
  }

  async function restartService(name) {
    await stopService(name);
    await new Promise((r) => setTimeout(r, 350));
    return startService(name);
  }

  async function getStatus() {
    const [godsUrl, vigilUrl, pgLive, redisLive] = await Promise.all([
      resolveGodsEyeLiveUrl(),
      resolveVigilLiveUrl(),
      tcpOpen(SERVICE_DEFAULTS.pgHost, SERVICE_DEFAULTS.pgPort),
      tcpOpen(SERVICE_DEFAULTS.redisHost, SERVICE_DEFAULTS.redisPort),
    ]);
    const godsDir = locateGodsEyeDir();
    const vigilDir = locateVigilDir();
    return {
      godseye: {
        live: Boolean(godsUrl),
        booting: booting.has('godseye'),
        installed: Boolean(godsDir && existsSync(path.join(godsDir, 'node_modules'))),
        built: Boolean(godsDir && existsSync(path.join(godsDir, 'dist', 'index.html'))),
        url: godsUrl || activeGodsUrl,
        dir: godsDir,
        error: errors.get('godseye') || '',
      },
      vigil: {
        live: Boolean(vigilUrl),
        booting: booting.has('vigil'),
        installed: Boolean(vigilDir && resolveVigilPython(vigilDir)),
        url: vigilUrl || activeVigilUrl,
        dir: vigilDir,
        error: errors.get('vigil') || '',
      },
      postgres: {
        live: pgLive,
        host: SERVICE_DEFAULTS.pgHost,
        port: SERVICE_DEFAULTS.pgPort,
        error: errors.get('postgres') || '',
      },
      redis: {
        live: redisLive,
        host: SERVICE_DEFAULTS.redisHost,
        port: SERVICE_DEFAULTS.redisPort,
        error: errors.get('redis') || '',
      },
    };
  }

  function shutdownAll() {
    for (const child of procs.values()) {
      try { if (!child.killed) child.kill('SIGTERM'); } catch { /* ignore */ }
    }
    procs.clear();
  }

  process.once('exit', shutdownAll);

  return {
    startService,
    stopService,
    restartService,
    resolveGodsEyeLiveUrl,
    resolveVigilLiveUrl,
    getStatus,
    shutdownAll,
  };
}
