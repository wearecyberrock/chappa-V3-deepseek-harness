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
const SKILL_ENTRY = fileURLToPath(new URL('./skills/chappa-core/SKILL.md', import.meta.url));
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u;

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
  const description = String(meta.description || 'Chappa V2 HUD, 3D Hacker Mask, Fish Audio (Ultron/JARVIS), Voice Studio, and Talk loop.');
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
 * Build the `webserver/index-inject` rows that install the Chappa Core theme, HUD, and client script.
 * @param {{ basePath?: string, theme?: string }} [opts] - Resolved plugin config.
 * @returns {Array<Record<string, unknown>>} IndexInjection rows.
 */
export function buildIndexInjections(opts = {}) {
  const basePath = opts.basePath || BASE_PATH;
  const cfg = loadConfig();
  const settings = opts.theme ? { ...cfg.settings, theme: opts.theme } : cfg.settings;
  const css = `${readAsset('theme.css')}\n${readAsset('chappa-core.css')}`.replaceAll('</style', '<\\/style');
  const themeAttr = JSON.stringify(String(settings.theme || 'crimson')).replaceAll('<', '\\u003c');
  return [
    { kind: 'global', name: '__CHAPPA_CORE__', value: { base: basePath, settings } },
    { kind: 'style', text: css },
    { kind: 'script', placement: 'head', text: `document.documentElement.setAttribute('data-chappa-theme', ${themeAttr});` },
    { kind: 'script-src', placement: 'body', src: `${basePath}/assets/chappa-core.js` },
  ];
}

/**
 * Mount Chappa Core routes, index injections, and bundled skill on a Cordis context.
 * @param {any} ctx - Cordis plugin context.
 * @param {Record<string, unknown>} [rawConfig] - Plugin configuration from cordis.patch.yml.
 */
export function apply(ctx, rawConfig = {}) {
  const config = resolvePluginConfig(rawConfig);
  const handler = createChappaCoreHandler({
    basePath: config.basePath,
    canWrite: (_req, peer) => !peer || !peer.principal || peer.principal.kind === 'owner',
  });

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
    const dispose = scope.skills.registerProvider(() => createSkillProvider(SKILL_ENTRY));
    if (typeof dispose === 'function' && typeof scope.effect === 'function') {
      scope.effect(() => dispose, 'chappa-core: bundled skill provider');
    }
  };

  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], registerRoutes);
    ctx.inject(['skills'], registerSkill);
  } else {
    if (ctx.webServer) registerRoutes(ctx);
    if (ctx.skills) registerSkill(ctx);
  }
}

export default {
  name,
  apply,
  resolvePluginConfig,
  buildIndexInjections,
  createSkillProvider,
  parseSkillDocument,
};
