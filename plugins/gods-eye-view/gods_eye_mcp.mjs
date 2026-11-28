#!/usr/bin/env node
/**
 * Self-bootstrapping stdio MCP server launcher for Full God's Eye View inside DeepSeek Harness.
 *
 * 1. Locates the full upstream `wearecyberrock/gods-eye-view` checkout (submodule `./app`,
 *    `GODSEYE_DIR`, or sibling checkout).
 * 2. Reuses an already-running God's Eye View server (at `GODSEYE_API_BASE`, default port
 *    4173, or Chappa V2's 14173) OR automatically starts `vite preview` / `vite` on loopback
 *    so DeepSeek Harness gets all 30 live spatial intelligence tools and the live 3D Cesium
 *    globe with zero manual server setup.
 * 3. Serves God's Eye View's real upstream MCP server over newline-delimited JSON-RPC stdio.
 *    All diagnostics write strictly to stderr so stdout remains clean JSON-RPC.
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 4173;
const CHAPPA_FALLBACK_URL = 'http://127.0.0.1:14173';

function log(message) {
  process.stderr.write(`[gods-eye-view] ${message}\n`);
}

/**
 * Parse CLI flags (`--api-base`, `--app-dir`, `--host`, `--port`, `--no-autostart`).
 * @param {string[]} argv - Arguments after script path.
 * @returns {{ apiBase: string, appDir: string, host: string, port: number, autoStart: boolean }}
 */
export function parseCliArgs(argv) {
  const out = {
    apiBase: (process.env.GODSEYE_API_BASE || '').trim(),
    appDir: (process.env.GODSEYE_DIR || '').trim(),
    host: (process.env.GODSEYE_HOST || DEFAULT_HOST).trim() || DEFAULT_HOST,
    port: Number(process.env.GODSEYE_PORT || DEFAULT_PORT) || DEFAULT_PORT,
    autoStart: !['0', 'false', 'no'].includes(String(process.env.GODSEYE_AUTO_START ?? '1').toLowerCase()),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--api-base' && argv[i + 1]) out.apiBase = argv[++i].trim();
    else if (arg === '--app-dir' && argv[i + 1]) out.appDir = argv[++i].trim();
    else if (arg === '--host' && argv[i + 1]) out.host = argv[++i].trim();
    else if (arg === '--port' && argv[i + 1]) out.port = Number(argv[++i]) || DEFAULT_PORT;
    else if (arg === '--no-autostart') out.autoStart = false;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return out;
}

/**
 * Find a valid full `gods-eye-view` checkout containing `server/mcp/server.js`.
 * @param {string} [explicitDir] - Optional user-configured directory.
 * @returns {string} Absolute directory path.
 */
export function resolveAppDir(explicitDir = '') {
  const candidates = [
    explicitDir ? path.resolve(explicitDir) : '',
    path.join(PLUGIN_DIR, 'app'),
    path.resolve(PLUGIN_DIR, '../../../chappa-v2/apps/gods-eye-view'),
    path.join(os.homedir(), 'wearecyberrock', 'gods-eye-view'),
    path.join(os.homedir(), 'wearecyberrock', 'chappa-v2', 'apps', 'gods-eye-view'),
  ].filter(Boolean);

  for (const dir of candidates) {
    if (existsSync(path.join(dir, 'server', 'mcp', 'server.js'))) {
      return dir;
    }
  }
  throw new Error(
    `God's Eye View checkout not found (checked: ${candidates.join(', ')}). ` +
    'Run plugins/gods-eye-view/install.sh (Linux/macOS/WSL) or install.ps1 (Windows), ' +
    'or set GODSEYE_DIR to an existing wearecyberrock/gods-eye-view checkout.',
  );
}

async function probeHttp(url, timeoutMs = 800) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'GET', signal: controller.signal });
    return res.status >= 200 && res.status < 500;
  } catch (_err) {
    // Unreachable or timed out; caller treats false as "server not listening".
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function resolveViteLaunch(appDir, host, port) {
  const hasDist = existsSync(path.join(appDir, 'dist', 'index.html'));
  const modeArgs = hasDist
    ? ['preview', '--host', host, '--port', String(port), '--strictPort']
    : ['--host', host, '--port', String(port), '--strictPort'];

  const viteJs = path.join(appDir, 'node_modules', 'vite', 'bin', 'vite.js');
  if (existsSync(viteJs)) {
    return { command: process.execPath, args: [viteJs, ...modeArgs], mode: hasDist ? 'preview' : 'dev' };
  }
  const npxBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  return { command: npxBin, args: ['vite', ...modeArgs], mode: hasDist ? 'preview' : 'dev' };
}

/**
 * Ensure a live God's Eye View HTTP server is reachable and return its base URL + optional child handle.
 * @param {{ apiBase: string, host: string, port: number, autoStart: boolean }} opts - Runtime options.
 * @param {string} appDir - Validated God's Eye View checkout path.
 * @returns {Promise<{ apiBase: string, child: import('node:child_process').ChildProcess | null }>}
 */
async function ensureAppServer(opts, appDir) {
  const explicitBase = opts.apiBase.replace(/\/+$/, '');
  if (explicitBase) {
    if (await probeHttp(explicitBase, 1200)) {
      log(`reusing configured server at ${explicitBase}`);
      return { apiBase: explicitBase, child: null };
    }
    if (!opts.autoStart) {
      log(`warning: configured server ${explicitBase} is not responding and autoStart is disabled`);
      return { apiBase: explicitBase, child: null };
    }
    const parsed = new URL(explicitBase);
    opts = {
      ...opts,
      host: parsed.hostname || opts.host,
      port: Number(parsed.port) || (parsed.protocol === 'https:' ? 443 : 80),
    };
  } else {
    const primaryUrl = `http://${opts.host}:${opts.port}`;
    if (await probeHttp(primaryUrl, 600)) {
      log(`reusing running server at ${primaryUrl}`);
      return { apiBase: primaryUrl, child: null };
    }
    if (opts.port === DEFAULT_PORT && await probeHttp(CHAPPA_FALLBACK_URL, 500)) {
      log(`reusing Chappa V2 God's Eye View server at ${CHAPPA_FALLBACK_URL}`);
      return { apiBase: CHAPPA_FALLBACK_URL, child: null };
    }
  }

  const targetUrl = `http://${opts.host}:${opts.port}`;
  if (!opts.autoStart) {
    log(`autoStart disabled; pointing tools at ${targetUrl}`);
    return { apiBase: targetUrl, child: null };
  }

  if (!existsSync(path.join(appDir, 'node_modules'))) {
    throw new Error(
      `God's Eye View dependencies are not installed in ${appDir}. ` +
      'Run plugins/gods-eye-view/install.sh or install.ps1 first.',
    );
  }

  const launch = resolveViteLaunch(appDir, opts.host, opts.port);
  log(`starting full God's Eye View (${launch.mode}) at ${targetUrl} from ${appDir}`);

  const child = spawn(launch.command, launch.args, {
    cwd: appDir,
    env: {
      ...process.env,
      HOST: opts.host,
      PORT: String(opts.port),
      GEV_EMBED_FRAME_ANCESTORS: process.env.GEV_EMBED_FRAME_ANCESTORS || '*',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
  });

  if (child.stderr) {
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      for (const line of String(chunk).split(/\r?\n/)) {
        if (line.trim()) log(`[web] ${line.trim()}`);
      }
    });
  }

  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`God's Eye View server exited early with code ${child.exitCode}`);
    }
    if (await probeHttp(targetUrl, 600)) {
      log(`full God's Eye View ready at ${targetUrl}`);
      return { apiBase: targetUrl, child };
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  try {
    child.kill('SIGTERM');
  } catch (_err) {
    // Best-effort teardown when startup times out.
  }
  throw new Error(`God's Eye View server did not become ready at ${targetUrl} within 25s`);
}

function stopChild(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  try {
    child.kill('SIGTERM');
  } catch (_err) {
    // Ignore already-exited child during shutdown.
  }
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const appDir = resolveAppDir(opts.appDir);
  const { apiBase, child } = await ensureAppServer(opts, appDir);

  const cleanup = () => stopChild(child);
  process.once('SIGINT', () => { cleanup(); process.exit(0); });
  process.once('SIGTERM', () => { cleanup(); process.exit(0); });
  process.once('exit', cleanup);

  const serverMod = await import(pathToFileURL(path.join(appDir, 'server', 'mcp', 'server.js')).href);
  const stdioMod = await import(pathToFileURL(path.join(appDir, 'server', 'mcp', 'stdio.js')).href);
  const keyMod = await import(pathToFileURL(path.join(appDir, 'server', 'mcp', 'panelKey.js')).href);

  const panelKey = keyMod.sharedPanelKey();
  const server = serverMod.createLocalMcpServer({ apiBase, panelKey });
  log(`MCP stdio ready -> ${apiBase} (30 tools + ui://gods-eye-view/globe)`);

  try {
    await stdioMod.serveStdio(server, {
      input: process.stdin,
      output: process.stdout,
      log: (line) => log(line),
    });
  } finally {
    cleanup();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    log(`fatal: ${err?.message || err}`);
    process.exit(1);
  });
}
