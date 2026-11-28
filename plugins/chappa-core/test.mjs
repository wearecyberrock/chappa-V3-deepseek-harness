/**
 * Verification tests for @chappa/core DeepSeek Harness plugin.
 *
 * Covers:
 *   1. Bundle manifest, cordis.patch.yml, icon.svg, client assets, and SKILL.md parity.
 *   2. Cordis apply() hook: webserver/index-inject rows, webServer.register prefix route,
 *      bundled skills provider, owner write guard, and effect disposal.
 *   3. Voice core unit tests: presets (Ultron, JARVIS, Roamie), speakableText stripping,
 *      sanitizeSettings bounds, and STT engine selection.
 *   4. Live HTTP server tests (isolated temp CHAPPA_HOME):
 *        - /chappa-core/assets/* and /chappa-core/demo
 *        - GET /api/status (never leaks secrets) & POST /api/settings (0600 file perms)
 *        - POST /api/tts with mocked Fish Audio (including model fallback chain) + browser fallback
 *        - POST /api/voice-studio/voices (URL stripping + delete) & /api/voice-studio/clone
 *        - POST /api/stt with mocked Fish ASR & Groq Whisper + browser fallback
 *   5. install.sh --dry-run check.
 */

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { getGodsEyeState, lookupEmailOsint, pollHudEvents } from './hud_bus.mjs';
import { apply, buildHudMcpEntry, buildIndexInjections, createSkillProvider, name, resolvePluginConfig } from './index.js';
import { startStandaloneServer } from './server.mjs';
import {
  VOICE_PRESETS,
  assetsPresent,
  chooseSttEngine,
  configFile,
  sanitizeSettings,
  speakableText,
} from './voice_core.mjs';

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(PLUGIN_DIR, '../..');

test('bundle manifest, cordis.patch.yml, icon.svg, assets, and SKILL.md parity', () => {
  const pkg = JSON.parse(readFileSync(path.join(PLUGIN_DIR, 'package.json'), 'utf8'));
  assert.equal(pkg.name, '@chappa/core');
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml');
  assert.ok(pkg.engines?.dsh);
  assert.ok(pkg.files.includes('client'));
  assert.ok(pkg.files.includes('skills'));
  assert.ok(pkg.files.includes('hud_bus.mjs'));
  assert.ok(pkg.files.includes('hud_mcp.mjs'));
  assert.equal(assetsPresent(), true);

  const patch = readFileSync(path.join(PLUGIN_DIR, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /name:\s*'@chappa\/core'/);
  assert.ok(existsSync(path.join(PLUGIN_DIR, 'icon.svg')));

  const pluginSkill = readFileSync(path.join(PLUGIN_DIR, 'skills/chappa-core/SKILL.md'), 'utf8');
  const workspaceSkill = readFileSync(path.join(REPO_ROOT, '.dsh/skills/chappa-core/SKILL.md'), 'utf8');
  assert.equal(pluginSkill, workspaceSkill);

  const provider = createSkillProvider();
  const listed = provider.list();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].name, 'chappa-core');
  assert.ok(provider.load('chappa-core')?.content.includes('Ultron'));
  assert.ok(provider.load('chappa-core')?.content.includes('chappa_summon_hologram'));
});

test('Cordis apply() registers index-inject, webServer prefix route, HUD MCP server, prompt guidance, skill provider, and disposes cleanly', () => {
  assert.equal(name, 'chappa-core');
  assert.deepEqual(resolvePluginConfig({ basePath: '/custom/', theme: 'cyan' }), { basePath: '/custom', theme: 'cyan' });
  const mcpEntry = buildHudMcpEntry();
  assert.equal(mcpEntry.transport, 'stdio');
  assert.ok(String(mcpEntry.args[0]).endsWith('hud_mcp.mjs'));

  const events = new Map();
  const routes = [];
  const skillProviders = [];
  const mcpServers = [];
  const promptSections = [];
  const disposers = [];
  let disposedCount = 0;

  const ctx = {
    on(evt, fn) {
      events.set(evt, fn);
      return () => { disposedCount += 1; };
    },
    effect(fn) {
      disposers.push(fn);
    },
    inject(deps, cb) {
      cb({
        webServer: {
          register(route) {
            routes.push(route);
            return () => { disposedCount += 1; };
          },
        },
        skills: {
          registerProvider(factory) {
            skillProviders.push(factory());
            return () => { disposedCount += 1; };
          },
        },
        mcpManager: {
          register(id, entry) {
            mcpServers.push({ id, entry });
            return () => { disposedCount += 1; };
          },
        },
        systemPrompt: {
          getSectionOrder: () => 50,
          section(sec) {
            promptSections.push(sec);
            return () => { disposedCount += 1; };
          },
        },
        effect(fn) {
          disposers.push(fn);
        },
      });
    },
  };

  apply(ctx, { theme: 'crimson' });
  assert.ok(events.has('webserver/index-inject'));
  assert.equal(routes.length, 1);
  assert.equal(routes[0].kind, 'prefix');
  assert.equal(routes[0].path, '/chappa-core');
  assert.equal(routes[0].auth, 'required');
  assert.equal(skillProviders.length, 1);
  assert.equal(mcpServers.length, 1);
  assert.equal(mcpServers[0].id, 'chappa-core');
  assert.equal(promptSections.length, 1);
  assert.ok(promptSections[0].text.includes('chappa_summon_hologram'));

  const table = [];
  events.get('webserver/index-inject')(table);
  assert.ok(table.some((r) => r.kind === 'global' && r.name === '__CHAPPA_CORE__'));
  assert.ok(table.some((r) => r.kind === 'style' && r.text.includes('--dsw-alias-bg-base') && r.text.includes('#cc-holo-stage')));
  assert.ok(table.some((r) => r.kind === 'script-src' && r.src === '/chappa-core/assets/chappa-globe.js'));
  assert.ok(table.some((r) => r.kind === 'script-src' && r.src === '/chappa-core/assets/chappa-terminal.js'));
  assert.ok(table.some((r) => r.kind === 'script-src' && r.src === '/chappa-core/assets/chappa-holo.js'));
  assert.ok(table.some((r) => r.kind === 'script-src' && r.src === '/chappa-core/assets/chappa-core.js'));

  const directRows = buildIndexInjections({ theme: 'violet' });
  assert.equal(directRows[0].value.settings.theme, 'violet');

  for (const d of disposers) d()();
  assert.equal(disposedCount, 5);
});

test('voice presets, speakableText stripping, sanitizeSettings, and STT selection', () => {
  const ids = VOICE_PRESETS.map((p) => p.id);
  assert.deepEqual(ids, ['ultron', 'jarvis', 'roamie']);
  assert.equal(VOICE_PRESETS[0].fishId, 'a0739d5765be4143a15dc37f91f19163');
  assert.equal(VOICE_PRESETS[1].fishId, '06cfdb3653a4496983d6ad77f98cc184');

  const cleaned = speakableText('## Alert\nCheck [docs](https://example.com) and ```js\nconsole.log(1)\n``` now!');
  assert.ok(cleaned.includes('Alert'));
  assert.ok(cleaned.includes('docs'));
  assert.ok(cleaned.includes('(code omitted)'));
  assert.ok(!cleaned.includes('https://'));

  const clamped = sanitizeSettings({ speed: 99, maskIntensity: -5, theme: 'invalid', sttEngine: 'bogus', autoSpeak: false });
  assert.equal(clamped.speed, 2);
  assert.equal(clamped.maskIntensity, 0.2);
  assert.equal(clamped.theme, 'crimson');
  assert.equal(clamped.sttEngine, 'auto');
  assert.equal(clamped.autoSpeak, false);

  const orig = { ...process.env };
  try {
    delete process.env.FISH_AUDIO_API_KEY;
    delete process.env.FISH_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.CHAPPA_WHISPER_URL;
    assert.equal(chooseSttEngine('auto', {}), 'browser');
    assert.equal(chooseSttEngine('auto', { fish: 'fk' }), 'fish');
    assert.equal(chooseSttEngine('auto', { fish: 'fk', groq: 'gk' }), 'groq');
    assert.equal(chooseSttEngine('auto', { whisperUrl: 'http://127.0.0.1:8000/v1', groq: 'gk' }), 'local');
  } finally {
    process.env = orig;
  }
});

test('live standalone server: assets, status, 0600 settings, Fish TTS + fallback, Voice Studio, and STT', async () => {
  const tmpHome = mkdtempSync(path.join(os.tmpdir(), 'chappa-core-test-'));
  const savedEnv = {
    CHAPPA_HOME: process.env.CHAPPA_HOME,
    FISH_AUDIO_API_KEY: process.env.FISH_AUDIO_API_KEY,
    FISH_API_KEY: process.env.FISH_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    CHAPPA_WHISPER_URL: process.env.CHAPPA_WHISPER_URL,
  };
  process.env.CHAPPA_HOME = tmpHome;
  delete process.env.FISH_AUDIO_API_KEY;
  delete process.env.FISH_API_KEY;
  delete process.env.GROQ_API_KEY;
  delete process.env.OPENAI_API_KEY;
  delete process.env.CHAPPA_WHISPER_URL;

  const fishCalls = [];
  const fakeMp3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(128, 0xaa)]);
  const mockFetch = async (url, init) => {
    const u = String(url);
    fishCalls.push({ url: u, headers: init?.headers });
    if (u.endsWith('/v1/tts')) {
      // Simulate first model returning 503, second succeeding to test model fallback chain.
      if (init?.headers?.model === 's2.1-pro-free') {
        return new Response('busy', { status: 503 });
      }
      return new Response(fakeMp3, { status: 200, headers: { 'content-type': 'audio/mpeg' } });
    }
    if (u.endsWith('/v1/asr')) {
      return new Response(JSON.stringify({ text: 'status report ultron' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.endsWith('/model')) {
      return new Response(JSON.stringify({ _id: 'deadbeef1234567890abcdef12345678' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response('not found', { status: 404 });
  };

  const srv = await startStandaloneServer({ port: 0, fetchImpl: mockFetch });
  const base = `http://127.0.0.1:${srv.port}/chappa-core`;

  try {
    // 1. Demo HTML & static assets.
    const demoRes = await fetch(`${base}/`);
    assert.equal(demoRes.status, 200);
    assert.ok((await demoRes.text()).includes('chappa-core.js'));

    const jsRes = await fetch(`${base}/assets/chappa-core.js`);
    assert.equal(jsRes.status, 200);
    assert.ok((await jsRes.text()).includes('window.ChappaCore'));

    // 2. Status before keys -> no Fish key, browser STT.
    const st1 = await (await fetch(`${base}/api/status`)).json();
    assert.equal(st1.ok, true);
    assert.equal(st1.tts.fish.keySet, false);
    assert.equal(st1.stt.active, 'browser');
    assert.equal(st1.voices.length, 3);

    // 3. TTS without Fish key returns browser fallback (or edge-tts if installed).
    const ttsNoKey = await fetch(`${base}/api/tts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Perimeter check complete.', voiceId: 'ultron' }),
    });
    assert.equal(ttsNoKey.status, 200);

    // 4. Save Fish key + settings -> 0600 perms and status never returns raw secret.
    const secretVal = 'fish_test_secret_9876543210';
    const saveRes = await fetch(`${base}/api/settings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ settings: { voiceId: 'jarvis', theme: 'cyan' }, keys: { fish: secretVal } }),
    });
    const saveText = await saveRes.text();
    assert.equal(saveRes.status, 200);
    assert.ok(!saveText.includes(secretVal), 'API response must never leak stored secret');
    const saveJson = JSON.parse(saveText);
    assert.equal(saveJson.status.tts.fish.keySet, true);
    assert.equal(saveJson.status.tts.fish.source, 'config');
    assert.equal(saveJson.status.settings.voiceId, 'jarvis');
    if (process.platform !== 'win32') {
      assert.equal(statSync(configFile()).mode & 0o777, 0o600);
    }

    // 5. TTS with Fish key hits Fish API with fallback from s2.1-pro-free -> s2.1-pro.
    const ttsFish = await fetch(`${base}/api/tts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Good evening.', voiceId: 'jarvis' }),
    });
    assert.equal(ttsFish.status, 200);
    assert.equal(ttsFish.headers.get('content-type'), 'audio/mpeg');
    assert.equal(ttsFish.headers.get('x-chappa-engine'), 'fish:s2.1-pro');
    assert.equal((await ttsFish.arrayBuffer()).byteLength, fakeMp3.length);
    assert.ok(fishCalls.some((c) => c.url.endsWith('/v1/tts') && c.headers?.model === 's2.1-pro-free'));
    assert.ok(fishCalls.some((c) => c.url.endsWith('/v1/tts') && c.headers?.model === 's2.1-pro'));

    // 6. Voice Studio add custom Fish URL + delete.
    const addJson = await (await fetch(`${base}/api/voice-studio/voices`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Friday', fishId: 'https://fish.audio/m/abcdef0123456789abcdef0123456789/' }),
    })).json();
    assert.equal(addJson.ok, true);
    assert.equal(addJson.voices.length, 4);
    assert.equal(addJson.voices[3].fishId, 'abcdef0123456789abcdef0123456789');

    const delJson = await (await fetch(`${base}/api/voice-studio/voices/${addJson.id}`, { method: 'DELETE' })).json();
    assert.equal(delJson.ok, true);
    assert.equal(delJson.voices.length, 3);

    // 7. Voice Studio clone via Fish /model.
    const cloneJson = await (await fetch(`${base}/api/voice-studio/clone?name=Shakir`, {
      method: 'POST',
      headers: { 'content-type': 'audio/webm' },
      body: Buffer.alloc(2048, 0x11),
    })).json();
    assert.equal(cloneJson.ok, true);
    assert.equal(cloneJson.fishId, 'deadbeef1234567890abcdef12345678');
    assert.equal(cloneJson.voices.length, 4);

    // 8. Server STT via Fish ASR.
    const sttJson = await (await fetch(`${base}/api/stt`, {
      method: 'POST',
      headers: { 'content-type': 'audio/webm' },
      body: Buffer.alloc(2048, 0x22),
    })).json();
    assert.equal(sttJson.ok, true);
    assert.equal(sttJson.engine, 'fish');
    assert.equal(sttJson.text, 'status report ultron');
  } finally {
    await srv.close();
    rmSync(tmpHome, { recursive: true, force: true });
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('HUD hologram bus, God\'s Eye View plot/focus, passive Gmail OSINT dossier, and service probe routes', async () => {
  const tmpHome = mkdtempSync(path.join(os.tmpdir(), 'chappa-hud-test-'));
  const savedHome = process.env.CHAPPA_HOME;
  process.env.CHAPPA_HOME = tmpHome;

  const mockDns = {
    resolveMx: async () => [{ priority: 5, exchange: 'gmail-smtp-in.l.google.com' }],
    resolveTxt: async (host) => (host.startsWith('_dmarc.')
      ? [['v=DMARC1; p=none; sp=quarantine; rua=mailto:mailauth-reports@google.com']]
      : [['v=spf1 redirect=_spf.google.com']]),
    resolve4: async () => ['142.250.114.27'],
  };

  const srv = await startStandaloneServer({
    port: 0,
    dnsResolver: mockDns,
    fetchImpl: async () => new Response('ok', { status: 200 }),
  });
  const base = `http://127.0.0.1:${srv.port}/chappa-core`;

  try {
    // Serve new client assets.
    assert.equal((await fetch(`${base}/assets/chappa-holo.css`)).status, 200);
    assert.equal((await fetch(`${base}/assets/chappa-holo.js`)).status, 200);
    assert.equal((await fetch(`${base}/assets/chappa-globe.js`)).status, 200);

    // 1. Poll initial cursor -> seq 0, empty events.
    const p0 = await (await fetch(`${base}/api/hud/poll?since=0`)).json();
    assert.equal(p0.ok, true);
    assert.equal(p0.events.length, 0);

    // 2. Summon a hologram diagram + switch view + dismiss -> poll receives them in order.
    const sum = await (await fetch(`${base}/api/hud/summon`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ media: 'diagram', title: 'Attack Graph', body: 'graph LR\n A[Host] --> B[Vigil]' }),
    })).json();
    assert.equal(sum.ok, true);
    assert.equal(sum.event.type, 'summon_panel');

    const sw = await (await fetch(`${base}/api/hud/view`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ view: 'godseye', maskState: 'ALERT' }),
    })).json();
    assert.equal(sw.ok, true);
    assert.equal(sw.events.length, 2);

    const p1 = await (await fetch(`${base}/api/hud/poll?since=0`)).json();
    assert.equal(p1.events.length, 3);
    assert.equal(p1.events[0].title, 'Attack Graph');
    assert.equal(p1.events[1].view, 'godseye');
    assert.equal(p1.events[2].state, 'ALERT');

    // 3. Passive Gmail OSINT dossier + auto-plot on God's Eye View.
    const osintRes = await fetch(`${base}/api/osint/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'Alex.Mercer+ops@gmail.com', plotOnGodsEye: true }),
    });
    assert.equal(osintRes.status, 200);
    const osintJson = await osintRes.json();
    assert.equal(osintJson.ok, true);
    assert.equal(osintJson.dossier.entityType, 'GMAIL OSINT DOSSIER');
    assert.equal(osintJson.dossier.canonical, 'alexmercer@gmail.com');
    assert.ok(osintJson.dossier.diagram.includes('graph LR'));
    assert.equal(osintJson.dossier.pin.lat, 37.422);

    // Invalid email must reject cleanly with 400.
    const badEmail = await fetch(`${base}/api/osint/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email' }),
    });
    assert.equal(badEmail.status, 400);

    // 4. God's Eye View plot + focus + state persistence.
    const plotRes = await (await fetch(`${base}/api/godseye/plot`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        pins: [{ id: 'fra-1', label: 'Frankfurt IX', lat: 50.1109, lon: 8.6821, severity: 'high' }],
        arcs: [{ fromLat: 50.1109, fromLon: 8.6821, toLat: 18.0179, toLon: -76.8099, label: 'SSH' }],
      }),
    })).json();
    assert.equal(plotRes.ok, true);
    assert.ok(plotRes.state.pins.some((p) => p.id === 'fra-1'));
    assert.equal(plotRes.state.arcs.length, 1);

    const focusBad = await fetch(`${base}/api/godseye/focus`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lat: 999, lon: 0 }),
    });
    assert.equal(focusBad.status, 400);

    const geState = await (await fetch(`${base}/api/godseye/state`)).json();
    assert.equal(geState.ok, true);
    assert.ok(geState.pins.length >= 2);

    // 5. Direct unit test of lookupEmailOsint with offline resolver fallback.
    const directDossier = await lookupEmailOsint('sec@proton.me', { resolver: mockDns });
    assert.equal(directDossier.pin.lat, 46.2044);

    // 6. Services status probe.
    const svc = await (await fetch(`${base}/api/services/status`)).json();
    assert.equal(svc.ok, true);
    assert.equal(svc.services.vigil.live, true);
  } finally {
    await srv.close();
    rmSync(tmpHome, { recursive: true, force: true });
    if (savedHome === undefined) delete process.env.CHAPPA_HOME;
    else process.env.CHAPPA_HOME = savedHome;
  }
});

test('live stdio MCP server (hud_mcp.mjs) lists and executes all 5 hologram & God\'s Eye tools', async () => {
  const tmpHome = mkdtempSync(path.join(os.tmpdir(), 'chappa-mcp-test-'));
  const savedHome = process.env.CHAPPA_HOME;
  process.env.CHAPPA_HOME = tmpHome;

  const child = spawn(process.execPath, [path.join(PLUGIN_DIR, 'hud_mcp.mjs')], {
    env: { ...process.env, CHAPPA_HOME: tmpHome },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const pending = new Map();
  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      const resolve = pending.get(msg.id);
      if (resolve) { pending.delete(msg.id); resolve(msg); }
    }
  });

  const rpc = (id, method, params = {}) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`MCP timeout on ${method}`)), 5000);
    pending.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });

  try {
    const init = await rpc(1, 'initialize', { protocolVersion: '2025-03-26', clientInfo: { name: 'test', version: '1' } });
    assert.equal(init.result.serverInfo.name, 'chappa-core');

    const listed = await rpc(2, 'tools/list');
    const names = listed.result.tools.map((t) => t.name);
    assert.deepEqual(names, [
      'chappa_summon_hologram',
      'chappa_draw_diagram',
      'chappa_godseye_plot',
      'chappa_lookup_email',
      'chappa_switch_view',
      'chappa_open_terminal',
    ]);

    const diagRes = await rpc(3, 'tools/call', {
      name: 'chappa_draw_diagram',
      arguments: { title: 'Kill Chain', diagram: 'graph LR\n A[Phish] --> B[C2]', layout: 'LR' },
    });
    assert.equal(diagRes.result.isError, false);

    const plotRes = await rpc(4, 'tools/call', {
      name: 'chappa_godseye_plot',
      arguments: {
        title: 'Tor Node',
        pins: [{ label: '185.220.101.4', lat: 50.1109, lon: 8.6821, severity: 'high' }],
        switchView: true,
      },
    });
    assert.equal(plotRes.result.isError, false);

    const termRes = await rpc(5, 'tools/call', {
      name: 'chappa_open_terminal',
      arguments: { shell: 'ubuntu', command: 'uname -a', asHologram: true },
    });
    assert.equal(termRes.result.isError, false);

    const polled = pollHudEvents(0);
    assert.equal(polled.events.length, 3);
    assert.equal(polled.events[0].media, 'diagram');
    assert.equal(polled.events[1].type, 'godseye_plot');
    assert.equal(polled.events[2].media, 'terminal');
    assert.equal(getGodsEyeState().pins.length, 1);
  } finally {
    child.kill('SIGTERM');
    rmSync(tmpHome, { recursive: true, force: true });
    if (savedHome === undefined) delete process.env.CHAPPA_HOME;
    else process.env.CHAPPA_HOME = savedHome;
  }
});

test('interactive streaming PTY terminal, reverse proxies, defensive posture check, 315-tool search, hot modules, and update check', async () => {
  const http = await import('node:http');
  const tmpHome = mkdtempSync(path.join(os.tmpdir(), 'chappa-v3-ops-test-'));
  const savedHome = process.env.CHAPPA_HOME;
  process.env.CHAPPA_HOME = tmpHome;

  // Mock upstream servers for God's Eye View and Vigil AI SOC to verify exact HTML/path rewriting.
  const mockGods = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY' });
    res.end('<html><head><title>GEV</title></head><body><script src="/assets/app.js"></script></body></html>');
  });
  const mockVigil = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<html><head><base href="/"><meta name="vigil-base-path" content=""></head><body>Vigil Console</body></html>');
  });
  await new Promise((r) => mockGods.listen(0, '127.0.0.1', r));
  await new Promise((r) => mockVigil.listen(0, '127.0.0.1', r));
  const godsAddr = `http://127.0.0.1:${mockGods.address().port}`;
  const vigilAddr = `http://127.0.0.1:${mockVigil.address().port}`;

  const mockSupervisor = {
    resolveGodsEyeLiveUrl: async () => godsAddr,
    resolveVigilLiveUrl: async () => vigilAddr,
    startService: async () => ({ ok: true, live: true }),
    stopService: async () => ({ ok: true }),
    restartService: async () => ({ ok: true }),
    getStatus: async () => ({
      godseye: { live: true, url: godsAddr, installed: true, built: true },
      vigil: { live: true, url: vigilAddr, installed: true },
      postgres: { live: true, port: 15432 },
      redis: { live: false, port: 16379 },
    }),
    shutdownAll: () => {},
  };

  const mockDns = {
    resolve4: async () => ['140.82.121.4'],
    resolveMx: async () => [{ priority: 1, exchange: 'aspmx.l.google.com' }],
    resolveTxt: async (h) => (h.startsWith('_dmarc.') ? [['v=DMARC1; p=reject']] : [['v=spf1 include:_spf.google.com ~all']]),
  };
  const mockFetch = async (u) => {
    if (String(u).includes('api.github.com')) {
      return new Response(JSON.stringify([{
        tag_name: 'v3.1.0',
        name: 'Chappa V3.1.0',
        html_url: 'https://github.com/wearecyberrock/chappa-V3-deepseek-harness/releases/tag/v3.1.0',
        published_at: '2026-11-28T18:00:00Z',
        assets: [{ name: 'Chappa-V3-Setup-3.1.0.exe', size: 120_000_000, browser_download_url: 'https://example.invalid/Chappa-V3-Setup-3.1.0.exe' }],
      }]), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response('', {
      status: 200,
      headers: {
        'strict-transport-security': 'max-age=31536000',
        'content-security-policy': "default-src 'self'",
        'x-frame-options': 'DENY',
        'x-content-type-options': 'nosniff',
      },
    });
  };

  const srv = await startStandaloneServer({
    port: 0,
    supervisor: mockSupervisor,
    dnsResolver: mockDns,
    tlsProbe: async () => ({ ok: true, authorized: true, protocol: 'TLSv1.3', issuer: 'DigiCert', validTo: '2027-01-01' }),
    fetchImpl: mockFetch,
  });
  const base = `http://127.0.0.1:${srv.port}/chappa-core`;

  try {
    // 1. Reverse proxy shims + live HTML rewriting + X-Frame-Options stripping.
    const gevShim = await (await fetch(`${base}/godseye/__chappa_base.js`)).text();
    assert.ok(gevShim.includes('window.CESIUM_BASE_URL'));
    assert.ok(gevShim.includes('chappa:flyTo'));

    const gevPage = await fetch(`${base}/godseye/`);
    assert.equal(gevPage.status, 200);
    assert.equal(gevPage.headers.get('x-frame-options'), null);
    const gevHtml = await gevPage.text();
    assert.ok(gevHtml.includes('/chappa-core/godseye/__chappa_base.js'));
    assert.ok(gevHtml.includes('src="/chappa-core/godseye/assets/app.js"'));

    const vigPage = await fetch(`${base}/vigil/cases`);
    assert.equal(vigPage.status, 200);
    const vigHtml = await vigPage.text();
    assert.ok(vigHtml.includes('<base href="/chappa-core/vigil/">'));
    assert.ok(vigHtml.includes('<meta name="vigil-base-path" content="/chappa-core/vigil">'));
    assert.ok(vigHtml.includes('/chappa-core/vigil/__chappa_vigil_shim.js'));

    // 2. Interactive Streaming Terminal (real shell PTY spawn -> SSE stream -> command execution -> close).
    const createRes = await (await fetch(`${base}/api/terminal/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ shell: 'auto' }),
    })).json();
    assert.equal(createRes.ok, true);
    const sid = createRes.session.id;
    assert.ok(sid.startsWith('term-'));

    const streamCtrl = new AbortController();
    const streamRes = await fetch(`${base}/api/terminal/sessions/${sid}/stream`, { signal: streamCtrl.signal });
    assert.equal(streamRes.status, 200);
    assert.match(streamRes.headers.get('content-type') || '', /text\/event-stream/);

    await fetch(`${base}/api/terminal/sessions/${sid}/input`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: 'echo CHAPPA_PTY_STREAM_OK\n' }),
    });

    const reader = streamRes.body.getReader();
    const decoder = new TextDecoder();
    let seen = '';
    const deadline = Date.now() + 6000;
    while (Date.now() < deadline && !seen.includes('CHAPPA_PTY_STREAM_OK')) {
      const { value, done } = await reader.read();
      if (done) break;
      seen += decoder.decode(value, { stream: true });
    }
    streamCtrl.abort();
    assert.ok(seen.includes('CHAPPA_PTY_STREAM_OK'), `Expected PTY output, got: ${seen.slice(0, 200)}`);

    const delTerm = await (await fetch(`${base}/api/terminal/sessions/${sid}`, { method: 'DELETE' })).json();
    assert.equal(delTerm.ok, true);

    // 3. Defensive Posture Check.
    const posture = await (await fetch(`${base}/api/osint/posture`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ host: 'github.com' }),
    })).json();
    assert.equal(posture.ok, true);
    assert.equal(posture.dossier.grade, 'A');
    assert.equal(posture.dossier.score, 100);

    // 4. 315-tool HackingTool catalog search.
    const tools = await (await fetch(`${base}/api/hackingtool/search?q=bloodhound&team=red`)).json();
    assert.equal(tools.ok, true);
    assert.equal(tools.stats.tools, 315);
    assert.ok(tools.tools.some((t) => t.title.toLowerCase().includes('bloodhound')));

    // 5. Hot modules & GitHub Releases semver update check.
    const mods = await (await fetch(`${base}/api/modules`)).json();
    assert.equal(mods.ok, true);
    assert.ok(mods.dir.includes(tmpHome));

    const upd = await (await fetch(`${base}/api/updates/check`)).json();
    assert.equal(upd.ok, true);
    assert.equal(upd.updateAvailable, true);
    assert.equal(upd.latestVersion, '3.1.0');
    assert.equal(upd.assetName, 'Chappa-V3-Setup-3.1.0.exe');
  } finally {
    await srv.close();
    mockGods.close();
    mockVigil.close();
    rmSync(tmpHome, { recursive: true, force: true });
    if (savedHome === undefined) delete process.env.CHAPPA_HOME;
    else process.env.CHAPPA_HOME = savedHome;
  }
});

test('install.sh --dry-run runs cleanly', () => {
  const out = execFileSync('bash', [path.join(PLUGIN_DIR, 'install.sh'), '--dry-run'], { encoding: 'utf8' });
  assert.match(out, /\[chappa-core\]/);
  assert.match(out, /dry-run/);
});
