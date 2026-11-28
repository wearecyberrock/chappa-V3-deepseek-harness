/**
 * Live Defensive Telemetry Ingestion plugin for DeepSeek Harness (`@chappa/telemetry-ingest`).
 *
 * Registers:
 *   1. Zero-dependency Telemetry Ingestion stdio MCP server (8 tools: Vigil finding
 *      ingestion, Suricata/Wazuh/Zeek/Syslog/Nginx log detection & ingestion, live
 *      host telemetry & socket auditing, Vigil ingestion health checks, and ready-to-use
 *      SIEM forwarder configs) on `ctx.mcpManager`.
 *   2. The packaged `telemetry-ingest` skill (`skills/telemetry-ingest/SKILL.md`) on `ctx.skills`.
 *   3. Concise defensive telemetry guidance on `ctx.systemPrompt`.
 *
 * @module @chappa/telemetry-ingest
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const name = 'telemetry-ingest';

const SERVER_NAME = 'telemetry-ingest';
const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:6988';
const DEFAULT_STARTUP_TIMEOUT_MS = 30_000;
const BUNDLED_SKILL_RANK = 600;
const SKILL_ENTRY = fileURLToPath(new URL('./skills/telemetry-ingest/SKILL.md', import.meta.url));
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u;

const GUIDANCE = [
  'Tools named `mcp__telemetry-ingest__*` come from the Telemetry Ingestion plugin (8 defensive telemetry tools: Suricata EVE / Wazuh / Zeek / Linux auth syslog / Nginx-Apache detection & ingestion into Vigil AI SOC, live host socket & process collection, and SIEM forwarder config generation).',
  'Load the `telemetry-ingest` skill for log ingestion, host triage, and live SIEM webhook setup playbooks.',
  'Prefer `dry_run: true` first when ingesting large unknown log files so you can verify detection counts before pushing findings into Vigil, and enrich public IPs with `@chappa/threat-intel` before escalating to a Vigil case.',
  'In user-facing replies, refer to it as the Telemetry Ingestion plugin, not raw MCP plumbing.',
].join(' ');

/**
 * Parse simple single-line YAML frontmatter scalars from a SKILL.md file without external dependencies.
 * @param {string} raw - Complete SKILL.md file content.
 * @returns {{ meta: Record<string, string | boolean>, body: string }} Parsed frontmatter and markdown body.
 */
export function parseSkillDocument(raw) {
  const match = FRONTMATTER_RE.exec(raw);
  if (!match) {
    throw new Error('telemetry-ingest: SKILL.md is missing YAML frontmatter');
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
    throw new Error('telemetry-ingest: SKILL.md frontmatter requires non-empty name and description');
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
 *   vigilUrl: string,
 *   bridgeUrl: string,
 *   startupTimeoutMs: number,
 * }} Normalized configuration.
 */
export function resolvePluginConfig(raw = {}) {
  const cfg = raw && typeof raw === 'object' ? raw : {};
  const toolLoading = cfg.toolLoading === 'eager' ? 'eager' : 'on-demand';
  const vigilUrl = typeof cfg.vigilUrl === 'string' ? cfg.vigilUrl.trim() : '';
  const bridgeUrl = typeof cfg.bridgeUrl === 'string' && cfg.bridgeUrl.trim()
    ? cfg.bridgeUrl.trim()
    : DEFAULT_BRIDGE_URL;
  const parsedStartup = Number(cfg.startupTimeoutMs);
  const startupTimeoutMs = Number.isFinite(parsedStartup) && parsedStartup >= 1000
    ? Math.floor(parsedStartup)
    : DEFAULT_STARTUP_TIMEOUT_MS;

  return {
    toolLoading,
    vigilUrl,
    bridgeUrl,
    startupTimeoutMs,
  };
}

/**
 * Build the `ctx.mcpManager.register()` entry for the Telemetry Ingestion stdio MCP server.
 * @param {ReturnType<typeof resolvePluginConfig>} config - Resolved plugin config.
 * @returns {Record<string, unknown>} Managed stdio MCP server entry.
 */
export function buildServerEntry(config) {
  const launcherPath = fileURLToPath(new URL('./telemetry_mcp.mjs', import.meta.url));
  const env = {
    TELEMETRY_BRIDGE_URL: config.bridgeUrl,
  };
  if (config.vigilUrl) env.VIGIL_API_BASE = config.vigilUrl;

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
 * Mount the Telemetry Ingestion MCP server, bundled skill provider, and guidance on a Cordis context.
 * @param {any} ctx - Cordis plugin context.
 * @param {Record<string, unknown>} [rawConfig] - Plugin configuration from cordis.patch.yml.
 */
export function apply(ctx, rawConfig = {}) {
  const config = resolvePluginConfig(rawConfig);
  const entry = buildServerEntry(config);

  const registerWithManager = (scope) => {
    const dispose = scope.mcpManager.register(SERVER_NAME, entry);
    if (typeof dispose === 'function' && typeof scope.effect === 'function') {
      scope.effect(() => dispose, 'telemetry-ingest: MCP server registration');
    }
  };

  const registerSkill = (scope) => {
    const dispose = scope.skills.registerProvider(() => createSkillProvider(SKILL_ENTRY));
    if (typeof dispose === 'function' && typeof scope.effect === 'function') {
      scope.effect(() => dispose, 'telemetry-ingest: bundled skill provider');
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
        scope.effect(() => dispose, 'telemetry-ingest: system prompt guidance');
      }
    });
  } else {
    if (ctx.mcpManager) registerWithManager(ctx);
    if (ctx.skills) registerSkill(ctx);
  }
}

export default { name, apply, resolvePluginConfig, buildServerEntry, createSkillProvider, parseSkillDocument };
