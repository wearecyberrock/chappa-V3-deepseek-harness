# @chappa/vigil — Vigil AI SOC Plugin for DeepSeek Harness

Mounts the full upstream [`wearecyberrock/vigil`](https://github.com/wearecyberrock/vigil) defensive AI Security Operations Center (FastAPI backend, React SOC Console, PostgreSQL case store, and all **35 real MCP tools**) natively inside DeepSeek Harness.

## What You Get

The plugin exposes all 35 live SOC tools from `vigil/tools/mcp/vigil.py` under the `mcp__vigil__*` namespace:

* **Findings & Alert Triage (3):** `list_findings`, `get_finding`, `dismiss_finding`
* **Threat Hunts & MITRE ATT&CK Telemetry (3):** `list_completed_hunts`, `replay_hunt`, `get_technique_rollup`
* **Incident Cases & Kill Chains (9):** `list_cases`, `get_case`, `create_case`, `update_case`, `create_case_from_killchain`, `add_finding_to_case`, `remove_finding_from_case`, `bulk_add_findings_to_case`, `link_related_cases`
* **Investigation Journal, Evidence, IOCs, Tasks & Collaboration (13):** `add_case_activity`, `add_case_timeline_entry`, `add_case_mitre_techniques`, `add_resolution_step`, `add_case_evidence`, `add_case_ioc`, `bulk_add_iocs`, `get_case_iocs`, `add_case_task`, `update_case_task`, `get_case_tasks`, `add_case_comment`, `get_case_comments`
* **Escalation & Closure (2):** `escalate_case`, `close_case`
* **Human-in-the-Loop Containment Approval Queue (5):** `create_approval_action` (`isolate_host`, `block_ip`, `block_domain`, `quarantine_file`, `disable_user`, `custom`), `list_approval_actions`, `get_approval_action`, `approve_action`, `reject_action`

The self-bootstrapping launcher (`vigil_mcp.mjs`) automatically reuses an existing PostgreSQL cluster (including Chappa V2's zero-root `127.0.0.1:15432`) or starts a zero-root local PostgreSQL cluster + optional Redis, reuses or boots the Vigil React SOC Web Console in the background (`http://127.0.0.1:6987` or Chappa V2's `http://127.0.0.1:16987`), and serves `tools/mcp/vigil.py` over clean stdio JSON-RPC.

## Quick Install

### Option A — One-command setup (builds Vigil `.venv` + React console + registers profile)

**Linux / macOS / WSL:**
```sh
chmod +x plugins/vigil/install.sh
./plugins/vigil/install.sh --profile desktop
```

**Windows (PowerShell):**
```powershell
.\plugins\vigil\install.ps1 -Profile desktop
```

### Option B — Native DeepSeek Harness bundle (`dsh plugin add`)

First build the `app` submodule (`./plugins/vigil/install.sh --profile desktop` or install `.venv` inside `plugins/vigil/app`), then register the bundle directly:

```sh
dsh plugin --profile desktop add ./plugins/vigil
```

`index.js` resolves `vigil_mcp.mjs` relative to the bundle directory automatically (no path rewriting needed) and registers the server on `ctx.mcpManager`, the packaged **`vigil` skill** (`skills/vigil/SKILL.md`) on `ctx.skills`, and defensive SOC model guidance on `ctx.systemPrompt`.

### Option C — Connect to a remote Vigil server over Streamable HTTP (`/mcp`)

If Vigil is already hosted on a dedicated SOC server with `VIGIL_MCP_ENABLED=true`, configure `mcpUrl` (and set `VIGIL_MCP_TOKEN` in your environment) in `cordis.patch.yml` so DeepSeek Harness connects directly via `streamable-http` without a local Python checkout:

```yaml
- insert:
    - id: vigil
      name: '@chappa/vigil'
      config:
        toolLoading: on-demand
        mcpUrl: https://vigil.example.com/mcp
```

### Built-In DeepSeek Skill (`/vigil`)

The skill teaches DeepSeek Harness how to triage findings, run structured incident investigations, enforce human-in-the-loop containment approval rules, and route all 35 Vigil SOC tools. It is discovered automatically through three paths:

1. **Repo-level auto-discovery:** `.dsh/skills/vigil/SKILL.md` (loaded automatically by `dsh-skill-filesystem` whenever DeepSeek Harness runs in this repo).
2. **Plugin-bundled provider:** `plugins/vigil/skills/vigil/SKILL.md` registered on `ctx.skills` when installed via `dsh plugin add ./plugins/vigil`.
3. **User-global install:** `install.sh` and `install.ps1` copy `SKILL.md` into `$DSH_HOME/skills/vigil/SKILL.md` so `/vigil` works in every workspace.

## Configuration (`cordis.patch.yml`)

| Option | Default | Description |
| --- | --- | --- |
| `toolLoading` | `on-demand` | `on-demand` keeps the prompt lean and loads tools via `mcp__vigil__load_tools`; set `eager` to expose all 35 tools on every turn. |
| `autoStart` | `true` | Auto-start zero-root local PostgreSQL (`127.0.0.1:15432`) and optional Redis (`127.0.0.1:16379`) when available. |
| `autoStartWeb` | `true` | Auto-start (or reuse) the Vigil FastAPI + React SOC Web Console in the background alongside stdio MCP. |
| `host` | `127.0.0.1` | Loopback bind host for the auto-started Vigil Web Console. |
| `port` | `6987` | Port for the auto-started Vigil Web Console (automatically reuses Chappa V2's `16987` if running). |
| `apiBase` | `""` | Explicit running Vigil console URL (e.g. `http://127.0.0.1:16987`). |
| `mcpUrl` | `""` | Optional remote Vigil Streamable HTTP `/mcp` URL; bypasses local stdio launch when set. |
| `mcpToken` | `""` | Optional Bearer token for `mcpUrl` (prefer setting `VIGIL_MCP_TOKEN` in environment instead of YAML). |
| `appDir` | `""` | Explicit path to a `wearecyberrock/vigil` checkout (defaults to `./app`, or a prebuilt sibling checkout). |
| `pythonBin` | `""` | Explicit path to Vigil's `.venv` Python binary. |
| `pgHost` / `pgPort` / `pgDb` / `pgUser` / `pgPassword` | auto | Optional explicit PostgreSQL connection overrides (otherwise auto-discovers `127.0.0.1:15432` or `5432`). |
| `redisUrl` | `""` | Optional explicit Redis URL (`redis://127.0.0.1:16379/0`); Vigil works without Redis using in-memory fallback. |
| `devMode` | `true` | Local desktop `DEV_MODE` flag for Vigil's local Postgres/console bootstrap. |
| `startupTimeoutMs` | `90000` | Timeout for initial MCP startup and tool discovery. |

## Prerequisites & Optional Integrations

* **Local mode:** Python 3.11+, Node.js 22+, and PostgreSQL 15+ (`apt install postgresql` or `brew install postgresql@16`; no Docker or root privileges needed at runtime). Redis is optional.
* **SIEM / EDR / LLM Integrations:** Configure Elastic, Splunk, Wazuh, CrowdStrike, Microsoft Sentinel, VirusTotal, or LLM provider keys inside the Vigil Web Console Settings (`http://127.0.0.1:6987`) or `plugins/vigil/app/.env`. Never commit secrets to git.

## Try It

Restart DeepSeek Harness and ask:
* *"Triage open Vigil security findings, check the ATT&CK technique rollup, and summarize the highest-risk activity."*
* *"Open a Vigil incident case for suspicious RDP lateral movement from 192.168.50.14, add the IOCs and MITRE techniques T1078 and T1021.001, and queue a host isolation approval action for human review."*
* *"List all pending containment approval actions in Vigil and show their supporting evidence."*

## Testing

```sh
node --test plugins/vigil/test.mjs
```

## Licence & Attribution

This plugin wraps [`wearecyberrock/vigil`](https://github.com/wearecyberrock/vigil) (Apache-2.0 Licence, DeepTempo / Vigil). Upstream `LICENSE` remains unmodified inside `plugins/vigil/app/`.
