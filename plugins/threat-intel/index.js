/**
 * Defensive Threat Intelligence plugin for DeepSeek Harness (`@chappa/threat-intel`).
 *
 * Registers:
 *   1. Zero-dependency live Threat-Intel stdio MCP server (12 tools: IP/domain/hash/ASN
 *      enrichment, CISA KEV, FIRST EPSS, NVD CVE, Google OSV.dev dependency auditing,
 *      RDAP, DNS/SPF/DMARC checks, Feodo/SSLBL/Spamhaus DROP/CINS/Tor feeds, and
 *      optional VirusTotal/AbuseIPDB/GreyNoise/OTX/Abuse.ch keys) on `ctx.mcpManager`.
 *   2. The packaged `threat-intel` skill (`skills/threat-intel/SKILL.md`) on `ctx.skills`.
 *   3. Concise defensive enrichment guidance on `ctx.systemPrompt`.
 *
 * @module @chappa/threat-intel
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const name = 'threat-intel';

const SERVER_NAME = 'threat-intel';
const DEFAULT_CACHE_TTL_MS = 900_000;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_STARTUP_TIMEOUT_MS = 30_000;
const BUNDLED_SKILL_RANK = 600;
const SKILL_ENTRY = fileURLToPath(new URL('./skills/threat-intel/SKILL.md', import.meta.url));
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u;

const GUIDANCE = [
  'Tools named `mcp__threat-intel__*` come from the Threat Intelligence plugin (12 live defensive enrichment tools: Shodan InternetDB, CISA KEV, FIRST EPSS, NVD CVE, OSV.dev dependency auditing, RDAP, RIPEstat BGP/ASN, Feodo/SSLBL/Spamhaus DROP/CINS/Tor feeds, DNS/SPF/DMARC checks, and optional VirusTotal/AbuseIPDB/GreyNoise/OTX).',
  'Load the `threat-intel` skill for the full IOC enrichment and vulnerability prioritization workflow.',
  'Enrich suspicious IPs, domains, hashes, packages, and CVEs before escalating or closing a Vigil SOC case, and never claim a provider verdict that was not actually queried.',
  'In user-facing replies, refer to it as the Threat Intelligence plugin, not raw MCP plumbing.',
].join(' ');

/**
 * Parse simple single-line YAML frontmatter scalars from a SKILL.md file without external dependencies.
 * @param {string} raw - Complete SKILL.md file content.
 * @returns {{ meta: Record<string, string | boolean>, body: string }} Parsed frontmatter and markdown body.
 */
export function parseSkillDocument(raw) {
  const match = FRONTMATTER_RE.exec(raw);
  if (!match) {
    throw new Error('threat-intel: SKILL.md is missing YAML frontmatter');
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
    throw new Error('threat-intel: SKILL.md frontmatter requires non-empty name and description');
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
 *   cacheTtlMs: number,
 *   timeoutMs: number,
 *   startupTimeoutMs: number,
 *   envKeys: Record<string, string>,
 * }} Normalized configuration.
 */
export function resolvePluginConfig(raw = {}) {
  const cfg = raw && typeof raw === 'object' ? raw : {};
  const toolLoading = cfg.toolLoading === 'eager' ? 'eager' : 'on-demand';
  const parsedCache = Number(cfg.cacheTtlMs);
  const cacheTtlMs = Number.isFinite(parsedCache) && parsedCache >= 10_000
    ? Math.floor(parsedCache)
    : DEFAULT_CACHE_TTL_MS;
  const parsedTimeout = Number(cfg.timeoutMs);
  const timeoutMs = Number.isFinite(parsedTimeout) && parsedTimeout >= 1000
    ? Math.floor(parsedTimeout)
    : DEFAULT_TIMEOUT_MS;
  const parsedStartup = Number(cfg.startupTimeoutMs);
  const startupTimeoutMs = Number.isFinite(parsedStartup) && parsedStartup >= 1000
    ? Math.floor(parsedStartup)
    : DEFAULT_STARTUP_TIMEOUT_MS;

  const optionalKeyMap = {
    virusTotalApiKey: 'VIRUSTOTAL_API_KEY',
    abuseIpdbApiKey: 'ABUSEIPDB_API_KEY',
    greyNoiseApiKey: 'GREYNOISE_API_KEY',
    otxApiKey: 'OTX_API_KEY',
    abuseChAuthKey: 'ABUSECH_AUTH_KEY',
    nvdApiKey: 'NVD_API_KEY',
  };
  const envKeys = {};
  for (const [cfgKey, envName] of Object.entries(optionalKeyMap)) {
    const fromCfg = typeof cfg[cfgKey] === 'string' ? cfg[cfgKey].trim() : '';
    const fromEnv = (process.env[envName] || '').trim();
    const resolved = fromCfg || fromEnv;
    if (resolved) envKeys[envName] = resolved;
  }

  return {
    toolLoading,
    cacheTtlMs,
    timeoutMs,
    startupTimeoutMs,
    envKeys,
  };
}

/**
 * Build the `ctx.mcpManager.register()` entry for the Threat Intelligence stdio MCP server.
 * @param {ReturnType<typeof resolvePluginConfig>} config - Resolved plugin config.
 * @returns {Record<string, unknown>} Managed stdio MCP server entry.
 */
export function buildServerEntry(config) {
  const launcherPath = fileURLToPath(new URL('./threat_intel_mcp.mjs', import.meta.url));
  const env = {
    THREAT_INTEL_CACHE_TTL_MS: String(config.cacheTtlMs),
    THREAT_INTEL_TIMEOUT_MS: String(config.timeoutMs),
    ...config.envKeys,
  };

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
 * Mount the Threat Intelligence MCP server, bundled skill provider, and model guidance on a Cordis context.
 * @param {any} ctx - Cordis plugin context.
 * @param {Record<string, unknown>} [rawConfig] - Plugin configuration from cordis.patch.yml.
 */
export function apply(ctx, rawConfig = {}) {
  const config = resolvePluginConfig(rawConfig);
  const entry = buildServerEntry(config);

  const registerWithManager = (scope) => {
    const dispose = scope.mcpManager.register(SERVER_NAME, entry);
    if (typeof dispose === 'function' && typeof scope.effect === 'function') {
      scope.effect(() => dispose, 'threat-intel: MCP server registration');
    }
  };

  const registerSkill = (scope) => {
    const dispose = scope.skills.registerProvider(() => createSkillProvider(SKILL_ENTRY));
    if (typeof dispose === 'function' && typeof scope.effect === 'function') {
      scope.effect(() => dispose, 'threat-intel: bundled skill provider');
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
        scope.effect(() => dispose, 'threat-intel: system prompt guidance');
      }
    });
  } else {
    if (ctx.mcpManager) registerWithManager(ctx);
    if (ctx.skills) registerSkill(ctx);
  }
}

export default { name, apply, resolvePluginConfig, buildServerEntry, createSkillProvider, parseSkillDocument };
