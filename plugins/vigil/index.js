/**
 * Vigil AI SOC plugin for DeepSeek Harness (`@chappa/vigil`).
 *
 * Registers:
 *   1. The full upstream Vigil AI SOC MCP server (all 35 real SOC tools for
 *      findings, cases, kill chains, IOCs, evidence, ATT&CK rollups, hunt replay,
 *      and human-in-the-loop containment approvals) on `ctx.mcpManager`.
 *      Supports both local self-bootstrapping stdio mode (default) and remote
 *      Vigil Streamable HTTP `/mcp` mode when `mcpUrl` is configured.
 *   2. The packaged `vigil` skill (`skills/vigil/SKILL.md`) on `ctx.skills` so
 *      DeepSeek Harness advertises and loads it in every workspace.
 *   3. Concise defensive SOC model guidance on `ctx.systemPrompt`.
 *
 * Paths resolve relative to this module so the bundle works across Windows,
 * macOS, Linux, and WSL without rewriting placeholders.
 *
 * @module @chappa/vigil
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const name = 'vigil';

const SERVER_NAME = 'vigil';
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 6987;
const DEFAULT_STARTUP_TIMEOUT_MS = 90_000;
const BUNDLED_SKILL_RANK = 600;
const SKILL_ENTRY = fileURLToPath(new URL('./skills/vigil/SKILL.md', import.meta.url));
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u;

const GUIDANCE = [
  'Tools named `mcp__vigil__*` come from the Vigil AI SOC plugin (35 defensive Security Operations Center tools for alert findings, incident cases, kill chains, IOCs, chain-of-custody evidence, MITRE ATT&CK rollups, threat-hunt replay, and human-in-the-loop containment approvals).',
  'Load the `vigil` skill for the complete tool routing guide and SOC investigation playbook.',
  'Always propose containment actions (`isolate_host`, `block_ip`, `block_domain`, `quarantine_file`, `disable_user`, `custom`) through `mcp__vigil__create_approval_action` so they wait in the human approval queue; never call `mcp__vigil__approve_action` or `mcp__vigil__reject_action` unless the user explicitly instructs you to approve or reject that exact action ID.',
  'In user-facing replies, refer to it as the Vigil AI SOC plugin, not raw MCP plumbing.',
].join(' ');

/**
 * Parse simple single-line YAML frontmatter scalars from a SKILL.md file without external dependencies.
 * @param {string} raw - Complete SKILL.md file content.
 * @returns {{ meta: Record<string, string | boolean>, body: string }} Parsed frontmatter and markdown body.
 */
export function parseSkillDocument(raw) {
  const match = FRONTMATTER_RE.exec(raw);
  if (!match) {
    throw new Error('vigil: SKILL.md is missing YAML frontmatter');
  }
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const colon = trimmed.indexOf(':');
    if (colon <= 0) continue;
    const key = trimmed.slice(0, colon).trim();
    let val = trimmed.slice(colon + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1).replace(/\\"/g, '"');
    } else if (val === 'true') {
      meta[key] = true;
      continue;
    } else if (val === 'false') {
      meta[key] = false;
      continue;
    }
    meta[key] = val;
  }
  const body = raw.slice(match[0].length).trim();
  if (typeof meta.name !== 'string' || !meta.name || typeof meta.description !== 'string' || !meta.description) {
    throw new Error('vigil: SKILL.md frontmatter requires non-empty name and description');
  }
  return { meta, body };
}

/**
 * Create a DeepSeek Harness `SkillProvider` backed by the packaged `SKILL.md`.
 * @param {string} [entryPath] - Absolute path to the SKILL.md file.
 * @returns {{
 *   readonly name: string,
 *   list: () => Promise<readonly Record<string, unknown>[]>,
 *   get: () => Promise<Record<string, unknown>>,
 * }} Skill provider compatible with `ctx.skills.registerProvider()`.
 */
export function createSkillProvider(entryPath = SKILL_ENTRY) {
  const raw = readFileSync(entryPath, 'utf8');
  const { meta, body } = parseSkillDocument(raw);
  const candidate = {
    path: entryPath,
    name: String(meta.name),
    description: String(meta.description),
    ...(typeof meta.whenToUse === 'string' && meta.whenToUse ? { whenToUse: meta.whenToUse } : {}),
    invocation: {
      modelInvocable: meta['disable-model-invocation'] !== true,
      userInvocable: meta['user-invocable'] !== false,
    },
    provider: SERVER_NAME,
    source: 'bundled',
    rank: BUNDLED_SKILL_RANK,
    locator: entryPath,
    resourceBase: { kind: 'directory', path: path.dirname(entryPath) },
  };

  return {
    name: SERVER_NAME,
    list() {
      return Promise.resolve([candidate]);
    },
    get() {
      const { rank: _rank, locator: _locator, ...summary } = candidate;
      return Promise.resolve({ ...summary, content: body });
    },
  };
}

/**
 * Resolve raw Cordis plugin config into concrete runtime values.
 * @param {Record<string, unknown>} [raw] - User or patch config object.
 * @returns {{
 *   toolLoading: 'eager' | 'on-demand',
 *   autoStart: boolean,
 *   autoStartWeb: boolean,
 *   host: string,
 *   port: number,
 *   apiBase: string,
 *   mcpUrl: string,
 *   mcpToken: string,
 *   appDir: string,
 *   pythonBin: string,
 *   pgHost: string,
 *   pgPort: number,
 *   pgDb: string,
 *   pgUser: string,
 *   pgPassword: string,
 *   redisUrl: string,
 *   devMode: boolean,
 *   startupTimeoutMs: number,
 * }} Normalized configuration.
 */
export function resolvePluginConfig(raw = {}) {
  const cfg = raw && typeof raw === 'object' ? raw : {};
  const toolLoading = cfg.toolLoading === 'eager' ? 'eager' : 'on-demand';
  const autoStart = cfg.autoStart !== false;
  const autoStartWeb = cfg.autoStartWeb !== false;
  const host = typeof cfg.host === 'string' && cfg.host.trim() ? cfg.host.trim() : DEFAULT_HOST;
  const parsedPort = Number(cfg.port);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535
    ? parsedPort
    : DEFAULT_PORT;
  const apiBase = typeof cfg.apiBase === 'string' ? cfg.apiBase.trim() : '';
  const mcpUrl = typeof cfg.mcpUrl === 'string' ? cfg.mcpUrl.trim() : '';
  const mcpToken = typeof cfg.mcpToken === 'string' ? cfg.mcpToken.trim() : '';
  const appDir = typeof cfg.appDir === 'string' ? cfg.appDir.trim() : '';
  const pythonBin = typeof cfg.pythonBin === 'string' ? cfg.pythonBin.trim() : '';
  const pgHost = typeof cfg.pgHost === 'string' ? cfg.pgHost.trim() : '';
  const parsedPgPort = Number(cfg.pgPort);
  const pgPort = Number.isInteger(parsedPgPort) && parsedPgPort > 0 && parsedPgPort <= 65535
    ? parsedPgPort
    : 0;
  const pgDb = typeof cfg.pgDb === 'string' ? cfg.pgDb.trim() : '';
  const pgUser = typeof cfg.pgUser === 'string' ? cfg.pgUser.trim() : '';
  const pgPassword = typeof cfg.pgPassword === 'string' ? cfg.pgPassword.trim() : '';
  const redisUrl = typeof cfg.redisUrl === 'string' ? cfg.redisUrl.trim() : '';
  const devMode = cfg.devMode !== false;
  const parsedTimeout = Number(cfg.startupTimeoutMs);
  const startupTimeoutMs = Number.isFinite(parsedTimeout) && parsedTimeout >= 1000
    ? Math.floor(parsedTimeout)
    : DEFAULT_STARTUP_TIMEOUT_MS;

  return {
    toolLoading,
    autoStart,
    autoStartWeb,
    host,
    port,
    apiBase,
    mcpUrl,
    mcpToken,
    appDir,
    pythonBin,
    pgHost,
    pgPort,
    pgDb,
    pgUser,
    pgPassword,
    redisUrl,
    devMode,
    startupTimeoutMs,
  };
}

/**
 * Build the `ctx.mcpManager.register()` entry for Vigil (stdio locally, or Streamable HTTP when `mcpUrl` is set).
 * @param {ReturnType<typeof resolvePluginConfig>} config - Resolved plugin config.
 * @returns {Record<string, unknown>} Managed MCP server entry.
 */
export function buildServerEntry(config) {
  if (config.mcpUrl) {
    const token = config.mcpToken || (process.env.VIGIL_MCP_TOKEN || '').trim();
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    return {
      transport: 'streamable-http',
      url: config.mcpUrl,
      headers,
      startupTimeoutMs: config.startupTimeoutMs,
      toolLoading: config.toolLoading,
    };
  }

  const launcherPath = fileURLToPath(new URL('./vigil_mcp.mjs', import.meta.url));
  const env = {
    VIGIL_HOST: config.host,
    VIGIL_PORT: String(config.port),
    VIGIL_AUTO_START: config.autoStart ? '1' : '0',
    VIGIL_AUTO_START_WEB: config.autoStartWeb ? '1' : '0',
    DEV_MODE: config.devMode ? 'true' : 'false',
  };
  if (config.apiBase) env.VIGIL_API_BASE = config.apiBase;
  if (config.appDir) env.VIGIL_APP_DIR = config.appDir;
  if (config.pythonBin) env.VIGIL_PYTHON = config.pythonBin;
  if (config.pgHost) env.POSTGRES_HOST = config.pgHost;
  if (config.pgPort > 0) env.POSTGRES_PORT = String(config.pgPort);
  if (config.pgDb) env.POSTGRES_DB = config.pgDb;
  if (config.pgUser) env.POSTGRES_USER = config.pgUser;
  if (config.pgPassword) env.POSTGRES_PASSWORD = config.pgPassword;
  if (config.redisUrl) env.REDIS_URL = config.redisUrl;

  return {
    transport: 'stdio',
    command: process.execPath,
    args: [launcherPath],
    env,
    startupTimeoutMs: config.startupTimeoutMs,
    toolLoading: config.toolLoading,
  };
}

/**
 * Mount the Vigil AI SOC MCP server, bundled skill provider, and defensive model guidance on a Cordis context.
 * @param {any} ctx - Cordis plugin context.
 * @param {Record<string, unknown>} [rawConfig] - Plugin configuration from cordis.patch.yml.
 */
export function apply(ctx, rawConfig = {}) {
  const config = resolvePluginConfig(rawConfig);
  const entry = buildServerEntry(config);

  const registerWithManager = (scope) => {
    const dispose = scope.mcpManager.register(SERVER_NAME, entry);
    if (typeof dispose === 'function' && typeof scope.effect === 'function') {
      scope.effect(() => dispose, 'vigil: MCP server registration');
    }
  };

  const registerSkill = (scope) => {
    const dispose = scope.skills.registerProvider(() => createSkillProvider(SKILL_ENTRY));
    if (typeof dispose === 'function' && typeof scope.effect === 'function') {
      scope.effect(() => dispose, 'vigil: bundled skill provider');
    }
  };

  if (typeof ctx.inject === 'function') {
    ctx.inject(['mcpManager'], registerWithManager);
    ctx.inject(['skills'], registerSkill);
    ctx.inject(['systemPrompt'], (scope) => {
      const order = typeof scope.systemPrompt.getSectionOrder === 'function'
        ? scope.systemPrompt.getSectionOrder('MCP_SERVERS')
        : 0;
      const dispose = scope.systemPrompt.section({
        name: SERVER_NAME,
        order,
        text: GUIDANCE,
      });
      if (typeof dispose === 'function' && typeof scope.effect === 'function') {
        scope.effect(() => dispose, 'vigil: system prompt guidance');
      }
    });
  } else {
    if (ctx.mcpManager) registerWithManager(ctx);
    if (ctx.skills) registerSkill(ctx);
  }
}

export default { name, apply, resolvePluginConfig, buildServerEntry, createSkillProvider, parseSkillDocument };
