# Chappa V3 — Desktop User Guide (Full DeepSeek Harness Edition)

**Chappa V3** is Agentsar / Cyberrock's full local-first cybersecurity and autonomous engineering workstation built directly on **DeepSeek Harness**. You can replace plain DeepSeek Desktop with Chappa V3 and keep **100% of native DeepSeek Harness features** alongside **Full God's Eye View (3D Cesium)**, **Full Vigil AI SOC**, an **Interactive Streaming Terminal (Ubuntu / WSL / PowerShell)**, **Assimilis 3D Hologram Popups**, a **315-Tool HackingTool Ops Drawer**, and the **Fish Audio Voice Studio**.

---

## 1. Windows Quick Start (Auto-Updating Setup.exe)

1. Download **`Chappa-V3-Setup-3.0.0.exe`** from the [Agentsar Software Hub](https://agentsar.com/#chappa-v3) or [GitHub Releases](https://github.com/wearecyberrock/chappa-V3-deepseek-harness/releases).
2. Double-click the installer (zero Node.js or Docker required — portable Node 24 + Full DeepSeek Harness + pre-built God's Eye View 3D Cesium are bundled inside).
3. Launch **Chappa V3** from your Desktop or Start Menu.
4. **Updating later:** Chappa V3 checks GitHub Releases automatically on launch (and via **Chappa V3 -> Check for Updates...** or the **Ops -> Runtime** drawer). Run any newer `Chappa-V3-Setup-*.exe` right over your existing install — your DeepSeek sessions (`~/.dsh`), Voice keys, Vigil PostgreSQL database, and custom `~/.chappa/modules` are preserved automatically.

### Using Ubuntu (WSL) on Windows
If you already have **Ubuntu (WSL)** installed on your Windows desktop:
- Open the **Terminal** tab (`Alt+T`) and select **Ubuntu / WSL Bash** from the shell selector for a full interactive Ubuntu PTY streamed directly inside Chappa V3.
- You can also switch between **Ubuntu / WSL**, **PowerShell**, and **CMD** tabs side by side, or pop any terminal out into a draggable Assimilis Hologram window.

---

## 2. Native Ubuntu / Linux 1-Command Install

On Ubuntu 22.04 / 24.04 (native Linux or inside WSL):

```bash
git clone --recursive https://github.com/wearecyberrock/chappa-V3-deepseek-harness.git
cd chappa-V3-deepseek-harness
./install-chappa-v3.sh
```

The installer automatically:
- Initializes both real upstream submodules (`plugins/gods-eye-view/app` and `plugins/vigil/app`).
- Builds the full photorealistic 3D Cesium **God's Eye View** globe and MCP panel.
- Creates the Python `.venv` and builds the full **Vigil AI SOC** React console.
- Installs all 6 Chappa V3 plugins and skills into `~/.dsh`.

---

## 3. Panel Mode Switcher & Full DeepSeek Functions

Chappa V3 never removes or breaks native DeepSeek Harness UI. Use the collapsible top bar (or hotkeys) to switch seamlessly at any time:

| Mode | Shortcut | What It Opens |
|---|---|---|
| **DeepSeek** | `Alt+1` | **100% Native DeepSeek Harness** (all chats, sessions, file explorer, diffs, models, settings, native tools). Click **`«`** on the mode bar to collapse it to a tiny corner pill. |
| **3D Core** | `Alt+C` | Full-bleed Chappa V2/V3 3D Binary Hacker Mask command stage with Matrix rain, live service KPIs, 4 orbital quick-launch nodes, and futuristic command bar. |
| **God's Eye** | `Alt+G` | **Full Real God's Eye View** (photorealistic 3D Cesium globe, 30 spatial intel feeds, live pin plotting, smooth `chappa:flyTo` camera flights, plus optional Tactical Overlay toggle). |
| **Vigil SOC** | `Alt+S` | **Full Real Vigil AI SOC** (FastAPI + zero-root PostgreSQL 16 + optional Redis + React SOC Console with Cases, Triage Queue, Agents & Workflows, and 35 MCP tools). |
| **Terminal** | `Alt+T` | **Interactive Streaming Terminal** (real PTY over SSE for Ubuntu/Bash, WSL Ubuntu, PowerShell, CMD) with ANSI color output, Ctrl+C, multi-tab sessions, and 1-click launch from the 315-tool catalog. |
| **Ops** | `Alt+X` | Slide-over **Chappa V3 Ops Drawer**: Local Runtime Supervisor (Start/Restart/Stop), **315-Tool Security Catalog** with "Run in Terminal", Defensive Posture Check (DNS/TLS/Headers), Gmail/Email OSINT Lookup, Vigil Quick Triage, `~/.chappa/modules` hot modules / custom `.obj` 3D mask, and Update Checker. |
| **Diagrams** | `Alt+H` | Interactive Holographic Diagram popup (Mermaid / JSON / SVG with pan, zoom, LR/TD layout toggle, live split code editor, and SVG export). |
| **Voice Studio** | `Alt+V` | Fish Audio TTS (**Ultron**, **JARVIS**, **Roamie**, custom & cloned voices), `edge-tts` / browser fallback, Talk-to-Text (`Alt+M`), Hands-Free loop (`Alt+L`), and 6 themes. |

---

## 4. Assimilis Hologram Popups

Type natural requests in DeepSeek chat or the 3D Core command bar:
- **`Look up info on user@gmail.com`** -> Runs passive DNS/MX/SPF/DMARC & Gravatar OSINT and projects an **Assimilis Hologram Dossier** popup + plots infrastructure on **Full God's Eye View**.
- **`Posture check github.com`** -> Inspects DNS, TLS certificate chain, HSTS, CSP, XFO, XCTO and projects a graded Hologram Dossier.
- **`Draw attack kill-chain diagram`** -> Projects a draggable, zoomable holographic Mermaid/SVG diagram with Split Code Editor.
- **`Open terminal popup`** -> Summons an interactive streaming Ubuntu/WSL/PowerShell terminal inside a movable hologram window.

---

## 5. Switch models: DeepSeek, Local AI, Antigravity

Open the model picker in the chat bar (bottom right of the message box). It lists every provider Chappa has:

- **DeepSeek**: sign in, or add your DeepSeek API key in **Settings → Models**.
- **Local AI (Ollama / Abliterated)**: models on this PC. A model marked **not installed** needs Ollama and a download:
  open **⬇ Local AI** in the Chappa bar, which scans your hardware, installs Ollama and downloads the best fit.
- **Antigravity (Shared)**: your signed-in Antigravity CLI, an Antigravity token or a Gemini key (the **Antigravity**
  button in the Chappa bar).

The model you pick becomes the default for new chats. The **access mode** next to it (Read only, Workspace write,
Full access) controls what the agent may do without asking.

## 6. Let other agents drive Chappa (MCP)

Chappa ships a small MCP server, `chappa-agent`. Any agent that speaks MCP (Claude Code, Codex, OpenCode, Hermes or
Assimilis) can add it and hand Chappa tasks:

- `chappa_task`: Chappa does one task with all its plugins and returns its answer. It uses the model picked in Chappa,
  or the `model` you pass (`deepseek-official/deepseek-chat`, `chappa-local/huihui_ai/qwen3-abliterated:8b`,
  `antigravity/gemini-2.5-pro`). Pass the returned `session_id` to continue the same Chappa conversation, and
  `permission_mode` (for example `read-only`) to limit what it may do.
- `chappa_status`: whether Chappa is installed, and which model it will use.

Start Chappa V3 once first: it writes `~/.chappa/chappa-runtime.json`, which tells the server where Chappa is.

**Claude Code** (Windows; one command):

```powershell
claude mcp add chappa -- "C:\Program Files\Chappa V3\resources\node\node.exe" "C:\Program Files\Chappa V3\resources\dsh\node_modules\@chappa\core\agent_mcp.mjs"
```

**Any other MCP client** (JSON config):

```json
{
  "mcpServers": {
    "chappa": {
      "command": "C:\\Program Files\\Chappa V3\\resources\\node\\node.exe",
      "args": ["C:\\Program Files\\Chappa V3\\resources\\dsh\\node_modules\\@chappa\\core\\agent_mcp.mjs"]
    }
  }
}
```

**Assimilis:** add the same command under **Settings → Key vault and MCP servers**; every Assimilis agent then has
`chappa_task`.

## 7. Connect ARTEX (autonomous pentest engine)

[ARTEX](https://github.com/wearecyberrock/ARTEX) is a separate self-hosted pentesting platform (its own app, Docker,
database and AGPL licence). Chappa does not include it; Chappa **connects** to your own ARTEX and can drive it.

1. Run ARTEX (see its own README) and note its URL, e.g. `http://127.0.0.1:8899`, and the `ARTEX` admin password.
2. Tell Chappa where it is. Either set environment variables before Chappa starts:
   - `ARTEX_URL`, `ARTEX_PASSWORD` (or `ARTEX_TOKEN` for a pre-made token)
   - or write `~/.chappa/artex.json` (keep it private, `0600`):

```json
{ "url": "http://127.0.0.1:8899", "password": "your-artex-admin-password" }
```

The agent always knows about ARTEX: ask it "is ARTEX connected?" and it runs `artex_status`, which tells you whether
it is reachable and, if not, how to connect it. Once connected, the DeepSeek agent (and any other agent you connect
ARTEX to) can use:
- `artex_start_pentest` — give ARTEX a goal and the authorized scope; it plans and runs a real pentest.
- `artex_task` / `artex_findings` — watch it and read the vulnerabilities and their evidence.
- `artex_control` — pause, resume or stop.

**Only test targets you are authorized to test.** State the authorized scope in the goal. ARTEX enforces its own scope
rules, approval gates and budgets; Chappa only sends it the goal and reads the results.

## 8. Data & Privacy Locations

- **DeepSeek Harness profile & sessions:** `~/.dsh/`
- **Chappa V3 config, voice keys (`0600`), zero-root PostgreSQL (`15432`), logs, and hot modules / custom `.obj` masks:** `~/.chappa/`
- **Where other agents find Chappa:** `~/.chappa/chappa-runtime.json` (paths only, no keys).
- **ARTEX connection** (if used): `~/.chappa/artex.json` (your ARTEX URL and admin password; keep it `0600`).
- All keys stay strictly on your local machine and are never transmitted except directly to the provider you configure.
