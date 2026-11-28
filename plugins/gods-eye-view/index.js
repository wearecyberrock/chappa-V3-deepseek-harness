/**
 * God's Eye View plugin for DeepSeek Harness (`@chappa/gods-eye-view`).
 *
 * Registers:
 *   1. The full upstream God's Eye View MCP server (30 live geospatial intelligence
 *      tools + `ui://gods-eye-view/globe` MCP App panel) on `ctx.mcpManager`.
 *   2. The packaged `gods-eye-view` skill (`skills/gods-eye-view/SKILL.md`) on
 *      `ctx.skills` so DeepSeek Harness advertises and loads it in every workspace.
 *   3. Concise model guidance on `ctx.systemPrompt`.
 *
 * Paths resolve relative to this module so the bundle works across Windows,
 * macOS, Linux, and WSL without rewriting placeholders.
 *
 * @module @chappa/gods-eye-view
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const name = 'gods-eye-view';

const SERVER_NAME = 'gods-eye-view';
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 4173;
const DEFAULT_STARTUP_TIMEOUT_MS = 60_000;
const BUNDLED_SKILL_RANK = 600;
const SKILL_ENTRY = fileURLToPath(new URL('./skills/gods-eye-view/SKILL.md', import.meta.url));
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u;

const GUIDANCE = [
  "Tools named `mcp__gods-eye-view__*` come from the God's Eye View plugin (30 live geospatial intelligence tools backed by the full 3D Cesium globe).",
  "Load the `gods-eye-view` skill for the full tool routing guide and workflow across flights, ships, satellites, earthquakes, fires, cyclones, radar, launches, submarine cables, datacenters, CCTV, military awareness, and 3D globe links.",
  "When an answer includes a view or the user asks to inspect an area, call `mcp__gods-eye-view__show_in_gods_eye_view` so the user receives a direct interactive 3D globe link (and embedded MCP App panel where supported).",
  "In user-facing replies, refer to it as the God's Eye View plugin, not raw MCP plumbing.",
].join(' ');

/**
 * Parse simple single-line YAML frontmatter scalars from a SKILL.md file without external dependencies.
 * @param {string} raw - Complete SKILL.md file content.
 * @returns {{ meta: Record<string, string | boolean>, body: string }} Parsed frontmatter and markdown body.
 */
export function parseSkillDocument(raw) {
  const match = FRONTMATTER_RE.exec(raw);
  if (!match) {
    throw new Error('gods-eye-view: SKILL.md is missing YAML frontmatter');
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
    throw new Error('gods-eye-view: SKILL.md frontmatter requires non-empty name and description');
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
 *   host: string,
 *   port: number,
 *   apiBase: string,
 *   appDir: string,
 *   startupTimeoutMs: number,
 * }} Normalized configuration.
 */
export function resolvePluginConfig(raw = {}) {
  const cfg = raw && typeof raw === 'object' ? raw : {};
  const toolLoading = cfg.toolLoading === 'eager' ? 'eager' : 'on-demand';
  const autoStart = cfg.autoStart !== false;
  const host = typeof cfg.host === 'string' && cfg.host.trim() ? cfg.host.trim() : DEFAULT_HOST;
  const parsedPort = Number(cfg.port);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535
    ? parsedPort
    : DEFAULT_PORT;
  const apiBase = typeof cfg.apiBase === 'string' ? cfg.apiBase.trim() : '';
  const appDir = typeof cfg.appDir === 'string' ? cfg.appDir.trim() : '';
  const parsedTimeout = Number(cfg.startupTimeoutMs);
  const startupTimeoutMs = Number.isFinite(parsedTimeout) && parsedTimeout >= 1000
    ? Math.floor(parsedTimeout)
    : DEFAULT_STARTUP_TIMEOUT_MS;

  return {
    toolLoading,
    autoStart,
    host,
    port,
    apiBase,
    appDir,
    startupTimeoutMs,
  };
}

/**
 * Build the `ctx.mcpManager.register()` entry for the self-bootstrapping stdio launcher.
 * @param {ReturnType<typeof resolvePluginConfig>} config - Resolved plugin config.
 * @returns {Record<string, unknown>} Managed stdio MCP server entry.
 */
export function buildServerEntry(config) {
  const launcherPath = fileURLToPath(new URL('./gods_eye_mcp.mjs', import.meta.url));
  const env = {
    GODSEYE_HOST: config.host,
    GODSEYE_PORT: String(config.port),
    GODSEYE_AUTO_START: config.autoStart ? '1' : '0',
  };
  if (config.apiBase) env.GODSEYE_API_BASE = config.apiBase;
  if (config.appDir) env.GODSEYE_DIR = config.appDir;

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
 * Mount the God's Eye View MCP server, bundled skill provider, and model guidance on a Cordis context.
 * @param {any} ctx - Cordis plugin context.
 * @param {Record<string, unknown>} [rawConfig] - Plugin configuration from cordis.patch.yml.
 */
export function apply(ctx, rawConfig = {}) {
  const config = resolvePluginConfig(rawConfig);
  const entry = buildServerEntry(config);

  const registerWithManager = (scope) => {
    const dispose = scope.mcpManager.register(SERVER_NAME, entry);
    if (typeof dispose === 'function' && typeof scope.effect === 'function') {
      scope.effect(() => dispose, 'gods-eye-view: MCP server registration');
    }
  };

  const registerSkill = (scope) => {
    const dispose = scope.skills.registerProvider(() => createSkillProvider(SKILL_ENTRY));
    if (typeof dispose === 'function' && typeof scope.effect === 'function') {
      scope.effect(() => dispose, 'gods-eye-view: bundled skill provider');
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
        scope.effect(() => dispose, 'gods-eye-view: system prompt guidance');
      }
    });
  } else {
    if (ctx.mcpManager) registerWithManager(ctx);
    if (ctx.skills) registerSkill(ctx);
  }
}

export default { name, apply, resolvePluginConfig, buildServerEntry, createSkillProvider, parseSkillDocument };
