# @chappa/telemetry-ingest — Live Telemetry Ingestion Plugin for DeepSeek Harness & Vigil AI SOC

Zero-dependency Node.js 22 plugin that connects real security telemetry into **Vigil AI SOC** (`/api/ingest/ingest-string`) and gives DeepSeek Harness **8 live ingestion, detection, and host telemetry tools** plus a standalone **HTTP Webhook & UDP Syslog Bridge**.

## What You Get

### 8 MCP Tools (`mcp__telemetry-ingest__*`)
| Tool | Purpose |
| --- | --- |
| `ingest_finding` | Push a single MITRE-mapped defensive finding into Vigil AI SOC |
| `ingest_batch_findings` | Push a batch of findings into Vigil atomically |
| `ingest_log_file` | Parse Suricata EVE, Wazuh, Zeek, Linux `auth.log`/`secure`, Nginx/Apache access logs, or JSONL and ingest detections into Vigil (`dry_run` supported) |
| `ingest_raw_logs` | Parse raw log text/JSONL, detect attacks/brute-force, and ingest into Vigil |
| `collect_host_telemetry` | Read-only zero-root host sweep (listening/exposed ports, public remote peers, suspicious processes, readable auth logs) with optional `push_to_vigil: true` |
| `scan_network_connections` | Audit sockets and return deduplicated `public_remote_ips` for `@chappa/threat-intel` |
| `vigil_ingest_status` | Verify live Vigil `/api/health`, finding count, and webhook bridge status |
| `generate_forwarder_config` | Generate production forwarder configs for Wazuh, Suricata+Fluent Bit, rsyslog, Zeek, and Windows Sysmon+Vector |

### Standalone Always-On Webhook & Syslog Bridge (`webhook_bridge.mjs`)
Receive live real-time alerts from SIEM/IDS/log forwarders and stream them directly into Vigil:

```sh
node plugins/telemetry-ingest/webhook_bridge.mjs --port 6988 --syslog-udp-port 5514
```

Endpoints:
* `GET /health`
* `POST /webhook/wazuh`
* `POST /webhook/suricata`
* `POST /webhook/zeek`
* `POST /webhook/syslog`
* `POST /webhook/web`
* `POST /webhook/generic`

Set `VIGIL_BRIDGE_TOKEN` to require `Authorization: Bearer <token>` (or `X-Bridge-Token`) on all webhook POST requests.

## Quick Install

Zero build step required:

```sh
./plugins/telemetry-ingest/install.sh --profile desktop
# or native DSH bundle:
dsh plugin --profile desktop add ./plugins/telemetry-ingest
```

Windows (PowerShell):
```powershell
.\plugins\telemetry-ingest\install.ps1 -Profile desktop
```

## Testing

```sh
node --test plugins/telemetry-ingest/test.mjs
```
