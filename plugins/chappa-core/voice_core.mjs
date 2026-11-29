/**
 * Chappa Core voice engine (`@chappa/core`): the Assimilis Voice Core ported to DeepSeek Harness.
 *
 * Zero dependencies (Node.js 22+). One HTTP handler serves both the Cordis plugin (mounted on the
 * DeepSeek Harness `webServer` under `/chappa-core`) and the standalone sidecar (`server.mjs`).
 *
 * Engines:
 *   - TTS: Fish Audio `/v1/tts` (`drama-3` -> `s2.1-pro` -> `s2.1-pro-free` -> `s1`; Ultron, JARVIS,
 *     Roamie presets + custom/cloned voices), then built-in keyless Neural Edge TTS (`node-edge-tts`),
 *     then the optional `edge-tts` CLI, then a `fallback: "browser"` answer so the page speaks with
 *     Web Speech.
 *   - STT: Fish Audio `/v1/asr`, OpenAI Whisper, Groq Whisper, or any OpenAI-compatible local
 *     Whisper URL (faster-whisper-server, whisper.cpp server, LocalAI). The page can also use the
 *     browser's own SpeechRecognition without touching the server.
 *   - Voice Studio: custom Fish voice ids, Fish voice cloning (`POST /model`), live Fish handshake
 *     check, preferences.
 *
 * Secrets: keys come from env (`FISH_AUDIO_API_KEY`, `FISH_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY`),
 * local config (`$CHAPPA_HOME/voice-config.json`, default `~/.chappa`, written 0600), or auto-discovered
 * from an existing Assimilis V2 / Hermes install on the same machine. The API never returns a key,
 * only whether one is set and where it came from.
 *
 * @module @chappa/core/voice_core
 */

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getAntigravityStatus, saveAntigravityConfig } from './antigravity_adapter.mjs';
import {
  deleteLocalModel,
  ensureOllamaRunning,
  getActivePullState,
  installOllamaOneClick,
  scanSystemAndModels,
  startModelPull,
} from './local_llm.mjs';
import {
  CHAPPA_V3_VERSION,
  checkGithubReleaseUpdate,
  focusGodsEye,
  getGodsEyeState,
  inspectHostPosture,
  listHotModules,
  lookupEmailOsint,
  plotGodsEye,
  pollHudEvents,
  pushHudEvent,
  readCustomMaskObj,
  searchHackingTools,
} from './hud_bus.mjs';
import { proxyGodsEye, proxyVigil } from './reverse_proxy.mjs';
import { createRuntimeSupervisor } from './runtime_supervisor.mjs';
import { createTerminalManager } from './terminal_stream.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = path.join(HERE, 'client');
const localRequire = createRequire(import.meta.url);

export const BASE_PATH = '/chappa-core';
export const FISH_API = 'https://api.fish.audio';
/** Fish TTS models, matching Assimilis V2 (`drama-3` first for Ultron/JARVIS/Roamie, then fallbacks). */
export const FISH_MODELS = ['drama-3', 's2.1-pro', 's2.1-pro-free', 's1'];
const FISH_ID_RE = /^[A-Za-z0-9_-]{8,64}$/u;
const EDGE_VOICE_RE = /^[a-z]{2,3}-[A-Za-z0-9]{2,8}(-[A-Za-z0-9]+)?-[A-Za-z]+Neural$/u;
const MAX_TTS_CHARS = 3000;
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

/**
 * Built-in voices. Roamie uses the exact Fish id from Assimilis
 * (`Elevedenbot/server/api/world_voice.py`).
 *
 * Two public Ultron models exist on Fish Audio and both were verified live:
 *   fish.audio/m/06cfdb3653a4496983d6ad77f98cc184 - "Ultron?" (10,869 uses)
 *   fish.audio/m/a0739d5765be4143a15dc37f91f19163 - "Ultron"  (12,999+ creators)
 * The Ultron preset uses 06cfdb, the model the product owner identifies as the Ultron voice.
 *
 * TODO: the JARVIS preset still points at the same 06cfdb model, so JARVIS and Ultron currently
 * speak with one voice. It carried that id before this change, so leaving it avoids regressing the
 * JARVIS tile; replace it with a verified distinct JARVIS model id when one is confirmed.
 */
export const VOICE_PRESETS = Object.freeze([
  Object.freeze({
    id: 'ultron',
    name: 'Ultron',
    fishId: '06cfdb3653a4496983d6ad77f98cc184',
    edgeVoice: 'en-US-GuyNeural',
    edgeRate: -8,
    edgePitch: -18,
    browser: Object.freeze({
      pitch: 0.62,
      rate: 0.86,
      lang: 'en-US',
      prefer: Object.freeze([
        'Guy',
        'Andrew',
        'Christopher',
        'Steffan',
        'Eric',
        'Roger',
        'Mark',
        'George',
        'Google UK English Male',
        'Natural',
        'Online',
        'Neural',
      ]),
    }),
    note: 'Deep, cold, commanding AI (Fish Audio Ultron Drama-3 + built-in Neural Edge).',
  }),
  Object.freeze({
    id: 'jarvis',
    name: 'JARVIS',
    fishId: '06cfdb3653a4496983d6ad77f98cc184',
    edgeVoice: 'en-GB-RyanNeural',
    edgeRate: -6,
    edgePitch: -3,
    browser: Object.freeze({
      pitch: 0.9,
      rate: 0.94,
      lang: 'en-GB',
      prefer: Object.freeze([
        'Ryan',
        'George',
        'Daniel',
        'Arthur',
        'Google UK English Male',
        'Natural',
        'Online',
        'Neural',
      ]),
    }),
    note: 'Calm British AI butler (the Assimilis JARVIS voice).',
  }),
  Object.freeze({
    id: 'roamie',
    name: 'Roamie',
    fishId: '2680da81de8348a68e1f4dbaa79272f1',
    edgeVoice: 'en-US-AndrewMultilingualNeural',
    edgeRate: 0,
    edgePitch: 0,
    browser: Object.freeze({
      pitch: 1,
      rate: 1,
      lang: 'en-US',
      prefer: Object.freeze(['Andrew', 'Aria', 'Jenny', 'Guy', 'Natural', 'Online', 'Neural']),
    }),
    note: 'The Assimilis Roamies companion voice.',
  }),
]);

export const DEFAULT_SETTINGS = Object.freeze({
  voiceId: 'ultron',
  speed: 1,
  autoSpeak: true,
  autoHolo: true,
  holoSound: true,
  handsFree: false,
  autoSubmit: true,
  sttEngine: 'auto',
  theme: 'off',
  corePalette: 'crimson',
  maskEnabled: false,
  maskIntensity: 0.85,
  language: 'en',
  vigilUrl: 'http://127.0.0.1:16987',
  godsEyeUrl: 'http://127.0.0.1:14173',
});

const THEMES = new Set(['off', 'crimson', 'cyan', 'violet', 'matrix', 'graphite']);
const CORE_PALETTES = new Set(['crimson', 'assimilis', 'cyan', 'matrix', 'graphite']);
const STT_ENGINES = new Set(['auto', 'browser', 'fish', 'openai', 'groq', 'local']);

/** @returns {string} Directory holding `voice-config.json`. */
export function configDir() {
  return process.env.CHAPPA_HOME || path.join(os.homedir(), '.chappa');
}

/** @returns {string} Absolute path of the local voice config file. */
export function configFile() {
  return path.join(configDir(), 'voice-config.json');
}

/**
 * Read the local config, tolerating a missing or broken file.
 * @returns {{ settings: Record<string, unknown>, keys: Record<string, string>, voices: Array<Record<string, string>> }}
 */
export function loadConfig() {
  let raw = {};
  try {
    raw = JSON.parse(readFileSync(configFile(), 'utf8'));
  } catch {
    // Missing or unreadable config: start from defaults.
    raw = {};
  }
  return {
    settings: sanitizeSettings({ ...DEFAULT_SETTINGS, ...(raw.settings || {}) }),
    keys: typeof raw.keys === 'object' && raw.keys ? { ...raw.keys } : {},
    voices: Array.isArray(raw.voices) ? raw.voices.filter((v) => v && FISH_ID_RE.test(String(v.fishId || ''))) : [],
  };
}

/**
 * Atomically persist the config with owner-only permissions.
 * @param {{ settings: object, keys: object, voices: object[] }} cfg - Full config to write.
 */
export function saveConfig(cfg) {
  const dir = configDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = configFile();
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(cfg, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, file);
  try {
    chmodSync(file, 0o600);
  } catch {
    // Windows ignores POSIX modes; the file still lives in the user's profile.
  }
}

/**
 * Clamp and whitelist user preferences.
 * @param {Record<string, unknown>} input - Untrusted settings.
 * @returns {Record<string, unknown>} Clean settings.
 */
export function sanitizeSettings(input) {
  const out = { ...DEFAULT_SETTINGS };
  const s = input || {};
  if (typeof s.voiceId === 'string' && /^[a-z0-9_-]{1,64}$/iu.test(s.voiceId)) out.voiceId = s.voiceId;
  const speed = Number(s.speed);
  if (Number.isFinite(speed)) out.speed = Math.min(2, Math.max(0.5, speed));
  for (const k of ['autoSpeak', 'autoHolo', 'holoSound', 'handsFree', 'autoSubmit', 'maskEnabled']) {
    if (typeof s[k] === 'boolean') out[k] = s[k];
  }
  if (STT_ENGINES.has(String(s.sttEngine))) out.sttEngine = String(s.sttEngine);
  if (THEMES.has(String(s.theme))) out.theme = String(s.theme);
  if (CORE_PALETTES.has(String(s.corePalette))) out.corePalette = String(s.corePalette);
  const inten = Number(s.maskIntensity);
  if (Number.isFinite(inten)) out.maskIntensity = Math.min(1, Math.max(0.2, inten));
  if (typeof s.language === 'string' && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?$/u.test(s.language)) out.language = s.language;
  for (const k of ['vigilUrl', 'godsEyeUrl']) {
    if (typeof s[k] === 'string' && /^https?:\/\/[^\s"'<>]{1,200}$/u.test(s[k])) out[k] = s[k];
  }
  return out;
}

/**
 * Parse a Fish Audio API key from a `.env` file (`FISH_AUDIO_API_KEY=...` or `FISH_API_KEY=...`).
 * @param {string} filePath - Candidate `.env` file path.
 * @returns {string} Trimmed key or empty string.
 */
function readFishKeyFromDotEnv(filePath) {
  try {
    if (!existsSync(filePath)) return '';
    const lines = readFileSync(filePath, 'utf8').split(/\r?\n/u);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const m = /^(?:export\s+)?(FISH_AUDIO_API_KEY|FISH_API_KEY)\s*=\s*(.*)$/u.exec(line);
      if (!m) continue;
      let val = m[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1).trim();
      } else {
        val = val.replace(/\s+#.*$/u, '').trim();
      }
      if (val.length >= 8 && val.length <= 512) return val;
    }
  } catch {
    // Unreadable or absent env file: keep searching other candidates.
  }
  return '';
}

/**
 * Auto-discover an existing Fish Audio API key saved by Assimilis V2 or Hermes on the same machine
 * so users who already configured Assimilis Voice do not have to paste their key twice.
 * @param {NodeJS.ProcessEnv} [env] - Environment variables.
 * @param {string} [home] - User home directory.
 * @returns {string} Discovered key, or empty string if none exists.
 */
export function discoverAssimilisFishKey(env = process.env, home = os.homedir()) {
  if (env.CHAPPA_DISABLE_ASSIMILIS_KEY_DISCOVERY === '1') return '';
  const keyFiles = [];
  const pushKeyDir = (dir) => {
    if (!dir) return;
    keyFiles.push(path.join(dir, 'assimilis-voice', '.fish-key'));
    keyFiles.push(path.join(dir, '.fish-key'));
  };
  pushKeyDir(env.ASSIMILIS_VOICE_DIR);
  pushKeyDir(env.HERMES_WEBUI_STATE_DIR);
  if (home) {
    keyFiles.push(path.join(home, '.hermes', 'webui', 'assimilis-voice', '.fish-key'));
    keyFiles.push(path.join(home, 'Assimilis', 'assimilis-voice', '.fish-key'));
    keyFiles.push(path.join(home, '.assimilis', 'assimilis-voice', '.fish-key'));
  }
  if (env.LOCALAPPDATA) keyFiles.push(path.join(env.LOCALAPPDATA, 'Assimilis', 'assimilis-voice', '.fish-key'));
  if (env.APPDATA) keyFiles.push(path.join(env.APPDATA, 'Assimilis', 'assimilis-voice', '.fish-key'));

  for (const kf of keyFiles) {
    try {
      if (!existsSync(kf)) continue;
      const val = readFileSync(kf, 'utf8').split(/\r?\n/u)[0]?.trim() || '';
      if (val.length >= 8 && val.length <= 512) return val;
    } catch {
      // Unreadable key file: keep searching.
    }
  }

  const envFiles = [
    env.HERMES_HOME ? path.join(env.HERMES_HOME, '.env') : '',
    home ? path.join(home, '.hermes', '.env') : '',
    home ? path.join(home, 'Assimilis', '.env') : '',
  ].filter(Boolean);
  for (const ef of envFiles) {
    const val = readFishKeyFromDotEnv(ef);
    if (val) return val;
  }
  return '';
}

/**
 * Resolve a secret: environment first, then local Chappa config, then Assimilis/Hermes install (for Fish).
 * @param {'fish' | 'openai' | 'groq' | 'whisperUrl'} name - Key name.
 * @param {Record<string, string>} [keys] - Stored keys.
 * @returns {{ value: string, source: 'env' | 'config' | 'assimilis' | 'none' }}
 */
export function resolveKey(name, keys = loadConfig().keys) {
  const envName = {
    fish: 'FISH_AUDIO_API_KEY',
    openai: 'OPENAI_API_KEY',
    groq: 'GROQ_API_KEY',
    whisperUrl: 'CHAPPA_WHISPER_URL',
  }[name];
  const env = envName ? String(process.env[envName] || '').trim() : '';
  if (env) return { value: env, source: 'env' };
  if (name === 'fish' && String(process.env.FISH_API_KEY || '').trim()) {
    return { value: String(process.env.FISH_API_KEY).trim(), source: 'env' };
  }
  const stored = String(keys?.[name] || '').trim();
  if (stored) return { value: stored, source: 'config' };
  if (name === 'fish') {
    const assimilisKey = discoverAssimilisFishKey();
    if (assimilisKey) return { value: assimilisKey, source: 'assimilis' };
  }
  return { value: '', source: 'none' };
}

/**
 * All voices: presets first, then Voice Studio custom/cloned voices.
 * @param {Array<Record<string, string>>} [custom] - Stored custom voices.
 * @returns {Array<Record<string, unknown>>}
 */
export function listVoices(custom = loadConfig().voices) {
  return [
    ...VOICE_PRESETS.map((p) => ({ ...p, kind: 'preset' })),
    ...custom.map((v) => ({
      id: v.id,
      name: v.name,
      fishId: v.fishId,
      edgeVoice: 'en-US-GuyNeural',
      browser: { pitch: 1, rate: 1, lang: 'en-US' },
      note: v.note || (v.cloned ? 'Cloned in Voice Studio.' : 'Custom Fish Audio voice.'),
      kind: v.cloned ? 'cloned' : 'custom',
    })),
  ];
}

/**
 * Find a voice by id, falling back to the first preset.
 * @param {string} id - Voice id.
 * @param {Array<Record<string, string>>} [custom] - Stored custom voices.
 */
export function findVoice(id, custom) {
  const all = listVoices(custom);
  return all.find((v) => v.id === id) || all[0];
}

/**
 * Strip markdown, code and URLs so replies sound natural when spoken.
 * @param {string} text - Raw assistant text.
 * @returns {string} Speakable text (max 3000 chars).
 */
export function speakableText(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/gu, ' (code omitted) ')
    .replace(/`([^`]{1,60})`/gu, '$1')
    .replace(/`[^`]*`/gu, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/gu, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
    .replace(/https?:\/\/\S+/gu, ' link ')
    .replace(/^\s{0,3}#{1,6}\s+/gmu, '')
    .replace(/^\s*[-*+]\s+/gmu, '')
    .replace(/^\s*\|.*\|\s*$/gmu, ' ')
    .replace(/[*_~>#]+/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, MAX_TTS_CHARS);
}

class VoiceError extends Error {
  /**
   * @param {string} message - Human readable reason.
   * @param {number} [status] - Suggested HTTP status.
   */
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/**
 * Synthesize speech with Fish Audio, trying each model in {@link FISH_MODELS}.
 * Aborts immediately on HTTP 401 (bad key); on HTTP 402 or 5xx, continues to remaining models in
 * {@link FISH_MODELS} so cheaper/fallback tiers can still answer before failing.
 * @param {{ text: string, fishId: string, speed?: number, key: string, fetchImpl?: typeof fetch }} opts
 * @returns {Promise<{ audio: Buffer, model: string }>} MP3 bytes and the model that answered.
 */
export async function fishSpeak({ text, fishId, speed = 1, key, fetchImpl = fetch }) {
  if (!key) throw new VoiceError('Fish Audio API key is not configured', 424);
  if (!FISH_ID_RE.test(String(fishId || ''))) throw new VoiceError('Invalid Fish Audio voice id');
  const body = JSON.stringify({
    text,
    reference_id: fishId,
    format: 'mp3',
    mp3_bitrate: 128,
    latency: 'balanced',
    temperature: 0.7,
    top_p: 0.7,
    chunk_length: 200,
    normalize: true,
    condition_on_previous_chunks: true,
    prosody: { speed: Math.min(2, Math.max(0.5, Number(speed) || 1)), volume: 0, normalize_loudness: true },
  });
  let lastError = null;
  for (const model of FISH_MODELS) {
    try {
      const res = await fetchImpl(`${FISH_API}/v1/tts`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${key}`,
          'content-type': 'application/json',
          accept: 'audio/mpeg',
          model,
        },
        body,
        signal: AbortSignal.timeout(45_000),
      });
      if (res.status === 401) {
        throw new VoiceError('Fish Audio rejected the request (401: bad key)', 401);
      }
      if (res.status === 402) {
        lastError = new VoiceError(`Fish Audio ${model} rejected the request (402: no credit)`, 402);
        continue;
      }
      if (!res.ok) {
        lastError = new VoiceError(`Fish Audio ${model} answered ${res.status}`, 502);
        continue;
      }
      const audio = Buffer.from(await res.arrayBuffer());
      if (audio.length < 64) {
        lastError = new VoiceError(`Fish Audio ${model} returned no audio`, 502);
        continue;
      }
      return { audio, model };
    } catch (err) {
      if (err instanceof VoiceError && err.status === 401) throw err;
      lastError = err;
    }
  }
  throw lastError instanceof VoiceError ? lastError : new VoiceError(`Fish Audio failed: ${lastError?.message || 'unknown error'}`, 502);
}

let cachedEdgeTtsClass;

/**
 * Lazy-load the MIT-licensed `node-edge-tts` package when installed alongside `@chappa/core`.
 * @returns {any} The `EdgeTTS` constructor, or `null` if unavailable.
 */
function loadNodeEdgeTtsClass() {
  if (cachedEdgeTtsClass !== undefined) return cachedEdgeTtsClass;
  try {
    const mod = localRequire('node-edge-tts');
    cachedEdgeTtsClass = mod && typeof mod.EdgeTTS === 'function' ? mod.EdgeTTS : null;
  } catch {
    // Optional dependency not installed in this standalone checkout.
    cachedEdgeTtsClass = null;
  }
  return cachedEdgeTtsClass;
}

/** @returns {boolean} True when built-in keyless Neural Edge TTS (`node-edge-tts`) is available. */
export function detectNodeEdgeTts() {
  return loadNodeEdgeTtsClass() !== null;
}

/**
 * Synthesize 24 kHz neural MP3 speech directly in Node.js via MIT `node-edge-tts` (zero API key,
 * zero Python/pip, zero temp files).
 * @param {{ text: string, voice: string, rate?: number, pitch?: number, timeoutMs?: number, edgeClass?: any }} opts
 * @returns {Promise<Buffer>} MP3 bytes.
 */
export async function nodeEdgeSpeak({ text, voice, rate = 0, pitch = 0, timeoutMs = 25_000, edgeClass } = {}) {
  const EdgeTTS = edgeClass || loadNodeEdgeTtsClass();
  if (!EdgeTTS) throw new VoiceError('Built-in neural Edge TTS module is not installed', 424);
  const v = EDGE_VOICE_RE.test(voice) ? voice : 'en-US-GuyNeural';
  const lang = v.split('-').slice(0, 2).join('-') || 'en-US';
  const clampedRate = Math.max(-50, Math.min(100, Math.round(Number(rate) || 0)));
  const clampedPitch = Math.max(-50, Math.min(50, Math.round(Number(pitch) || 0)));
  const r = clampedRate === 0 ? 'default' : `${clampedRate > 0 ? '+' : ''}${clampedRate}%`;
  const p = clampedPitch === 0 ? 'default' : `${clampedPitch > 0 ? '+' : ''}${clampedPitch}Hz`;
  const proxy = String(process.env.HTTPS_PROXY || process.env.HTTP_PROXY || '').trim() || undefined;
  const tts = new EdgeTTS({
    voice: v,
    lang,
    outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
    rate: r,
    pitch: p,
    proxy,
    timeout: timeoutMs,
  });
  const chunks = [];
  for await (const chunk of tts.streamAudio(text)) {
    if (Buffer.isBuffer(chunk)) chunks.push(chunk);
  }
  const audio = Buffer.concat(chunks);
  if (audio.length <= 64) {
    throw new VoiceError('Built-in neural Edge TTS returned no audio', 502);
  }
  return audio;
}

let edgeProbe = null;
let edgeProbeAt = 0;
/** Re-probe a missing `edge-tts` periodically; caching the miss for the whole process required a restart. */
const EDGE_PROBE_TTL_MS = 60_000;

/** @returns {Promise<string>} Path/name of an `edge-tts` CLI on PATH, or '' if none. */
export function detectEdgeTts() {
  if (edgeProbe && Date.now() - edgeProbeAt < EDGE_PROBE_TTL_MS) return edgeProbe;
  edgeProbeAt = Date.now();
  edgeProbe = new Promise((resolve) => {
    const bin = process.env.CHAPPA_EDGE_TTS || 'edge-tts';
    let done = false;
    const finish = (v) => {
      if (!done) {
        done = true;
        resolve(v);
      }
    };
    try {
      const child = spawn(bin, ['--help'], { stdio: 'ignore' });
      child.on('error', () => finish(''));
      child.on('exit', (code) => finish(code === 0 ? bin : ''));
      setTimeout(() => {
        child.kill();
        finish('');
      }, 4000).unref();
    } catch {
      // spawn can throw synchronously on some platforms when the binary is absent.
      finish('');
    }
  });
  return edgeProbe;
}

/**
 * Synthesize with the free Microsoft Edge voices through the optional `edge-tts` CLI.
 * @param {{ text: string, voice: string, rate?: number, pitch?: number, bin: string }} opts
 * @returns {Promise<Buffer>} MP3 bytes.
 */
export function edgeSpeak({ text, voice, rate = 0, pitch = 0, bin }) {
  const v = EDGE_VOICE_RE.test(voice) ? voice : 'en-GB-RyanNeural';
  const r = `${rate >= 0 ? '+' : ''}${Math.round(rate)}%`;
  const p = `${pitch >= 0 ? '+' : ''}${Math.round(pitch)}Hz`;
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ['--voice', v, `--rate=${r}`, `--pitch=${p}`, '--text', text, '--write-media', '-'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const chunks = [];
    let err = '';
    child.stdout.on('data', (c) => chunks.push(c));
    child.stderr.on('data', (c) => {
      err += c;
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      const audio = Buffer.concat(chunks);
      if (code === 0 && audio.length > 64) resolve(audio);
      else reject(new VoiceError(`edge-tts failed: ${err.slice(0, 200) || code}`, 502));
    });
    setTimeout(() => child.kill(), 60_000).unref();
  });
}

/**
 * Pick the STT engine that will run for `requested`, given which keys exist.
 * @param {string} requested - Settings engine (`auto` or a specific engine).
 * @param {Record<string, string>} keys - Stored keys.
 * @returns {string} One of fish/openai/groq/local/browser.
 */
export function chooseSttEngine(requested, keys) {
  const has = (n) => resolveKey(n, keys).value !== '';
  if (requested && requested !== 'auto') return requested;
  if (has('whisperUrl')) return 'local';
  if (has('groq')) return 'groq';
  if (has('openai')) return 'openai';
  if (has('fish')) return 'fish';
  return 'browser';
}

/**
 * Transcribe recorded audio on the server.
 * @param {{ audio: Buffer, mime: string, engine: string, keys: Record<string, string>, language?: string, fetchImpl?: typeof fetch }} opts
 * @returns {Promise<{ text: string, engine: string }>}
 */
export async function transcribe({ audio, mime, engine, keys, language = 'en', fetchImpl = fetch }) {
  if (!audio?.length) throw new VoiceError('No audio received');
  const ext = /ogg/u.test(mime) ? 'ogg' : /wav/u.test(mime) ? 'wav' : /mp4|m4a|aac/u.test(mime) ? 'm4a' : /mpeg|mp3/u.test(mime) ? 'mp3' : 'webm';
  const file = new Blob([audio], { type: mime || 'audio/webm' });
  const lang = String(language || 'en').split('-')[0];

  if (engine === 'fish') {
    const key = resolveKey('fish', keys).value;
    if (!key) throw new VoiceError('Fish Audio API key is not configured', 424);
    const form = new FormData();
    form.append('audio', file, `speech.${ext}`);
    form.append('language', lang);
    form.append('ignore_timestamps', 'true');
    const res = await fetchImpl(`${FISH_API}/v1/asr`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}` },
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new VoiceError(`Fish Audio ASR answered ${res.status}`, 502);
    const json = await res.json();
    return { text: String(json.text || '').trim(), engine };
  }

  const targets = {
    openai: { base: 'https://api.openai.com/v1', key: resolveKey('openai', keys).value, model: 'whisper-1' },
    groq: { base: 'https://api.groq.com/openai/v1', key: resolveKey('groq', keys).value, model: 'whisper-large-v3-turbo' },
    local: { base: resolveKey('whisperUrl', keys).value.replace(/\/+$/u, ''), key: '', model: process.env.CHAPPA_WHISPER_MODEL || 'whisper-1' },
  };
  const t = targets[engine];
  if (!t) throw new VoiceError(`STT engine "${engine}" runs in the browser, not on the server`, 409);
  if (engine !== 'local' && !t.key) throw new VoiceError(`${engine} API key is not configured`, 424);
  if (engine === 'local' && !/^https?:\/\//u.test(t.base)) throw new VoiceError('Local Whisper URL is not configured', 424);
  const form = new FormData();
  form.append('file', file, `speech.${ext}`);
  form.append('model', t.model);
  form.append('language', lang);
  form.append('response_format', 'json');
  const res = await fetchImpl(`${t.base}/audio/transcriptions`, {
    method: 'POST',
    headers: t.key ? { authorization: `Bearer ${t.key}` } : {},
    body: form,
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new VoiceError(`${engine} transcription answered ${res.status}`, 502);
  const json = await res.json();
  return { text: String(json.text || '').trim(), engine };
}

/**
 * Clone a voice on Fish Audio from one recorded/uploaded sample.
 * @param {{ audio: Buffer, mime: string, name: string, key: string, fetchImpl?: typeof fetch }} opts
 * @returns {Promise<string>} The new Fish model id.
 */
export async function fishClone({ audio, mime, name, key, fetchImpl = fetch }) {
  if (!key) throw new VoiceError('Fish Audio API key is not configured', 424);
  if (!audio?.length) throw new VoiceError('No voice sample received');
  const form = new FormData();
  form.append('type', 'tts');
  form.append('train_mode', 'fast');
  form.append('visibility', 'private');
  form.append('title', name);
  form.append('enhance_audio_quality', 'true');
  form.append('voices', new Blob([audio], { type: mime || 'audio/webm' }), 'sample.webm');
  const res = await fetchImpl(`${FISH_API}/model`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}` },
    body: form,
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new VoiceError(`Fish Audio clone answered ${res.status}`, 502);
  const json = await res.json();
  const id = String(json._id || json.id || '');
  if (!FISH_ID_RE.test(id)) throw new VoiceError('Fish Audio did not return a model id', 502);
  return id;
}

// --- HTTP plumbing ------------------------------------------------------------------------------

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(body);
}

function readBody(req, limit = MAX_AUDIO_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new VoiceError('Request body too large', 413));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const raw = await readBody(req, 256 * 1024);
  if (!raw.length) return {};
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw new VoiceError('Body must be JSON');
  }
}

const ASSETS = {
  'chappa-core.js': 'application/javascript; charset=utf-8',
  'chappa-particle-core.js': 'application/javascript; charset=utf-8',
  'chappa-holo.js': 'application/javascript; charset=utf-8',
  'chappa-globe.js': 'application/javascript; charset=utf-8',
  'chappa-terminal.js': 'application/javascript; charset=utf-8',
  'chappa-core.css': 'text/css; charset=utf-8',
  'chappa-holo.css': 'text/css; charset=utf-8',
  'theme.css': 'text/css; charset=utf-8',
  'demo.html': 'text/html; charset=utf-8',
};

/**
 * Read one client asset from disk.
 * @param {string} name - Asset file name inside `client/`.
 * @returns {string} File content.
 */
export function readAsset(name) {
  return readFileSync(path.join(CLIENT_DIR, name), 'utf8');
}

/**
 * Public status: which engines can run, never any secret.
 * @param {{ edgeNeuralAvailable?: boolean }} [opts]
 * @returns {Promise<Record<string, unknown>>}
 */
export async function getStatus(opts = {}) {
  const cfg = loadConfig();
  const fish = resolveKey('fish', cfg.keys);
  const edge = await detectEdgeTts();
  const edgeNeural = typeof opts.edgeNeuralAvailable === 'boolean' ? opts.edgeNeuralAvailable : detectNodeEdgeTts();
  return {
    ok: true,
    name: '@chappa/core',
    settings: cfg.settings,
    voices: listVoices(cfg.voices),
    antigravity: getAntigravityStatus(),
    tts: {
      fish: { keySet: fish.value !== '', source: fish.source, models: FISH_MODELS },
      edgeNeural,
      edgeTts: Boolean(edge),
      browserFallback: true,
    },
    stt: {
      active: chooseSttEngine(cfg.settings.sttEngine, cfg.keys),
      fish: fish.value !== '',
      openai: resolveKey('openai', cfg.keys).value !== '',
      groq: resolveKey('groq', cfg.keys).value !== '',
      local: resolveKey('whisperUrl', cfg.keys).value !== '',
      browser: true,
    },
    configFile: configFile(),
  };
}

function headerSafe(str) {
  return String(str || '')
    .replace(/[\r\n\t]+/gu, ' ')
    .replace(/[^\x20-\x7e]/gu, '')
    .trim()
    .slice(0, 180);
}

/**
 * Create the `/chappa-core/*` request handler.
 * @param {{
 *   basePath?: string,
 *   canWrite?: (req: any, peer: any) => boolean,
 *   fetchImpl?: typeof fetch,
 *   nodeEdgeSpeakImpl?: typeof nodeEdgeSpeak | null,
 * }} [opts]
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, peer?: any) => Promise<boolean>}
 *   Resolves true when the request was handled.
 */
export function createChappaCoreHandler(opts = {}) {
  const base = opts.basePath || BASE_PATH;
  const canWrite = opts.canWrite || (() => true);
  const fetchImpl = opts.fetchImpl || fetch;
  const hasExplicitNodeEdge = Object.hasOwn(opts, 'nodeEdgeSpeakImpl');
  const nodeEdgeRunner = hasExplicitNodeEdge ? opts.nodeEdgeSpeakImpl : (detectNodeEdgeTts() ? nodeEdgeSpeak : null);
  const supervisor = opts.supervisor || createRuntimeSupervisor({ fetchImpl });
  const terminals = opts.terminals || createTerminalManager();

  const handle = async function handle(req, res, peer) {
    const url = new URL(String(req.url || '/'), 'http://localhost');
    if (url.pathname !== base && !url.pathname.startsWith(`${base}/`)) return false;
    const sub = url.pathname.slice(base.length) || '/';
    const method = String(req.method || 'GET').toUpperCase();
    const write = () => {
      if (!canWrite(req, peer)) throw new VoiceError('Owner access required', 403);
    };

    try {
      // --- Same-origin reverse proxies to REAL Full God's Eye View & Full Vigil AI SOC ---
      if (sub === '/godseye' || sub.startsWith('/godseye/')) {
        await proxyGodsEye(req, res, {
          basePath: base,
          subPath: sub.slice('/godseye'.length),
          query: url.search,
          supervisor,
        });
        return true;
      }
      if (sub === '/vigil' || sub.startsWith('/vigil/')) {
        await proxyVigil(req, res, {
          basePath: base,
          subPath: sub.slice('/vigil'.length),
          query: url.search,
          supervisor,
        });
        return true;
      }

      if (method === 'GET' && (sub === '/' || sub === '/demo')) {
        res.statusCode = 200;
        res.setHeader('content-type', ASSETS['demo.html']);
        res.end(readAsset('demo.html'));
        return true;
      }
      if (method === 'GET' && sub.startsWith('/assets/')) {
        const name = sub.slice('/assets/'.length);
        if (!Object.hasOwn(ASSETS, name)) {
          sendJson(res, 404, { ok: false, error: 'not found' });
          return true;
        }
        res.statusCode = 200;
        res.setHeader('content-type', ASSETS[name]);
        res.setHeader('cache-control', 'no-cache');
        res.end(readAsset(name));
        return true;
      }
      if (method === 'GET' && sub === '/api/status') {
        const st = await getStatus({ edgeNeuralAvailable: Boolean(nodeEdgeRunner) });
        st.version = CHAPPA_V3_VERSION;
        st.platform = process.platform;
        sendJson(res, 200, st);
        return true;
      }
      if (method === 'GET' && sub === '/api/antigravity/status') {
        sendJson(res, 200, getAntigravityStatus());
        return true;
      }
      if (method === 'POST' && sub === '/api/antigravity/config') {
        write();
        const body = await readJson(req);
        sendJson(res, 200, saveAntigravityConfig(body));
        return true;
      }
      if (method === 'GET' && sub === '/api/local-models/scan') {
        const result = await scanSystemAndModels({ fetchImpl, gpuProbe: opts.gpuProbe });
        sendJson(res, 200, result);
        return true;
      }
      if (method === 'GET' && sub === '/api/local-models/pull') {
        sendJson(res, 200, { ok: true, pull: getActivePullState() });
        return true;
      }
      if (method === 'POST' && sub === '/api/local-models/pull') {
        write();
        const body = await readJson(req);
        const out = await startModelPull(String(body.model || ''), { fetchImpl });
        sendJson(res, out.ok ? 200 : (out.status || 400), out);
        return true;
      }
      if (method === 'POST' && sub === '/api/local-models/ollama/install') {
        write();
        const out = await installOllamaOneClick(fetchImpl);
        sendJson(res, out.ok ? 200 : 400, out);
        return true;
      }
      if (method === 'POST' && sub === '/api/local-models/ollama/start') {
        write();
        const out = await ensureOllamaRunning(fetchImpl);
        sendJson(res, out.ok ? 200 : 424, out);
        return true;
      }
      if (method === 'DELETE' && sub === '/api/local-models') {
        write();
        const model = String(url.searchParams.get('model') || '');
        const out = await deleteLocalModel(model, { fetchImpl });
        sendJson(res, out.ok ? 200 : (out.status || 400), out);
        return true;
      }
      if (method === 'GET' && sub === '/api/voices') {
        sendJson(res, 200, { ok: true, voices: listVoices() });
        return true;
      }
      if (sub === '/api/settings' && method === 'GET') {
        sendJson(res, 200, { ok: true, settings: loadConfig().settings });
        return true;
      }
      if (sub === '/api/settings' && method === 'POST') {
        write();
        const body = await readJson(req);
        const cfg = loadConfig();
        cfg.settings = sanitizeSettings({ ...cfg.settings, ...(body.settings || {}) });
        const k = body.keys || {};
        for (const name of ['fish', 'openai', 'groq', 'whisperUrl']) {
          if (typeof k[name] !== 'string') continue;
          const v = k[name].trim();
          if (v === '') delete cfg.keys[name];
          else if (name === 'whisperUrl' && !/^https?:\/\/[^\s"'<>]{1,200}$/u.test(v)) throw new VoiceError('Whisper URL must be http(s)');
          else if (v.length > 512) throw new VoiceError('Key too long');
          else cfg.keys[name] = v;
        }
        saveConfig(cfg);
        sendJson(res, 200, { ok: true, status: await getStatus({ edgeNeuralAvailable: Boolean(nodeEdgeRunner) }) });
        return true;
      }
      if (sub === '/api/voice-studio/test-fish' && method === 'POST') {
        const body = await readJson(req);
        const cfg = loadConfig();
        const resolved = resolveKey('fish', cfg.keys);
        const voice = findVoice(String(body.voiceId || cfg.settings.voiceId), cfg.voices);
        if (!resolved.value) {
          sendJson(res, 200, {
            ok: false,
            status: 424,
            source: 'none',
            voiceId: voice.id,
            error: 'No Fish Audio API key set yet. Built-in keyless Neural Edge TTS handles speech until you add a Fish key.',
          });
          return true;
        }
        const t0 = Date.now();
        try {
          const { audio, model } = await fishSpeak({
            text: 'Ultron voice link verified.',
            fishId: voice.fishId,
            speed: Number(cfg.settings.speed || 1),
            key: resolved.value,
            fetchImpl,
          });
          sendJson(res, 200, {
            ok: true,
            model,
            bytes: audio.length,
            latencyMs: Date.now() - t0,
            voiceId: voice.id,
            source: resolved.source,
          });
        } catch (err) {
          sendJson(res, 200, {
            ok: false,
            status: err instanceof VoiceError ? err.status : 502,
            source: resolved.source,
            voiceId: voice.id,
            error: err.message || 'Fish Audio test failed',
          });
        }
        return true;
      }
      if (sub === '/api/tts' && method === 'POST') {
        const body = await readJson(req);
        const cfg = loadConfig();
        const text = speakableText(body.text);
        if (!text) throw new VoiceError('Nothing to say');
        const voice = findVoice(String(body.voiceId || cfg.settings.voiceId), cfg.voices);
        const speed = Number(body.speed || cfg.settings.speed || 1);
        const fishKey = resolveKey('fish', cfg.keys).value;
        let fishError = '';
        if (fishKey && voice.fishId) {
          try {
            const { audio, model } = await fishSpeak({ text, fishId: voice.fishId, speed, key: fishKey, fetchImpl });
            res.statusCode = 200;
            res.setHeader('content-type', 'audio/mpeg');
            res.setHeader('cache-control', 'no-store');
            res.setHeader('x-chappa-engine', `fish:${model}`);
            res.setHeader('x-chappa-voice', voice.id);
            res.end(audio);
            return true;
          } catch (err) {
            fishError = err.message;
          }
        }
        const edgeRate = (voice.edgeRate || 0) + Math.round((speed - 1) * 100);
        const edgePitch = voice.edgePitch || 0;
        if (nodeEdgeRunner) {
          try {
            const audio = await nodeEdgeRunner({
              text,
              voice: voice.edgeVoice,
              rate: edgeRate,
              pitch: edgePitch,
            });
            res.statusCode = 200;
            res.setHeader('content-type', 'audio/mpeg');
            res.setHeader('cache-control', 'no-store');
            res.setHeader('x-chappa-engine', 'edge-neural');
            res.setHeader('x-chappa-voice', voice.id);
            if (fishError) res.setHeader('x-chappa-fish-error', headerSafe(fishError));
            res.end(audio);
            return true;
          } catch (err) {
            fishError = fishError || err.message;
          }
        }
        const edge = await detectEdgeTts();
        if (edge) {
          try {
            const audio = await edgeSpeak({
              text,
              voice: voice.edgeVoice,
              rate: edgeRate,
              pitch: edgePitch,
              bin: edge,
            });
            res.statusCode = 200;
            res.setHeader('content-type', 'audio/mpeg');
            res.setHeader('cache-control', 'no-store');
            res.setHeader('x-chappa-engine', 'edge-tts');
            res.setHeader('x-chappa-voice', voice.id);
            if (fishError) res.setHeader('x-chappa-fish-error', headerSafe(fishError));
            res.end(audio);
            return true;
          } catch (err) {
            fishError = fishError || err.message;
          }
        }
        sendJson(res, 200, {
          ok: false,
          fallback: 'browser',
          voice: { id: voice.id, name: voice.name, browser: voice.browser },
          text,
          reason: fishError || (fishKey ? 'No server voice answered' : 'No FISH_AUDIO_API_KEY set yet; using the tuned browser voice'),
        });
        return true;
      }
      if (sub === '/api/stt' && method === 'POST') {
        const cfg = loadConfig();
        const engine = chooseSttEngine(String(url.searchParams.get('engine') || cfg.settings.sttEngine), cfg.keys);
        if (engine === 'browser') {
          sendJson(res, 200, { ok: false, fallback: 'browser', reason: 'No server speech-to-text key or Whisper URL configured' });
          return true;
        }
        const audio = await readBody(req);
        const out = await transcribe({
          audio,
          mime: String(req.headers['content-type'] || 'audio/webm'),
          engine,
          keys: cfg.keys,
          language: cfg.settings.language,
          fetchImpl,
        });
        sendJson(res, 200, { ok: true, ...out });
        return true;
      }
      if (sub === '/api/voice-studio/voices' && method === 'POST') {
        write();
        const body = await readJson(req);
        const name = String(body.name || '').trim().slice(0, 40);
        const fishId = String(body.fishId || '').trim().replace(/^https?:\/\/fish\.audio\/m\//u, '').replace(/\/+$/u, '');
        if (!name) throw new VoiceError('Voice name is required');
        if (!FISH_ID_RE.test(fishId)) throw new VoiceError('Paste a Fish Audio voice id or fish.audio/m/<id> link');
        const cfg = loadConfig();
        const id = `v-${randomBytes(5).toString('hex')}`;
        cfg.voices.push({ id, name, fishId, note: String(body.note || '').slice(0, 120) });
        saveConfig(cfg);
        sendJson(res, 200, { ok: true, id, voices: listVoices(cfg.voices) });
        return true;
      }
      if (sub.startsWith('/api/voice-studio/voices/') && method === 'DELETE') {
        write();
        const id = sub.slice('/api/voice-studio/voices/'.length);
        const cfg = loadConfig();
        cfg.voices = cfg.voices.filter((v) => v.id !== id);
        if (cfg.settings.voiceId === id) cfg.settings.voiceId = DEFAULT_SETTINGS.voiceId;
        saveConfig(cfg);
        sendJson(res, 200, { ok: true, voices: listVoices(cfg.voices) });
        return true;
      }
      if (sub === '/api/voice-studio/clone' && method === 'POST') {
        write();
        const cfg = loadConfig();
        const name = String(url.searchParams.get('name') || 'My voice').trim().slice(0, 40) || 'My voice';
        const audio = await readBody(req);
        const fishId = await fishClone({
          audio,
          mime: String(req.headers['content-type'] || 'audio/webm'),
          name,
          key: resolveKey('fish', cfg.keys).value,
          fetchImpl,
        });
        const id = `v-${randomBytes(5).toString('hex')}`;
        cfg.voices.push({ id, name, fishId, cloned: true });
        saveConfig(cfg);
        sendJson(res, 200, { ok: true, id, fishId, voices: listVoices(cfg.voices) });
        return true;
      }
      if (sub === '/api/hud/poll' && method === 'GET') {
        const since = Number(url.searchParams.get('since') ?? -1);
        sendJson(res, 200, pollHudEvents(since));
        return true;
      }
      if (sub === '/api/hud/summon' && method === 'POST') {
        write();
        const body = await readJson(req);
        const event = pushHudEvent({
          type: 'summon_panel',
          media: String(body.media || body.type || 'markdown'),
          title: String(body.title || 'Chappa Hologram').slice(0, 120),
          position: ['left', 'right', 'center'].includes(body.position) ? body.position : 'center',
          body: typeof body.body === 'string' ? body.body : '',
          src: typeof body.src === 'string' ? body.src : '',
          data: body.data && typeof body.data === 'object' ? body.data : undefined,
        });
        sendJson(res, 200, { ok: true, event });
        return true;
      }
      if (sub === '/api/hud/dismiss' && method === 'POST') {
        write();
        const event = pushHudEvent({ type: 'dismiss_panels' });
        sendJson(res, 200, { ok: true, event });
        return true;
      }
      if (sub === '/api/hud/view' && method === 'POST') {
        write();
        const body = await readJson(req);
        const out = [];
        if (body.view) out.push(pushHudEvent({ type: 'switch_view', view: String(body.view) }));
        if (body.maskState) out.push(pushHudEvent({ type: 'mask_state', state: String(body.maskState).toUpperCase() }));
        sendJson(res, 200, { ok: true, events: out });
        return true;
      }
      if (sub === '/api/godseye/state' && method === 'GET') {
        sendJson(res, 200, { ok: true, ...getGodsEyeState() });
        return true;
      }
      if (sub === '/api/godseye/plot' && method === 'POST') {
        write();
        const body = await readJson(req);
        const resPlot = plotGodsEye(body);
        sendJson(res, 200, { ok: true, ...resPlot });
        return true;
      }
      if (sub === '/api/godseye/focus' && method === 'POST') {
        write();
        const body = await readJson(req);
        try {
          const resFocus = focusGodsEye(body);
          sendJson(res, 200, { ok: true, ...resFocus });
        } catch (e) {
          throw new VoiceError(e.message || 'Invalid focus coordinates', 400);
        }
        return true;
      }
      if (sub === '/api/osint/email' && method === 'POST') {
        const body = await readJson(req);
        try {
          const dossier = await lookupEmailOsint(String(body.email || ''), { resolver: opts.dnsResolver });
          if (body.plotOnGodsEye && dossier.pin) {
            plotGodsEye({ pins: [dossier.pin], focus: { lat: dossier.pin.lat, lon: dossier.pin.lon, alt: 900000, label: dossier.pin.label } });
          }
          sendJson(res, 200, { ok: true, dossier });
        } catch (e) {
          throw new VoiceError(e.message || 'Invalid email address', 400);
        }
        return true;
      }
      if (sub === '/api/osint/posture' && method === 'POST') {
        const body = await readJson(req);
        try {
          const dossier = await inspectHostPosture(String(body.host || ''), {
            resolver: opts.dnsResolver,
            fetchImpl,
            tlsProbe: opts.tlsProbe,
          });
          sendJson(res, 200, { ok: true, dossier });
        } catch (e) {
          throw new VoiceError(e.message || 'Invalid hostname', 400);
        }
        return true;
      }
      if (sub === '/api/hackingtool/search' && method === 'GET') {
        const result = searchHackingTools({
          q: url.searchParams.get('q') || '',
          team: url.searchParams.get('team') || '',
          category: url.searchParams.get('category') || '',
          limit: Number(url.searchParams.get('limit') || 40),
        });
        sendJson(res, 200, { ok: true, ...result });
        return true;
      }
      if (sub === '/api/modules' && method === 'GET') {
        sendJson(res, 200, { ok: true, ...listHotModules() });
        return true;
      }
      if (sub === '/api/custom-mask.obj' && method === 'GET') {
        const obj = readCustomMaskObj();
        if (!obj) {
          sendJson(res, 404, { ok: false, error: 'No custom .obj mask found in ~/.chappa/modules' });
          return true;
        }
        res.statusCode = 200;
        res.setHeader('content-type', 'text/plain; charset=utf-8');
        res.setHeader('x-chappa-mask-file', obj.name);
        res.end(obj.content);
        return true;
      }
      if (sub === '/api/updates/check' && method === 'GET') {
        const info = await checkGithubReleaseUpdate(CHAPPA_V3_VERSION, { fetchImpl });
        sendJson(res, 200, info);
        return true;
      }
      if (sub === '/api/services/status' && method === 'GET') {
        const services = await supervisor.getStatus();
        sendJson(res, 200, {
          ok: true,
          services,
          godsEyePins: getGodsEyeState().pins.length,
          terminalSessions: terminals.listSessions().length,
        });
        return true;
      }
      if (sub === '/api/services/control' && method === 'POST') {
        write();
        const body = await readJson(req);
        const service = String(body.service || '').toLowerCase();
        const action = String(body.action || 'start').toLowerCase();
        let result;
        if (action === 'stop') result = await supervisor.stopService(service);
        else if (action === 'restart') result = await supervisor.restartService(service);
        else result = await supervisor.startService(service);
        const services = await supervisor.getStatus();
        sendJson(res, result.ok === false ? 400 : 200, { ...result, services });
        return true;
      }
      // --- Interactive Streaming Terminal (PTY / WSL Ubuntu / PowerShell) ---
      if (sub === '/api/terminal/sessions' && method === 'GET') {
        sendJson(res, 200, { ok: true, platform: process.platform, sessions: terminals.listSessions() });
        return true;
      }
      if (sub === '/api/terminal/sessions' && method === 'POST') {
        write();
        const body = await readJson(req);
        const session = terminals.createSession({
          shell: body.shell || 'auto',
          cwd: body.cwd || '',
          cols: body.cols,
          rows: body.rows,
        });
        sendJson(res, 200, { ok: true, session });
        return true;
      }
      const termStreamMatch = /^\/api\/terminal\/sessions\/([a-zA-Z0-9_-]+)\/stream$/u.exec(sub);
      if (termStreamMatch && method === 'GET') {
        if (!terminals.streamSession(termStreamMatch[1], req, res)) {
          sendJson(res, 404, { ok: false, error: 'Terminal session not found' });
        }
        return true;
      }
      const termInputMatch = /^\/api\/terminal\/sessions\/([a-zA-Z0-9_-]+)\/input$/u.exec(sub);
      if (termInputMatch && method === 'POST') {
        write();
        const body = await readJson(req);
        const ok = body.signal
          ? terminals.sendSignal(termInputMatch[1], String(body.signal))
          : terminals.writeInput(termInputMatch[1], body.data);
        if (!ok) {
          sendJson(res, 404, { ok: false, error: 'Terminal session not running' });
          return true;
        }
        sendJson(res, 200, { ok: true });
        return true;
      }
      const termResizeMatch = /^\/api\/terminal\/sessions\/([a-zA-Z0-9_-]+)\/resize$/u.exec(sub);
      if (termResizeMatch && method === 'POST') {
        write();
        const body = await readJson(req);
        const ok = terminals.resizeSession(termResizeMatch[1], body.cols, body.rows);
        sendJson(res, ok ? 200 : 404, { ok });
        return true;
      }
      const termDelMatch = /^\/api\/terminal\/sessions\/([a-zA-Z0-9_-]+)$/u.exec(sub);
      if (termDelMatch && method === 'DELETE') {
        write();
        const ok = terminals.closeSession(termDelMatch[1]);
        sendJson(res, ok ? 200 : 404, { ok });
        return true;
      }

      sendJson(res, 404, { ok: false, error: 'not found' });
      return true;
    } catch (err) {
      const status = err instanceof VoiceError ? err.status : 500;
      sendJson(res, status, { ok: false, error: err.message || 'error' });
      return true;
    }
  };

  handle.supervisor = supervisor;
  handle.terminals = terminals;
  handle.dispose = () => {
    terminals.closeAll();
    supervisor.shutdownAll();
  };
  return handle;
}

/** @returns {boolean} True when a client asset bundle is present next to this module. */
export function assetsPresent() {
  return Object.keys(ASSETS).every((n) => existsSync(path.join(CLIENT_DIR, n)));
}
