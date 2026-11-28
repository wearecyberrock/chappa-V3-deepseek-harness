#!/usr/bin/env node
/**
 * Self-bootstrapping stdio MCP server launcher for Full Vigil AI SOC inside DeepSeek Harness.
 *
 * 1. Locates the full upstream `wearecyberrock/vigil` checkout (submodule `./app`,
 *    `VIGIL_APP_DIR`, or sibling checkout) and its Python `.venv`.
 * 2. Reuses an already-running local PostgreSQL cluster (including Chappa V2's
 *    `127.0.0.1:15432` or standard `127.0.0.1:5432`) OR initializes and starts a
 *    zero-root user-owned PostgreSQL cluster + optional Redis so Vigil works out
 *    of the box without Docker or root privileges.
 * 3. Optionally starts (or reuses) the Full Vigil FastAPI + React SOC Web Console
 *    in the background on `http://127.0.0.1:6987` (or Chappa V2's `127.0.0.1:16987`)
 *    sharing the exact same PostgreSQL database so cases, IOCs, findings, and
 *    approval actions appear live in the browser UI.
 * 4. Runs Vigil's real upstream `tools/mcp/vigil.py` over clean newline-delimited
 *    JSON-RPC stdio (all 35 live SOC tools). All launcher and server diagnostics
 *    write strictly to stderr so stdout remains clean JSON-RPC.
 */

import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readdirSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 6987;
const CHAPPA_VIGIL_FALLBACK_URL = 'http://127.0.0.1:16987';
const DEFAULT_LOCAL_PG_PORT = 15432;
const DEFAULT_SYSTEM_PG_PORT = 5432;
const DEFAULT_LOCAL_REDIS_PORT = 16379;
const DEFAULT_SYSTEM_REDIS_PORT = 6379;
const DEFAULT_PG_DB = 'deeptempo_soc';
const DEFAULT_PG_USER = 'deeptempo';
const DEFAULT_PG_PASSWORD = 'deeptempo_secure_password_change_me';

function log(message) {
  process.stderr.write(`[vigil] ${message}\n`);
}

function isDisabled(val) {
  return ['0', 'false', 'no', 'off'].includes(String(val ?? '').trim().toLowerCase());
}

/**
 * Parse CLI flags (`--app-dir`, `--python`, `--host`, `--port`, `--api-base`,
 * `--pg-host`, `--pg-port`, `--pg-db`, `--pg-user`, `--pg-password`,
 * `--redis-url`, `--no-autostart`, `--no-web`).
 * @param {string[]} argv - Arguments after script path.
 * @returns {{
 *   appDir: string,
 *   pythonBin: string,
 *   host: string,
 *   port: number,
 *   apiBase: string,
 *   pgHost: string,
 *   pgPort: number,
 *   pgDb: string,
 *   pgUser: string,
 *   pgPassword: string,
 *   redisUrl: string,
 *   autoStart: boolean,
 *   autoStartWeb: boolean,
 * }}
 */
export function parseCliArgs(argv) {
  const envPgPort = Number(process.env.VIGIL_PG_PORT || process.env.POSTGRES_PORT || '0');
  const out = {
    appDir: (process.env.VIGIL_APP_DIR || '').trim(),
    pythonBin: (process.env.VIGIL_PYTHON || '').trim(),
    host: (process.env.VIGIL_HOST || DEFAULT_HOST).trim() || DEFAULT_HOST,
    port: Number(process.env.VIGIL_PORT || DEFAULT_PORT) || DEFAULT_PORT,
    apiBase: (process.env.VIGIL_API_BASE || '').trim(),
    pgHost: (process.env.VIGIL_PG_HOST || process.env.POSTGRES_HOST || '').trim(),
    pgPort: Number.isInteger(envPgPort) && envPgPort > 0 && envPgPort <= 65535 ? envPgPort : 0,
    pgDb: (process.env.VIGIL_PG_DB || process.env.POSTGRES_DB || '').trim(),
    pgUser: (process.env.VIGIL_PG_USER || process.env.POSTGRES_USER || '').trim(),
    pgPassword: (process.env.VIGIL_PG_PASSWORD || process.env.POSTGRES_PASSWORD || '').trim(),
    redisUrl: (process.env.REDIS_URL || '').trim(),
    autoStart: !isDisabled(process.env.VIGIL_AUTO_START ?? '1'),
    autoStartWeb: !isDisabled(process.env.VIGIL_AUTO_START_WEB ?? '1'),
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--app-dir' && argv[i + 1]) out.appDir = argv[++i].trim();
    else if (arg === '--python' && argv[i + 1]) out.pythonBin = argv[++i].trim();
    else if (arg === '--host' && argv[i + 1]) out.host = argv[++i].trim();
    else if (arg === '--port' && argv[i + 1]) out.port = Number(argv[++i]) || DEFAULT_PORT;
    else if (arg === '--api-base' && argv[i + 1]) out.apiBase = argv[++i].trim();
    else if (arg === '--pg-host' && argv[i + 1]) out.pgHost = argv[++i].trim();
    else if (arg === '--pg-port' && argv[i + 1]) out.pgPort = Number(argv[++i]) || 0;
    else if (arg === '--pg-db' && argv[i + 1]) out.pgDb = argv[++i].trim();
    else if (arg === '--pg-user' && argv[i + 1]) out.pgUser = argv[++i].trim();
    else if (arg === '--pg-password' && argv[i + 1]) out.pgPassword = argv[++i].trim();
    else if (arg === '--redis-url' && argv[i + 1]) out.redisUrl = argv[++i].trim();
    else if (arg === '--no-autostart') out.autoStart = false;
    else if (arg === '--no-web') out.autoStartWeb = false;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return out;
}

function findVenvPython(appDir) {
  const candidates = process.platform === 'win32'
    ? [
        path.join(appDir, '.venv', 'Scripts', 'python.exe'),
        path.join(appDir, '.venv', 'bin', 'python'),
      ]
    : [
        path.join(appDir, '.venv', 'bin', 'python'),
        path.join(appDir, '.venv', 'bin', 'python3'),
        path.join(appDir, '.venv', 'Scripts', 'python.exe'),
      ];
  return candidates.find((p) => existsSync(p)) || '';
}

/**
 * Find a valid full `vigil` checkout containing `tools/mcp/vigil.py`.
 * When no explicit directory is provided, prefers a checkout that already has a built `.venv`.
 * @param {string} [explicitDir] - Optional user-configured directory.
 * @returns {string} Absolute directory path.
 */
export function resolveAppDir(explicitDir = '') {
  if (explicitDir) {
    const resolved = path.resolve(explicitDir);
    if (existsSync(path.join(resolved, 'tools', 'mcp', 'vigil.py'))) {
      return resolved;
    }
    throw new Error(`Configured Vigil checkout missing tools/mcp/vigil.py: ${resolved}`);
  }

  const candidates = [
    path.join(PLUGIN_DIR, 'app'),
    path.resolve(PLUGIN_DIR, '../../../chappa-v2/apps/vigil'),
    path.join(os.homedir(), 'wearecyberrock', 'vigil'),
    path.join(os.homedir(), 'wearecyberrock', 'chappa-v2', 'apps', 'vigil'),
  ];

  const valid = candidates.filter((dir) => existsSync(path.join(dir, 'tools', 'mcp', 'vigil.py')));
  const built = valid.find((dir) => Boolean(findVenvPython(dir)));
  if (built) return built;
  if (valid.length > 0) return valid[0];

  throw new Error(
    `Vigil checkout not found (checked: ${candidates.join(', ')}). ` +
    'Run plugins/vigil/install.sh (Linux/macOS/WSL) or install.ps1 (Windows), ' +
    'or set VIGIL_APP_DIR to an existing wearecyberrock/vigil checkout.',
  );
}

/**
 * Resolve the Python interpreter used to execute `tools/mcp/vigil.py`.
 * @param {string} appDir - Validated Vigil checkout directory.
 * @param {string} [explicitPython] - Optional explicit Python binary path.
 * @returns {string} Absolute path to Python binary.
 */
export function resolvePythonBin(appDir, explicitPython = '') {
  if (explicitPython) {
    const resolved = path.resolve(explicitPython);
    if (existsSync(resolved)) return resolved;
    throw new Error(`Configured VIGIL_PYTHON does not exist: ${resolved}`);
  }
  const venvPy = findVenvPython(appDir);
  if (venvPy) return venvPy;
  throw new Error(
    `Vigil Python virtual environment not found in ${path.join(appDir, '.venv')}. ` +
    'Run plugins/vigil/install.sh (Linux/macOS/WSL) or install.ps1 (Windows) to install Vigil dependencies.',
  );
}

function tcpOpen(host, port, timeoutMs = 300) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch (_err) { /* ignore destroy error */ }
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

async function probeHttp(url, timeoutMs = 800) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'GET', signal: controller.signal });
    return res.status >= 200 && res.status < 500;
  } catch (_err) {
    // Unreachable or timed out; treat as not running.
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function whichBin(name) {
  const pathEnv = process.env.PATH || '';
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const full = path.join(dir, name + ext);
      if (existsSync(full)) return full;
    }
  }
  return '';
}

function findPgBin(name) {
  const direct = whichBin(name);
  if (direct) return direct;

  const baseDirs = [
    '/usr/lib/postgresql',
    '/opt/homebrew/opt',
    '/usr/local/opt',
    '/Library/PostgreSQL',
  ];
  for (const base of baseDirs) {
    if (!existsSync(base)) continue;
    let entries = [];
    try {
      entries = readdirSync(base).sort().reverse();
    } catch (_err) {
      continue;
    }
    for (const entry of entries) {
      if (base.endsWith('/opt') && !entry.startsWith('postgresql')) continue;
      const candidate = path.join(base, entry, 'bin', name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return '';
}

function chooseLocalStateDir() {
  const chappaDir = path.join(os.homedir(), '.chappa');
  if (existsSync(path.join(chappaDir, 'pgdata', 'PG_VERSION'))) {
    return chappaDir;
  }
  return (process.env.VIGIL_DIR || '').trim() || path.join(os.homedir(), '.vigil');
}

async function ensurePostgres(opts) {
  if ((process.env.POSTGRESQL_CONNECTION_STRING || '').trim()) {
    log('using POSTGRESQL_CONNECTION_STRING from environment');
    return {};
  }

  const db = opts.pgDb || DEFAULT_PG_DB;
  const user = opts.pgUser || DEFAULT_PG_USER;
  const password = opts.pgPassword || DEFAULT_PG_PASSWORD;

  // Respect explicitly configured PostgreSQL host/port first.
  if (opts.pgHost || opts.pgPort > 0) {
    const host = opts.pgHost || DEFAULT_HOST;
    const port = opts.pgPort || DEFAULT_SYSTEM_PG_PORT;
    if (await tcpOpen(host, port, 400)) {
      log(`using configured PostgreSQL at ${host}:${port}/${db}`);
    } else {
      log(`warning: configured PostgreSQL at ${host}:${port} is not accepting connections yet`);
    }
    return {
      POSTGRES_HOST: host,
      POSTGRES_PORT: String(port),
      POSTGRES_DB: db,
      POSTGRES_USER: user,
      POSTGRES_PASSWORD: password,
    };
  }

  // 1. Reuse existing zero-root user PostgreSQL cluster (Chappa V2 / Vigil default on 15432).
  if (await tcpOpen(DEFAULT_HOST, DEFAULT_LOCAL_PG_PORT, 250)) {
    log(`reusing local PostgreSQL at ${DEFAULT_HOST}:${DEFAULT_LOCAL_PG_PORT}/${db}`);
    return {
      POSTGRES_HOST: DEFAULT_HOST,
      POSTGRES_PORT: String(DEFAULT_LOCAL_PG_PORT),
      POSTGRES_DB: db,
      POSTGRES_USER: user,
      POSTGRES_PASSWORD: password,
    };
  }

  // 2. Auto-start zero-root local PostgreSQL on 15432 when pg_ctl is installed.
  if (opts.autoStart) {
    const pgCtl = findPgBin('pg_ctl');
    const initdb = findPgBin('initdb');
    const psql = findPgBin('psql');
    if (pgCtl) {
      const stateDir = chooseLocalStateDir();
      const pgData = path.join(stateDir, 'pgdata');
      const pgRun = path.join(stateDir, 'pgrun');
      const logsDir = path.join(stateDir, 'logs');
      mkdirSync(pgRun, { recursive: true });
      mkdirSync(logsDir, { recursive: true });

      const fresh = !existsSync(path.join(pgData, 'PG_VERSION'));
      if (fresh && initdb) {
        mkdirSync(pgData, { recursive: true });
        log(`initializing zero-root PostgreSQL cluster in ${pgData}`);
        spawnSync(initdb, ['-D', pgData, '-A', 'trust', '-E', 'UTF8', '--no-locale'], {
          stdio: 'ignore',
          windowsHide: true,
        });
      }

      if (existsSync(path.join(pgData, 'PG_VERSION'))) {
        const pgLog = path.join(logsDir, 'postgres.log');
        const pgOpts = `-h ${DEFAULT_HOST} -p ${DEFAULT_LOCAL_PG_PORT} -k ${pgRun}`;
        log(`starting zero-root PostgreSQL on ${DEFAULT_HOST}:${DEFAULT_LOCAL_PG_PORT}`);
        spawnSync(pgCtl, ['-D', pgData, '-l', pgLog, '-o', pgOpts, 'start'], {
          stdio: 'ignore',
          windowsHide: true,
        });

        for (let attempt = 0; attempt < 30; attempt += 1) {
          if (await tcpOpen(DEFAULT_HOST, DEFAULT_LOCAL_PG_PORT, 200)) break;
          await new Promise((resolve) => setTimeout(resolve, 200));
        }

        if (await tcpOpen(DEFAULT_HOST, DEFAULT_LOCAL_PG_PORT, 300)) {
          if (psql) {
            const safeUser = user.replace(/'/g, "''");
            const safePass = password.replace(/'/g, "''");
            const safeDb = db.replace(/'/g, "''");
            const roleSql = `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${safeUser}') THEN CREATE ROLE "${user}" WITH LOGIN SUPERUSER PASSWORD '${safePass}'; END IF; END $$;`;
            spawnSync(psql, ['-h', DEFAULT_HOST, '-p', String(DEFAULT_LOCAL_PG_PORT), '-d', 'postgres', '-c', roleSql], {
              stdio: 'ignore',
              windowsHide: true,
            });
            const chk = spawnSync(
              psql,
              ['-h', DEFAULT_HOST, '-p', String(DEFAULT_LOCAL_PG_PORT), '-d', 'postgres', '-tAc', `SELECT 1 FROM pg_database WHERE datname='${safeDb}'`],
              { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true },
            );
            if (!String(chk.stdout || '').includes('1')) {
              spawnSync(
                psql,
                ['-h', DEFAULT_HOST, '-p', String(DEFAULT_LOCAL_PG_PORT), '-d', 'postgres', '-c', `CREATE DATABASE "${db}" OWNER "${user}";`],
                { stdio: 'ignore', windowsHide: true },
              );
            }
          }
          log(`zero-root PostgreSQL ready at ${DEFAULT_HOST}:${DEFAULT_LOCAL_PG_PORT}/${db}`);
          return {
            POSTGRES_HOST: DEFAULT_HOST,
            POSTGRES_PORT: String(DEFAULT_LOCAL_PG_PORT),
            POSTGRES_DB: db,
            POSTGRES_USER: user,
            POSTGRES_PASSWORD: password,
          };
        }
      }
    }
  }

  // 3. Fallback to standard PostgreSQL port 5432 (Docker / Homebrew / system service).
  if (await tcpOpen(DEFAULT_HOST, DEFAULT_SYSTEM_PG_PORT, 250)) {
    log(`using PostgreSQL at ${DEFAULT_HOST}:${DEFAULT_SYSTEM_PG_PORT}/${db}`);
  } else {
    log(
      `warning: no PostgreSQL detected on ${DEFAULT_HOST}:${DEFAULT_LOCAL_PG_PORT} or ${DEFAULT_SYSTEM_PG_PORT}. ` +
      'Install PostgreSQL locally (brew install postgresql@16 / apt install postgresql) or set POSTGRES_HOST/POSTGRES_PORT.',
    );
  }
  return {
    POSTGRES_HOST: DEFAULT_HOST,
    POSTGRES_PORT: String(DEFAULT_SYSTEM_PG_PORT),
    POSTGRES_DB: db,
    POSTGRES_USER: user,
    POSTGRES_PASSWORD: password,
  };
}

async function ensureRedis(opts) {
  if (opts.redisUrl) return opts.redisUrl;

  if (await tcpOpen(DEFAULT_HOST, DEFAULT_LOCAL_REDIS_PORT, 200)) {
    return `redis://${DEFAULT_HOST}:${DEFAULT_LOCAL_REDIS_PORT}/0`;
  }
  if (await tcpOpen(DEFAULT_HOST, DEFAULT_SYSTEM_REDIS_PORT, 200)) {
    return `redis://${DEFAULT_HOST}:${DEFAULT_SYSTEM_REDIS_PORT}/0`;
  }

  if (opts.autoStart && process.platform !== 'win32') {
    const redisBin = whichBin('redis-server');
    if (redisBin) {
      const redisDir = path.join(chooseLocalStateDir(), 'redis');
      mkdirSync(redisDir, { recursive: true });
      spawnSync(
        redisBin,
        [
          '--bind', DEFAULT_HOST,
          '--port', String(DEFAULT_LOCAL_REDIS_PORT),
          '--dir', redisDir,
          '--daemonize', 'yes',
          '--save', '',
          '--appendonly', 'no',
        ],
        { stdio: 'ignore', windowsHide: true },
      );
      for (let attempt = 0; attempt < 10; attempt += 1) {
        if (await tcpOpen(DEFAULT_HOST, DEFAULT_LOCAL_REDIS_PORT, 150)) {
          log(`started local Redis on ${DEFAULT_HOST}:${DEFAULT_LOCAL_REDIS_PORT}`);
          return `redis://${DEFAULT_HOST}:${DEFAULT_LOCAL_REDIS_PORT}/0`;
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }
  }
  return '';
}

async function maybeStartWebConsole(opts, appDir, pythonBin, env) {
  if (!opts.autoStart || !opts.autoStartWeb) {
    return { consoleUrl: opts.apiBase || `http://${opts.host}:${opts.port}`, webChild: null };
  }

  const explicit = opts.apiBase.replace(/\/+$/, '');
  if (explicit) {
    if (await probeHttp(`${explicit}/api/health`, 700)) {
      log(`reusing configured Vigil SOC Console at ${explicit}`);
      return { consoleUrl: explicit, webChild: null };
    }
  } else {
    const primary = `http://${opts.host}:${opts.port}`;
    if (await probeHttp(`${primary}/api/health`, 500)) {
      log(`reusing running Vigil SOC Console at ${primary}`);
      return { consoleUrl: primary, webChild: null };
    }
    if (opts.port === DEFAULT_PORT && await probeHttp(`${CHAPPA_VIGIL_FALLBACK_URL}/api/health`, 500)) {
      log(`reusing Chappa V2 Vigil SOC Console at ${CHAPPA_VIGIL_FALLBACK_URL}`);
      return { consoleUrl: CHAPPA_VIGIL_FALLBACK_URL, webChild: null };
    }
  }

  if (!existsSync(path.join(appDir, 'services', 'api', 'main.py'))) {
    return { consoleUrl: `http://${opts.host}:${opts.port}`, webChild: null };
  }

  const consoleUrl = `http://${opts.host}:${opts.port}`;
  const logsDir = path.join(chooseLocalStateDir(), 'logs');
  mkdirSync(logsDir, { recursive: true });
  const webLog = createWriteStream(path.join(logsDir, 'vigil-web.log'), { flags: 'a' });

  log(`starting Vigil AI SOC Console in background at ${consoleUrl}`);
  const webChild = spawn(
    pythonBin,
    ['-m', 'uvicorn', 'services.api.main:app', '--host', opts.host, '--port', String(opts.port)],
    {
      cwd: appDir,
      env: {
        ...env,
        VIGIL_MCP_ENABLED: env.VIGIL_MCP_ENABLED || 'true',
        VIGIL_CSRF_ENABLED: env.VIGIL_CSRF_ENABLED || 'false',
        AGENT_INTERNAL_TOKEN: env.AGENT_INTERNAL_TOKEN || 'dsh-vigil-local-agent-token',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  if (webChild.stdout) webChild.stdout.pipe(webLog);
  if (webChild.stderr) webChild.stderr.pipe(webLog);
  webChild.once('exit', () => {
    try { webLog.end(); } catch (_err) { /* ignore stream close */ }
  });

  return { consoleUrl, webChild };
}

function stopChild(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  try {
    child.kill('SIGTERM');
  } catch (_err) {
    // Ignore already-exited child during teardown.
  }
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const appDir = resolveAppDir(opts.appDir);
  const pythonBin = resolvePythonBin(appDir, opts.pythonBin);

  const pgEnv = await ensurePostgres(opts);
  const redisUrl = await ensureRedis(opts);

  const existingPyPath = process.env.PYTHONPATH || '';
  const vigilEnv = {
    ...process.env,
    ...pgEnv,
    DEV_MODE: process.env.DEV_MODE || 'true',
    PYTHONUNBUFFERED: '1',
    PYTHONPATH: existingPyPath ? `${appDir}${path.delimiter}${existingPyPath}` : appDir,
  };
  if (redisUrl) {
    vigilEnv.REDIS_URL = redisUrl;
  }

  const { consoleUrl, webChild } = await maybeStartWebConsole(opts, appDir, pythonBin, vigilEnv);

  const mcpScript = path.join(appDir, 'tools', 'mcp', 'vigil.py');
  log(`starting Vigil native MCP stdio server (${mcpScript}) -> console ${consoleUrl}`);

  const mcpChild = spawn(pythonBin, ['-u', mcpScript], {
    cwd: appDir,
    env: vigilEnv,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let shuttingDown = false;
  const cleanup = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    stopChild(mcpChild);
    stopChild(webChild);
  };

  process.once('SIGINT', () => { cleanup(); process.exit(0); });
  process.once('SIGTERM', () => { cleanup(); process.exit(0); });
  process.once('exit', cleanup);

  process.stdin.pipe(mcpChild.stdin);
  mcpChild.stdout.pipe(process.stdout);

  if (mcpChild.stderr) {
    mcpChild.stderr.setEncoding('utf8');
    mcpChild.stderr.on('data', (chunk) => {
      for (const line of String(chunk).split(/\r?\n/)) {
        if (line.trim()) log(`[mcp] ${line.trim()}`);
      }
    });
  }

  process.stdin.once('end', () => {
    try { mcpChild.stdin.end(); } catch (_err) { /* ignore already-closed stdin */ }
  });

  await new Promise((resolve) => {
    mcpChild.once('exit', (code, signal) => {
      const expected = shuttingDown;
      cleanup();
      if (!expected && code && code !== 0) {
        log(`Vigil MCP server exited with code ${code}${signal ? ` (${signal})` : ''}`);
      }
      process.exitCode = code ?? 0;
      resolve();
    });
    mcpChild.once('error', (err) => {
      cleanup();
      log(`failed to launch Vigil MCP server: ${err.message}`);
      process.exitCode = 1;
      resolve();
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    log(`fatal: ${err?.message || err}`);
    process.exit(1);
  });
}
