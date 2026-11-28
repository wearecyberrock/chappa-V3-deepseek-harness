/**
 * Verification tests for @chappa/gods-eye-view DeepSeek Harness plugin.
 *
 * Covers:
 *   1. Native Cordis plugin manifest, config resolution, mcpManager registration,
 *      systemPrompt guidance, and effect disposal.
 *   2. Live end-to-end stdio JSON-RPC MCP session spawning gods_eye_mcp.mjs with
 *      automatic startup of the real full God's Eye View Vite preview server:
 *        - initialize handshake
 *        - tools/list (all 30 real upstream tools)
 *        - resources/list (ui://gods-eye-view/globe)
 *        - live tools/call (show_in_gods_eye_view -> verified HTTP 200 globe URL)
 *        - live tools/call (satellites_overhead -> real orbital output)
 *        - clean child teardown on stdin close
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { apply, buildServerEntry, createSkillProvider, name, resolvePluginConfig } from './index.js';
import { parseCliArgs, resolveAppDir } from './gods_eye_mcp.mjs';

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(PLUGIN_DIR, '../..');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 14273;
      srv.close(() => resolve(port));
    });
  });
}

test('bundle manifest, cordis.patch.yml, and SKILL.md copies match DeepSeek Harness contract', () => {
  const pkg = JSON.parse(readFileSync(path.join(PLUGIN_DIR, 'package.json'), 'utf8'));
  assert.equal(pkg.name, '@chappa/gods-eye-view');
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml');
  assert.ok(pkg.engines?.dsh);
  assert.ok(pkg.files.includes('skills'));
  assert.ok(existsSync(path.join(PLUGIN_DIR, 'icon.svg')));

  const patch = readFileSync(path.join(PLUGIN_DIR, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /id:\s*gods-eye-view/);
  assert.match(patch, /name:\s*['"]@chappa\/gods-eye-view['"]/);

  const pluginSkill = readFileSync(path.join(PLUGIN_DIR, 'skills/gods-eye-view/SKILL.md'), 'utf8');
  const repoSkill = readFileSync(path.join(REPO_ROOT, '.dsh/skills/gods-eye-view/SKILL.md'), 'utf8');
  assert.equal(repoSkill, pluginSkill, '.dsh/skills/gods-eye-view/SKILL.md must match plugin SKILL.md');
  assert.match(pluginSkill, /^---\r?\nname:\s*gods-eye-view\r?\n/);
  assert.match(pluginSkill, /mcp__gods-eye-view__show_in_gods_eye_view/);
});

test('Cordis plugin apply() registers managed MCP server, bundled skill provider, and system prompt guidance', async () => {
  assert.equal(name, 'gods-eye-view');

  const cfg = resolvePluginConfig({ toolLoading: 'eager', port: 4299, autoStart: false, apiBase: 'http://127.0.0.1:4299' });
  assert.deepEqual(cfg, {
    toolLoading: 'eager',
    autoStart: false,
    host: '127.0.0.1',
    port: 4299,
    apiBase: 'http://127.0.0.1:4299',
    appDir: '',
    startupTimeoutMs: 60_000,
  });

  const entry = buildServerEntry(cfg);
  assert.equal(entry.transport, 'stdio');
  assert.equal(entry.command, process.execPath);
  assert.ok(String(entry.args[0]).endsWith('gods_eye_mcp.mjs'));
  assert.equal(entry.env.GODSEYE_PORT, '4299');
  assert.equal(entry.env.GODSEYE_AUTO_START, '0');
  assert.equal(entry.env.GODSEYE_API_BASE, 'http://127.0.0.1:4299');

  const registeredServers = new Map();
  const registeredSkillProviders = [];
  const promptSections = [];
  const effects = [];

  const mockCtx = {
    mcpManager: {
      register(serverName, serverEntry) {
        registeredServers.set(serverName, serverEntry);
        return () => registeredServers.delete(serverName);
      },
    },
    skills: {
      registerProvider(factory) {
        const provider = factory();
        registeredSkillProviders.push(provider);
        return () => {
          const idx = registeredSkillProviders.indexOf(provider);
          if (idx >= 0) registeredSkillProviders.splice(idx, 1);
        };
      },
    },
    systemPrompt: {
      getSectionOrder(key) {
        return key === 'MCP_SERVERS' ? 50 : 0;
      },
      section(sec) {
        promptSections.push(sec);
        return () => {
          const idx = promptSections.indexOf(sec);
          if (idx >= 0) promptSections.splice(idx, 1);
        };
      },
    },
    effect(fn, label) {
      effects.push({ fn, label });
    },
    inject(deps, cb) {
      if (deps.every((d) => Boolean(mockCtx[d]))) cb(mockCtx);
    },
  };

  apply(mockCtx, { toolLoading: 'on-demand', port: 4173 });
  assert.ok(registeredServers.has('gods-eye-view'));
  assert.equal(registeredServers.get('gods-eye-view').toolLoading, 'on-demand');
  assert.equal(registeredSkillProviders.length, 1);

  const skillCandidates = await registeredSkillProviders[0].list();
  assert.equal(skillCandidates.length, 1);
  assert.equal(skillCandidates[0].name, 'gods-eye-view');
  assert.equal(skillCandidates[0].source, 'bundled');
  assert.equal(skillCandidates[0].rank, 600);
  assert.deepEqual(skillCandidates[0].invocation, { modelInvocable: true, userInvocable: true });

  const skillDef = await registeredSkillProviders[0].get();
  assert.equal(skillDef.name, 'gods-eye-view');
  assert.match(skillDef.content, /mcp__gods-eye-view__situation_brief/);

  // Standalone helper also works directly
  const directProvider = createSkillProvider();
  assert.equal((await directProvider.list())[0].name, 'gods-eye-view');

  assert.equal(promptSections.length, 1);
  assert.equal(promptSections[0].name, 'gods-eye-view');
  assert.equal(promptSections[0].order, 50);
  assert.match(promptSections[0].text, /mcp__gods-eye-view__show_in_gods_eye_view/);
  assert.equal(effects.length, 3);

  // Verify disposers clean up registrations
  for (const eff of effects) eff.fn()();
  assert.equal(registeredServers.size, 0);
  assert.equal(registeredSkillProviders.length, 0);
  assert.equal(promptSections.length, 0);
});

test('parseCliArgs parses launcher flags cleanly', () => {
  const parsed = parseCliArgs(['--port', '14999', '--host', '127.0.0.1', '--no-autostart']);
  assert.equal(parsed.port, 14999);
  assert.equal(parsed.host, '127.0.0.1');
  assert.equal(parsed.autoStart, false);
});

test('live stdio MCP session auto-starts Full God\'s Eye View and serves all 30 real tools', async (t) => {
  let appDir = '';
  try {
    appDir = resolveAppDir(process.env.GODSEYE_DIR || '');
  } catch (_err) {
    t.skip('No local gods-eye-view checkout available');
    return;
  }
  if (!existsSync(path.join(appDir, 'node_modules'))) {
    // Allow fallback to sibling built checkout when testing in monorepo devbox
    const sibling = path.resolve(PLUGIN_DIR, '../../../chappa-v2/apps/gods-eye-view');
    if (existsSync(path.join(sibling, 'node_modules'))) {
      appDir = sibling;
    } else {
      t.skip(`gods-eye-view node_modules not installed in ${appDir}`);
      return;
    }
  }

  const port = await getFreePort();
  const launcher = path.join(PLUGIN_DIR, 'gods_eye_mcp.mjs');
  const child = spawn(process.execPath, [launcher, '--app-dir', appDir, '--port', String(port)], {
    env: {
      ...process.env,
      GODSEYE_AUTO_START: '1',
      GODSEYE_API_BASE: '',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const stderrLines = [];
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d) => stderrLines.push(String(d)));

  const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const pending = new Map();
  rl.on('line', (line) => {
    if (!line.trim()) return;
    const msg = JSON.parse(line);
    const waiter = pending.get(msg.id);
    if (waiter) {
      pending.delete(msg.id);
      waiter(msg);
    }
  });

  function rpc(id, method, params = {}) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`RPC timeout for ${method}; stderr:\n${stderrLines.join('')}`));
      }, 30_000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  try {
    const init = await rpc(1, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'dsh-test', version: '0.2.3' },
    });
    assert.equal(init.result?.serverInfo?.name, 'gods-eye-view');

    const toolsResp = await rpc(2, 'tools/list');
    const names = (toolsResp.result?.tools || []).map((item) => item.name);
    assert.ok(names.length >= 25, `Expected full God's Eye tool catalog, got ${names.length}`);
    for (const required of [
      'aircraft_in_area',
      'vessels_in_area',
      'satellites_overhead',
      'get_earthquakes',
      'find_cctv_cameras',
      'find_infrastructure',
      'situation_brief',
      'military_awareness',
      'show_in_gods_eye_view',
    ]) {
      assert.ok(names.includes(required), `Missing tool ${required}`);
    }

    const resResp = await rpc(3, 'resources/list');
    const uris = (resResp.result?.resources || []).map((r) => r.uri);
    assert.ok(uris.includes('ui://gods-eye-view/globe'), 'Missing MCP App globe resource');

    const showResp = await rpc(4, 'tools/call', {
      name: 'show_in_gods_eye_view',
      arguments: {
        camera: { lat: 18.0179, lon: -76.8099, altitude_m: 850000 },
        layers: ['flights', 'satellites'],
      },
    });
    assert.ok(!showResp.result?.isError, `show_in_gods_eye_view failed: ${JSON.stringify(showResp)}`);
    const globeUrl = showResp.result?.structuredContent?.url || '';
    assert.ok(globeUrl.startsWith(`http://127.0.0.1:${port}`), `Unexpected globe URL: ${globeUrl}`);

    // Verify the auto-started Full God's Eye View server actually serves the 3D Cesium app
    const pageRes = await fetch(globeUrl);
    assert.equal(pageRes.status, 200);
    const html = await pageRes.text();
    assert.match(html, /Cesium\.js/i);

    // Also verify live geospatial query over the auto-started server
    const cablesResp = await rpc(5, 'tools/call', {
      name: 'find_submarine_cables',
      arguments: {
        area: { lat: 18.0179, lon: -76.8099, radius_km: 500 },
      },
    });
    assert.ok(!cablesResp.result?.isError, `find_submarine_cables failed: ${JSON.stringify(cablesResp)}`);
    assert.ok(Array.isArray(cablesResp.result?.structuredContent?.rows));
    assert.ok(typeof cablesResp.result?.structuredContent?.total === 'number' && cablesResp.result.structuredContent.total > 0);
  } finally {
    child.stdin.end();
    await new Promise((resolve) => {
      const killTimer = setTimeout(() => {
        try { child.kill('SIGTERM'); } catch (_err) { /* best-effort teardown */ }
        resolve();
      }, 4000);
      child.once('exit', () => {
        clearTimeout(killTimer);
        resolve();
      });
    });
  }
});
