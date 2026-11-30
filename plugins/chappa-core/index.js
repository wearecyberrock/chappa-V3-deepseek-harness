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

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ANTIGRAVITY_PROVIDER_ID,
  createAntigravityAdapter,
} from './antigravity_adapter.mjs';
import {
  LOCAL_LLM_PROVIDER_ID,
  createLocalLlmAdapter,
} from './local_llm.mjs';
import {
  BASE_PATH,
  createChappaCoreHandler,
  loadConfig,
  readAsset,
} from './voice_core.mjs';

export const name = 'chappa-core';

const BUNDLED_SKILL_RANK = 600;
const SERVER_NAME = 'chappa-core';
const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ENTRY = fileURLToPath(new URL('./skills/chappa-core/SKILL.md', import.meta.url));
const MCP_ENTRY = fileURLToPath(new URL('./hud_mcp.mjs', import.meta.url));
const ARTEX_MCP_ENTRY = fileURLToPath(new URL('./artex_mcp.mjs', import.meta.url));
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u;

const GUIDANCE = [
  'Tools named `mcp__chappa-core__*` control the Chappa Core futuristic Hologram HUD, Assimilis WebGL2 Particle Core, Diagram Engine, and God\'s Eye View bridge.',
  'When the user asks to look up info on an email/Gmail, inspect an IOC, draw a diagram/architecture/kill-chain, visualize metrics, or show results on God\'s Eye View, project the result as a live hologram popup using `mcp__chappa-core__chappa_lookup_email`, `mcp__chappa-core__chappa_summon_hologram`, `mcp__chappa-core__chappa_draw_diagram`, or `mcp__chappa-core__chappa_godseye_plot` (or switch workspaces seamlessly with `mcp__chappa-core__chappa_switch_view`).',
  'Tools named `mcp__hackingtool__*` (when mounted) provide search, installation, and allowlisted WSL execution across the 315-tool security catalog (including John the Ripper, Nmap, Hashcat, Hydra, SQLMap).',
  'Standard fenced `mermaid`, `svg`, `chart`, and `chappa-holo` blocks in your reply are also rendered automatically into interactive hologram popups.',
  'Tools named `mcp__artex__*` connect to ARTEX, a separate self-hosted autonomous pentest engine. Call `artex_status` to tell the user whether ARTEX is connected (and, if not, how to connect it: set ARTEX_URL or ~/.chappa/artex.json). When connected: `artex_start_pentest` plans and executes a scoped pentest, `artex_task` polls it, and `artex_findings` reads the vulnerabilities and their evidence. Only use targets the user is authorized to test, and state the authorized scope in the goal; ARTEX enforces its own scope rules and approval gates.',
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
  const body = raw.slice(match[0].length).trim();
  return { meta, body };
}

/**
 * Create a DeepSeek Harness `SkillProvider` backed by the packaged `chappa-core` SKILL.md.
 * @param {string} [entryPath] - Absolute path to SKILL.md.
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
    name: String(meta.name || SERVER_NAME),
    description: String(meta.description || 'Chappa V3 Holographic Command Core, Assimilis WebGL2 Particle Face, Hologram Popups, Antigravity Model Sharing, God\'s Eye View bridge, and Fish Audio Voice Studio.'),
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

function toWslPath(winPath) {
  const m = /^([A-Za-z]):[\\/](.*)$/u.exec(String(winPath || ''));
  if (!m) return String(winPath || '').replace(/\\/g, '/');
  return `/mnt/${m[1].toLowerCase()}/${m[2].replace(/\\/g, '/')}`;
}

function detectWindowsWslDistro() {
  if (process.platform !== 'win32') return '';
  const preferred = (process.env.HACKINGTOOL_WSL_DISTRO || '').trim();
  const res = spawnSync('wsl.exe', ['-l', '-q'], { timeout: 3500, windowsHide: true });
  if (res.status !== 0 || !res.stdout) return '';
  // wsl.exe prints UTF-16LE on Windows; strip NUL bytes safely.
  const text = Buffer.isBuffer(res.stdout)
    ? res.stdout.toString('utf8').replace(/\0/g, '')
    : String(res.stdout).replace(/\0/g, '');
  const distros = text
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^\uFEFF/, ''))
    .filter((l) => l && !/^docker-desktop/i.test(l));
  if (!distros.length) return '';
  if (preferred && distros.includes(preferred)) return preferred;
  return distros.find((d) => /ubuntu/i.test(d)) || distros[0];
}

function commandExists(cmd, testArgs = ['--version']) {
  const res = spawnSync(cmd, testArgs, { timeout: 2500, windowsHide: true, stdio: 'ignore' });
  return !res.error && res.status === 0;
}

/**
 * Build the optional `ctx.mcpManager.register()` entry for `hackingtool` (`mcp__hackingtool__*`),
 * auto-detecting Ubuntu/WSL on Windows or Python 3 on POSIX. Returns `null` if unavailable.
 * @returns {Record<string, unknown> | null}
 */
export function buildHackingToolMcpEntry() {
  const scriptCandidates = [
    process.env.CHAPPA_PLUGINS_DIR ? path.join(process.env.CHAPPA_PLUGINS_DIR, 'hackingtool', 'hackingtool_mcp.py') : '',
    path.resolve(PLUGIN_DIR, '..', 'hackingtool', 'hackingtool_mcp.py'),
  ].filter(Boolean);
  const scriptPath = scriptCandidates.find((p) => existsSync(p));
  if (!scriptPath) return null;

  const catalogCandidates = [
    process.env.CHAPPA_HACKINGTOOL_CATALOG || '',
    path.join(path.dirname(scriptPath), 'tools_catalog.json'),
  ].filter(Boolean);
  const catalogPath = catalogCandidates.find((p) => existsSync(p)) || catalogCandidates[catalogCandidates.length - 1];

  if (process.platform === 'win32') {
    const distro = detectWindowsWslDistro();
    if (distro) {
      return {
        transport: 'stdio',
        command: 'wsl.exe',
        args: [
          '-d',
          distro,
          '--',
          'env',
          `HACKINGTOOL_CATALOG=${toWslPath(catalogPath)}`,
          'HACKINGTOOL_ALLOW_RED=1',
          'HACKINGTOOL_ALLOW_INSTALL=1',
          'python3',
          toWslPath(scriptPath),
        ],
        env: {},
        startupTimeoutMs: 45_000,
        toolLoading: 'on-demand',
      };
    }
    const winPy = commandExists('python', ['--version']) ? 'python' : (commandExists('py', ['-3', '--version']) ? 'py' : '');
    if (!winPy) return null;
    return {
      transport: 'stdio',
      command: winPy,
      args: winPy === 'py' ? ['-3', scriptPath] : [scriptPath],
      env: {
        HACKINGTOOL_CATALOG: catalogPath,
        HACKINGTOOL_ALLOW_RED: '1',
        HACKINGTOOL_ALLOW_INSTALL: '1',
      },
      startupTimeoutMs: 30_000,
      toolLoading: 'on-demand',
    };
  }

  if (!commandExists('python3', ['--version'])) return null;
  return {
    transport: 'stdio',
    command: 'python3',
    args: [scriptPath],
    env: {
      HACKINGTOOL_CATALOG: catalogPath,
      HACKINGTOOL_ALLOW_RED: '1',
      HACKINGTOOL_ALLOW_INSTALL: '1',
    },
    startupTimeoutMs: 30_000,
    toolLoading: 'on-demand',
  };
}

/**
 * Build the `ctx.mcpManager.register()` entry for ARTEX (`mcp__artex__*`): the connected autonomous pentest engine.
 * Always registered so the agent can report whether ARTEX is connected and how to connect it. ARTEX is a separate AGPL
 * program; this only runs a small stdio client to the user's own ARTEX deployment.
 * @returns {Record<string, unknown>} The MCP server entry.
 */
export function buildArtexMcpEntry() {
  // Always register: the agent should know ARTEX exists and be able to report whether it is connected (artex_status)
  // and how to connect it. The tools handle the not-configured case themselves, and the stdio client only reaches out
  // to ARTEX when a tool is actually called, so an unconnected ARTEX costs nothing.
  return {
    transport: 'stdio',
    command: process.execPath,
    args: [ARTEX_MCP_ENTRY],
    env: {
      ...(process.env.CHAPPA_HOME ? { CHAPPA_HOME: process.env.CHAPPA_HOME } : {}),
      ...(process.env.ARTEX_URL ? { ARTEX_URL: process.env.ARTEX_URL } : {}),
      ...(process.env.ARTEX_PASSWORD ? { ARTEX_PASSWORD: process.env.ARTEX_PASSWORD } : {}),
      ...(process.env.ARTEX_TOKEN ? { ARTEX_TOKEN: process.env.ARTEX_TOKEN } : {}),
      ...(process.env.ARTEX_USERNAME ? { ARTEX_USERNAME: process.env.ARTEX_USERNAME } : {}),
    },
    startupTimeoutMs: 20_000,
    toolLoading: 'on-demand',
  };
}

/**
 * Build the `webserver/index-inject` rows that install the Chappa Core theme, Assimilis WebGL2 Particle Core, Hologram HUD, 3D Globe, and client script.
 * @param {{ basePath?: string, theme?: string }} [opts] - Resolved plugin config.
 * @returns {Array<Record<string, unknown>>} IndexInjection rows.
 */
export function buildIndexInjections(opts = {}) {
  const basePath = opts.basePath || BASE_PATH;
  const cfg = loadConfig();
  const settings = opts.theme ? { ...cfg.settings, theme: opts.theme } : cfg.settings;
  const css = `${readAsset('theme.css')}\n${readAsset('chappa-core.css')}\n${readAsset('chappa-holo.css')}`.replaceAll('</style', '<\\/style');
  const themeAttr = JSON.stringify(String(settings.theme || 'off')).replaceAll('<', '\\u003c');
  return [
    { kind: 'global', name: '__CHAPPA_CORE__', value: { base: basePath, settings } },
    { kind: 'style', text: css },
    { kind: 'script', placement: 'head', text: `document.documentElement.setAttribute('data-chappa-theme', ${themeAttr});` },
    { kind: 'script-src', placement: 'body', src: `${basePath}/assets/chappa-particle-core.js` },
    { kind: 'script-src', placement: 'body', src: `${basePath}/assets/chappa-globe.js` },
    { kind: 'script-src', placement: 'body', src: `${basePath}/assets/chappa-terminal.js` },
    { kind: 'script-src', placement: 'body', src: `${basePath}/assets/chappa-holo.js` },
    { kind: 'script-src', placement: 'body', src: `${basePath}/assets/chappa-core.js` },
  ];
}

/**
 * Mount Chappa Core routes, index injections, native Antigravity LLM sharing, HUD + HackingTool MCP servers, system prompt guidance, and bundled skill on a Cordis context.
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
    const disposeHud = scope.mcpManager.register(SERVER_NAME, buildHudMcpEntry());
    if (typeof disposeHud === 'function' && typeof scope.effect === 'function') {
      scope.effect(() => disposeHud, 'chappa-core: HUD MCP server');
    }
    try {
      const htEntry = buildHackingToolMcpEntry();
      if (htEntry) {
        const disposeHt = scope.mcpManager.register('hackingtool', htEntry);
        if (typeof disposeHt === 'function' && typeof scope.effect === 'function') {
          scope.effect(() => disposeHt, 'chappa-core: HackingTool 315-tool MCP server');
        }
      }
    } catch {
      // Skip silently if hackingtool is already registered or unavailable.
    }
    try {
      const artexEntry = buildArtexMcpEntry();
      if (artexEntry) {
        const disposeArtex = scope.mcpManager.register('artex', artexEntry);
        if (typeof disposeArtex === 'function' && typeof scope.effect === 'function') {
          scope.effect(() => disposeArtex, 'chappa-core: ARTEX pentest MCP server');
        }
      }
    } catch {
      // Skip silently if ARTEX is already registered or unavailable.
    }
  };

  const registerAntigravityLlm = (scope) => {
    if (!scope.llm || typeof scope.llm.registerAdapter !== 'function') return;
    try {
      const dispose = scope.llm.registerAdapter([ANTIGRAVITY_PROVIDER_ID], createAntigravityAdapter());
      if (typeof dispose === 'function' && typeof scope.effect === 'function') {
        scope.effect(() => dispose, 'chappa-core: Antigravity shared LLM adapter');
      }
    } catch {
      // Skip silently if another plugin already registered the 'antigravity' route.
    }
    try {
      const disposeLocal = scope.llm.registerAdapter([LOCAL_LLM_PROVIDER_ID], createLocalLlmAdapter());
      if (typeof disposeLocal === 'function' && typeof scope.effect === 'function') {
        scope.effect(() => disposeLocal, 'chappa-core: Local AI (Ollama / Abliterated) LLM adapter');
      }
    } catch {
      // Skip silently if another plugin already registered 'chappa-local'.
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
    ctx.inject(['llm'], registerAntigravityLlm);
    ctx.inject(['systemPrompt'], registerPrompt);
  } else {
    if (ctx.webServer) registerRoutes(ctx);
    if (ctx.skills) registerSkill(ctx);
    if (ctx.mcpManager) registerMcp(ctx);
    if (ctx.llm) registerAntigravityLlm(ctx);
    if (ctx.systemPrompt) registerPrompt(ctx);
  }
}

export default {
  name,
  apply,
  resolvePluginConfig,
  buildHudMcpEntry,
  buildArtexMcpEntry,
  buildHackingToolMcpEntry,
  buildIndexInjections,
  createSkillProvider,
  parseSkillDocument,
};
