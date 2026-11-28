---
name: telemetry-ingest
description: "Operate the Telemetry Ingestion plugin in DeepSeek Harness: parse Suricata EVE, Wazuh alerts, Zeek, Linux auth/syslog, and Nginx/Apache logs; run live read-only host telemetry & network socket sweeps; generate SIEM/IDS forwarder configs; and push MITRE-mapped findings directly into Vigil AI SOC."
whenToUse: "Use when the user asks to ingest security logs into Vigil, check this host for suspicious processes or open/outbound network connections, parse Suricata/Wazuh/Zeek/syslog/Nginx logs for attacks, wire a live SIEM/IDS forwarder (Wazuh, Suricata, Fluent Bit, rsyslog, Zeek, Sysmon) into Vigil, or push findings from an investigation into Vigil."
user-invocable: true
disable-model-invocation: false
---

# Live Telemetry Ingestion for Vigil AI SOC

Use the **Telemetry Ingestion plugin** (`@chappa/telemetry-ingest`) to feed real host telemetry, security logs, and live SIEM/IDS webhooks directly into **Vigil AI SOC** (`/api/ingest/ingest-string`). In user-facing replies, refer to it as the **Telemetry Ingestion plugin** rather than raw MCP plumbing.

## 1. Check and Load Tools

Tools are registered under the `mcp__telemetry-ingest__*` namespace:

* If `mcp__telemetry-ingest__load_tools` is in your tool list (`toolLoading: on-demand`), call it first with the exact tool names you need below.
* If `mcp__telemetry-ingest__*` tools are already directly in your tool list (`toolLoading: eager`), call them directly.
* If **no** `mcp__telemetry-ingest__*` tools exist in the session, give the user the one-command install:
  * **Linux / macOS / WSL:** `./plugins/telemetry-ingest/install.sh --profile desktop`
  * **Windows (PowerShell):** `.\plugins\telemetry-ingest\install.ps1 -Profile desktop`
  * **DSH CLI bundle:** `dsh plugin --profile desktop add ./plugins/telemetry-ingest`

## 2. Complete Tool Catalog (8 Tools)

### Log & Alert Detection + Ingestion
* `mcp__telemetry-ingest__ingest_log_file` — parse a local log file (`auto`, `suricata_eve`, `wazuh`, `zeek`, `syslog_auth`, `web_access`, `jsonl`), run built-in detections (SSH brute-force, root logins, unauthorized sudo, SQLi, LFI/path traversal, RCE/Log4Shell, web scanner bursts, Suricata/Wazuh/Zeek alerts), and push findings into Vigil (use `dry_run: true` to preview first).
* `mcp__telemetry-ingest__ingest_raw_logs` — parse raw log lines or JSONL alerts directly from text and optionally push detections to Vigil (`dry_run: true` to preview).
* `mcp__telemetry-ingest__ingest_finding` — push one structured MITRE-tagged finding into Vigil AI SOC.
* `mcp__telemetry-ingest__ingest_batch_findings` — push a batch of correlated findings into Vigil in a single atomic request.

### Live Local Host Telemetry (Read-Only, Zero-Root)
* `mcp__telemetry-ingest__collect_host_telemetry` — inspect listening sockets, exposed `0.0.0.0`/`::` services, established connections, running processes (flags `/tmp` & `/dev/shm` execution, reverse shells, pipe-to-shell, encoded PowerShell), and readable auth logs; set `push_to_vigil: true` to push detected anomalies straight into Vigil.
* `mcp__telemetry-ingest__scan_network_connections` — audit listening ports and active established connections, returning deduplicated `public_remote_ips` ready to pass directly into `mcp__threat-intel__check_blocklists` or `mcp__threat-intel__enrich_ip`.

### Live SIEM Bridge & Health
* `mcp__telemetry-ingest__vigil_ingest_status` — verify live connectivity to Vigil (`/api/health`, total finding count) and check whether the standalone HTTP/UDP `webhook_bridge.mjs` daemon is running.
* `mcp__telemetry-ingest__generate_forwarder_config` — generate copy-paste-ready configs for `wazuh`, `suricata_fluentbit`, `rsyslog`, `zeek`, or `sysmon_vector` pointing at `webhook_bridge.mjs`.

## 3. End-to-End Autonomous Blue-Team Loop

Combine all three cybersecurity plugins cleanly:

1. **Collect / Ingest (`@chappa/telemetry-ingest`):** Run `collect_host_telemetry` or `ingest_log_file(..., dry_run: true)` to detect suspicious network peers, brute-force bursts, IDS alerts, or web attacks.
2. **Enrich (`@chappa/threat-intel`):** Pass any extracted `public_remote_ips`, attacker IPs, domains, or CVEs into `check_blocklists`, `enrich_ip`, `enrich_domain`, or `lookup_cve`.
3. **Push & Escalate (`@chappa/telemetry-ingest` + `@chappa/vigil`):** Push confirmed findings into Vigil via `ingest_log_file` / `ingest_finding`, open or update a MITRE-mapped case with `mcp__vigil__create_case` (or `create_case_from_killchain`), attach IOCs (`mcp__vigil__bulk_add_iocs`), and propose containment (`block_ip`, `isolate_host`, `disable_user`) through `mcp__vigil__create_approval_action` for human review.

## 4. Running the Always-On Live Webhook & Syslog Bridge

For continuous SIEM/IDS streaming into Vigil, advise the user to run:

```sh
node plugins/telemetry-ingest/webhook_bridge.mjs --port 6988 --syslog-udp-port 5514
```

Optional authentication: set `VIGIL_BRIDGE_TOKEN` in the environment (never commit tokens or paste secrets in chat).
