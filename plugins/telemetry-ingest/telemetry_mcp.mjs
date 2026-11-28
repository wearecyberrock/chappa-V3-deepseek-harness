#!/usr/bin/env node
/**
 * Zero-dependency Live Defensive Telemetry Ingestion MCP stdio server (`@chappa/telemetry-ingest`).
 *
 * Bridges real logs, live host telemetry, and SIEM forwarders directly into Vigil AI SOC
 * (`/api/ingest/ingest-string`). All diagnostics go strictly to stderr so stdout remains
 * clean newline-delimited JSON-RPC 2.0.
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

import { collectHostTelemetry, scanNetworkConnections } from './host_collector.mjs';
import { buildVigilFinding, parseTelemetry } from './parsers.mjs';
import { discoverVigilUrl, pushFindingsToVigil } from './webhook_bridge.mjs';

const SERVER_NAME = 'telemetry-ingest';
const SERVER_VERSION = '0.1.0';
const DEFAULT_BRIDGE_URL = (process.env.TELEMETRY_BRIDGE_URL || 'http://127.0.0.1:6988').replace(/\/+$/, '');

function log(message) {
  process.stderr.write(`[telemetry-ingest] ${message}\n`);
}

function generateForwarderConfig(sourceType, bridgeUrl) {
  const base = (bridgeUrl || DEFAULT_BRIDGE_URL).replace(/\/+$/, '');
  const kind = String(sourceType || '').trim().toLowerCase();

  if (kind === 'wazuh') {
    return {
      source: 'wazuh',
      bridge_endpoint: `${base}/webhook/wazuh`,
      start_bridge_cmd: 'node plugins/telemetry-ingest/webhook_bridge.mjs --port 6988',
      ossec_conf_snippet: [
        '<integration>',
        '  <name>custom-vigil</name>',
        `  <hook_url>${base}/webhook/wazuh</hook_url>`,
        '  <level>5</level>',
        '  <alert_format>json</alert_format>',
        '</integration>',
      ].join('\n'),
      notes: 'Place custom-vigil executable in /var/ossec/integrations/custom-vigil (POSTing the alert JSON file to hook_url) and restart wazuh-manager.',
    };
  }
  if (kind === 'suricata_fluentbit' || kind === 'suricata') {
    return {
      source: 'suricata_fluentbit',
      bridge_endpoint: `${base}/webhook/suricata`,
      start_bridge_cmd: 'node plugins/telemetry-ingest/webhook_bridge.mjs --port 6988',
      fluent_bit_conf: [
        '[INPUT]',
        '    Name              tail',
        '    Path              /var/log/suricata/eve.json',
        '    Parser            json',
        '    Tag               suricata.eve',
        '',
        '[OUTPUT]',
        '    Name              http',
        '    Match             suricata.*',
        `    Host              ${new URL(base).hostname}`,
        `    Port              ${new URL(base).port || 6988}`,
        '    URI               /webhook/suricata',
        '    Format            json_lines',
      ].join('\n'),
    };
  }
  if (kind === 'rsyslog' || kind === 'syslog') {
    return {
      source: 'rsyslog',
      bridge_endpoint: `${base}/webhook/syslog`,
      start_bridge_cmd: 'node plugins/telemetry-ingest/webhook_bridge.mjs --port 6988 --syslog-udp-port 5514',
      rsyslog_conf: [
        '# /etc/rsyslog.d/90-vigil-bridge.conf',
        'auth,authpriv.* @127.0.0.1:5514',
      ].join('\n'),
      notes: 'Restart rsyslog (`sudo systemctl restart rsyslog`) to stream live SSH/sudo auth telemetry to the local bridge.',
    };
  }
  if (kind === 'zeek') {
    return {
      source: 'zeek',
      bridge_endpoint: `${base}/webhook/zeek`,
      start_bridge_cmd: 'node plugins/telemetry-ingest/webhook_bridge.mjs --port 6988',
      fluent_bit_conf: [
        '[INPUT]',
        '    Name              tail',
        '    Path              /opt/zeek/logs/current/notice.log,/opt/zeek/logs/current/weird.log',
        '    Parser            json',
        '    Tag               zeek.alerts',
        '',
        '[OUTPUT]',
        '    Name              http',
        '    Match             zeek.*',
        `    Host              ${new URL(base).hostname}`,
        `    Port              ${new URL(base).port || 6988}`,
        '    URI               /webhook/zeek',
        '    Format            json_lines',
      ].join('\n'),
      notes: 'Enable Zeek JSON logs (`@load policy/tuning/json-logs.zeek`) in local.zeek.',
    };
  }
  if (kind === 'sysmon_vector' || kind === 'sysmon') {
    return {
      source: 'sysmon_vector',
      bridge_endpoint: `${base}/webhook/generic`,
      start_bridge_cmd: 'node plugins/telemetry-ingest/webhook_bridge.mjs --port 6988',
      vector_toml: [
        '[sources.win_sysmon]',
        'type = "file"',
        'include = ["C:\\\\ProgramData\\\\Sysmon\\\\sysmon-alerts.jsonl"]',
        '',
        '[sinks.vigil_bridge]',
        'type = "http"',
        'inputs = ["win_sysmon"]',
        `uri = "${base}/webhook/generic"`,
        'encoding.codec = "json"',
      ].join('\n'),
    };
  }

  throw new Error(`Unsupported source_type '${sourceType}'. Supported: wazuh, suricata_fluentbit, rsyslog, zeek, sysmon_vector.`);
}

async function handleVigilIngestStatus(args) {
  const vigil = await discoverVigilUrl(args.vigil_url || '');
  let recentFindingsCount = null;
  if (vigil.healthy) {
    try {
      const res = await fetch(`${vigil.url}/api/v1/findings?limit=1`);
      if (res.ok) {
        const data = await res.json();
        recentFindingsCount = data.total ?? (Array.isArray(data.findings) ? data.findings.length : null);
      }
    } catch (_err) {
      // Optional count query; keep health status intact.
    }
  }

  const bridgeUrl = String(args.bridge_url || DEFAULT_BRIDGE_URL).replace(/\/+$/, '');
  let bridge = { url: bridgeUrl, running: false };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 800);
    const res = await fetch(`${bridgeUrl}/health`, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      bridge = { url: bridgeUrl, running: true, ...(await res.json()) };
    }
  } catch (_err) {
    // Bridge daemon not currently running.
  }

  return {
    vigil: {
      ...vigil,
      total_findings: recentFindingsCount,
    },
    webhook_bridge: bridge,
    supported_log_formats: ['auto', 'suricata_eve', 'wazuh', 'zeek', 'syslog_auth', 'web_access', 'jsonl'],
    supported_forwarder_configs: ['wazuh', 'suricata_fluentbit', 'rsyslog', 'zeek', 'sysmon_vector'],
  };
}

export const TOOLS = [
  {
    name: 'ingest_finding',
    description: 'Push a single structured defensive security finding directly into Vigil AI SOC (/api/ingest/ingest-string) so it appears immediately in Vigil PostgreSQL, mcp__vigil__list_findings, and the Vigil React SOC Console.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Concise finding title' },
        severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low', 'info'], description: 'Finding severity' },
        description: { type: 'string', description: 'Detailed description of the finding' },
        source: { type: 'string', description: 'Telemetry source label (e.g., wazuh, suricata, threat-intel, host-collector)' },
        mitre_techniques: { type: 'array', items: { type: 'string' }, description: 'MITRE ATT&CK technique IDs (e.g., ["T1110.001", "T1078"])' },
        iocs: { type: 'object', description: 'Structured IOCs (src_ip, dst_ip, domain, hostname, hash, username)' },
        raw_data: { type: 'object', description: 'Optional raw alert payload' },
        vigil_url: { type: 'string', description: 'Optional explicit Vigil URL (auto-discovers 6987 or 16987)' },
      },
      required: ['title'],
    },
    handler: async (args) => {
      const finding = buildVigilFinding(args);
      const res = await pushFindingsToVigil([finding], { vigilUrl: args.vigil_url });
      return { finding, ...res };
    },
  },
  {
    name: 'ingest_batch_findings',
    description: 'Push a batch of structured defensive findings into Vigil AI SOC in a single atomic ingestion request.',
    inputSchema: {
      type: 'object',
      properties: {
        findings: { type: 'array', items: { type: 'object' }, description: 'Array of finding objects (title, severity, description, source, mitre_techniques, iocs)' },
        dry_run: { type: 'boolean', description: 'If true, validate and normalize findings without writing to Vigil' },
        vigil_url: { type: 'string', description: 'Optional explicit Vigil URL' },
      },
      required: ['findings'],
    },
    handler: async (args) => {
      const normalized = (Array.isArray(args.findings) ? args.findings : []).slice(0, 200).map((f) => buildVigilFinding(f));
      if (args.dry_run) {
        return { ok: true, dry_run: true, finding_count: normalized.length, findings: normalized };
      }
      return pushFindingsToVigil(normalized, { vigilUrl: args.vigil_url });
    },
  },
  {
    name: 'ingest_log_file',
    description: 'Parse a local security log file (Suricata EVE, Wazuh alerts.json, Zeek JSON, Linux auth.log/secure, Nginx/Apache access logs, or JSONL), run built-in defensive detections, and optionally push findings into Vigil AI SOC.',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: { type: 'string', description: 'Path to the local log file' },
        format: { type: 'string', enum: ['auto', 'suricata_eve', 'wazuh', 'zeek', 'syslog_auth', 'web_access', 'jsonl'], description: 'Log format (default auto)' },
        dry_run: { type: 'boolean', description: 'Preview parsed detections without pushing to Vigil (default false)' },
        max_findings: { type: 'integer', description: 'Cap ingested findings per call (1-200, default 100)' },
        min_wazuh_level: { type: 'integer', description: 'Minimum Wazuh rule level (default 5)' },
        brute_threshold: { type: 'integer', description: 'Failed SSH attempts threshold per IP (default 5)' },
        vigil_url: { type: 'string', description: 'Optional explicit Vigil URL' },
      },
      required: ['file_path'],
    },
    handler: async (args) => {
      const abs = path.resolve(String(args.file_path || ''));
      if (!existsSync(abs)) throw new Error(`Log file not found: ${abs}`);
      const raw = readFileSync(abs, 'utf8');
      const parsed = parseTelemetry(raw, args.format || 'auto', {
        minLevel: args.min_wazuh_level,
        bruteThreshold: args.brute_threshold,
      });
      const limit = Math.max(1, Math.min(Number(args.max_findings || 100) || 100, 200));
      const findings = parsed.findings.slice(0, limit);
      if (args.dry_run || findings.length === 0) {
        return {
          ok: true,
          file: abs,
          dry_run: Boolean(args.dry_run),
          detected_format: parsed.detected_format,
          total_detected: parsed.findings.length,
          truncated: parsed.findings.length > limit,
          findings,
        };
      }
      const pushed = await pushFindingsToVigil(findings, { vigilUrl: args.vigil_url });
      return {
        file: abs,
        detected_format: parsed.detected_format,
        total_detected: parsed.findings.length,
        truncated: parsed.findings.length > limit,
        ...pushed,
      };
    },
  },
  {
    name: 'ingest_raw_logs',
    description: 'Parse pasted or streamed raw log lines (Suricata EVE, Wazuh, Zeek, Linux auth syslog, Nginx/Apache web access, or JSONL), run defensive detections, and push findings into Vigil AI SOC (supports dry_run).',
    inputSchema: {
      type: 'object',
      properties: {
        logs: { type: 'string', description: 'Raw log content or JSONL alerts' },
        format: { type: 'string', enum: ['auto', 'suricata_eve', 'wazuh', 'zeek', 'syslog_auth', 'web_access', 'jsonl'], description: 'Log format (default auto)' },
        dry_run: { type: 'boolean', description: 'Preview parsed detections without writing to Vigil' },
        min_wazuh_level: { type: 'integer', description: 'Minimum Wazuh rule level (default 5)' },
        brute_threshold: { type: 'integer', description: 'Failed SSH attempts threshold per IP (default 5)' },
        vigil_url: { type: 'string', description: 'Optional explicit Vigil URL' },
      },
      required: ['logs'],
    },
    handler: async (args) => {
      const parsed = parseTelemetry(String(args.logs || ''), args.format || 'auto', {
        minLevel: args.min_wazuh_level,
        bruteThreshold: args.brute_threshold,
      });
      if (args.dry_run || parsed.findings.length === 0) {
        return {
          ok: true,
          dry_run: Boolean(args.dry_run),
          detected_format: parsed.detected_format,
          detected_count: parsed.findings.length,
          findings: parsed.findings,
        };
      }
      const pushed = await pushFindingsToVigil(parsed.findings, { vigilUrl: args.vigil_url });
      return {
        detected_format: parsed.detected_format,
        detected_count: parsed.findings.length,
        ...pushed,
      };
    },
  },
  {
    name: 'collect_host_telemetry',
    description: 'Run a read-only zero-root defensive security sweep on the local host (listening ports, exposed services, established public peers, suspicious processes, readable auth logs) and optionally push anomalies into Vigil AI SOC.',
    inputSchema: {
      type: 'object',
      properties: {
        include_auth_logs: { type: 'boolean', description: 'Attempt read-only check of /var/log/auth.log or /var/log/secure (default true)' },
        auth_log_path: { type: 'string', description: 'Optional custom auth log path' },
        push_to_vigil: { type: 'boolean', description: 'If true, push any detected host anomalies straight into Vigil (default false)' },
        vigil_url: { type: 'string', description: 'Optional explicit Vigil URL' },
      },
    },
    handler: async (args) => {
      const snapshot = collectHostTelemetry({
        includeAuthLogs: args.include_auth_logs !== false,
        authLogPath: args.auth_log_path,
      });
      if (args.push_to_vigil && snapshot.findings.length > 0) {
        const pushed = await pushFindingsToVigil(snapshot.findings, { vigilUrl: args.vigil_url });
        return { ...snapshot, vigil_ingest: pushed };
      }
      return snapshot;
    },
  },
  {
    name: 'scan_network_connections',
    description: 'Audit listening sockets, 0.0.0.0/:: exposed ports, and established remote connections on the local host, returning deduplicated public_remote_ips ready for Threat Intelligence enrichment.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => scanNetworkConnections(),
  },
  {
    name: 'vigil_ingest_status',
    description: 'Check live connectivity to Vigil AI SOC (/api/health, total findings) and the optional HTTP/UDP webhook bridge daemon.',
    inputSchema: {
      type: 'object',
      properties: {
        vigil_url: { type: 'string', description: 'Optional explicit Vigil URL' },
        bridge_url: { type: 'string', description: 'Optional webhook bridge URL (default http://127.0.0.1:6988)' },
      },
    },
    handler: handleVigilIngestStatus,
  },
  {
    name: 'generate_forwarder_config',
    description: 'Generate ready-to-deploy SIEM/IDS log forwarder configs connecting Wazuh, Suricata+Fluent Bit, rsyslog, Zeek, or Windows Sysmon+Vector to the Vigil Telemetry Webhook Bridge.',
    inputSchema: {
      type: 'object',
      properties: {
        source_type: { type: 'string', enum: ['wazuh', 'suricata_fluentbit', 'rsyslog', 'zeek', 'sysmon_vector'], description: 'Telemetry source to configure' },
        bridge_url: { type: 'string', description: 'Target webhook bridge URL (default http://127.0.0.1:6988)' },
      },
      required: ['source_type'],
    },
    handler: async (args) => generateForwarderConfig(args.source_type, args.bridge_url),
  },
];

const TOOL_MAP = new Map(TOOLS.map((t) => [t.name, t]));

/**
 * Handle a single JSON-RPC 2.0 MCP message and return a response object (or null for notifications).
 * @param {Record<string, unknown>} msg - Parsed JSON-RPC message.
 * @returns {Promise<Record<string, unknown> | null>}
 */
export async function handleRpcMessage(msg) {
  const { id, method, params = {} } = msg || {};
  const isNotification = id === undefined || id === null;

  try {
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params.protocolVersion || '2025-03-26',
          capabilities: { tools: {} },
          serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
        },
      };
    }
    if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
      return null;
    }
    if (method === 'ping') {
      return isNotification ? null : { jsonrpc: '2.0', id, result: {} };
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
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (err) {
    if (isNotification) return null;
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: err?.message || String(err) },
    };
  }
}

function serveStdio() {
  log(`MCP stdio ready (${TOOLS.length} defensive telemetry ingestion tools)`);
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
