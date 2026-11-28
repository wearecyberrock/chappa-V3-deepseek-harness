---
name: chappa-core
description: Chappa V3 Holographic Command Core for DeepSeek Harness — full DeepSeek native workspace with Panel Mode Switcher, Full Real God's Eye View (3D Cesium), Full Real Vigil AI SOC (FastAPI + Postgres + React), Interactive Streaming Terminal (Ubuntu/WSL/PowerShell), Chappa V2 3D binary Hacker Mask, Assimilis-style JARVIS hologram popups, 315-tool Ops Drawer, and Fish Audio Voice Studio.
---

# Chappa Core (`@chappa/core`)

Use this skill when the user wants **Chappa V3 futuristic holographic visuals**, **Assimilis-style popup hologram outputs** (OSINT/Gmail dossiers, defensive posture checks, interactive Mermaid/SVG diagrams, telemetry charts, floating terminals), **Full Real God's Eye View**, **Full Real Vigil AI SOC**, an **Interactive Streaming Terminal**, the **315-Tool HackingTool & Ops Drawer**, the **3D Binary Hacker Mask**, or **Fish Audio voices** (Ultron, JARVIS, Roamie, or cloned voices) inside DeepSeek Harness.

## MCP Tools (`mcp__chappa-core__*`)

1. **`chappa_summon_hologram`** — Summon a draggable, resizable Assimilis/JARVIS 3D hologram popup (`dossier`, `diagram`, `chart`, `godseye`, `terminal`, `table`, `markdown`, `code`, `html`, `svg`, `image`, `video`, `iframe`, `vigil`).
2. **`chappa_draw_diagram`** — Project an interactive holographic diagram (`graph LR`/`flowchart TD` Mermaid DSL, JSON `{nodes, edges}`, or SVG) with pan/zoom, LR/TD layout switcher, live Split Code editor, and SVG export.
3. **`chappa_lookup_email`** — Perform a passive, read-only DNS/MX/SPF/DMARC and provider OSINT lookup on an email/Gmail address and immediately project a structured Hologram Dossier popup + plot mail infrastructure on Full God's Eye View.
4. **`chappa_godseye_plot`** — Plot geospatial pins and great-circle threat/intel arcs onto Full God's Eye View, fly the real Cesium 3D camera, and optionally switch seamlessly to God's Eye View or open a floating God's Eye hologram popup.
5. **`chappa_switch_view`** — Seamlessly switch between `chat` (full native DeepSeek Harness), `core` (full-bleed 3D Binary Hacker Mask Command Core), `godseye` (Full Real God's Eye View 3D Cesium Globe), `vigil` (Full Real Vigil AI SOC Console), and `terminal` (Interactive Streaming Terminal), open Ops (`openOps: true`), change Mask State (`IDLE`, `RECON`, `ALERT`, `CONTAINED`), or dismiss holograms.
6. **`chappa_open_terminal`** — Open an interactive streaming shell terminal (Ubuntu/Bash PTY, WSL Ubuntu, PowerShell, or CMD) either in the full Terminal tab or as a floating Assimilis Hologram popup, optionally pre-running an initial command.

## Automatic Chat Projection

Even without calling MCP tools, fenced ` ```mermaid `, ` ```diagram `, ` ```svg `, ` ```chart `, and ` ```chappa-holo ` blocks — as well as replies containing emails, IPs, CVEs, or `lat, lon` coordinates — automatically attach **◈ Project Hologram** / **◎ Plot on God's Eye** pills and auto-summon hologram popups when `autoHolo` is enabled.

## HUD Modes & Keyboard Shortcuts

- `Alt+1` — **Full Native DeepSeek Harness** (all native panels, chat, diffs, files, tools, models 100% untouched; click `«` on the floating mode bar to collapse it completely)
- `Alt+C` — Toggle **Full-Bleed 3D Binary Hacker Mask Command Core** (Matrix rain, Assimilis orbital rings, live KPI HUD, 4 orbital quick-launch nodes, futuristic command bar)
- `Alt+G` — Seamlessly switch to **Full Real God's Eye View** (same-origin reverse-proxied photorealistic 3D Cesium globe at `/chappa-core/godseye/` + clickable tactical pin rail + optional Tactical Overlay toggle)
- `Alt+S` — Seamlessly switch to **Full Real Vigil AI SOC** (same-origin reverse-proxied FastAPI + PostgreSQL + React console at `/chappa-core/vigil/cases`)
- `Alt+T` — Seamlessly switch to **Interactive Streaming Terminal** (real PTY stream for Ubuntu/Linux, WSL Ubuntu, PowerShell, CMD)
- `Alt+X` — Open/close **Chappa Ops Drawer** (Runtime Supervisor Start/Restart/Stop, 315-tool HackingTool searchable catalog with 1-click "Run in Terminal", Defensive Posture Check, Vigil Quick Triage, `~/.chappa/modules` hot modules & custom `.obj` mask, and GitHub Releases update checker)
- `Alt+H` — Launch an **Interactive Holographic Diagram**
- `Alt+V` — Open/close **Voice & HUD Studio** (Ultron, JARVIS, Roamie, Fish cloning, STT engine, 6 themes)
- `Alt+M` — Talk (voice-to-text) · `Alt+L` — Hands-Free loop · `Esc` — Dismiss holograms / drawers

## Configuration & Security

- Keys are read from environment variables first (`FISH_AUDIO_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, `CHAPPA_WHISPER_URL`), then from `~/.chappa/voice-config.json` (owner-only `0600`).
- Shared HUD event bus, God's Eye pin store, zero-root PostgreSQL data, logs, and hot modules live under `~/.chappa/` with `0600`/`0700` owner-only permissions. Never ask the user to paste API keys into chat.
