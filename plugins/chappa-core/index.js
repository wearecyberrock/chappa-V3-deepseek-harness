/**
 * Chappa Core plugin for DeepSeek Harness (`@chappa/core`).
 *
 * Mounts:
 *   1. Chappa V2 Crimson OLED / Cyan / Matrix / Graphite CSS token overrides + HUD styles and
 *      the functional 3D binary Hacker Mask & Assimilis Voice Core script via `webserver/index-inject`.
 *   2. `/chappa-core/*` HTTP endpoints on `ctx.webServer` (Fish Audio TTS with Ultron/JARVIS/Roamie
 *      presets, edge-tts fallback, server STT via Fish/OpenAI/Groq/local Whisper, Voice Studio
 *      custom/cloned voices, and local-only settings/key storage).
 *   3. The packaged `chappa-core` skill (`skills/chappa-core/SKILL.md`) on `ctx.skills`.
 *
 * @module @chappa/core
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BASE_PATH,
  createChappaCoreHandler,
  loadConfig,
  readAsset,
} from './voice_core.mjs';

export const name = 'chappa-core';

const BUNDLED_SKILL_RANK = 600;
const SERVER_NAME = 'chappa-core';
const SKILL_ENTRY = fileURLToPath(new URL('./skills/chappa-core/SKILL.md', import.meta.url));
const MCP_ENTRY = fileURLToPath(new URL('./hud_mcp.mjs', import.meta.url));
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u;

const GUIDANCE = [
  'Tools named `mcp__chappa-core__*` control the Chappa Core futuristic Hologram HUD, Diagram Engine, and God\'s Eye View bridge.',
  'When the user asks to look up info on an email/Gmail, inspect an IOC, draw a diagram/architecture/kill-chain, visualize metrics, or show results on God\'s Eye View, project the result as a live hologram popup using `mcp__chappa-core__chappa_lookup_email`, `mcp__chappa-core__chappa_summon_hologram`, `mcp__chappa-core__chappa_draw_diagram`, or `mcp__chappa-core__chappa_godseye_plot` (or switch workspaces seamlessly with `mcp__chappa-core__chappa_switch_view`).',
  'Standard fenced `mermaid`, `svg`, `chart`, and `chappa-holo` blocks in your reply are also rendered automatically into interactive hologram popups.',
].join(' ');

/**
 * Parse simple single-line YAML frontmatter scalars from a SKILL.md file without external dependencies.
 * @param {string} raw - Complete SKILL.md file content.
 * @returns {{ meta: Record<string, string | boolean>, body: string }} Parsed frontmatter and markdown body.
 */
export function parseSkillDocument(raw) {
  const match = FRONTMATTER_RE.exec(raw);
  if (!match) {
    throw new Error('chappa-core: SKILL.md is missing YAML frontmatter');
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
  return { meta, body: match[2] === undefined ? raw.slice(match[0].length) : match[2] };
}

/**
 * Create a DeepSeek Harness skill provider for the bundled `chappa-core` skill.
 * @param {string} [entryPath] - Absolute path to SKILL.md.
 * @returns {{ id: string, rank: number, list: () => Array<Record<string, unknown>>, load: (skillName: string) => Record<string, unknown> | undefined }}
 */
export function createSkillProvider(entryPath = SKILL_ENTRY) {
  const raw = readFileSync(entryPath, 'utf8');
  const { meta, body } = parseSkillDocument(raw);
  const skillName = String(meta.name || 'chappa-core');
  const description = String(meta.description || 'Chappa V3 Holographic Command Core, 3D Hacker Mask, Assimilis Hologram Popups, Interactive Diagrams, God\'s Eye View bridge, Fish Audio Voice Studio, and Talk loop.');
  const directory = path.dirname(entryPath);
  const descriptor = {
    name: skillName,
    description,
    source: 'bundled',
    directory,
    entry: entryPath,
  };
  return {
    id: 'chappa-core-bundled',
    rank: BUNDLED_SKILL_RANK,
    list: () => [descriptor],
    load: (requested) => (requested === skillName ? { ...descriptor, content: body } : undefined),
  };
}

/**
 * Normalize plugin configuration from cordis.patch.yml.
 * @param {Record<string, unknown>} [raw] - Raw config object.
 * @returns {{ basePath: string, theme: string }}
 */
export function resolvePluginConfig(raw = {}) {
  const base = typeof raw.basePath === 'string' && raw.basePath.startsWith('/')
    ? raw.basePath.replace(/\/+$/u, '')
    : BASE_PATH;
  const theme = typeof raw.theme === 'string' && raw.theme ? raw.theme : '';
  return { basePath: base || BASE_PATH, theme };
}

/**
 * Build the `ctx.mcpManager.register()` entry for the Chappa Core HUD MCP server.
 * @returns {Record<string, unknown>} Managed stdio MCP server entry.
 */
export function buildHudMcpEntry() {
  return {
    transport: 'stdio',
    command: process.execPath,
    args: [MCP_ENTRY],
    env: process.env.CHAPPA_HOME ? { CHAPPA_HOME: process.env.CHAPPA_HOME } : {},
    startupTimeoutMs: 15_000,
    toolLoading: 'eager',
  };
}

/**
 * Build the `webserver/index-inject` rows that install the Chappa Core theme, Hologram HUD, 3D Globe, and client script.
 * @param {{ basePath?: string, theme?: string }} [opts] - Resolved plugin config.
 * @returns {Array<Record<string, unknown>>} IndexInjection rows.
 */
export function buildIndexInjections(opts = {}) {
  const basePath = opts.basePath || BASE_PATH;
  const cfg = loadConfig();
  const settings = opts.theme ? { ...cfg.settings, theme: opts.theme } : cfg.settings;
  const css = `${readAsset('theme.css')}\n${readAsset('chappa-core.css')}\n${readAsset('chappa-holo.css')}`.replaceAll('</style', '<\\/style');
  const themeAttr = JSON.stringify(String(settings.theme || 'crimson')).replaceAll('<', '\\u003c');
  return [
    { kind: 'global', name: '__CHAPPA_CORE__', value: { base: basePath, settings } },
    { kind: 'style', text: css },
    { kind: 'script', placement: 'head', text: `document.documentElement.setAttribute('data-chappa-theme', ${themeAttr});` },
    { kind: 'script-src', placement: 'body', src: `${basePath}/assets/chappa-globe.js` },
    { kind: 'script-src', placement: 'body', src: `${basePath}/assets/chappa-terminal.js` },
    { kind: 'script-src', placement: 'body', src: `${basePath}/assets/chappa-holo.js` },
    { kind: 'script-src', placement: 'body', src: `${basePath}/assets/chappa-core.js` },
  ];
}

/**
 * Mount Chappa Core routes, index injections, HUD MCP server, system prompt guidance, and bundled skill on a Cordis context.
 * @param {any} ctx - Cordis plugin context.
 * @param {Record<string, unknown>} [rawConfig] - Plugin configuration from cordis.patch.yml.
 */
export function apply(ctx, rawConfig = {}) {
  const config = resolvePluginConfig(rawConfig);
  const handler = createChappaCoreHandler({
    basePath: config.basePath,
    canWrite: (_req, peer) => !peer || !peer.principal || peer.principal.kind === 'owner',
  });
  if (typeof ctx.effect === 'function' && typeof handler.dispose === 'function') {
    ctx.effect(() => () => handler.dispose(), 'chappa-core: runtime supervisor & terminal teardown');
  }

  if (typeof ctx.on === 'function') {
    const disposeInject = ctx.on('webserver/index-inject', (table) => {
      if (Array.isArray(table)) {
        table.push(...buildIndexInjections(config));
      }
    });
    if (typeof disposeInject === 'function' && typeof ctx.effect === 'function') {
      ctx.effect(() => disposeInject, 'chappa-core: index-inject');
    }
  }

  const registerRoutes = (scope) => {
    if (!scope.webServer) return;
    const dispose = scope.webServer.register({
      kind: 'prefix',
      auth: 'required',
      path: config.basePath,
      handler: (req, res, peer) => handler(req, res, peer),
    });
    if (typeof dispose === 'function' && typeof scope.effect === 'function') {
      scope.effect(() => dispose, `chappa-core: ${config.basePath} routes`);
    }
  };

  const registerSkill = (scope) => {
    if (!scope.skills) return;
    const dispose = scope.skills.registerProvider(() => createSkillProvider(SKILL_ENTRY));
    if (typeof dispose === 'function' && typeof scope.effect === 'function') {
      scope.effect(() => dispose, 'chappa-core: bundled skill provider');
    }
  };

  const registerMcp = (scope) => {
    if (!scope.mcpManager) return;
    const dispose = scope.mcpManager.register(SERVER_NAME, buildHudMcpEntry());
    if (typeof dispose === 'function' && typeof scope.effect === 'function') {
      scope.effect(() => dispose, 'chappa-core: HUD MCP server');
    }
  };

  const registerPrompt = (scope) => {
    if (!scope.systemPrompt) return;
    const order = typeof scope.systemPrompt.getSectionOrder === 'function'
      ? scope.systemPrompt.getSectionOrder('MCP_SERVERS')
      : 0;
    const dispose = scope.systemPrompt.section({
      name: SERVER_NAME,
      order,
      text: GUIDANCE,
    });
    if (typeof dispose === 'function' && typeof scope.effect === 'function') {
      scope.effect(() => dispose, 'chappa-core: system prompt guidance');
    }
  };

  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], registerRoutes);
    ctx.inject(['skills'], registerSkill);
    ctx.inject(['mcpManager'], registerMcp);
    ctx.inject(['systemPrompt'], registerPrompt);
  } else {
    if (ctx.webServer) registerRoutes(ctx);
    if (ctx.skills) registerSkill(ctx);
    if (ctx.mcpManager) registerMcp(ctx);
    if (ctx.systemPrompt) registerPrompt(ctx);
  }
}

export default {
  name,
  apply,
  resolvePluginConfig,
  buildHudMcpEntry,
  buildIndexInjections,
  createSkillProvider,
  parseSkillDocument,
};
