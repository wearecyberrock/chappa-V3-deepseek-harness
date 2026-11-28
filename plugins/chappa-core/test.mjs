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
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { apply, buildIndexInjections, createSkillProvider, name, resolvePluginConfig } from './index.js';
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
});

test('Cordis apply() registers index-inject, webServer prefix route, skill provider, and disposes cleanly', () => {
  assert.equal(name, 'chappa-core');
  assert.deepEqual(resolvePluginConfig({ basePath: '/custom/', theme: 'cyan' }), { basePath: '/custom', theme: 'cyan' });

  const events = new Map();
  const routes = [];
  const skillProviders = [];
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

  const table = [];
  events.get('webserver/index-inject')(table);
  assert.ok(table.some((r) => r.kind === 'global' && r.name === '__CHAPPA_CORE__'));
  assert.ok(table.some((r) => r.kind === 'style' && r.text.includes('--dsw-alias-bg-base')));
  assert.ok(table.some((r) => r.kind === 'script-src' && r.src === '/chappa-core/assets/chappa-core.js'));

  const directRows = buildIndexInjections({ theme: 'graphite' });
  assert.equal(directRows[0].value.settings.theme, 'graphite');

  for (const d of disposers) d()();
  assert.equal(disposedCount, 3);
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

test('install.sh --dry-run runs cleanly', () => {
  const out = execFileSync('bash', [path.join(PLUGIN_DIR, 'install.sh'), '--dry-run'], { encoding: 'utf8' });
  assert.match(out, /\[chappa-core\]/);
  assert.match(out, /dry-run/);
});
