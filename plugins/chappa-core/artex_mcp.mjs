#!/usr/bin/env node
/**
 * ARTEX as a connected pentest engine (`artex` stdio MCP server).
 *
 * ARTEX (https://github.com/wearecyberrock/ARTEX, AGPL-3.0) is a separate self-hosted autonomous pentesting platform.
 * This is a small network client to it: Chappa's DeepSeek agent (and any other MCP client, e.g. Assimilis) can start a
 * pentest, watch it, and read its findings over ARTEX's own HTTP API. No ARTEX code is imported, so ARTEX keeps its own
 * licence; this bridge only calls the user's own ARTEX deployment, which enforces its own scope rules, approval gates
 * and budgets server-side.
 *
 * Config, in order: environment, then `~/.chappa/artex.json` (0600): { "url": "http://127.0.0.1:8899", "password": "…",
 * or "token": "<jwt>" }. Env: ARTEX_URL, ARTEX_PASSWORD, ARTEX_TOKEN, ARTEX_USERNAME (default "ARTEX").
 *
 * Zero dependencies: newline-delimited JSON-RPC 2.0 over stdio (MCP 2025-06-18).
 *
 * @module @chappa/core/artex_mcp
 */

import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROTOCOL_VERSION = '2025-06-18';
const SERVER_INFO = { name: 'artex', version: '3.0.7' };
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_GOAL_CHARS = 20_000;

/** @returns {string} Chappa's home folder (keys and config live here). */
export function chappaHome() {
  return process.env.CHAPPA_HOME || path.join(os.homedir(), '.chappa');
}

/**
 * Read ARTEX connection config from the environment, then ~/.chappa/artex.json.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ url: string, username: string, password: string, token: string } | null} null when no URL is configured.
 */
export function readConfig(env = process.env) {
  let file = {};
  try {
    const p = path.join(env.CHAPPA_HOME || path.join(os.homedir(), '.chappa'), 'artex.json');
    if (existsSync(p)) file = JSON.parse(readFileSync(p, 'utf8')) || {};
  } catch {
    // No config file or it does not parse: fall back to the environment below.
    file = {};
  }
  const url = String(env.ARTEX_URL || file.url || '').trim().replace(/\/+$/u, '');
  if (!url || !/^https?:\/\//iu.test(url)) return null;
  return {
    url,
    username: String(env.ARTEX_USERNAME || file.username || 'ARTEX'),
    password: String(env.ARTEX_PASSWORD || file.password || ''),
    token: String(env.ARTEX_TOKEN || file.token || ''),
  };
}

/** One live connection to an ARTEX server: logs in on demand and sends authorized JSON requests. */
export class ArtexClient {
  /**
   * @param {{ url: string, username: string, password: string, token: string }} cfg
   * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number }} [opts]
   */
  constructor(cfg, opts = {}) {
    this.cfg = cfg;
    this.fetchImpl = opts.fetchImpl || fetch;
    this.timeoutMs = opts.timeoutMs || DEFAULT_TIMEOUT_MS;
    this.token = cfg.token || '';
  }

  /** Get a JWT (cached), logging in with the password when needed. Throws when neither a token nor a password works. */
  async ensureToken() {
    if (this.token) return this.token;
    if (!this.cfg.password) throw new Error('ARTEX needs a token or a password (set ARTEX_PASSWORD or ~/.chappa/artex.json).');
    const r = await this._raw('POST', '/api/auth/login', { username: this.cfg.username, password: this.cfg.password }, false);
    if (!r.ok || !r.body || !r.body.token) {
      throw new Error(`ARTEX login failed (HTTP ${r.status})${r.body && r.body.error ? `: ${r.body.error}` : ''}`);
    }
    this.token = String(r.body.token);
    return this.token;
  }

  async _raw(method, pathName, body, auth) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers = { accept: 'application/json' };
      if (body !== undefined) headers['content-type'] = 'application/json';
      if (auth && this.token) headers.authorization = `Bearer ${this.token}`;
      const res = await this.fetchImpl(this.cfg.url + pathName, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await res.text().catch(() => '');
      let parsed = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        // A non-JSON response (an HTML error page or empty body): keep the raw text for the caller.
        parsed = text ? { raw: text.slice(0, 500) } : null;
      }
      return { ok: res.ok, status: res.status, body: parsed };
    } finally {
      clearTimeout(timer);
    }
  }

  /** An authorized request; one re-login and retry on 401. */
  async call(method, pathName, body) {
    await this.ensureToken();
    let r = await this._raw(method, pathName, body, true);
    if (r.status === 401 && this.cfg.password) {
      this.token = '';
      await this.ensureToken();
      r = await this._raw(method, pathName, body, true);
    }
    if (!r.ok) {
      const msg = (r.body && (r.body.error || r.body.raw)) || `HTTP ${r.status}`;
      throw new Error(`ARTEX ${method} ${pathName}: ${msg}`);
    }
    return r.body;
  }
}

/**
 * Resolve the client for a tool call. Returned object is `{ ok: false, error }` when ARTEX is not configured.
 * @param {{ client?: ArtexClient, cfg?: ReturnType<typeof readConfig> }} [deps]
 */
function resolveClient(deps = {}) {
  if (deps.client) return deps.client;
  const cfg = deps.cfg === undefined ? readConfig() : deps.cfg;
  if (!cfg) return null;
  return new ArtexClient(cfg);
}

async function statusTool(deps) {
  const cfg = deps.cfg === undefined ? readConfig() : deps.cfg;
  if (!cfg) {
    return { ok: true, configured: false, hint: `Set ARTEX_URL and a password/token, or write ${path.join(chappaHome(), 'artex.json')}.` };
  }
  const client = resolveClient(deps);
  try {
    const auth = await client.call('GET', '/api/auth/status');
    return { ok: true, configured: true, url: cfg.url, reachable: true, password_initialized: !!(auth && (auth.initialized ?? auth.ok)) };
  } catch (err) {
    return { ok: true, configured: true, url: cfg.url, reachable: false, why: String(err.message || err) };
  }
}

async function startTool(args, deps) {
  const goal = String(args?.goal || '').trim();
  if (!goal) return { ok: false, error: 'goal is required (what to test, and the authorized scope)' };
  if (goal.length > MAX_GOAL_CHARS) return { ok: false, error: `goal is longer than ${MAX_GOAL_CHARS} characters` };
  const client = resolveClient(deps);
  if (!client) return { ok: false, error: 'ARTEX is not configured (ARTEX_URL / ~/.chappa/artex.json).' };
  const req = {
    description: String(args?.name || '').trim() || goal.slice(0, 80),
    goal,
    ...(args?.timeout_seconds ? { timeout_seconds: Math.max(0, Math.floor(Number(args.timeout_seconds) || 0)) } : {}),
    ...(args?.seed_first_intent ? { seed_first_intent: true } : {}),
  };
  const task = await client.call('POST', '/api/tasks', req);
  const id = task && (task.id || task.ID || task.task_id);
  if (!id) return { ok: false, error: 'ARTEX did not return a task id', raw: task };
  return { ok: true, task_id: String(id), goal, note: 'ARTEX plans and runs this within its own scope rules and approval gates; poll artex_task for progress.' };
}

async function taskTool(args, deps) {
  const id = String(args?.task_id || '').trim();
  if (!/^[0-9]{1,20}$/u.test(id)) return { ok: false, error: 'task_id must be the numeric id returned by artex_start_pentest' };
  const client = resolveClient(deps);
  if (!client) return { ok: false, error: 'ARTEX is not configured.' };
  const [task, outcome] = await Promise.all([
    client.call('GET', `/api/tasks/${id}`).catch(() => null),
    client.call('GET', `/api/tasks/${id}/outcome`).catch(() => null),
  ]);
  if (!task) return { ok: false, error: `ARTEX task #${id} not found` };
  return {
    ok: true,
    task_id: id,
    status: task.status || task.state || 'unknown',
    name: task.name || task.description || '',
    goal: task.goal || '',
    ...(outcome ? { outcome } : {}),
  };
}

async function findingsTool(args, deps) {
  const id = String(args?.task_id || '').trim();
  if (!/^[0-9]{1,20}$/u.test(id)) return { ok: false, error: 'task_id must be the numeric id returned by artex_start_pentest' };
  const client = resolveClient(deps);
  if (!client) return { ok: false, error: 'ARTEX is not configured.' };
  const data = await client.call('GET', `/api/exploration/findings?task=${encodeURIComponent(id)}`);
  const list = Array.isArray(data) ? data : (data && Array.isArray(data.findings) ? data.findings : []);
  const findings = list.slice(0, 100).map((f) => ({
    id: f.id ?? f.node_id,
    title: f.title || f.name || '',
    severity: f.severity || f.sev || '',
    asset: f.asset || f.target || f.endpoint || '',
    summary: typeof f.summary === 'string' ? f.summary.slice(0, 600) : (typeof f.description === 'string' ? f.description.slice(0, 600) : ''),
  }));
  return { ok: true, task_id: id, count: findings.length, findings };
}

async function controlTool(args, deps) {
  const id = String(args?.task_id || '').trim();
  const action = String(args?.action || '').trim().toLowerCase();
  if (!/^[0-9]{1,20}$/u.test(id)) return { ok: false, error: 'task_id must be the numeric id' };
  if (!['pause', 'resume', 'stop', 'cancel'].includes(action)) return { ok: false, error: 'action must be pause, resume or stop' };
  const client = resolveClient(deps);
  if (!client) return { ok: false, error: 'ARTEX is not configured.' };
  const body = await client.call('POST', `/api/tasks/${id}/control`, { action: action === 'cancel' ? 'stop' : action });
  return { ok: true, task_id: id, action, result: body ?? null };
}

export const TOOLS = Object.freeze([
  Object.freeze({
    name: 'artex_status',
    description: 'Whether ARTEX (the connected autonomous pentest engine) is configured and reachable.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  }),
  Object.freeze({
    name: 'artex_start_pentest',
    description: 'Start an ARTEX autonomous pentest. ARTEX plans the goal, runs real tools and records evidence, within '
      + 'its own scope rules, approval gates and budgets. Only use targets the user is authorized to test; state the '
      + 'authorized scope in the goal. Returns a task_id; poll artex_task and read artex_findings.',
    inputSchema: {
      type: 'object',
      properties: {
        goal: { type: 'string', description: 'What to test and the authorized scope, e.g. "Test the web app at https://staging.example.com (scope: *.staging.example.com) for the OWASP top 10."' },
        name: { type: 'string', description: 'A short name for the task.' },
        timeout_seconds: { type: 'number', description: 'Stop the task after this long (0 = ARTEX default).' },
        seed_first_intent: { type: 'boolean', description: 'Start one worker immediately instead of planning first (good for a single, well-scoped job).' },
      },
      required: ['goal'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'artex_task',
    description: 'An ARTEX task\'s status and outcome.',
    inputSchema: { type: 'object', properties: { task_id: { type: 'string' } }, required: ['task_id'], additionalProperties: false },
  }),
  Object.freeze({
    name: 'artex_findings',
    description: 'The findings (vulnerabilities, with severity and the asset) an ARTEX task has produced.',
    inputSchema: { type: 'object', properties: { task_id: { type: 'string' } }, required: ['task_id'], additionalProperties: false },
  }),
  Object.freeze({
    name: 'artex_control',
    description: 'Pause, resume or stop an ARTEX task.',
    inputSchema: {
      type: 'object',
      properties: { task_id: { type: 'string' }, action: { type: 'string', enum: ['pause', 'resume', 'stop'] } },
      required: ['task_id', 'action'],
      additionalProperties: false,
    },
  }),
]);

/**
 * Answer one MCP JSON-RPC request.
 * @param {{ id?: unknown, method: string, params?: any }} msg
 * @param {object} [deps] - Test seams: { client, cfg }.
 * @returns {Promise<object | null>} The response, or null for a notification.
 */
export async function handleRequest(msg, deps = {}) {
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
      const handlers = {
        artex_status: () => statusTool(deps),
        artex_start_pentest: () => startTool(args, deps),
        artex_task: () => taskTool(args, deps),
        artex_findings: () => findingsTool(args, deps),
        artex_control: () => controlTool(args, deps),
      };
      if (!handlers[name]) return { jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: `Unknown tool: ${name}` } };
      let payload;
      try {
        payload = await handlers[name]();
      } catch (err) {
        payload = { ok: false, error: String(err?.message || err) };
      }
      return reply({ content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }], isError: payload.ok === false, structuredContent: payload });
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
  process.stderr.write('[artex-mcp] ready (artex_status, artex_start_pentest, artex_task, artex_findings, artex_control)\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) serve();
