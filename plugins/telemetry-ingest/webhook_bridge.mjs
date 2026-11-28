#!/usr/bin/env node
/**
 * Live HTTP Webhook & optional UDP Syslog Telemetry Bridge for Vigil AI SOC.
 *
 * Accepts live alerts from:
 *   - POST /webhook/wazuh     (Wazuh integrator webhooks)
 *   - POST /webhook/suricata  (Suricata EVE JSON via Fluent Bit / Filebeat / Vector)
 *   - POST /webhook/syslog    (Raw syslog / auth.log / Nginx lines)
 *   - POST /webhook/generic   (Generic JSON / JSONL alerts — Splunk, Elastic, Cloudflare, etc.)
 *   - GET  /health            (Bridge & target Vigil status + counters)
 *   - Optional UDP Syslog listener (`--syslog-udp-port 5514`)
 *
 * Normalizes every event into Vigil's canonical schema with MITRE ATT&CK mapping and
 * forwards it directly to Vigil's `POST /api/ingest/ingest-string` endpoint.
 */

import dgram from 'node:dgram';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseTelemetry } from './parsers.mjs';

const DEFAULT_VIGIL_CANDIDATES = [
  'http://127.0.0.1:6987',
  'http://127.0.0.1:16987',
];

function log(message) {
  process.stderr.write(`[telemetry-bridge] ${message}\n`);
}

async function probeHealth(baseUrl, timeoutMs = 1000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, status: res.status };
    const data = await res.json().catch(() => ({}));
    return { ok: true, status: res.status, health: data };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Discover a live Vigil AI SOC HTTP base URL (`explicitUrl` -> `VIGIL_API_BASE` -> `6987` -> Chappa `16987`).
 * @param {string} [explicitUrl] - Optional configured Vigil URL.
 * @returns {Promise<{ url: string, healthy: boolean, health?: Record<string, unknown>, error?: string }>}
 */
export async function discoverVigilUrl(explicitUrl = '') {
  const configured = (explicitUrl || process.env.VIGIL_API_BASE || process.env.VIGIL_URL || '').trim().replace(/\/+$/, '');
  const candidates = configured ? [configured] : DEFAULT_VIGIL_CANDIDATES;

  for (const url of candidates) {
    const probe = await probeHealth(url, 1000);
    if (probe.ok) {
      return { url, healthy: true, health: probe.health };
    }
  }
  const fallback = candidates[0];
  return {
    url: fallback,
    healthy: false,
    error: `Vigil HTTP API not reachable at ${candidates.join(' or ')}. Start Vigil (or Chappa V2) or set VIGIL_API_BASE.`,
  };
}

/**
 * Push an array of Vigil-compatible findings to Vigil's `/api/ingest/ingest-string` endpoint.
 * @param {Record<string, unknown>[]} findings - Normalized findings.
 * @param {{ vigilUrl?: string, authToken?: string, timeoutMs?: number }} [opts] - Delivery options.
 * @returns {Promise<Record<string, unknown>>}
 */
export async function pushFindingsToVigil(findings, opts = {}) {
  if (!Array.isArray(findings) || findings.length === 0) {
    return { ok: true, ingested: 0, message: 'No findings to ingest' };
  }

  const target = await discoverVigilUrl(opts.vigilUrl || '');
  if (!target.healthy) {
    return { ok: false, vigil_url: target.url, error: target.error };
  }

  const body = new URLSearchParams({
    data: JSON.stringify({ findings }),
    format: 'json',
    data_type: 'finding',
  }).toString();

  const headers = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Accept: 'application/json',
  };
  const token = (opts.authToken || process.env.VIGIL_API_TOKEN || '').trim();
  if (token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs || 10_000);
  try {
    const res = await fetch(`${target.url}/api/ingest/ingest-string`, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal,
    });
    const text = await res.text();
    const parsed = text.trim() ? JSON.parse(text) : {};
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        vigil_url: target.url,
        error: parsed.detail || text.slice(0, 300),
      };
    }
    return {
      ok: true,
      vigil_url: target.url,
      sent_count: findings.length,
      finding_ids: findings.map((f) => f.id),
      stats: parsed,
    };
  } catch (err) {
    return {
      ok: false,
      vigil_url: target.url,
      error: err?.message || String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

function readRequestBody(req, maxBytes = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error(`Payload exceeds ${maxBytes} bytes`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function checkBridgeAuth(req, expectedToken) {
  if (!expectedToken) return true;
  const auth = String(req.headers.authorization || '');
  if (auth === `Bearer ${expectedToken}`) return true;
  if (String(req.headers['x-bridge-token'] || '') === expectedToken) return true;
  return false;
}

/**
 * Create the live HTTP Webhook (+ optional UDP Syslog) Telemetry Bridge server.
 * @param {{
 *   host?: string,
 *   port?: number,
 *   vigilUrl?: string,
 *   bridgeToken?: string,
 *   syslogUdpPort?: number,
 *   dryRun?: boolean,
 * }} [opts]
 * @returns {{
 *   server: import('node:http').Server,
 *   udpSocket: import('node:dgram').Socket | null,
 *   stats: Record<string, number>,
 *   start: () => Promise<{ url: string, port: number, udpPort: number | null }>,
 *   close: () => Promise<void>,
 * }}
 */
export function createBridgeServer(opts = {}) {
  const host = opts.host || '127.0.0.1';
  const port = opts.port ?? 6988;
  const vigilUrl = opts.vigilUrl || '';
  const bridgeToken = opts.bridgeToken ?? (process.env.VIGIL_BRIDGE_TOKEN || '').trim();
  const syslogUdpPort = Number(opts.syslogUdpPort || 0) || 0;
  const dryRun = Boolean(opts.dryRun);

  const stats = {
    requests_total: 0,
    findings_parsed: 0,
    findings_ingested: 0,
    errors_total: 0,
  };

  const routeFormatMap = {
    '/webhook/wazuh': 'wazuh',
    '/webhook/suricata': 'suricata_eve',
    '/webhook/zeek': 'zeek',
    '/webhook/syslog': 'syslog_auth',
    '/webhook/web': 'web_access',
    '/webhook/generic': 'auto',
    '/webhook': 'auto',
  };

  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    const sendJson = (status, obj) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj, null, 2));
    };

    if (req.method === 'GET' && urlPath === '/health') {
      const vigil = await discoverVigilUrl(vigilUrl);
      sendJson(200, {
        status: 'ok',
        service: 'vigil-telemetry-bridge',
        dry_run: dryRun,
        auth_enabled: Boolean(bridgeToken),
        vigil,
        stats,
      });
      return;
    }

    const format = routeFormatMap[urlPath];
    if (req.method !== 'POST' || !format) {
      sendJson(404, { error: 'Not Found', endpoints: ['GET /health', ...Object.keys(routeFormatMap).map((p) => `POST ${p}`)] });
      return;
    }

    if (!checkBridgeAuth(req, bridgeToken)) {
      sendJson(401, { error: 'Unauthorized: invalid or missing bridge token' });
      return;
    }

    stats.requests_total += 1;
    try {
      const raw = await readRequestBody(req);
      const parsed = parseTelemetry(raw, format);
      stats.findings_parsed += parsed.findings.length;

      if (dryRun || parsed.findings.length === 0) {
        sendJson(200, {
          ok: true,
          dry_run: dryRun,
          detected_format: parsed.detected_format,
          findings_parsed: parsed.findings.length,
          findings: parsed.findings,
        });
        return;
      }

      const pushed = await pushFindingsToVigil(parsed.findings, { vigilUrl });
      if (!pushed.ok) {
        stats.errors_total += 1;
        sendJson(502, { ok: false, detected_format: parsed.detected_format, findings_parsed: parsed.findings.length, error: pushed.error });
        return;
      }
      stats.findings_ingested += Number(pushed.stats?.findings_imported ?? parsed.findings.length);
      sendJson(200, {
        ok: true,
        detected_format: parsed.detected_format,
        findings_parsed: parsed.findings.length,
        vigil_url: pushed.vigil_url,
        stats: pushed.stats,
      });
    } catch (err) {
      stats.errors_total += 1;
      sendJson(400, { ok: false, error: err?.message || String(err) });
    }
  });

  let udpSocket = null;
  if (syslogUdpPort > 0) {
    udpSocket = dgram.createSocket('udp4');
    udpSocket.on('message', async (buf) => {
      const line = buf.toString('utf8').replace(/^<\d+>/, '').trim();
      if (!line) return;
      const parsed = parseTelemetry(line, 'auto');
      if (parsed.findings.length > 0 && !dryRun) {
        stats.findings_parsed += parsed.findings.length;
        const pushed = await pushFindingsToVigil(parsed.findings, { vigilUrl });
        if (pushed.ok) stats.findings_ingested += parsed.findings.length;
        else stats.errors_total += 1;
      }
    });
  }

  return {
    server,
    udpSocket,
    stats,
    async start() {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => resolve());
      });
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      let boundUdp = null;
      if (udpSocket) {
        await new Promise((resolve, reject) => {
          udpSocket.once('error', reject);
          udpSocket.bind(syslogUdpPort, host, () => resolve());
        });
        boundUdp = udpSocket.address().port;
      }
      return { url: `http://${host}:${boundPort}`, port: boundPort, udpPort: boundUdp };
    },
    async close() {
      if (udpSocket) {
        await new Promise((resolve) => udpSocket.close(() => resolve()));
      }
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

function parseCli(argv) {
  const out = {
    host: (process.env.VIGIL_BRIDGE_HOST || '127.0.0.1').trim(),
    port: Number(process.env.VIGIL_BRIDGE_PORT || 6988) || 6988,
    vigilUrl: (process.env.VIGIL_API_BASE || '').trim(),
    bridgeToken: (process.env.VIGIL_BRIDGE_TOKEN || '').trim(),
    syslogUdpPort: Number(process.env.VIGIL_SYSLOG_UDP_PORT || 0) || 0,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--host' && argv[i + 1]) out.host = argv[++i];
    else if (arg === '--port' && argv[i + 1]) out.port = Number(argv[++i]);
    else if (arg === '--vigil-url' && argv[i + 1]) out.vigilUrl = argv[++i];
    else if (arg === '--token' && argv[i + 1]) out.bridgeToken = argv[++i];
    else if (arg === '--syslog-udp-port' && argv[i + 1]) out.syslogUdpPort = Number(argv[++i]);
    else if (arg === '--dry-run') out.dryRun = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseCli(process.argv.slice(2));
  const bridge = createBridgeServer(opts);
  bridge.start().then(({ url, udpPort }) => {
    log(`listening on ${url} (endpoints: /webhook/wazuh, /webhook/suricata, /webhook/zeek, /webhook/syslog, /webhook/web, /webhook/generic)`);
    if (udpPort) log(`UDP syslog listener active on ${opts.host}:${udpPort}`);
    process.once('SIGINT', () => bridge.close().then(() => process.exit(0)));
    process.once('SIGTERM', () => bridge.close().then(() => process.exit(0)));
  }).catch((err) => {
    log(`fatal: ${err?.message || err}`);
    process.exit(1);
  });
}
