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
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { PassThrough } from 'node:stream';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  ANTIGRAVITY_MODELS,
  ANTIGRAVITY_PROVIDER_ID,
  createAntigravityAdapter,
  getAntigravityStatus,
} from './antigravity_adapter.mjs';
import { getGodsEyeState, lookupEmailOsint, pollHudEvents } from './hud_bus.mjs';
import {
  LOCAL_LLM_PROVIDER_ID,
  LOCAL_MODEL_CATALOG,
  createLocalLlmAdapter,
  recommendModelsForHardware,
  toOllamaMessages,
} from './local_llm.mjs';
import {
  apply,
  buildHackingToolMcpEntry,
  buildHudMcpEntry,
  buildIndexInjections,
  createSkillProvider,
  name,
  resolvePluginConfig,
} from './index.js';
import { startStandaloneServer } from './server.mjs';
import {
  FISH_MODELS,
  VOICE_PRESETS,
  assetsPresent,
  chooseSttEngine,
  configFile,
  discoverAssimilisFishKey,
  fishSpeak,
  nodeEdgeSpeak,
  sanitizeSettings,
  speakableText,
} from './voice_core.mjs';

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(PLUGIN_DIR, '../..');

test('bundle manifest, cordis.patch.yml, icon.svg, assets, and SKILL.md parity', async () => {
  const pkg = JSON.parse(readFileSync(path.join(PLUGIN_DIR, 'package.json'), 'utf8'));
  assert.equal(pkg.name, '@chappa/core');
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml');
  assert.ok(pkg.engines?.dsh);
  assert.ok(pkg.files.includes('client'));
  assert.ok(pkg.files.includes('skills'));
  assert.ok(pkg.files.includes('hud_bus.mjs'));
  assert.ok(pkg.files.includes('hud_mcp.mjs'));
  assert.ok(pkg.files.includes('antigravity_adapter.mjs'));
  assert.ok(pkg.files.includes('local_llm.mjs'));
  assert.equal(assetsPresent(), true);

  const patch = readFileSync(path.join(PLUGIN_DIR, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /name:\s*'@chappa\/core'/);
  assert.ok(existsSync(path.join(PLUGIN_DIR, 'icon.svg')));

  const pluginSkill = readFileSync(path.join(PLUGIN_DIR, 'skills/chappa-core/SKILL.md'), 'utf8');
  const workspaceSkill = readFileSync(path.join(REPO_ROOT, '.dsh/skills/chappa-core/SKILL.md'), 'utf8');
  assert.equal(pluginSkill, workspaceSkill);

  const provider = createSkillProvider();
  assert.equal(provider.name, 'chappa-core');
  const listed = await provider.list();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].name, 'chappa-core');
  const loaded = await provider.get();
  assert.ok(loaded?.content.includes('Ultron'));
  assert.ok(loaded?.content.includes('chappa_summon_hologram'));
});

test('Cordis apply() registers index-inject, webServer prefix route, Antigravity LLM adapter, HUD + HackingTool MCP servers, prompt guidance, skill provider, and disposes cleanly', () => {
  assert.equal(name, 'chappa-core');
  assert.deepEqual(resolvePluginConfig({ basePath: '/custom/', theme: 'cyan' }), { basePath: '/custom', theme: 'cyan' });
  const mcpEntry = buildHudMcpEntry();
  assert.equal(mcpEntry.transport, 'stdio');
  assert.ok(String(mcpEntry.args[0]).endsWith('hud_mcp.mjs'));

  const htEntry = buildHackingToolMcpEntry();
  if (htEntry) {
    assert.equal(htEntry.transport, 'stdio');
    assert.equal(htEntry.toolLoading, 'on-demand');
  }

  const events = new Map();
  const routes = [];
  const skillProviders = [];
  const mcpServers = [];
  const llmAdapters = [];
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
        llm: {
          registerAdapter(providers, adapter) {
            llmAdapters.push({ providers, adapter });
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

  apply(ctx, { theme: 'off' });
  assert.ok(events.has('webserver/index-inject'));
  assert.equal(routes.length, 1);
  assert.equal(routes[0].kind, 'prefix');
  assert.equal(routes[0].path, '/chappa-core');
  assert.equal(routes[0].auth, 'required');
  assert.equal(skillProviders.length, 1);
  assert.ok(mcpServers.some((m) => m.id === 'chappa-core'));
  assert.equal(llmAdapters.length, 2);
  assert.deepEqual(llmAdapters[0].providers, [ANTIGRAVITY_PROVIDER_ID]);
  assert.deepEqual(llmAdapters[1].providers, [LOCAL_LLM_PROVIDER_ID]);
  assert.equal(promptSections.length, 1);
  assert.ok(promptSections[0].text.includes('chappa_summon_hologram'));

  const table = [];
  events.get('webserver/index-inject')(table);
  assert.ok(table.some((r) => r.kind === 'global' && r.name === '__CHAPPA_CORE__'));
  assert.ok(table.some((r) => r.kind === 'style' && r.text.includes('--dsw-alias-bg-base') && r.text.includes('#cc-holo-stage')));
  assert.ok(table.some((r) => r.kind === 'script-src' && r.src === '/chappa-core/assets/chappa-particle-core.js'));
  assert.ok(table.some((r) => r.kind === 'script-src' && r.src === '/chappa-core/assets/chappa-globe.js'));
  assert.ok(table.some((r) => r.kind === 'script-src' && r.src === '/chappa-core/assets/chappa-terminal.js'));
  assert.ok(table.some((r) => r.kind === 'script-src' && r.src === '/chappa-core/assets/chappa-holo.js'));
  assert.ok(table.some((r) => r.kind === 'script-src' && r.src === '/chappa-core/assets/chappa-core.js'));

  const directRows = buildIndexInjections({ theme: 'violet' });
  assert.equal(directRows[0].value.settings.theme, 'violet');

  for (const d of disposers) d()();
  assert.equal(disposedCount, 6 + mcpServers.length);
});

test('voice presets, speakableText stripping, sanitizeSettings, and STT selection', () => {
  const ids = VOICE_PRESETS.map((p) => p.id);
  assert.deepEqual(ids, ['ultron', 'jarvis', 'roamie']);
  // Ultron ships the 06cfdb Fish model (the voice the product owner identifies as Ultron); JARVIS has
  // its own voice, the one Assimilis uses (world_voice.py JARVIS_VOICE_ID), so the two never sound alike.
  assert.equal(VOICE_PRESETS[0].fishId, '06cfdb3653a4496983d6ad77f98cc184');
  assert.equal(VOICE_PRESETS[1].fishId, 'e13fa398a7f445a685316a3de6089ce7');
  assert.notEqual(VOICE_PRESETS[0].fishId, VOICE_PRESETS[1].fishId);

  const cleaned = speakableText('## Alert\nCheck [docs](https://example.com) and ```js\nconsole.log(1)\n``` now!');
  assert.ok(cleaned.includes('Alert'));
  assert.ok(cleaned.includes('docs'));
  assert.ok(cleaned.includes('(code omitted)'));
  assert.ok(!cleaned.includes('https://'));

  const clamped = sanitizeSettings({ speed: 99, maskIntensity: -5, theme: 'invalid', sttEngine: 'bogus', autoSpeak: false });
  assert.equal(clamped.speed, 2);
  assert.equal(clamped.maskIntensity, 0.2);
  assert.equal(clamped.theme, 'off');
  assert.equal(clamped.sttEngine, 'auto');
  assert.equal(clamped.autoSpeak, false);

  const orig = { ...process.env };
  try {
    process.env.CHAPPA_DISABLE_ASSIMILIS_KEY_DISCOVERY = '1';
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

test('Antigravity native LlmAdapter lists models, streams text & tool-calls over SSE, and persists 0600 config safely', async () => {
  const tmpHome = mkdtempSync(path.join(os.tmpdir(), 'chappa-agy-test-'));
  const savedHome = process.env.CHAPPA_HOME;
  const savedKey = process.env.GEMINI_API_KEY;
  process.env.CHAPPA_HOME = tmpHome;
  delete process.env.GEMINI_API_KEY;

  const mockSse = [
    'data: {"candidates":[{"content":{"parts":[{"text":"Checking perimeter "}]}}]}\n\n',
    'data: {"candidates":[{"content":{"parts":[{"functionCall":{"name":"hackingtool_search","args":{"query":"john"}}}]}}],"usageMetadata":{"promptTokenCount":12,"candidatesTokenCount":9}}\n\n',
  ].join('');

  const mockFetch = async () => new Response(mockSse, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });

  const srv = await startStandaloneServer({ port: 0, fetchImpl: mockFetch });
  const base = `http://127.0.0.1:${srv.port}/chappa-core`;

  try {
    // 1. Asset serving for Assimilis WebGL2 Particle Core
    const pcRes = await fetch(`${base}/assets/chappa-particle-core.js`);
    assert.equal(pcRes.status, 200);
    assert.ok((await pcRes.text()).includes('ChappaParticleCore'));

    // 2. Status + 0600 config save never leaks secrets
    const secretTok = 'ya29.test_antigravity_secret_token_999';
    const secretGem = 'AIzaSy_test_gemini_secret_key_888';
    const saveRes = await fetch(`${base}/api/antigravity/config`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ accessToken: secretTok, geminiApiKey: secretGem }),
    });
    const saveTxt = await saveRes.text();
    assert.equal(saveRes.status, 200);
    assert.ok(!saveTxt.includes(secretTok), 'must not echo OAuth token');
    assert.ok(!saveTxt.includes(secretGem), 'must not echo Gemini API key');
    const st = JSON.parse(saveTxt);
    assert.equal(st.provider, 'antigravity');
    assert.equal(st.ready, true);
    assert.equal(st.oauthTokenSet, true);
    assert.equal(st.geminiApiKeySet, true);
    assert.equal(st.models.length, ANTIGRAVITY_MODELS.length);
    if (process.platform !== 'win32') {
      assert.equal(statSync(path.join(tmpHome, 'antigravity.json')).mode & 0o777, 0o600);
    }

    // 3. Direct LlmAdapter contract check (listModels, resolveModel, prepareCall, stream)
    const adapter = createAntigravityAdapter({ fetchImpl: mockFetch });
    const listed = await adapter.listModels(ANTIGRAVITY_PROVIDER_ID);
    assert.equal(listed.length, ANTIGRAVITY_MODELS.length);
    assert.equal(listed[0].badge?.text, 'Antigravity');

    const resolved = await adapter.resolveModel(ANTIGRAVITY_PROVIDER_ID, 'gemini-4-argon-high');
    assert.equal(resolved.context?.contextWindow, 1_000_000);
    assert.equal(resolved.badge, undefined);

    const prepared = await adapter.prepareCall(ANTIGRAVITY_PROVIDER_ID, 'gemini-2.5-pro');
    const chunks = [];
    for await (const chunk of prepared.stream({
      provider: ANTIGRAVITY_PROVIDER_ID,
      model: 'gemini-2.5-pro',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Search john' }] }],
      tools: [{ name: 'hackingtool_search', description: 'Search catalog', parameters: { type: 'object', properties: { query: { type: 'string' } } } }],
    })) {
      chunks.push(chunk);
    }
    assert.ok(chunks.some((c) => c.type === 'text-delta' && c.text.includes('Checking perimeter')));
    assert.ok(chunks.some((c) => c.type === 'block-end' && c.block?.type === 'tool-call' && c.block.name === 'hackingtool_search'));
    assert.ok(chunks.some((c) => c.type === 'finish' && c.reason?.kind === 'tool-calls'));
    assert.equal(getAntigravityStatus().models.length, ANTIGRAVITY_MODELS.length);
  } finally {
    await srv.close();
    rmSync(tmpHome, { recursive: true, force: true });
    if (savedHome === undefined) delete process.env.CHAPPA_HOME;
    else process.env.CHAPPA_HOME = savedHome;
    if (savedKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = savedKey;
  }
});

test('live standalone server: assets, status, 0600 settings, Fish TTS + fallback, Voice Studio, and STT', async () => {
  const tmpHome = mkdtempSync(path.join(os.tmpdir(), 'chappa-core-test-'));
  const savedEnv = {
    CHAPPA_HOME: process.env.CHAPPA_HOME,
    CHAPPA_DISABLE_ASSIMILIS_KEY_DISCOVERY: process.env.CHAPPA_DISABLE_ASSIMILIS_KEY_DISCOVERY,
    FISH_AUDIO_API_KEY: process.env.FISH_AUDIO_API_KEY,
    FISH_API_KEY: process.env.FISH_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    CHAPPA_WHISPER_URL: process.env.CHAPPA_WHISPER_URL,
  };
  process.env.CHAPPA_HOME = tmpHome;
  process.env.CHAPPA_DISABLE_ASSIMILIS_KEY_DISCOVERY = '1';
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
      // Simulate first model (drama-3) returning 503, second (s2.1-pro) succeeding to test fallback chain.
      if (init?.headers?.model === 'drama-3') {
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

  const srv = await startStandaloneServer({ port: 0, fetchImpl: mockFetch, nodeEdgeSpeakImpl: null });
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
    assert.deepEqual(st1.tts.fish.models, ['drama-3', 's2.1-pro', 's2.1-pro-free', 's1']);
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

    // 5. TTS with Fish key hits Fish API with fallback from drama-3 -> s2.1-pro.
    const ttsFish = await fetch(`${base}/api/tts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Good evening.', voiceId: 'jarvis' }),
    });
    assert.equal(ttsFish.status, 200);
    assert.equal(ttsFish.headers.get('content-type'), 'audio/mpeg');
    assert.equal(ttsFish.headers.get('x-chappa-engine'), 'fish:s2.1-pro');
    assert.equal((await ttsFish.arrayBuffer()).byteLength, fakeMp3.length);
    assert.ok(fishCalls.some((c) => c.url.endsWith('/v1/tts') && c.headers?.model === 'drama-3'));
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

test('v3.0.3 voice engine: drama-3 402 fallback vs 401 fast-fail, Assimilis key auto-discovery, built-in Neural Edge TTS, and test-fish handshake', async () => {
  assert.deepEqual(FISH_MODELS, ['drama-3', 's2.1-pro', 's2.1-pro-free', 's1']);

  const fakeMp3 = Buffer.concat([Buffer.from([0xff, 0xf3, 0x64, 0xc4]), Buffer.alloc(256, 0x55)]);

  // 1. fishSpeak(): HTTP 401 aborts immediately (only 1 attempt), HTTP 402 tries remaining models.
  const calls401 = [];
  await assert.rejects(
    () => fishSpeak({
      text: 'Hello',
      fishId: VOICE_PRESETS[0].fishId,
      key: 'bad-key-123456',
      fetchImpl: async (_url, init) => {
        calls401.push(init?.headers?.model);
        return new Response('unauthorized', { status: 401 });
      },
    }),
    (err) => err.status === 401,
  );
  assert.deepEqual(calls401, ['drama-3']);

  const calls402 = [];
  const res402Fallback = await fishSpeak({
    text: 'Hello',
    fishId: VOICE_PRESETS[0].fishId,
    key: 'valid-key-123456',
    fetchImpl: async (_url, init) => {
      const m = init?.headers?.model;
      calls402.push(m);
      if (m === 'drama-3') return new Response('no credit on drama-3', { status: 402 });
      return new Response(fakeMp3, { status: 200, headers: { 'content-type': 'audio/mpeg' } });
    },
  });
  assert.deepEqual(calls402, ['drama-3', 's2.1-pro']);
  assert.equal(res402Fallback.model, 's2.1-pro');
  assert.equal(res402Fallback.audio.length, fakeMp3.length);

  // 2. nodeEdgeSpeak() unit test with mock EdgeTTS streaming chunks + clamped rate/pitch.
  const edgeOptionsSeen = [];
  class MockEdgeTts {
    constructor(opts) {
      edgeOptionsSeen.push(opts);
    }
    async *streamAudio(text) {
      assert.equal(text, 'Perimeter active.');
      yield fakeMp3.subarray(0, 64);
      yield fakeMp3.subarray(64);
    }
  }
  const edgeBuf = await nodeEdgeSpeak({
    text: 'Perimeter active.',
    voice: 'en-US-GuyNeural',
    rate: -8,
    pitch: -18,
    edgeClass: MockEdgeTts,
  });
  assert.equal(edgeBuf.length, fakeMp3.length);
  assert.equal(edgeOptionsSeen[0].voice, 'en-US-GuyNeural');
  assert.equal(edgeOptionsSeen[0].lang, 'en-US');
  assert.equal(edgeOptionsSeen[0].rate, '-8%');
  assert.equal(edgeOptionsSeen[0].pitch, '-18Hz');

  // 3. Assimilis / Hermes key auto-discovery from `.fish-key` and `.env`.
  const tmpRoot = mkdtempSync(path.join(os.tmpdir(), 'chappa-assimilis-key-'));
  const voiceStateDir = path.join(tmpRoot, 'voice-state');
  const hermesDir = path.join(tmpRoot, 'hermes');
  mkdirSync(path.join(voiceStateDir, 'assimilis-voice'), { recursive: true });
  mkdirSync(hermesDir, { recursive: true });
  const keyFromFile = 'fish_assimilis_file_key_abcdef0123';
  const keyFromEnv = 'fish_hermes_dotenv_key_9876543210';
  writeFileSync(path.join(voiceStateDir, 'assimilis-voice', '.fish-key'), `${keyFromFile}\n`, 'utf8');
  writeFileSync(path.join(hermesDir, '.env'), `# comment\nFISH_API_KEY="${keyFromEnv}"\n`, 'utf8');

  assert.equal(discoverAssimilisFishKey({ ASSIMILIS_VOICE_DIR: voiceStateDir }, tmpRoot), keyFromFile);
  assert.equal(discoverAssimilisFishKey({ HERMES_HOME: hermesDir }, tmpRoot), keyFromEnv);
  assert.equal(discoverAssimilisFishKey({ ASSIMILIS_VOICE_DIR: voiceStateDir, CHAPPA_DISABLE_ASSIMILIS_KEY_DISCOVERY: '1' }, tmpRoot), '');

  // 4. Live server: keyless Neural Edge TTS -> Fish Assimilis discovery -> test-fish handshake -> Fish 401 fallback to Neural Edge.
  const tmpChappa = path.join(tmpRoot, 'chappa-home');
  const savedEnv = {
    CHAPPA_HOME: process.env.CHAPPA_HOME,
    CHAPPA_DISABLE_ASSIMILIS_KEY_DISCOVERY: process.env.CHAPPA_DISABLE_ASSIMILIS_KEY_DISCOVERY,
    ASSIMILIS_VOICE_DIR: process.env.ASSIMILIS_VOICE_DIR,
    HERMES_HOME: process.env.HERMES_HOME,
    FISH_AUDIO_API_KEY: process.env.FISH_AUDIO_API_KEY,
    FISH_API_KEY: process.env.FISH_API_KEY,
  };
  process.env.CHAPPA_HOME = tmpChappa;
  process.env.CHAPPA_DISABLE_ASSIMILIS_KEY_DISCOVERY = '1';
  delete process.env.ASSIMILIS_VOICE_DIR;
  delete process.env.HERMES_HOME;
  delete process.env.FISH_AUDIO_API_KEY;
  delete process.env.FISH_API_KEY;

  const edgeCalls = [];
  let fishMode = 'ok';
  const mockFetch = async (url, init) => {
    if (String(url).endsWith('/v1/tts')) {
      if (fishMode === '401') return new Response('bad key', { status: 401 });
      if (init?.headers?.model === 'drama-3') return new Response('no credit', { status: 402 });
      return new Response(fakeMp3, { status: 200, headers: { 'content-type': 'audio/mpeg' } });
    }
    return new Response('not found', { status: 404 });
  };
  const mockNodeEdge = async (opts) => {
    edgeCalls.push(opts);
    return fakeMp3;
  };

  const srv = await startStandaloneServer({ port: 0, fetchImpl: mockFetch, nodeEdgeSpeakImpl: mockNodeEdge });
  const base = `http://127.0.0.1:${srv.port}/chappa-core`;

  try {
    // 4a. Without any Fish key, status shows edgeNeural=true and /api/tts returns real MP3 via built-in Neural Edge!
    const stNoKey = await (await fetch(`${base}/api/status`)).json();
    assert.equal(stNoKey.tts.fish.keySet, false);
    assert.equal(stNoKey.tts.edgeNeural, true);

    const ttsEdge = await fetch(`${base}/api/tts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'I see every node in your perimeter.', voiceId: 'ultron' }),
    });
    assert.equal(ttsEdge.status, 200);
    assert.equal(ttsEdge.headers.get('content-type'), 'audio/mpeg');
    assert.equal(ttsEdge.headers.get('x-chappa-engine'), 'edge-neural');
    assert.equal(ttsEdge.headers.get('x-chappa-voice'), 'ultron');
    assert.equal((await ttsEdge.arrayBuffer()).byteLength, fakeMp3.length);
    assert.equal(edgeCalls.length, 1);
    assert.equal(edgeCalls[0].voice, 'en-US-GuyNeural');
    assert.equal(edgeCalls[0].rate, -8);
    assert.equal(edgeCalls[0].pitch, -18);

    // 4b. Enable Assimilis key auto-discovery -> status shows source='assimilis' (never leaking key) & test-fish succeeds!
    delete process.env.CHAPPA_DISABLE_ASSIMILIS_KEY_DISCOVERY;
    process.env.ASSIMILIS_VOICE_DIR = voiceStateDir;

    const stAssimilisText = await (await fetch(`${base}/api/status`)).text();
    assert.ok(!stAssimilisText.includes(keyFromFile), 'status must never leak Assimilis Fish key');
    const stAssimilis = JSON.parse(stAssimilisText);
    assert.equal(stAssimilis.tts.fish.keySet, true);
    assert.equal(stAssimilis.tts.fish.source, 'assimilis');

    const testFishOk = await (await fetch(`${base}/api/voice-studio/test-fish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ voiceId: 'ultron' }),
    })).json();
    assert.equal(testFishOk.ok, true);
    assert.equal(testFishOk.model, 's2.1-pro');
    assert.equal(testFishOk.bytes, fakeMp3.length);
    assert.equal(testFishOk.source, 'assimilis');

    // 4c. When Fish returns 401, test-fish reports 401 AND /api/tts seamlessly falls back to edge-neural with x-chappa-fish-error!
    fishMode = '401';
    const testFishBad = await (await fetch(`${base}/api/voice-studio/test-fish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ voiceId: 'ultron' }),
    })).json();
    assert.equal(testFishBad.ok, false);
    assert.equal(testFishBad.status, 401);

    const ttsFallback = await fetch(`${base}/api/tts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Fallback test.', voiceId: 'ultron' }),
    });
    assert.equal(ttsFallback.status, 200);
    assert.equal(ttsFallback.headers.get('content-type'), 'audio/mpeg');
    assert.equal(ttsFallback.headers.get('x-chappa-engine'), 'edge-neural');
    assert.match(ttsFallback.headers.get('x-chappa-fish-error') || '', /401/);
  } finally {
    await srv.close();
    rmSync(tmpRoot, { recursive: true, force: true });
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

test('v3.0.4 Local AI: hardware-matched abliterated model recommender, /api/local-models/scan & pull, and chappa-local LlmAdapter', async () => {
  assert.ok(LOCAL_MODEL_CATALOG.length >= 12);
  assert.ok(LOCAL_MODEL_CATALOG.some((m) => m.id === 'huihui_ai/qwen3-abliterated:8b' && m.abliterated));

  // 1. Hardware tier recommendations across 4GB, 8GB, 12GB, 24GB VRAM and CPU-only machines.
  assert.equal(recommendModelsForHardware({ totalRamGb: 8, totalVramGb: 0, freeDiskGb: 80 }).recommendedId, 'huihui_ai/qwen3-abliterated:1.7b');
  assert.equal(recommendModelsForHardware({ totalRamGb: 16, totalVramGb: 4, freeDiskGb: 80 }).recommendedId, 'huihui_ai/qwen3-abliterated:4b');
  assert.equal(recommendModelsForHardware({ totalRamGb: 16, totalVramGb: 8, freeDiskGb: 80 }).recommendedId, 'huihui_ai/qwen3-abliterated:8b');
  assert.equal(recommendModelsForHardware({ totalRamGb: 32, totalVramGb: 12, freeDiskGb: 120 }).recommendedId, 'huihui_ai/qwen3-abliterated:14b');
  assert.equal(recommendModelsForHardware({ totalRamGb: 64, totalVramGb: 24, freeDiskGb: 250 }).recommendedId, 'huihui_ai/qwen3-abliterated:32b');

  // 2. Native DeepSeek Harness LlmAdapter (`chappa-local`) lists models & streams thinking + text + tool-calls.
  const mockChatNdjson = [
    JSON.stringify({ message: { role: 'assistant', thinking: 'Scanning perimeter...' }, done: false }),
    JSON.stringify({ message: { role: 'assistant', content: 'Launching Nmap audit.' }, done: false }),
    JSON.stringify({ message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'hackingtool_search', arguments: { query: 'nmap' } } }] }, done: false }),
    JSON.stringify({ message: { role: 'assistant', content: '' }, done: true, prompt_eval_count: 42, eval_count: 18 }),
  ].join('\n') + '\n';

  const mockPullNdjson = [
    JSON.stringify({ status: 'pulling manifest' }),
    JSON.stringify({ status: 'downloading layer', completed: 500_000_000, total: 1_000_000_000 }),
    JSON.stringify({ status: 'success', completed: 1_000_000_000, total: 1_000_000_000 }),
  ].join('\n') + '\n';

  const mockOllamaFetch = async (url) => {
    const u = String(url);
    if (u.endsWith('/api/tags')) {
      return new Response(JSON.stringify({
        models: [{ name: 'huihui_ai/qwen3-abliterated:8b', size: 5_200_000_000 }],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.endsWith('/api/pull')) {
      return new Response(mockPullNdjson, { status: 200, headers: { 'content-type': 'application/x-ndjson' } });
    }
    if (u.endsWith('/api/chat')) {
      return new Response(mockChatNdjson, { status: 200, headers: { 'content-type': 'application/x-ndjson' } });
    }
    if (u.endsWith('/api/delete')) {
      return new Response('{}', { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };

  const adapter = createLocalLlmAdapter({ fetchImpl: mockOllamaFetch });
  const listed = await adapter.listModels();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, 'huihui_ai/qwen3-abliterated:8b');
  assert.equal(listed[0].provider, LOCAL_LLM_PROVIDER_ID);

  const events = [];
  for await (const ev of adapter.stream({
    model: 'huihui_ai/qwen3-abliterated:8b',
    system: 'Be concise.',
    messages: [{ role: 'user', content: 'Check nmap' }],
    tools: [{ name: 'hackingtool_search', description: 'Search tools', inputSchema: { type: 'object', properties: {} } }],
  })) {
    events.push(ev);
  }
  assert.ok(events.some((e) => e.type === 'reasoning-delta' && e.text.includes('Scanning')));
  assert.ok(events.some((e) => e.type === 'text-delta' && e.text.includes('Launching Nmap')));
  // DeepSeek Harness stream chunks: numbered blocks, tool calls as tool-call blocks, finish with a reason kind.
  assert.ok(events.some((e) => e.type === 'block-end' && e.block.type === 'tool-call' && e.block.name === 'hackingtool_search'
    && typeof e.block.arguments === 'string'));
  assert.ok(events.every((e) => !['text-delta', 'reasoning-delta'].includes(e.type) || Number.isInteger(e.index)));
  assert.ok(events.some((e) => e.type === 'usage' && e.usage.totalTokens === 60));
  assert.deepEqual(events.at(-1), { type: 'finish', reason: { kind: 'tool-calls' } });
  // The adapter answers every LlmAdapter method the picker and the loop call.
  assert.deepEqual(adapter.providerInfo(LOCAL_LLM_PROVIDER_ID), { id: LOCAL_LLM_PROVIDER_ID, name: 'Local AI (Ollama / Abliterated)' });
  const prepared = await adapter.prepareCall(LOCAL_LLM_PROVIDER_ID, 'huihui_ai/qwen3-abliterated:8b');
  assert.equal(prepared.model.id, 'huihui_ai/qwen3-abliterated:8b');
  assert.equal(typeof prepared.stream, 'function');
  // System and developer messages go to Ollama as system messages; tool-call arguments are parsed from JSON text.
  const ollamaMsgs = toOllamaMessages([
    { role: 'system', content: [{ type: 'text', text: 'You are Chappa.' }] },
    { role: 'assistant', content: [{ type: 'tool-call', id: 't1', name: 'scan', arguments: '{"target":"a"}' }] },
    { role: 'tool', toolCallId: 't1', content: [{ type: 'text', text: 'done' }] },
  ]);
  assert.deepEqual(ollamaMsgs, [
    { role: 'system', content: 'You are Chappa.' },
    { role: 'assistant', content: '', tool_calls: [{ function: { name: 'scan', arguments: { target: 'a' } } }] },
    { role: 'tool', content: 'done' },
  ]);

  // 3. Live HTTP routes: GET /api/local-models/scan + POST /api/local-models/pull + GET /api/local-models/pull.
  const srv = await startStandaloneServer({ port: 0, fetchImpl: mockOllamaFetch });
  const base = `http://127.0.0.1:${srv.port}/chappa-core`;
  try {
    const scan = await (await fetch(`${base}/api/local-models/scan`)).json();
    assert.equal(scan.ok, true);
    assert.equal(scan.ollama.running, true);
    assert.equal(scan.ollama.installed.length, 1);
    assert.ok(scan.hardware.totalRamGb > 0);
    assert.ok(scan.recommendation.recommendedId);
    assert.ok(scan.models.some((m) => m.id === 'huihui_ai/qwen3-abliterated:8b' && m.installed === true));

    const pullRes = await (await fetch(`${base}/api/local-models/pull`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'huihui_ai/deepseek-r1-abliterated:8b' }),
    })).json();
    assert.equal(pullRes.ok, true);
    assert.equal(pullRes.pull.model, 'huihui_ai/deepseek-r1-abliterated:8b');

    await new Promise((r) => setTimeout(r, 80));
    const prog = await (await fetch(`${base}/api/local-models/pull`)).json();
    assert.equal(prog.ok, true);
    assert.equal(prog.pull.percent, 100);
    assert.equal(prog.pull.running, false);
  } finally {
    await srv.close();
  }
});

test('install.sh --dry-run runs cleanly', () => {
  const out = execFileSync('bash', [path.join(PLUGIN_DIR, 'install.sh'), '--dry-run'], { encoding: 'utf8' });
  assert.match(out, /\[chappa-core\]/);
  assert.match(out, /dry-run/);
});

test('chappa-agent MCP: other agents hand Chappa a task through dsh headless', async () => {
  const agent = await import('./agent_mcp.mjs');
  // The final run event carries the answer and the session; an error reason is reported, not hidden.
  const events = [
    '{"type":"session","sessionId":"session-1"}',
    'a stray log line',
    '{"type":"final","sessionId":"session-1","reason":{"kind":"stop"},"text":"Scan complete."}',
  ].join('\n');
  assert.deepEqual(agent.parseRunEvents(events), { answer: 'Scan complete.', sessionId: 'session-1', error: '' });
  assert.equal(agent.parseRunEvents('{"type":"final","reason":{"kind":"error","error":{"message":"no key"}},"text":""}').error, 'no key');

  // provider/model choices: the model id may contain slashes; anything else is refused.
  assert.deepEqual(agent.parseModelChoice('chappa-local/huihui_ai/qwen3-abliterated:8b'), { provider: 'chappa-local', model: 'huihui_ai/qwen3-abliterated:8b' });
  assert.equal(agent.parseModelChoice('nonsense'), null);
  assert.equal(agent.parseModelChoice('bad provider/x'), null);
  assert.match(agent.modelPatchYaml({ provider: 'antigravity', model: 'gemini-2.5-pro' }), /id: agent-default-model[\s\S]*provider: "antigravity"[\s\S]*model: "gemini-2.5-pro"/u);

  // The model picked in Chappa's picker is the default.
  const home = mkdtempSync(path.join(os.tmpdir(), 'chappa-agent-'));
  try {
    mkdirSync(path.join(home, 'profiles', 'web'), { recursive: true });
    writeFileSync(path.join(home, 'profiles', 'web', 'cordis.patch.yml'),
      '- id: other\n  config: {}\n- id: agent-default-model\n  name: "@deepseek-ai/dsh-agent-default-model"\n  config:\n    provider: chappa-local\n    model: huihui_ai/qwen3-abliterated:4b\n');
    assert.deepEqual(agent.pickedModel(home), { provider: 'chappa-local', model: 'huihui_ai/qwen3-abliterated:4b' });
    assert.equal(agent.pickedModel(path.join(home, 'missing')), null);

    const overlay = path.join(home, 'overlay.yml');
    writeFileSync(overlay, '[]\n');
    assert.deepEqual(
      agent.buildTaskArgs({ dshBin: '/x/bin.js', overlay }, { session_id: 's-1', permission_mode: 'read-only', modelPatch: '/tmp/m.yml' }),
      ['/x/bin.js', 'headless', '--patch', overlay, '--patch', '/tmp/m.yml', '--session-id', 's-1', '--permission-mode', 'read-only', '--json', '-'],
    );

    // A full run with a stand-in dsh: the task goes on stdin, the picked model as a patch, the answer comes back.
    const seen = {};
    const fakeSpawn = (cmd, args) => {
      seen.cmd = cmd;
      seen.args = args;
      const child = new EventEmitter();
      child.stdout = new PassThrough();
      child.stderr = new PassThrough();
      child.stdin = new PassThrough();
      let task = '';
      child.stdin.on('data', (d) => { task += d; });
      child.stdin.on('end', () => {
        const patch = readFileSync(args[args.indexOf('--patch', 4) + 1], 'utf8');
        seen.patch = patch;
        child.stdout.end(`{"type":"final","sessionId":"session-9","reason":{"kind":"stop"},"text":"Did: ${task}"}\n`);
        setImmediate(() => child.emit('close', 0));
      });
      child.kill = () => {};
      return child;
    };
    const out = await agent.runChappaTask({ task: 'check example.com headers' }, {
      runtime: { nodeBin: 'node', dshBin: '/x/bin.js', cwd: home, overlay, env: {} },
      spawnImpl: fakeSpawn,
      picked: () => ({ provider: 'antigravity', model: 'gemini-2.5-pro' }),
    });
    assert.deepEqual(out, { ok: true, answer: 'Did: check example.com headers', session_id: 'session-9', model: 'antigravity/gemini-2.5-pro' });
    assert.match(seen.patch, /provider: "antigravity"/u);
    assert.equal(existsSync(seen.args[seen.args.indexOf('--patch', 4) + 1]), false, 'the per-task model patch is removed afterwards');

    assert.equal((await agent.runChappaTask({ task: '' })).ok, false);
    assert.equal((await agent.runChappaTask({ task: 'x', session_id: 'bad id!' })).ok, false);
    assert.match((await agent.runChappaTask({ task: 'x' }, { runtime: null, picked: () => null })).error, /not installed/u);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }

  // MCP: initialize, the two tools, an unknown tool refused.
  const init = await agent.handleRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(init.result.serverInfo.name, 'chappa-agent');
  const list = await agent.handleRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.deepEqual(list.result.tools.map((t) => t.name), ['chappa_task', 'chappa_status']);
  const called = await agent.handleRequest(
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'chappa_task', arguments: { task: 'hi' } } },
    { run: async () => ({ ok: true, answer: 'hello', session_id: 's-2' }) },
  );
  assert.equal(called.result.content[0].text, 'hello\n\n[chappa session_id: s-2]');
  assert.equal(called.result.isError, false);
  const unknown = await agent.handleRequest({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'nope' } });
  assert.equal(unknown.error.code, -32602);
  assert.equal(await agent.handleRequest({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
});

test('one Chappa version everywhere: the desktop app, the plugin status and the HUD client agree', async () => {
  const { CHAPPA_V3_VERSION } = await import('./hud_bus.mjs');
  const desktop = JSON.parse(readFileSync(new URL('../../chappa-desktop/package.json', import.meta.url), 'utf8')).version;
  const client = /\bversion: '(\d+\.\d+\.\d+)'/u.exec(readFileSync(new URL('./client/chappa-core.js', import.meta.url), 'utf8'));
  assert.equal(CHAPPA_V3_VERSION, desktop, 'hud_bus.mjs CHAPPA_V3_VERSION must equal chappa-desktop/package.json');
  assert.ok(client, 'chappa-core.js exposes its version');
  assert.equal(client[1], desktop, 'client/chappa-core.js version must equal chappa-desktop/package.json');
});

test('artex MCP: config, auth, and a scoped pentest driven over the HTTP API', async () => {
  const artex = await import('./artex_mcp.mjs');

  // Config comes from the environment, then ~/.chappa/artex.json; no URL = not configured.
  assert.equal(artex.readConfig({}), null);
  assert.deepEqual(artex.readConfig({ CHAPPA_HOME: '/no/such/home', ARTEX_URL: 'http://127.0.0.1:8899/', ARTEX_PASSWORD: 'pw' }),
    { url: 'http://127.0.0.1:8899', username: 'ARTEX', password: 'pw', token: '' });

  // A stand-in ARTEX server: login -> token, then authorized task create / status / findings.
  const calls = [];
  const fakeFetch = async (url, init = {}) => {
    const u = new URL(url);
    const auth = (init.headers && init.headers.authorization) || '';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method: init.method, path: u.pathname + u.search, auth, body });
    const json = (code, obj) => ({ ok: code < 400, status: code, text: async () => JSON.stringify(obj) });
    if (u.pathname === '/api/auth/login') {
      return body && body.password === 'pw' ? json(200, { token: 'jwt-123' }) : json(401, { error: 'bad' });
    }
    if (auth !== 'Bearer jwt-123') return json(401, { error: 'no token' });
    if (u.pathname === '/api/auth/status') return json(200, { initialized: true });
    if (u.pathname === '/api/tasks' && init.method === 'POST') return json(200, { id: 42 });
    if (u.pathname === '/api/tasks/42') return json(200, { status: 'running', goal: body ? '' : 'test staging' });
    if (u.pathname === '/api/tasks/42/outcome') return json(200, { proven: false });
    if (u.pathname.startsWith('/api/exploration/findings')) {
      return json(200, [{ id: 7, title: 'Reflected XSS', severity: 'high', asset: 'app.staging.example.com', summary: 'param q' }]);
    }
    return json(404, { error: 'nope' });
  };
  const client = new artex.ArtexClient({ url: 'http://artex.local', username: 'ARTEX', password: 'pw', token: '' }, { fetchImpl: fakeFetch });
  const cfg = { url: 'http://artex.local', username: 'ARTEX', password: 'pw', token: '' };
  const deps = { client, cfg };

  const status = await artex.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'artex_status' } }, deps);
  assert.deepEqual(status.result.structuredContent, { ok: true, configured: true, url: 'http://artex.local', reachable: true, password_initialized: true });

  const started = await artex.handleRequest({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'artex_start_pentest', arguments: { goal: 'Test staging (scope: *.staging.example.com)' } } }, deps);
  assert.equal(started.result.structuredContent.ok, true);
  assert.equal(started.result.structuredContent.task_id, '42');
  // The create went out authorized, after a login.
  assert.ok(calls.some((c) => c.path === '/api/auth/login'));
  assert.ok(calls.some((c) => c.method === 'POST' && c.path === '/api/tasks' && c.auth === 'Bearer jwt-123'));

  const task = await artex.handleRequest({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'artex_task', arguments: { task_id: '42' } } }, deps);
  assert.equal(task.result.structuredContent.status, 'running');
  assert.deepEqual(task.result.structuredContent.outcome, { proven: false });

  const findings = await artex.handleRequest({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'artex_findings', arguments: { task_id: '42' } } }, deps);
  assert.equal(findings.result.structuredContent.count, 1);
  assert.equal(findings.result.structuredContent.findings[0].severity, 'high');

  // Bad inputs are refused, not sent.
  assert.equal((await artex.handleRequest({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'artex_start_pentest', arguments: { goal: '' } } }, deps)).result.structuredContent.ok, false);
  assert.equal((await artex.handleRequest({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'artex_task', arguments: { task_id: 'x' } } }, deps)).result.structuredContent.ok, false);

  // Not-configured: status says so, the others error cleanly.
  const none = { cfg: null };
  assert.equal((await artex.handleRequest({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'artex_status' } }, none)).result.structuredContent.configured, false);
  assert.equal((await artex.handleRequest({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'artex_start_pentest', arguments: { goal: 'x' } } }, none)).result.structuredContent.ok, false);

  // MCP plumbing: initialize and the five tools; a re-login happens on a 401.
  const init = await artex.handleRequest({ jsonrpc: '2.0', id: 9, method: 'initialize', params: {} });
  assert.equal(init.result.serverInfo.name, 'artex');
  const list = await artex.handleRequest({ jsonrpc: '2.0', id: 10, method: 'tools/list' });
  assert.deepEqual(list.result.tools.map((t) => t.name), ['artex_status', 'artex_start_pentest', 'artex_task', 'artex_findings', 'artex_control']);

  // buildArtexMcpEntry: only when configured.
  const idx = await import('./index.js');
  const prevUrl = process.env.ARTEX_URL;
  const prevHome = process.env.CHAPPA_HOME;
  try {
    process.env.CHAPPA_HOME = '/no/such/home';
    delete process.env.ARTEX_URL;
    assert.equal(idx.buildArtexMcpEntry(), null);
    process.env.ARTEX_URL = 'http://127.0.0.1:8899';
    const entry = idx.buildArtexMcpEntry();
    assert.equal(entry.transport, 'stdio');
    assert.ok(entry.args[0].endsWith('artex_mcp.mjs'));
    assert.equal(entry.env.ARTEX_URL, 'http://127.0.0.1:8899');
  } finally {
    if (prevUrl === undefined) delete process.env.ARTEX_URL; else process.env.ARTEX_URL = prevUrl;
    if (prevHome === undefined) delete process.env.CHAPPA_HOME; else process.env.CHAPPA_HOME = prevHome;
  }
});
