/**
 * Verification tests for @chappa/vigil DeepSeek Harness plugin.
 *
 * Covers:
 *   1. Native Cordis bundle manifest, cordis.patch.yml, icon.svg, and SKILL.md parity.
 *   2. Cordis plugin apply() registration of mcpManager (both local stdio and remote
 *      streamable-http modes), bundled skills provider, systemPrompt SOC guidance,
 *      and clean effect disposal.
 *   3. CLI flag parsing for vigil_mcp.mjs.
 *   4. Live end-to-end stdio JSON-RPC MCP session spawning vigil_mcp.mjs against real
 *      Vigil `tools/mcp/vigil.py` + PostgreSQL:
 *        - initialize handshake (serverInfo.name === 'vigil')
 *        - tools/list (all 35 real upstream Vigil SOC tools)
 *        - live tools/call (list_cases, list_findings, get_technique_rollup, list_approval_actions)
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
import { parseCliArgs, resolveAppDir, resolvePythonBin } from './vigil_mcp.mjs';

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(PLUGIN_DIR, '../..');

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

test('bundle manifest, cordis.patch.yml, icon.svg, and SKILL.md copies match DeepSeek Harness contract', () => {
  const pkg = JSON.parse(readFileSync(path.join(PLUGIN_DIR, 'package.json'), 'utf8'));
  assert.equal(pkg.name, '@chappa/vigil');
  assert.equal(pkg.license, 'Apache-2.0');
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml');
  assert.ok(pkg.engines?.dsh);
  assert.ok(pkg.files.includes('skills'));
  assert.ok(pkg.files.includes('vigil_mcp.mjs'));
  assert.ok(existsSync(path.join(PLUGIN_DIR, 'icon.svg')));

  const patch = readFileSync(path.join(PLUGIN_DIR, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /id:\s*vigil/);
  assert.match(patch, /name:\s*['"]@chappa\/vigil['"]/);

  const pluginSkill = readFileSync(path.join(PLUGIN_DIR, 'skills/vigil/SKILL.md'), 'utf8');
  const repoSkill = readFileSync(path.join(REPO_ROOT, '.dsh/skills/vigil/SKILL.md'), 'utf8');
  assert.equal(repoSkill, pluginSkill, '.dsh/skills/vigil/SKILL.md must match plugin SKILL.md');
  assert.match(pluginSkill, /^---\r?\nname:\s*vigil\r?\n/);
  assert.match(pluginSkill, /mcp__vigil__create_approval_action/);
  assert.match(pluginSkill, /mcp__vigil__create_case_from_killchain/);
});

test('Cordis plugin apply() registers managed MCP server, bundled skill provider, and SOC guidance', async () => {
  assert.equal(name, 'vigil');

  const cfg = resolvePluginConfig({
    toolLoading: 'eager',
    port: 6999,
    autoStart: false,
    autoStartWeb: false,
    apiBase: 'http://127.0.0.1:16987',
    pgHost: '127.0.0.1',
    pgPort: 15432,
  });
  assert.equal(cfg.toolLoading, 'eager');
  assert.equal(cfg.port, 6999);
  assert.equal(cfg.autoStart, false);
  assert.equal(cfg.autoStartWeb, false);
  assert.equal(cfg.apiBase, 'http://127.0.0.1:16987');
  assert.equal(cfg.pgHost, '127.0.0.1');
  assert.equal(cfg.pgPort, 15432);

  const stdioEntry = buildServerEntry(cfg);
  assert.equal(stdioEntry.transport, 'stdio');
  assert.equal(stdioEntry.command, process.execPath);
  assert.ok(String(stdioEntry.args[0]).endsWith('vigil_mcp.mjs'));
  assert.equal(stdioEntry.env.VIGIL_PORT, '6999');
  assert.equal(stdioEntry.env.VIGIL_AUTO_START, '0');
  assert.equal(stdioEntry.env.VIGIL_AUTO_START_WEB, '0');
  assert.equal(stdioEntry.env.VIGIL_API_BASE, 'http://127.0.0.1:16987');
  assert.equal(stdioEntry.env.POSTGRES_HOST, '127.0.0.1');
  assert.equal(stdioEntry.env.POSTGRES_PORT, '15432');

  const httpEntry = buildServerEntry(resolvePluginConfig({
    mcpUrl: 'https://vigil.example.com/mcp',
    mcpToken: 'vgl_mcp_test_token',
  }));
  assert.equal(httpEntry.transport, 'streamable-http');
  assert.equal(httpEntry.url, 'https://vigil.example.com/mcp');
  assert.equal(httpEntry.headers.Authorization, 'Bearer vgl_mcp_test_token');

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

  apply(mockCtx, { toolLoading: 'on-demand', port: 6987 });
  assert.ok(registeredServers.has('vigil'));
  assert.equal(registeredServers.get('vigil').toolLoading, 'on-demand');
  assert.equal(registeredSkillProviders.length, 1);

  const skillCandidates = await registeredSkillProviders[0].list();
  assert.equal(skillCandidates.length, 1);
  assert.equal(skillCandidates[0].name, 'vigil');
  assert.equal(skillCandidates[0].source, 'bundled');
  assert.equal(skillCandidates[0].rank, 600);
  assert.deepEqual(skillCandidates[0].invocation, { modelInvocable: true, userInvocable: true });

  const skillDef = await registeredSkillProviders[0].get();
  assert.equal(skillDef.name, 'vigil');
  assert.match(skillDef.content, /mcp__vigil__list_findings/);

  const directProvider = createSkillProvider();
  assert.equal((await directProvider.list())[0].name, 'vigil');

  assert.equal(promptSections.length, 1);
  assert.equal(promptSections[0].name, 'vigil');
  assert.equal(promptSections[0].order, 50);
  assert.match(promptSections[0].text, /mcp__vigil__create_approval_action/);
  assert.equal(effects.length, 3);

  for (const eff of effects) eff.fn()();
  assert.equal(registeredServers.size, 0);
  assert.equal(registeredSkillProviders.length, 0);
  assert.equal(promptSections.length, 0);
});

test('parseCliArgs parses launcher flags cleanly', () => {
  const parsed = parseCliArgs([
    '--port', '16987',
    '--host', '127.0.0.1',
    '--pg-port', '15432',
    '--no-autostart',
    '--no-web',
  ]);
  assert.equal(parsed.port, 16987);
  assert.equal(parsed.host, '127.0.0.1');
  assert.equal(parsed.pgPort, 15432);
  assert.equal(parsed.autoStart, false);
  assert.equal(parsed.autoStartWeb, false);
});

test('live stdio MCP session serves all 35 real Vigil SOC tools against PostgreSQL', async (t) => {
  let appDir = '';
  let pythonBin = '';
  try {
    appDir = resolveAppDir(process.env.VIGIL_APP_DIR || '');
    pythonBin = resolvePythonBin(appDir, process.env.VIGIL_PYTHON || '');
  } catch (err) {
    t.skip(`No built local Vigil checkout with .venv available (${err.message})`);
    return;
  }

  const hasLocalPg = (await tcpOpen('127.0.0.1', 15432, 300)) || (await tcpOpen('127.0.0.1', 5432, 300));
  if (!hasLocalPg) {
    t.skip('No local PostgreSQL listening on 15432 or 5432');
    return;
  }

  const launcher = path.join(PLUGIN_DIR, 'vigil_mcp.mjs');
  const child = spawn(
    process.execPath,
    [launcher, '--app-dir', appDir, '--python', pythonBin, '--no-web'],
    {
      env: {
        ...process.env,
        VIGIL_AUTO_START: '1',
        VIGIL_AUTO_START_WEB: '0',
        DEV_MODE: 'true',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );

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

  function sendNotification(method, params = {}) {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  }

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
      clientInfo: { name: 'dsh-vigil-test', version: '0.2.3' },
    });
    assert.equal(init.result?.serverInfo?.name, 'vigil');
    sendNotification('notifications/initialized');

    const toolsResp = await rpc(2, 'tools/list');
    const names = (toolsResp.result?.tools || []).map((item) => item.name);
    assert.equal(names.length, 35, `Expected all 35 Vigil SOC tools, got ${names.length}`);
    for (const required of [
      'list_findings',
      'get_finding',
      'dismiss_finding',
      'list_completed_hunts',
      'replay_hunt',
      'get_technique_rollup',
      'list_cases',
      'get_case',
      'create_case',
      'update_case',
      'create_case_from_killchain',
      'add_case_evidence',
      'add_case_ioc',
      'bulk_add_iocs',
      'get_case_iocs',
      'add_case_mitre_techniques',
      'add_case_timeline_entry',
      'add_resolution_step',
      'escalate_case',
      'close_case',
      'create_approval_action',
      'list_approval_actions',
      'get_approval_action',
      'approve_action',
      'reject_action',
    ]) {
      assert.ok(names.includes(required), `Missing tool ${required}`);
    }

    const casesResp = await rpc(3, 'tools/call', {
      name: 'list_cases',
      arguments: { limit: 10 },
    });
    assert.ok(!casesResp.result?.isError, `list_cases failed: ${JSON.stringify(casesResp)}`);
    const casesPayload = JSON.parse(casesResp.result?.content?.[0]?.text || 'null');
    const caseList = Array.isArray(casesPayload) ? casesPayload : casesPayload?.cases;
    assert.ok(Array.isArray(caseList), `Expected cases array: ${JSON.stringify(casesPayload)}`);

    if (caseList.length > 0 && caseList[0]?.case_id) {
      const oneCaseResp = await rpc(31, 'tools/call', {
        name: 'get_case',
        arguments: { case_id: caseList[0].case_id },
      });
      assert.ok(!oneCaseResp.result?.isError, `get_case failed: ${JSON.stringify(oneCaseResp)}`);
      const oneCase = JSON.parse(oneCaseResp.result?.content?.[0]?.text || '{}');
      assert.equal(oneCase.case_id, caseList[0].case_id);
    }

    const findingsResp = await rpc(4, 'tools/call', {
      name: 'list_findings',
      arguments: { limit: 10 },
    });
    assert.ok(!findingsResp.result?.isError, `list_findings failed: ${JSON.stringify(findingsResp)}`);
    const findingsPayload = JSON.parse(findingsResp.result?.content?.[0]?.text || 'null');
    const findingList = Array.isArray(findingsPayload) ? findingsPayload : findingsPayload?.findings;
    assert.ok(Array.isArray(findingList), `Expected findings array: ${JSON.stringify(findingsPayload)}`);

    const rollupResp = await rpc(5, 'tools/call', {
      name: 'get_technique_rollup',
      arguments: { min_confidence: 0.0, time_range: 'all' },
    });
    assert.ok(!rollupResp.result?.isError, `get_technique_rollup failed: ${JSON.stringify(rollupResp)}`);
    const rollupPayload = JSON.parse(rollupResp.result?.content?.[0]?.text || 'null');
    assert.ok(rollupPayload !== null && typeof rollupPayload === 'object', `Unexpected rollup: ${JSON.stringify(rollupPayload)}`);
    assert.equal(rollupPayload.error, undefined, `get_technique_rollup returned error: ${JSON.stringify(rollupPayload)}`);

    const approvalsResp = await rpc(6, 'tools/call', {
      name: 'list_approval_actions',
      arguments: {},
    });
    assert.ok(!approvalsResp.result?.isError, `list_approval_actions failed: ${JSON.stringify(approvalsResp)}`);
    const approvalsPayload = JSON.parse(approvalsResp.result?.content?.[0]?.text || '{}');
    assert.equal(approvalsPayload.success, true, `list_approval_actions failed: ${JSON.stringify(approvalsPayload)}`);
    assert.ok(Array.isArray(approvalsPayload.actions));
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
