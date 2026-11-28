#!/usr/bin/env node
/**
 * Zero-dependency Chappa Core Hologram HUD & God's Eye View stdio MCP server (`@chappa/core`).
 *
 * Lets DeepSeek Harness agents project Assimilis-style JARVIS hologram popups (OSINT dossiers,
 * interactive diagrams, telemetry charts, code/HTML sandboxes, media), plot geospatial pins/arcs
 * on God's Eye View, run passive email/Gmail posture lookups, and switch workspace views seamlessly.
 *
 * Events are written to `$CHAPPA_HOME/hud-bus.jsonl` (`0600`) and consumed live by the Chappa Core
 * browser HUD via `/chappa-core/api/hud/poll`. Diagnostics go strictly to stderr.
 *
 * @module @chappa/core/hud_mcp
 */

import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

import {
  focusGodsEye,
  getGodsEyeState,
  lookupEmailOsint,
  plotGodsEye,
  pushHudEvent,
} from './hud_bus.mjs';

const SERVER_NAME = 'chappa-core';
const SERVER_VERSION = '0.2.0';

function log(message) {
  process.stderr.write(`[chappa-core-mcp] ${message}\n`);
}

export const TOOLS = [
  {
    name: 'chappa_summon_hologram',
    description: 'Summon an Assimilis-style 3D holographic popup window on the Chappa HUD to display structured OSINT dossiers, diagrams, telemetry charts, tables, code, live HTML/SVG, images, videos, or embedded feeds.',
    inputSchema: {
      type: 'object',
      properties: {
        media: {
          type: 'string',
          enum: ['dossier', 'diagram', 'chart', 'godseye', 'table', 'markdown', 'code', 'html', 'svg', 'image', 'video', 'iframe', 'vigil'],
          description: 'Hologram renderer type.',
        },
        title: { type: 'string', description: 'Window header title shown in the holographic frame.' },
        position: { type: 'string', enum: ['center', 'left', 'right'], description: 'Initial fly-in dock position.' },
        body: { type: 'string', description: 'Markdown, Mermaid/SVG diagram, code, HTML, or JSON string payload.' },
        src: { type: 'string', description: 'Optional HTTP(S) or relative URL for image, video, or iframe holograms.' },
        data: { type: 'object', description: 'Optional structured object for dossier, chart, table, or diagram payloads.' },
      },
      required: ['media', 'title'],
    },
    async handler(args) {
      const ev = pushHudEvent({
        type: 'summon_panel',
        media: String(args.media || 'markdown'),
        title: String(args.title || 'Chappa Hologram').slice(0, 120),
        position: ['left', 'right', 'center'].includes(args.position) ? args.position : 'center',
        body: typeof args.body === 'string' ? args.body : '',
        src: typeof args.src === 'string' ? args.src : '',
        data: args.data && typeof args.data === 'object' ? args.data : undefined,
      });
      return { ok: true, seq: ev.seq, media: ev.media, title: ev.title };
    },
  },
  {
    name: 'chappa_draw_diagram',
    description: 'Draw and project an interactive holographic diagram (Mermaid flowchart like `graph LR` / `flowchart TD`, structured JSON graph `{nodes, edges}`, or SVG) with pan/zoom, live code split-view, and SVG export.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Diagram title.' },
        diagram: { type: 'string', description: 'Mermaid flowchart DSL (`graph LR ...`), SVG markup, or JSON graph string.' },
        layout: { type: 'string', enum: ['LR', 'TD', 'radial'], description: 'Preferred layout direction.' },
        position: { type: 'string', enum: ['center', 'left', 'right'] },
      },
      required: ['title', 'diagram'],
    },
    async handler(args) {
      const ev = pushHudEvent({
        type: 'summon_panel',
        media: 'diagram',
        title: String(args.title || 'Holographic Diagram').slice(0, 120),
        position: ['left', 'right', 'center'].includes(args.position) ? args.position : 'center',
        body: String(args.diagram || ''),
        data: { layout: args.layout || 'LR' },
      });
      return { ok: true, seq: ev.seq, title: ev.title };
    },
  },
  {
    name: 'chappa_godseye_plot',
    description: "Plot geospatial intelligence pins, IP/entity geolocations, and great-circle attack/connection arcs onto God's Eye View, optionally flying the camera and seamlessly switching to God's Eye View or popping up a God's Eye hologram.",
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Plot title shown in the HUD.' },
        pins: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              label: { type: 'string' },
              lat: { type: 'number' },
              lon: { type: 'number' },
              severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low', 'info', 'ok'] },
              ip: { type: 'string' },
              asn: { type: 'string' },
              notes: { type: 'string' },
            },
            required: ['label', 'lat', 'lon'],
          },
        },
        arcs: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              fromLat: { type: 'number' },
              fromLon: { type: 'number' },
              toLat: { type: 'number' },
              toLon: { type: 'number' },
              label: { type: 'string' },
              severity: { type: 'string' },
            },
            required: ['fromLat', 'fromLon', 'toLat', 'toLon'],
          },
        },
        focus: {
          type: 'object',
          properties: {
            lat: { type: 'number' },
            lon: { type: 'number' },
            alt: { type: 'number' },
            label: { type: 'string' },
          },
        },
        replace: { type: 'boolean', description: 'Replace existing pins instead of merging.' },
        switchView: { type: 'boolean', description: "Seamlessly switch the main workspace to full-bleed God's Eye View." },
        openHologram: { type: 'boolean', description: "Summon a floating God's Eye View hologram popup." },
      },
    },
    async handler(args) {
      const { state, event } = plotGodsEye(args);
      return {
        ok: true,
        seq: event.seq,
        totalPins: state.pins.length,
        totalArcs: state.arcs.length,
        focus: state.focus,
      };
    },
  },
  {
    name: 'chappa_lookup_email',
    description: "Run a passive, read-only DNS/MX/SPF/DMARC and provider OSINT lookup for an email/Gmail address and immediately project the findings as an Assimilis-style Hologram Dossier popup (optionally plotting the mail infrastructure on God's Eye View).",
    inputSchema: {
      type: 'object',
      properties: {
        email: { type: 'string', description: 'Email address to inspect (e.g. target@gmail.com).' },
        summonHologram: { type: 'boolean', description: 'Project the dossier as a hologram popup (default true).' },
        plotOnGodsEye: { type: 'boolean', description: "Plot resolved mail infrastructure on God's Eye View (default true)." },
      },
      required: ['email'],
    },
    async handler(args) {
      const dossier = await lookupEmailOsint(String(args.email || ''));
      let hologramSeq = null;
      if (args.summonHologram !== false) {
        const ev = pushHudEvent({
          type: 'summon_panel',
          media: 'dossier',
          title: `${dossier.entityType} · ${dossier.target}`,
          position: 'center',
          data: dossier,
        });
        hologramSeq = ev.seq;
      }
      if (args.plotOnGodsEye !== false && dossier.pin) {
        plotGodsEye({
          pins: [dossier.pin],
          focus: { lat: dossier.pin.lat, lon: dossier.pin.lon, alt: 900000, label: dossier.pin.label },
          title: `OSINT Geo · ${dossier.target}`,
        });
      }
      return { ok: true, hologramSeq, dossier };
    },
  },
  {
    name: 'chappa_switch_view',
    description: "Seamlessly switch the Chappa Core workspace view (`chat`, `core`, `godseye`, `vigil`, `terminal`), set the 3D Hacker Mask state (`IDLE`, `RECON`, `ALERT`, `CONTAINED`), fly God's Eye camera, open the Ops drawer, or dismiss all holograms.",
    inputSchema: {
      type: 'object',
      properties: {
        view: { type: 'string', enum: ['core', 'chat', 'godseye', 'vigil', 'terminal'] },
        maskState: { type: 'string', enum: ['IDLE', 'RECON', 'ALERT', 'CONTAINED'] },
        openOps: { type: 'boolean' },
        dismissAll: { type: 'boolean' },
        flyTo: {
          type: 'object',
          properties: {
            lat: { type: 'number' },
            lon: { type: 'number' },
            alt: { type: 'number' },
            label: { type: 'string' },
          },
        },
      },
    },
    async handler(args) {
      const events = [];
      if (args.dismissAll) events.push(pushHudEvent({ type: 'dismiss_panels' }));
      if (args.maskState) events.push(pushHudEvent({ type: 'mask_state', state: String(args.maskState).toUpperCase() }));
      if (args.view) events.push(pushHudEvent({ type: 'switch_view', view: String(args.view) }));
      if (args.openOps) events.push(pushHudEvent({ type: 'open_ops' }));
      if (args.flyTo && typeof args.flyTo.lat === 'number' && typeof args.flyTo.lon === 'number') {
        events.push(focusGodsEye({ ...args.flyTo, switchView: args.view === 'godseye' }).event);
      }
      return { ok: true, emitted: events.length, godsEyePins: getGodsEyeState().pins.length };
    },
  },
  {
    name: 'chappa_open_terminal',
    description: 'Open an interactive streaming shell terminal (Ubuntu/Bash PTY, WSL Ubuntu, or PowerShell) either in the full Terminal workspace or as a floating Assimilis Hologram popup, optionally pre-running an initial command.',
    inputSchema: {
      type: 'object',
      properties: {
        shell: { type: 'string', enum: ['auto', 'ubuntu', 'wsl', 'powershell', 'cmd'], description: 'Preferred shell profile.' },
        command: { type: 'string', description: 'Optional initial command to run in the terminal.' },
        asHologram: { type: 'boolean', description: 'Open as a floating hologram window instead of switching to the full Terminal tab.' },
        title: { type: 'string', description: 'Window title when opened as a hologram.' },
      },
    },
    async handler(args) {
      if (args.asHologram) {
        const ev = pushHudEvent({
          type: 'summon_panel',
          media: 'terminal',
          title: String(args.title || 'LIVE TERMINAL · STREAM').slice(0, 96),
          position: 'center',
          data: { shell: args.shell || 'auto', command: String(args.command || '') },
        });
        return { ok: true, seq: ev.seq, mode: 'hologram' };
      }
      const ev = pushHudEvent({
        type: 'open_terminal',
        shell: args.shell || 'auto',
        command: String(args.command || ''),
      });
      return { ok: true, seq: ev.seq, mode: 'workspace' };
    },
  },
];

const TOOL_MAP = new Map(TOOLS.map((t) => [t.name, t]));

/**
 * Process a single JSON-RPC 2.0 MCP message.
 * @param {Record<string, any>} msg - Parsed JSON-RPC request or notification.
 * @returns {Promise<Record<string, any> | null>}
 */
export async function handleRpcMessage(msg) {
  const { id, method, params } = msg || {};
  const isNotification = id === undefined || id === null;
  try {
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || '2025-03-26',
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
        },
      };
    }
    if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
      return null;
    }
    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }
    if (method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
        },
      };
    }
    if (method === 'tools/call') {
      const toolName = String(params?.name || '');
      const tool = TOOL_MAP.get(toolName);
      if (!tool) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify({ error: `Unknown tool: ${toolName}` }) }],
            isError: true,
          },
        };
      }
      try {
        const result = await tool.handler(params?.arguments || {});
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
            structuredContent: result,
            isError: false,
          },
        };
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify({ error: err?.message || String(err) }) }],
            isError: true,
          },
        };
      }
    }
    if (isNotification) return null;
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
  } catch (err) {
    if (isNotification) return null;
    return { jsonrpc: '2.0', id, error: { code: -32603, message: err?.message || String(err) } };
  }
}

function serveStdio() {
  log(`MCP stdio ready (${TOOLS.length} Chappa HUD & God's Eye tools)`);
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch (err) {
      log(`invalid JSON-RPC input: ${err.message}`);
      return;
    }
    handleRpcMessage(msg)
      .then((resp) => {
        if (resp) process.stdout.write(`${JSON.stringify(resp)}\n`);
      })
      .catch((err) => {
        log(`unhandled RPC error: ${err?.message || err}`);
      });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  serveStdio();
}
