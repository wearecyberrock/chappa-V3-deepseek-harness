/**
 * God's Eye View plugin for DeepSeek Harness (`@chappa/gods-eye-view`).
 *
 * Registers the full upstream God's Eye View MCP server (30 live geospatial
 * intelligence tools + `ui://gods-eye-view/globe` MCP App panel) with the
 * shared MCP manager (`ctx.mcpManager`) and contributes concise model guidance
 * to `ctx.systemPrompt`. Paths resolve relative to this module so the bundle
 * works across Windows, macOS, Linux, and WSL without rewriting placeholders.
 *
 * @module @chappa/gods-eye-view
 */

import { fileURLToPath } from 'node:url';

export const name = 'gods-eye-view';

const SERVER_NAME = 'gods-eye-view';
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 4173;
const DEFAULT_STARTUP_TIMEOUT_MS = 60_000;

const GUIDANCE = [
  "Tools named `mcp__gods-eye-view__*` come from the God's Eye View plugin (30 live geospatial intelligence tools backed by the full 3D Cesium globe).",
  "Use them for real-time aircraft/military flights, AIS vessels, overhead satellites and passes, USGS earthquakes, NASA FIRMS active fires, NOAA cyclones and radar, orbital launches, TeleGeography submarine cables, datacenters/dams, public CCTV snapshots, ALPR cameras, traffic flow, satellite imagery, terrain height, military installations, `situation_brief`, and `military_awareness`.",
  "When an answer includes a view or the user asks to inspect an area, call `mcp__gods-eye-view__show_in_gods_eye_view` so the user receives a direct interactive 3D globe link (and embedded MCP App panel where supported).",
  "In user-facing replies, refer to it as the God's Eye View plugin, not raw MCP plumbing.",
].join(' ');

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
 * Mount the God's Eye View MCP server and model guidance on a DeepSeek Harness Cordis context.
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

  if (typeof ctx.inject === 'function') {
    ctx.inject(['mcpManager'], registerWithManager);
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
  } else if (ctx.mcpManager) {
    registerWithManager(ctx);
  }
}

export default { name, apply, resolvePluginConfig, buildServerEntry };
