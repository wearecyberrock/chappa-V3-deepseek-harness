/**
 * Native DeepSeek Harness `LlmAdapter` for Antigravity Model Sharing (`@chappa/core`).
 *
 * Registers `antigravity` directly on DeepSeek Harness's `ctx.llm` alongside stock
 * `deepseek-official` (and `llm-pi-ai`), so users keep 100% native DeepSeek login
 * while also sharing Antigravity's models right inside DeepSeek's native model picker.
 *
 * Execution backends (tried in order):
 *   1. Local Antigravity CLI (`agy.exe` / `agy.cmd` / `agy`) — shares the machine's
 *      signed-in Antigravity models (`gemini-4-argon-*`, `claude-opus-5-5-*`,
 *      `claude-sonnet-5-5-*`, `gemini-3.8-flash-*`, `gpt-oss-120b-medium`).
 *   2. Google Generative Language streaming SSE API (`streamGenerateContent?alt=sse`)
 *      using an Antigravity OAuth Bearer token (`~/.gemini/antigravity-cli/antigravity-oauth-token`,
 *      `~/.gemini/oauth_creds.json`, or saved in `~/.chappa/antigravity.json`) OR a
 *      Gemini API key (`GEMINI_API_KEY` / saved in `~/.chappa/antigravity.json`),
 *      with full native DeepSeek Harness tool-call (`functionDeclarations` -> `tool-call`) translation.
 *
 * Zero external npm dependencies (Node 22+). Secrets stay local in `0600` `~/.chappa/antigravity.json`.
 *
 * @module @chappa/core/antigravity_adapter
 */

import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ANTIGRAVITY_PROVIDER_ID = 'antigravity';
export const ANTIGRAVITY_PROVIDER_NAME = 'Antigravity (Shared)';

export const ANTIGRAVITY_MODELS = Object.freeze([
  Object.freeze({
    id: 'gemini-4-argon-high',
    name: 'Gemini 4 Argon (High)',
    description: 'Antigravity flagship reasoning model (via local Antigravity CLI)',
    contextWindow: 1_000_000,
    defaultMaxTokens: 65_536,
    inputModalities: ['text'],
    geminiFallback: 'gemini-2.5-pro',
  }),
  Object.freeze({
    id: 'gemini-4-argon-medium',
    name: 'Gemini 4 Argon (Medium)',
    description: 'Antigravity balanced reasoning model',
    contextWindow: 1_000_000,
    defaultMaxTokens: 65_536,
    inputModalities: ['text'],
    geminiFallback: 'gemini-2.5-pro',
  }),
  Object.freeze({
    id: 'claude-opus-5-5-high',
    name: 'Claude Opus 5.5 (High)',
    description: 'Claude Opus shared through Antigravity',
    contextWindow: 200_000,
    defaultMaxTokens: 32_768,
    inputModalities: ['text'],
    geminiFallback: 'gemini-2.5-pro',
  }),
  Object.freeze({
    id: 'claude-sonnet-5-5-high',
    name: 'Claude Sonnet 5.5 (High)',
    description: 'Claude Sonnet shared through Antigravity',
    contextWindow: 200_000,
    defaultMaxTokens: 32_768,
    inputModalities: ['text'],
    geminiFallback: 'gemini-2.5-pro',
  }),
  Object.freeze({
    id: 'gemini-3.8-flash-high',
    name: 'Gemini 3.8 Flash (High)',
    description: 'Fast Antigravity Flash model for rapid tool loops',
    contextWindow: 1_000_000,
    defaultMaxTokens: 65_536,
    inputModalities: ['text'],
    geminiFallback: 'gemini-2.5-flash',
  }),
  Object.freeze({
    id: 'gpt-oss-120b-medium',
    name: 'GPT-OSS 120B (Medium)',
    description: 'Open-weights 120B model shared through Antigravity',
    contextWindow: 131_072,
    defaultMaxTokens: 16_384,
    inputModalities: ['text'],
    geminiFallback: 'gemini-2.5-flash',
  }),
  Object.freeze({
    id: 'gemini-2.5-pro',
    name: 'Gemini 2.5 Pro',
    description: 'Direct Antigravity OAuth / Gemini API Pro model (supports native tool calls)',
    contextWindow: 1_048_576,
    defaultMaxTokens: 65_536,
    inputModalities: ['text'],
    geminiFallback: 'gemini-2.5-pro',
  }),
  Object.freeze({
    id: 'gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    description: 'Direct Antigravity OAuth / Gemini API Flash model (supports native tool calls)',
    contextWindow: 1_048_576,
    defaultMaxTokens: 65_536,
    inputModalities: ['text'],
    geminiFallback: 'gemini-2.5-flash',
  }),
]);

function chappaDir() {
  return process.env.CHAPPA_HOME || path.join(os.homedir(), '.chappa');
}

function authFilePath() {
  return path.join(chappaDir(), 'antigravity.json');
}

/**
 * Load saved local Antigravity settings from `0600` `~/.chappa/antigravity.json`.
 * @returns {{ agyPath: string, accessToken: string, geminiApiKey: string, enabled: boolean }}
 */
export function loadAntigravityConfig() {
  const base = { agyPath: '', accessToken: '', geminiApiKey: '', enabled: true };
  const file = authFilePath();
  if (!existsSync(file)) return base;
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    if (!raw || typeof raw !== 'object') return base;
    return {
      agyPath: typeof raw.agyPath === 'string' ? raw.agyPath.trim() : '',
      accessToken: typeof raw.accessToken === 'string' ? raw.accessToken.trim() : '',
      geminiApiKey: typeof raw.geminiApiKey === 'string' ? raw.geminiApiKey.trim() : '',
      enabled: raw.enabled !== false,
    };
  } catch {
    return base;
  }
}

/**
 * Persist Antigravity sharing settings locally (`0600` permissions, atomic write).
 * @param {Record<string, unknown>} patch
 */
export function saveAntigravityConfig(patch = {}) {
  const cur = loadAntigravityConfig();
  const next = {
    agyPath: typeof patch.agyPath === 'string' ? patch.agyPath.trim() : cur.agyPath,
    accessToken:
      typeof patch.accessToken === 'string'
        ? patch.accessToken.trim()
        : (patch.clearToken ? '' : cur.accessToken),
    geminiApiKey:
      typeof patch.geminiApiKey === 'string'
        ? patch.geminiApiKey.trim()
        : (patch.clearGeminiKey ? '' : cur.geminiApiKey),
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : cur.enabled,
  };
  const dir = chappaDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = authFilePath();
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  try {
    chmodSync(tmp, 0o600);
  } catch {
    // Windows NTFS ignores POSIX chmod.
  }
  renameSync(tmp, file);
  return getAntigravityStatus();
}

function whichBinary(name) {
  const probe = process.platform === 'win32' ? 'where' : 'which';
  const res = spawnSync(probe, [name], { encoding: 'utf8', timeout: 2500, windowsHide: true });
  if (res.status === 0 && res.stdout) {
    const first = res.stdout.split(/\r?\n/).find((l) => l.trim());
    if (first && existsSync(first.trim())) return first.trim();
  }
  return '';
}

/**
 * Locate the local Antigravity CLI binary (`agy.exe` / `agy.cmd` / `agy`).
 * @param {string} [explicitPath]
 * @returns {string}
 */
export function findAntigravityBin(explicitPath = '') {
  if (explicitPath && existsSync(explicitPath)) return explicitPath;
  const envBin = (process.env.ANTIGRAVITY_BIN || '').trim();
  if (envBin && existsSync(envBin)) return envBin;

  const names = process.platform === 'win32' ? ['agy.exe', 'agy.cmd', 'agy.bat', 'agy'] : ['agy'];
  for (const n of names) {
    const found = whichBinary(n);
    if (found) return found;
  }

  const home = os.homedir();
  const candidates = [];
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const roamingAppData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
    candidates.push(
      path.join(localAppData, 'agy', 'bin', 'agy.exe'),
      path.join(localAppData, 'agy', 'bin', 'agy.cmd'),
      path.join(localAppData, 'Programs', 'agy', 'agy.exe'),
      path.join(localAppData, 'Programs', 'antigravity', 'bin', 'agy.exe'),
      path.join(roamingAppData, 'npm', 'agy.cmd'),
      path.join(roamingAppData, 'npm', 'agy.exe'),
      path.join(home, '.gemini', 'bin', 'agy.exe'),
      path.join(home, '.gemini', 'antigravity', 'bin', 'agy.exe'),
      path.join(home, '.gemini', 'antigravity-cli', 'bin', 'agy.exe'),
      path.join(home, '.local', 'bin', 'agy.exe'),
      path.join(programFiles, 'Antigravity', 'bin', 'agy.exe'),
    );
  } else {
    candidates.push(
      '/usr/local/bin/agy',
      '/opt/antigravity/bin/agy',
      path.join(home, '.local', 'bin', 'agy'),
      path.join(home, '.gemini', 'bin', 'agy'),
      path.join(home, '.gemini', 'antigravity', 'bin', 'agy'),
      path.join(home, '.hermes', 'tools', 'antigravity', 'agy'),
    );
  }

  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return '';
}

function readTokenFromDisk() {
  const home = os.homedir();
  const tokenFiles = [
    path.join(home, '.gemini', 'antigravity-cli', 'antigravity-oauth-token'),
    path.join(home, '.gemini', 'oauth_creds.json'),
  ];
  for (const f of tokenFiles) {
    if (!existsSync(f)) continue;
    try {
      const text = readFileSync(f, 'utf8').trim();
      if (!text) continue;
      if (text.startsWith('{')) {
        const parsed = JSON.parse(text);
        const tok = parsed.access_token || parsed.token || parsed.oauth_token || '';
        if (typeof tok === 'string' && tok.trim()) {
          return { token: tok.trim(), source: f };
        }
      } else {
        return { token: text, source: f };
      }
    } catch {
      // Unreadable or malformed local token file.
    }
  }
  return { token: '', source: '' };
}

/**
 * Resolve active Antigravity credentials & local binary status (never exposes raw secrets).
 */
export function getAntigravityStatus() {
  const cfg = loadAntigravityConfig();
  const agyBin = findAntigravityBin(cfg.agyPath);
  const diskTok = readTokenFromDisk();
  const envTok = (process.env.ANTIGRAVITY_ACCESS_TOKEN || '').trim();
  const envGem = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();

  const hasOauthToken = Boolean(cfg.accessToken || envTok || diskTok.token);
  const hasGeminiKey = Boolean(cfg.geminiApiKey || envGem);
  const ready = cfg.enabled && Boolean(agyBin || hasOauthToken || hasGeminiKey);

  let mode = 'unconfigured';
  if (agyBin) mode = 'antigravity-cli';
  else if (hasOauthToken) mode = 'antigravity-oauth';
  else if (hasGeminiKey) mode = 'gemini-api-key';

  return {
    ok: true,
    provider: ANTIGRAVITY_PROVIDER_ID,
    displayName: ANTIGRAVITY_PROVIDER_NAME,
    enabled: cfg.enabled,
    ready,
    mode,
    agyDetected: Boolean(agyBin),
    agyPath: agyBin || '',
    oauthTokenSet: hasOauthToken,
    oauthSource: cfg.accessToken ? 'saved' : (envTok ? 'env' : (diskTok.token ? diskTok.source : '')),
    geminiApiKeySet: hasGeminiKey,
    models: ANTIGRAVITY_MODELS.map((m) => ({
      id: m.id,
      name: m.name,
      description: m.description,
      contextWindow: m.contextWindow,
    })),
  };
}

function flattenContentBlocks(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (const b of content) {
    if (!b || typeof b !== 'object') continue;
    if (b.type === 'text' && typeof b.text === 'string') parts.push(b.text);
    else if (b.type === 'reasoning' && typeof b.text === 'string') parts.push(b.text);
    else if (b.type === 'tool-call') parts.push(`[Tool Call ${b.name}: ${b.arguments || '{}'}]`);
    else if (b.type === 'tool-result') parts.push(typeof b.content === 'string' ? b.content : JSON.stringify(b.content || ''));
  }
  return parts.join('\n').trim();
}

function buildCliPrompt(options) {
  const sections = [];
  if (options.system) sections.push(`System:\n${options.system}`);
  for (const msg of options.messages || []) {
    if (!msg) continue;
    const text = flattenContentBlocks(msg.content);
    if (!text) continue;
    if (msg.role === 'system' || msg.role === 'developer') {
      sections.push(`System:\n${text}`);
    } else if (msg.role === 'user') {
      sections.push(`User:\n${text}`);
    } else if (msg.role === 'assistant') {
      sections.push(`Assistant:\n${text}`);
    } else if (msg.role === 'tool' || msg.role === 'toolResult') {
      sections.push(`Tool Output (${msg.toolName || msg.name || 'tool'}):\n${text}`);
    }
  }
  return sections.join('\n\n');
}

function sanitizeGeminiSchema(schema) {
  if (!schema || typeof schema !== 'object') return { type: 'OBJECT', properties: {} };
  const out = {};
  const t = String(schema.type || 'object').toUpperCase();
  const validTypes = new Set(['STRING', 'NUMBER', 'INTEGER', 'BOOLEAN', 'ARRAY', 'OBJECT']);
  out.type = validTypes.has(t) ? t : 'STRING';
  if (typeof schema.description === 'string' && schema.description) {
    out.description = schema.description.slice(0, 512);
  }
  if (Array.isArray(schema.enum) && schema.enum.length) {
    out.enum = schema.enum.map((v) => String(v));
  }
  if (out.type === 'OBJECT' && schema.properties && typeof schema.properties === 'object') {
    out.properties = {};
    for (const [k, v] of Object.entries(schema.properties)) {
      out.properties[k] = sanitizeGeminiSchema(v);
    }
    if (Array.isArray(schema.required) && schema.required.length) {
      out.required = schema.required.filter((r) => typeof r === 'string' && Object.hasOwn(out.properties, r));
    }
  }
  if (out.type === 'ARRAY' && schema.items) {
    out.items = sanitizeGeminiSchema(schema.items);
  }
  return out;
}

function buildGeminiPayload(options) {
  const sysParts = [];
  if (options.system) sysParts.push(options.system);
  const contents = [];

  for (const msg of options.messages || []) {
    if (!msg) continue;
    if (msg.role === 'system' || msg.role === 'developer') {
      const txt = flattenContentBlocks(msg.content);
      if (txt) sysParts.push(txt);
      continue;
    }
    if (msg.role === 'assistant') {
      const parts = [];
      if (typeof msg.content === 'string' && msg.content) {
        parts.push({ text: msg.content });
      } else if (Array.isArray(msg.content)) {
        for (const b of msg.content) {
          if (b.type === 'text' && b.text) parts.push({ text: b.text });
          else if (b.type === 'tool-call' && b.name) {
            let parsedArgs = {};
            try {
              parsedArgs = JSON.parse(b.arguments || '{}');
            } catch {
              parsedArgs = {};
            }
            parts.push({ functionCall: { name: b.name, args: parsedArgs } });
          }
        }
      }
      if (parts.length) contents.push({ role: 'model', parts });
      continue;
    }
    if (msg.role === 'tool' || msg.role === 'toolResult') {
      const txt = flattenContentBlocks(msg.content);
      contents.push({
        role: 'user',
        parts: [
          {
            functionResponse: {
              name: msg.toolName || msg.name || 'tool',
              response: { result: txt || '(empty)' },
            },
          },
        ],
      });
      continue;
    }
    const txt = flattenContentBlocks(msg.content);
    if (txt) contents.push({ role: 'user', parts: [{ text: txt }] });
  }

  if (contents.length === 0) {
    contents.push({ role: 'user', parts: [{ text: 'Hello' }] });
  }

  const payload = { contents };
  if (sysParts.length) {
    payload.systemInstruction = { parts: [{ text: sysParts.join('\n\n') }] };
  }
  if (typeof options.temperature === 'number' || typeof options.maxTokens === 'number') {
    payload.generationConfig = {};
    if (typeof options.temperature === 'number') payload.generationConfig.temperature = options.temperature;
    if (typeof options.maxTokens === 'number') payload.generationConfig.maxOutputTokens = options.maxTokens;
  }
  if (Array.isArray(options.tools) && options.tools.length > 0) {
    payload.tools = [
      {
        functionDeclarations: options.tools.slice(0, 128).map((tool) => ({
          name: tool.name,
          description: (tool.description || tool.name).slice(0, 512),
          parameters: sanitizeGeminiSchema(tool.parameters),
        })),
      },
    ];
  }
  return payload;
}

async function* streamFromAgyCli(agyBin, modelId, options) {
  const prompt = buildCliPrompt(options);
  const args = [
    '-p',
    prompt,
    '--output-format',
    'text',
    '--disable-slash-commands',
    '--print-timeout',
    '120s',
    '--model',
    modelId,
  ];
  const child = spawn(agyBin, args, {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const onAbort = () => {
    try {
      child.kill('SIGTERM');
    } catch {
      // Ignore already-closed CLI child.
    }
  };
  if (options.signal) {
    if (options.signal.aborted) {
      onAbort();
      yield { type: 'finish', reason: { kind: 'aborted', failure: { message: 'Aborted by caller', code: 'ABORTED' } } };
      return;
    }
    options.signal.addEventListener('abort', onAbort, { once: true });
  }

  let stderr = '';
  if (child.stderr) {
    child.stderr.on('data', (buf) => {
      stderr += buf.toString('utf8').slice(0, 2000);
    });
  }

  let started = false;
  let fullText = '';

  try {
    for await (const chunk of child.stdout) {
      const text = chunk.toString('utf8');
      if (!text) continue;
      if (!started) {
        started = true;
        yield { type: 'block-start', index: 0, blockType: 'text' };
      }
      fullText += text;
      yield { type: 'text-delta', index: 0, text };
    }

    const exitCode = await new Promise((resolve) => {
      if (child.exitCode !== null) return resolve(child.exitCode);
      child.once('close', (code) => resolve(code ?? 1));
      child.once('error', () => resolve(1));
    });

    if (started) {
      yield { type: 'block-end', index: 0, block: { type: 'text', text: fullText } };
    }

    if (exitCode !== 0 && !fullText.trim()) {
      yield {
        type: 'finish',
        reason: {
          kind: 'error',
          failure: {
            message: `Antigravity CLI (${modelId}) exited with code ${exitCode}: ${stderr.trim() || 'check agy sign-in'}`,
            code: 'PROVIDER_ERROR',
          },
        },
      };
      return;
    }

    const estIn = Math.max(1, Math.ceil(prompt.length / 4));
    const estOut = Math.max(1, Math.ceil(fullText.length / 4));
    yield { type: 'usage', usage: { inputTokens: estIn, outputTokens: estOut, totalTokens: estIn + estOut } };
    yield { type: 'finish', reason: { kind: 'stop' } };
  } finally {
    if (options.signal) options.signal.removeEventListener('abort', onAbort);
  }
}

async function* streamFromGeminiEndpoint(modelId, auth, options, fetchImpl = fetch) {
  const modelMeta = ANTIGRAVITY_MODELS.find((m) => m.id === modelId);
  const wireModel = modelId.startsWith('gemini-2.') || modelId.startsWith('gemini-1.')
    ? modelId
    : (modelMeta?.geminiFallback || 'gemini-2.5-flash');

  const url = auth.apiKey
    ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(wireModel)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(auth.apiKey)}`
    : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(wireModel)}:streamGenerateContent?alt=sse`;

  const headers = { 'content-type': 'application/json', accept: 'text/event-stream' };
  if (!auth.apiKey && auth.bearerToken) {
    headers.authorization = `Bearer ${auth.bearerToken}`;
  }

  const res = await fetchImpl(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(buildGeminiPayload(options)),
    signal: options.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    yield {
      type: 'finish',
      reason: {
        kind: 'error',
        failure: {
          message: `Antigravity Google API HTTP ${res.status}: ${errText.slice(0, 300)}`,
          code: res.status === 401 || res.status === 403 ? 'AUTH' : (res.status === 429 ? 'RATE_LIMIT' : 'PROVIDER_ERROR'),
          status: res.status,
        },
      },
    };
    return;
  }

  let blockIndex = 0;
  let textOpen = false;
  let textIdx = -1;
  let fullText = '';
  let sawToolCall = false;
  let inputTokens = 0;
  let outputTokens = 0;

  const reader = res.body?.getReader?.();
  if (!reader) {
    yield { type: 'finish', reason: { kind: 'stop' } };
    return;
  }

  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl = buf.indexOf('\n');
    while (nl !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      nl = buf.indexOf('\n');
      if (!line.startsWith('data:')) continue;
      const raw = line.slice(5).trim();
      if (!raw || raw === '[DONE]') continue;
      let ev;
      try {
        ev = JSON.parse(raw);
      } catch {
        continue;
      }
      if (ev.usageMetadata) {
        inputTokens = Number(ev.usageMetadata.promptTokenCount || inputTokens);
        outputTokens = Number(ev.usageMetadata.candidatesTokenCount || outputTokens);
      }
      const parts = ev.candidates?.[0]?.content?.parts || [];
      for (const p of parts) {
        if (typeof p.text === 'string' && p.text) {
          if (!textOpen) {
            textOpen = true;
            textIdx = blockIndex++;
            yield { type: 'block-start', index: textIdx, blockType: 'text' };
          }
          fullText += p.text;
          yield { type: 'text-delta', index: textIdx, text: p.text };
        } else if (p.functionCall && p.functionCall.name) {
          if (textOpen) {
            yield { type: 'block-end', index: textIdx, block: { type: 'text', text: fullText } };
            textOpen = false;
            fullText = '';
          }
          sawToolCall = true;
          const tcIdx = blockIndex++;
          const tcId = `agy_tc_${randomUUID().slice(0, 12)}`;
          const argStr = JSON.stringify(p.functionCall.args || {});
          yield { type: 'block-start', index: tcIdx, blockType: 'tool-call' };
          yield { type: 'tool-call-delta', index: tcIdx, id: tcId, name: p.functionCall.name, argumentsDelta: argStr };
          yield {
            type: 'block-end',
            index: tcIdx,
            block: { type: 'tool-call', id: tcId, name: p.functionCall.name, arguments: argStr },
          };
        }
      }
    }
  }

  if (textOpen) {
    yield { type: 'block-end', index: textIdx, block: { type: 'text', text: fullText } };
  }
  yield {
    type: 'usage',
    usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens },
  };
  yield { type: 'finish', reason: { kind: sawToolCall ? 'tool-calls' : 'stop' } };
}

/**
 * Create a DeepSeek Harness `LlmAdapter`-compatible adapter sharing local Antigravity models.
 * @param {{ fetchImpl?: typeof fetch }} [opts]
 */
export function createAntigravityAdapter(opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;

  const adapter = {
    providerInfo(provider) {
      return { id: provider, name: ANTIGRAVITY_PROVIDER_NAME };
    },
    providerRetryPolicy() {
      return undefined;
    },
    imageRequestPricing() {
      return undefined;
    },
    imageRequestTarget(_provider, _model, image) {
      return {
        width: image.width,
        height: image.height,
        maxImageBytes: image.bytes,
        imageTargetBytes: image.bytes,
      };
    },
    listModels(provider) {
      return Promise.resolve(
        ANTIGRAVITY_MODELS.map((m) => ({
          provider,
          id: m.id,
          name: m.name,
          description: m.description,
          inputModalities: m.inputModalities,
          badge: { text: 'Antigravity', tone: 'info' },
        })),
      );
    },
    resolveModel(provider, model) {
      const hit = ANTIGRAVITY_MODELS.find((m) => m.id === model);
      return Promise.resolve({
        provider,
        id: model,
        name: hit ? hit.name : model,
        description: hit ? hit.description : 'Antigravity shared model',
        inputModalities: ['text'],
        context: { contextWindow: hit ? hit.contextWindow : 1_000_000 },
        defaultMaxTokens: hit ? hit.defaultMaxTokens : 32_768,
      });
    },
    async prepareCall(provider, model, signal) {
      return {
        model: await this.resolveModel(provider, model, signal),
        stream: (options) => this.stream(options),
      };
    },
    async *stream(options) {
      const cfg = loadAntigravityConfig();
      const agyBin = findAntigravityBin(cfg.agyPath);
      const diskTok = readTokenFromDisk();
      const bearerToken = cfg.accessToken || (process.env.ANTIGRAVITY_ACCESS_TOKEN || '').trim() || diskTok.token;
      const apiKey = cfg.geminiApiKey || (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
      const hasTools = Array.isArray(options.tools) && options.tools.length > 0;
      const preferDirectGemini = (options.model.startsWith('gemini-2.') || hasTools) && Boolean(apiKey || bearerToken);

      if (preferDirectGemini) {
        yield* streamFromGeminiEndpoint(options.model, { apiKey, bearerToken }, options, fetchImpl);
        return;
      }
      if (agyBin) {
        yield* streamFromAgyCli(agyBin, options.model, options);
        return;
      }
      if (apiKey || bearerToken) {
        yield* streamFromGeminiEndpoint(options.model, { apiKey, bearerToken }, options, fetchImpl);
        return;
      }

      const helpText =
        'Antigravity model sharing is installed, but no local Antigravity CLI (`agy`) or OAuth/Gemini token was found yet.\n\n' +
        'Click **Antigravity** in the top Chappa bar to auto-detect your signed-in Antigravity CLI, paste an Antigravity OAuth token, or add a Gemini API key — or switch back to **DeepSeek** in the model picker.';
      yield { type: 'block-start', index: 0, blockType: 'text' };
      yield { type: 'text-delta', index: 0, text: helpText };
      yield { type: 'block-end', index: 0, block: { type: 'text', text: helpText } };
      yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 40, totalTokens: 41 } };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };

  return adapter;
}
