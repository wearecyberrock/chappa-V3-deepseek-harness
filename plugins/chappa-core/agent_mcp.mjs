#!/usr/bin/env node
/**
 * Chappa as an agent other agents can drive (`chappa-agent` stdio MCP server).
 *
 * Claude Code, Codex, OpenCode, Hermes or Assimilis add this server once and can then hand Chappa a task:
 * `chappa_task` runs Chappa's full DeepSeek Harness (`dsh --profile headless`) with every Chappa plugin, the model
 * picked in Chappa and its permission presets, and returns Chappa's answer. A returned `session_id` continues the same
 * Chappa conversation. `chappa_status` reports whether Chappa is installed where this server looks.
 *
 * Where Chappa is: `~/.chappa/chappa-runtime.json`, written by the Chappa V3 desktop app on every start
 * (node, dsh CLI, overlay, plugin environment). `CHAPPA_DSH_BIN` / `CHAPPA_NODE_BIN` / `CHAPPA_OVERLAY` override it, and
 * a source checkout (`apps/cli/lib/bin.js`) is found relative to this file.
 *
 * Zero dependencies: newline-delimited JSON-RPC 2.0 over stdio (MCP 2025-06-18).
 *
 * @module @chappa/core/agent_mcp
 */

import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROTOCOL_VERSION = '2025-06-18';
const SERVER_INFO = { name: 'chappa-agent', version: '3.0.5' };
const DEFAULT_TIMEOUT_MS = 15 * 60_000;
const MAX_TASK_CHARS = 100_000;
const MAX_OUTPUT_CHARS = 200_000;
const SESSION_ID_RE = /^[A-Za-z0-9._:-]{1,200}$/u;
const PRESET_RE = /^[a-z][a-z0-9-]{0,40}$/u;
const PROVIDER_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/u;
const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,159}$/u;
/** The profile the Chappa V3 desktop app runs (its model picker writes the default model there). */
const DESKTOP_PROFILE = 'web';

/** @returns {string} Chappa's home folder (keys, settings, the runtime file). */
export function chappaHome() {
  return process.env.CHAPPA_HOME || path.join(os.homedir(), '.chappa');
}

/**
 * Find how to run Chappa's DeepSeek Harness: the desktop app's runtime file first, then overrides, then a checkout.
 * @param {NodeJS.ProcessEnv} [env] - Environment to read overrides from.
 * @returns {{ nodeBin: string, dshBin: string, cwd: string, overlay: string, env: Record<string, string>, source: string } | null}
 */
export function resolveRuntime(env = process.env) {
  let runtime = null;
  const file = path.join(env.CHAPPA_HOME || path.join(os.homedir(), '.chappa'), 'chappa-runtime.json');
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (data && typeof data.dshBin === 'string' && typeof data.nodeBin === 'string') {
      runtime = {
        nodeBin: data.nodeBin,
        dshBin: data.dshBin,
        cwd: typeof data.dshDir === 'string' ? data.dshDir : path.dirname(path.dirname(data.dshBin)),
        overlay: typeof data.overlay === 'string' ? data.overlay : '',
        env: data.env && typeof data.env === 'object' ? data.env : {},
        source: file,
      };
    }
  } catch {
    // No runtime file yet (Chappa desktop never started here): fall back to overrides and a checkout below.
  }
  const checkoutBin = path.resolve(HERE, '..', '..', 'apps', 'cli', 'lib', 'bin.js');
  const packagedBin = path.resolve(HERE, '..', '..', '..', 'lib', 'bin.js');
  const dshBin = env.CHAPPA_DSH_BIN || runtime?.dshBin
    || (existsSync(packagedBin) ? packagedBin : existsSync(checkoutBin) ? checkoutBin : '');
  if (!dshBin) return null;
  return {
    nodeBin: env.CHAPPA_NODE_BIN || runtime?.nodeBin || process.execPath,
    dshBin,
    cwd: runtime?.cwd || path.dirname(path.dirname(dshBin)),
    overlay: env.CHAPPA_OVERLAY ?? runtime?.overlay ?? '',
    env: runtime?.env || {},
    source: runtime?.source || (env.CHAPPA_DSH_BIN ? 'CHAPPA_DSH_BIN' : 'next to this server'),
  };
}

/**
 * The model picked in Chappa's model picker: the `agent-default-model` entry of the desktop profile's patch file.
 * @param {string} [dshHome] - DeepSeek Harness home folder.
 * @param {string} [profile] - Profile the picker wrote to.
 * @returns {{ provider: string, model: string } | null}
 */
export function pickedModel(dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), profile = DESKTOP_PROFILE) {
  let text;
  try {
    text = readFileSync(path.join(dshHome, 'profiles', profile, 'cordis.patch.yml'), 'utf8');
  } catch {
    // No profile written yet (Chappa never started): the headless profile's own default applies.
    return null;
  }
  const start = text.search(/^- id:\s*['"]?agent-default-model['"]?\s*$/mu);
  if (start < 0) return null;
  const block = text.slice(start).split(/\n(?=- )/u)[0];
  const field = (name) => {
    const m = new RegExp(`^\\s+${name}:\\s*['"]?([^'"\\n]+?)['"]?\\s*$`, 'mu').exec(block);
    return m ? m[1].trim() : '';
  };
  const provider = field('provider');
  const model = field('model');
  return PROVIDER_RE.test(provider) && MODEL_ID_RE.test(model) ? { provider, model } : null;
}

/**
 * Split a `provider/model` choice (the model id may itself contain slashes, e.g. `chappa-local/huihui_ai/qwen3:4b`).
 * @param {string} value - The caller's choice.
 * @returns {{ provider: string, model: string } | null}
 */
export function parseModelChoice(value) {
  const text = String(value || '').trim();
  const slash = text.indexOf('/');
  if (slash <= 0) return null;
  const provider = text.slice(0, slash);
  const model = text.slice(slash + 1);
  return PROVIDER_RE.test(provider) && MODEL_ID_RE.test(model) ? { provider, model } : null;
}

/**
 * The patch that makes one headless run use a model.
 * @param {{ provider: string, model: string }} choice - Validated provider and model.
 * @returns {string} cordis patch YAML.
 */
export function modelPatchYaml(choice) {
  return `- id: agent-default-model\n  name: "@deepseek-ai/dsh-agent-default-model"\n  config:\n`
    + `    provider: ${JSON.stringify(choice.provider)}\n    model: ${JSON.stringify(choice.model)}\n`;
}

/**
 * Build the argument list for one headless Chappa task (the task itself goes on stdin).
 * @param {{ dshBin: string, overlay?: string }} runtime - Resolved runtime.
 * @param {{ session_id?: string, permission_mode?: string, modelPatch?: string }} opts - Validated task options.
 * @returns {string[]} Arguments for the node binary.
 */
export function buildTaskArgs(runtime, opts = {}) {
  const args = [runtime.dshBin, 'headless'];
  if (runtime.overlay && existsSync(runtime.overlay)) args.push('--patch', runtime.overlay);
  if (opts.modelPatch) args.push('--patch', opts.modelPatch);
  if (opts.session_id) args.push('--session-id', opts.session_id);
  if (opts.permission_mode) args.push('--permission-mode', opts.permission_mode);
  args.push('--json', '-');
  return args;
}

/**
 * Read the final answer and session id out of `dsh headless --json` run events.
 * @param {string} stdout - Newline-delimited JSON events.
 * @returns {{ answer: string, sessionId: string, error: string }}
 */
export function parseRunEvents(stdout) {
  let answer = '';
  let sessionId = '';
  let error = '';
  for (const line of String(stdout || '').split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    let ev;
    try {
      ev = JSON.parse(trimmed);
    } catch {
      // A non-JSON line among the events (a stray log line): skip it.
      continue;
    }
    if (typeof ev.sessionId === 'string' && ev.sessionId) sessionId = ev.sessionId;
    if (ev.type === 'final') {
      if (typeof ev.text === 'string') answer = ev.text;
      if (ev.reason?.kind === 'error') error = String(ev.reason.error?.message || 'Chappa stopped with an error');
    }
  }
  return { answer, sessionId, error };
}

/**
 * Run one task through Chappa's headless DeepSeek Harness.
 * @param {{ task: string, model?: string, session_id?: string, permission_mode?: string, timeout_ms?: number }} input - Tool arguments.
 * @param {{ runtime?: ReturnType<typeof resolveRuntime>, spawnImpl?: typeof spawn, picked?: () => ({ provider: string, model: string } | null) }} [deps]
 * @returns {Promise<{ ok: boolean, answer?: string, session_id?: string, error?: string, stderr?: string }>}
 */
export function runChappaTask(input, deps = {}) {
  const task = String(input?.task || '').trim();
  if (!task) return Promise.resolve({ ok: false, error: 'task is required' });
  if (task.length > MAX_TASK_CHARS) return Promise.resolve({ ok: false, error: `task is longer than ${MAX_TASK_CHARS} characters` });
  const sessionId = input?.session_id ? String(input.session_id) : '';
  if (sessionId && !SESSION_ID_RE.test(sessionId)) return Promise.resolve({ ok: false, error: 'session_id has an invalid format' });
  const preset = input?.permission_mode ? String(input.permission_mode) : '';
  if (preset && !PRESET_RE.test(preset)) return Promise.resolve({ ok: false, error: 'permission_mode has an invalid format' });
  let choice = null;
  if (input?.model) {
    choice = parseModelChoice(input.model);
    if (!choice) return Promise.resolve({ ok: false, error: 'model must be provider/model, e.g. chappa-local/huihui_ai/qwen3-abliterated:8b' });
  } else {
    choice = (deps.picked || pickedModel)();
  }
  const runtime = deps.runtime === undefined ? resolveRuntime() : deps.runtime;
  if (!runtime) {
    return Promise.resolve({
      ok: false,
      error: 'Chappa is not installed where this server looks. Start the Chappa V3 desktop app once (it writes '
        + `${path.join(chappaHome(), 'chappa-runtime.json')}), or set CHAPPA_DSH_BIN to dsh's lib/bin.js.`,
    });
  }
  const timeoutMs = Math.max(10_000, Math.min(Number(input?.timeout_ms) || DEFAULT_TIMEOUT_MS, 60 * 60_000));
  const spawnImpl = deps.spawnImpl || spawn;
  let modelPatch = '';
  if (choice) {
    modelPatch = path.join(os.tmpdir(), `chappa-agent-model-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.yml`);
    writeFileSync(modelPatch, modelPatchYaml(choice), { mode: 0o600 });
  }
  const cleanup = () => { if (modelPatch) rmSync(modelPatch, { force: true }); };
  return new Promise((resolve) => {
    let child;
    try {
      child = spawnImpl(runtime.nodeBin, buildTaskArgs(runtime, { session_id: sessionId, permission_mode: preset, modelPatch }), {
        cwd: runtime.cwd,
        env: { ...process.env, ...runtime.env },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (err) {
      cleanup();
      resolve({ ok: false, error: `could not start Chappa: ${err.message || err}` });
      return;
    }
    let out = '';
    let errOut = '';
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve({ ...result, ...(choice ? { model: `${choice.provider}/${choice.model}` } : {}) });
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* the task already exited */ }
      finish({ ok: false, error: `Chappa did not finish within ${Math.round(timeoutMs / 1000)} s`, stderr: errOut.slice(-2000) });
    }, timeoutMs);
    child.stdout.on('data', (d) => { if (out.length < MAX_OUTPUT_CHARS * 4) out += d; });
    child.stderr.on('data', (d) => { errOut = (errOut + d).slice(-8000); });
    child.on('error', (err) => finish({ ok: false, error: `could not start Chappa: ${err.message || err}` }));
    child.on('close', (code) => {
      const { answer, sessionId: sid, error } = parseRunEvents(out);
      if (code === 0 && !error) {
        finish({ ok: true, answer: answer.slice(0, MAX_OUTPUT_CHARS), ...(sid ? { session_id: sid } : {}) });
      } else {
        finish({
          ok: false,
          error: error || `Chappa exited with code ${code}`,
          ...(answer ? { answer: answer.slice(0, MAX_OUTPUT_CHARS) } : {}),
          ...(sid ? { session_id: sid } : {}),
          stderr: errOut.slice(-2000),
        });
      }
    });
    child.stdin.end(task);
  });
}

export const TOOLS = Object.freeze([
  Object.freeze({
    name: 'chappa_task',
    description: 'Give Chappa (a security and engineering agent with OSINT, God\'s Eye View, Vigil SOC, a terminal and '
      + 'a 315-tool security catalog) one task and get its answer. Chappa uses the model picked in Chappa unless model is '
      + 'given. Pass the returned session_id to continue the same conversation.',
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'What Chappa should do, in plain words.' },
        model: {
          type: 'string',
          description: 'provider/model to use instead of the one picked in Chappa, e.g. deepseek-official/deepseek-chat, '
            + 'chappa-local/huihui_ai/qwen3-abliterated:8b or antigravity/gemini-2.5-pro.',
        },
        session_id: { type: 'string', description: 'Continue this earlier Chappa session.' },
        permission_mode: { type: 'string', description: 'Chappa permission preset, e.g. read-only, workspace-write.' },
        timeout_ms: { type: 'number', description: 'Give up after this many milliseconds (default 15 minutes).' },
      },
      required: ['task'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'chappa_status',
    description: 'Whether Chappa is installed and runnable from here, and where.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  }),
]);

/**
 * Answer one MCP JSON-RPC request.
 * @param {{ id?: unknown, method: string, params?: any }} msg - Request.
 * @param {{ run?: typeof runChappaTask, resolve?: typeof resolveRuntime }} [deps]
 * @returns {Promise<object | null>} Response, or null for a notification.
 */
export async function handleRequest(msg, deps = {}) {
  const run = deps.run || runChappaTask;
  const resolveRt = deps.resolve || resolveRuntime;
  const reply = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
  if (msg.id === undefined || msg.id === null) return null;
  switch (msg.method) {
    case 'initialize':
      return reply({ protocolVersion: PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: SERVER_INFO });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS });
    case 'tools/call': {
      const name = msg.params?.name;
      const args = msg.params?.arguments || {};
      let payload;
      if (name === 'chappa_task') payload = await run(args);
      else if (name === 'chappa_status') {
        const rt = resolveRt();
        const picked = pickedModel();
        payload = rt
          ? { ok: true, installed: true, dsh: rt.dshBin, node: rt.nodeBin, from: rt.source, ...(picked ? { model: `${picked.provider}/${picked.model}` } : {}) }
          : { ok: true, installed: false };
      } else {
        return { jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: `Unknown tool: ${name}` } };
      }
      const text = name === 'chappa_task' && payload.ok && payload.answer
        ? `${payload.answer}${payload.session_id ? `\n\n[chappa session_id: ${payload.session_id}]` : ''}`
        : JSON.stringify(payload, null, 2);
      return reply({ content: [{ type: 'text', text }], isError: payload.ok === false, structuredContent: payload });
    }
    default:
      return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Method not found: ${msg.method}` } };
  }
}

function serve() {
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
        continue;
      }
      handleRequest(msg).then((res) => {
        if (res) process.stdout.write(`${JSON.stringify(res)}\n`);
      }, (err) => {
        process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id ?? null, error: { code: -32603, message: String(err?.message || err) } })}\n`);
      });
    }
  });
  process.stderr.write('[chappa-agent-mcp] ready (chappa_task, chappa_status)\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) serve();
