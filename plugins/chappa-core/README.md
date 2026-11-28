# `@chappa/core` — Chappa V3 Holographic Command Core, Assimilis Popups, Diagrams & Voice Core

Zero-dependency DeepSeek Harness plugin delivering the full **Chappa V2/V3 Futuristic Command Core** and **Assimilis / JARVIS Hologram Stage** directly inside DeepSeek Harness (and standalone via `server.mjs`).

## Features

- **Full-Bleed Chappa V2/V3 3D Binary Command Core (`Alt+C`)**:
  - Matrix binary (`1`/`0`) rain backdrop, sharply defined 3D Guy Fawkes Binary Hacker Mask with Assimilis-style tilted 3D orbital rings & scout swarm, drag-to-orbit & scroll-to-zoom, live top-left Telemetry KPI HUD (`IDLE` / `SCAN` / `ALERT` / `LOCK`), 4 symmetric orbital quick-launch nodes, and a futuristic bottom Command & Voice dock.
- **Assimilis / JARVIS Hologram Popup Stage (`chappa-holo.js` + `hud_mcp.mjs`)**:
  - 3D perspective fly-in approach, animated SVG frame trace + glowing corner reticles, hex dissolve, laser scanline sweep, RGB chromatic glitch flash, boot ticker, tactile synth audio, drag/resize/shape-cycle (`chamfer`, `glass`, `pill`, `minimal`), expand, and fullscreen.
  - **OSINT / Gmail / Threat Intel Dossiers**: Passive DNS/MX/SPF/DMARC & provider lookups rendered as structured holographic dossier popups with animated risk ring gauges, IOC tags, pivots, and 1-click **Plot on God's Eye** / **Project Diagram** / **Speak Brief** buttons.
  - **Interactive Holographic Diagrams (`Alt+H`)**: Native zero-dependency Mermaid flowchart (`graph LR` / `flowchart TD`), JSON graph, and SVG renderer with pan/zoom, `LR`/`TD` switcher, live Split Code editor, and SVG export.
  - **Holographic Telemetry Charts**: Neon Line/Bar SVG charts with live Split JSON editor.
  - **Automatic Chat Projection & MCP Tools**: Exposes 5 stdio MCP tools (`chappa_summon_hologram`, `chappa_draw_diagram`, `chappa_lookup_email`, `chappa_godseye_plot`, `chappa_switch_view`) AND automatically detects fenced `mermaid` / `svg` / `chart` / `chappa-holo` blocks, emails, IPs, CVEs, and coordinates in DeepSeek replies.
- **Seamless God's Eye View (`Alt+G`) & Vigil AI SOC (`Alt+S`) Switching**:
  - Switch in one click between **Chat**, **3D Core**, **God's Eye View**, and **Vigil SOC** (or open God's Eye inside a floating hologram popup).
  - God's Eye View ships with an interactive **3D Holographic Tactical Globe** (world coastlines, orbital satellites, animated great-circle attack arcs, pulsing severity pins, clickable tactical rail) and bridges seamlessly to the live upstream Cesium 3D server when running.
- **Chappa HUD Themes + Assimilis Voice Core (`Alt+V`)**:
  - Themes: **Chappa Crimson** (default), **Cyber Cyan**, **Assimilis Violet**, **Matrix Green**, **Quiet Graphite**, and **DeepSeek Default**.
  - Built-in Fish Audio TTS presets (**Ultron**, **JARVIS**, **Roamie**), custom Fish IDs, 15s Voice Cloning, `edge-tts` & browser fallbacks, and Talk / Hands-Free STT (`Alt+M` / `Alt+L`).

## Install

```bash
dsh plugin --profile desktop add ./plugins/chappa-core
# or:
./plugins/chappa-core/install.sh
```

## Standalone Preview

```bash
node ./plugins/chappa-core/server.mjs
# Opens at http://127.0.0.1:17777/chappa-core/
```

## Tests

```bash
node --test ./plugins/chappa-core/test.mjs
```
