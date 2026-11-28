---
name: chappa-core
description: Chappa V3 Holographic Command Core for DeepSeek Harness — Chappa V2 3D binary Hacker Mask, Assimilis-style JARVIS hologram popups (OSINT/Gmail dossiers, interactive Mermaid/SVG diagrams, telemetry charts), seamless God's Eye View & Vigil SOC workspace switching, Fish Audio Voice Studio (Ultron, JARVIS, Roamie), and Talk loop.
---

# Chappa Core (`@chappa/core`)

Use this skill when the user wants **Chappa V2/V3 futuristic holographic visuals**, **Assimilis-style popup hologram outputs** (such as an OSINT/Gmail dossier, interactive diagram, or telemetry chart), **seamless God's Eye View / Vigil SOC switching**, the **3D Binary Hacker Mask**, **Fish Audio voices** (Ultron, JARVIS, Roamie, or cloned voices), or the **Voice Studio / Talk loop** inside DeepSeek Harness.

## MCP Tools (`mcp__chappa-core__*`)

1. **`chappa_summon_hologram`** — Summon a draggable, resizable Assimilis/JARVIS 3D hologram popup (`dossier`, `diagram`, `chart`, `godseye`, `table`, `markdown`, `code`, `html`, `svg`, `image`, `video`, `iframe`, `vigil`).
2. **`chappa_draw_diagram`** — Project an interactive holographic diagram (`graph LR`/`flowchart TD` Mermaid DSL, JSON `{nodes, edges}`, or SVG) with pan/zoom, LR/TD layout switcher, live Split Code editor, and SVG export.
3. **`chappa_lookup_email`** — Perform a passive, read-only DNS/MX/SPF/DMARC and provider OSINT lookup on an email/Gmail address and immediately project a structured Hologram Dossier popup + plot mail infrastructure on God's Eye View.
4. **`chappa_godseye_plot`** — Plot geospatial pins and great-circle threat/intel arcs onto God's Eye View, fly the camera, and optionally switch seamlessly to God's Eye View or open a floating God's Eye hologram popup.
5. **`chappa_switch_view`** — Seamlessly switch between `core` (full-bleed 3D Binary Hacker Mask Command Core), `chat` (DeepSeek Harness chat + floating dock), `godseye` (God's Eye View 3D Globe), and `vigil` (Vigil AI SOC), change Mask State (`IDLE`, `RECON`, `ALERT`, `CONTAINED`), or dismiss holograms.

## Automatic Chat Projection

Even without calling MCP tools, fenced ` ```mermaid `, ` ```diagram `, ` ```svg `, ` ```chart `, and ` ```chappa-holo ` blocks — as well as replies containing emails, IPs, CVEs, or `lat, lon` coordinates — automatically attach **◈ Project Hologram** / **◎ Plot on God's Eye** pills and auto-summon hologram popups when `autoHolo` is enabled.

## HUD Modes & Keyboard Shortcuts

- `Alt+C` — Toggle **Full-Bleed 3D Binary Hacker Mask Command Core** (Matrix rain, Assimilis orbital rings, live KPI HUD, 4 orbital quick-launch nodes, futuristic command bar)
- `Alt+G` — Seamlessly switch to **God's Eye View** (3D Holographic Tactical Globe + live Cesium server bridge + clickable pin rail)
- `Alt+S` — Seamlessly switch to **Vigil AI SOC**
- `Alt+H` — Launch an **Interactive Holographic Diagram**
- `Alt+V` — Open/close **Voice & HUD Studio** (Ultron, JARVIS, Roamie, Fish cloning, STT engine, 6 themes including Chappa Crimson, Cyber Cyan, Assimilis Violet, Matrix Green, Quiet Graphite)
- `Alt+M` — Talk (voice-to-text) · `Alt+L` — Hands-Free back-and-forth loop · `Esc` — Dismiss holograms / close overlay

## Configuration & Security

- Keys are read from environment variables first (`FISH_AUDIO_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, `CHAPPA_WHISPER_URL`), then from `~/.chappa/voice-config.json` (owner-only `0600`).
- Shared HUD event bus and God's Eye pin store live in `~/.chappa/` with `0600` owner-only permissions. Never ask the user to paste API keys into chat.
