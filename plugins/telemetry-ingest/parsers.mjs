/**
 * Defensive security telemetry parsers and normalizers for Vigil AI SOC.
 *
 * Converts real logs and alerts into Vigil's `/api/ingest/ingest-string` finding schema:
 *   { id, title, description, severity, source, timestamp, mitre_techniques, iocs, raw_data }
 *
 * Supported formats:
 *   - suricata_eve : Suricata EVE JSON alert & anomaly events
 *   - wazuh        : Wazuh alerts.json events (rule.level >= threshold)
 *   - zeek         : Zeek JSON notice.log / weird.log events
 *   - syslog_auth  : Linux auth.log / secure SSH brute-force, root logins, sudo abuse, account creation
 *   - web_access   : Nginx / Apache combined logs (SQLi, LFI/path traversal, RCE/Log4Shell, scanner bursts)
 *   - jsonl        : Generic JSON or JSONL security alert objects
 *   - auto         : Automatic format detection from input lines
 */

import { createHash } from 'node:crypto';

const VALID_SEVERITIES = new Set(['critical', 'high', 'medium', 'low', 'info']);

/**
 * Normalize a severity label into Vigil's canonical set (`critical|high|medium|low|info`).
 * @param {unknown} raw - Severity label or numeric score.
 * @returns {'critical' | 'high' | 'medium' | 'low' | 'info'}
 */
export function normalizeSeverity(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (VALID_SEVERITIES.has(s)) return /** @type {any} */ (s);
  if (s === 'crit' || s === 'emergency' || s === 'alert' || s === 'fatal') return 'critical';
  if (s === 'error' || s === 'err' || s === 'severe') return 'high';
  if (s === 'warn' || s === 'warning' || s === 'moderate') return 'medium';
  if (s === 'notice' || s === 'informational') return 'info';
  return 'medium';
}

/**
 * Generate a deterministic deduplication ID for a normalized Vigil finding.
 * @param {string} prefix - Source prefix (e.g., 'suricata', 'wazuh', 'auth').
 * @param {string} key - Stable fingerprint string.
 * @returns {string}
 */
export function stableFindingId(prefix, key) {
  const digest = createHash('sha256').update(`${prefix}:${key}`).digest('hex').slice(0, 14);
  return `${prefix}-${digest}`;
}

/**
 * Build a Vigil-compatible finding record.
 * @param {Record<string, unknown>} input - Partial finding fields.
 * @returns {Record<string, unknown>}
 */
export function buildVigilFinding(input) {
  const source = String(input.source || 'telemetry-ingest').slice(0, 48);
  const title = String(input.title || 'Security Telemetry Finding').slice(0, 200);
  const description = String(input.description || title).slice(0, 2000);
  const severity = normalizeSeverity(input.severity);
  const timestamp = input.timestamp ? String(input.timestamp) : new Date().toISOString();

  let mitreMap = {};
  if (input.mitre_techniques && typeof input.mitre_techniques === 'object' && !Array.isArray(input.mitre_techniques)) {
    mitreMap = input.mitre_techniques;
  } else if (Array.isArray(input.mitre_techniques)) {
    for (const id of input.mitre_techniques) {
      const clean = String(id || '').trim().toUpperCase();
      if (/^T1\d{3}(?:\.\d{3})?$/.test(clean)) mitreMap[clean] = 0.85;
    }
  } else if (typeof input.mitre === 'string' && input.mitre.trim()) {
    for (const id of input.mitre.split(/[,\s]+/)) {
      const clean = id.trim().toUpperCase();
      if (/^T1\d{3}(?:\.\d{3})?$/.test(clean)) mitreMap[clean] = 0.85;
    }
  }

  const id = String(input.id || stableFindingId(source.replace(/[^a-z0-9]/gi, '').slice(0, 12) || 'tel', `${title}|${timestamp}|${JSON.stringify(input.iocs || {})}`));
  return {
    id,
    title,
    description,
    severity,
    source,
    timestamp,
    mitre_techniques: mitreMap,
    iocs: input.iocs && typeof input.iocs === 'object' ? input.iocs : {},
    raw_data: input.raw_data && typeof input.raw_data === 'object' ? input.raw_data : { summary: description },
  };
}

function parseJsonLinesOrArray(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed.filter((x) => x && typeof x === 'object');
    } catch (_err) {
      // Fall through to NDJSON line parsing.
    }
  }
  const items = [];
  for (const line of trimmed.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || !t.startsWith('{')) continue;
    try {
      const obj = JSON.parse(t);
      if (obj && typeof obj === 'object') items.push(obj);
    } catch (_err) {
      // Skip malformed line.
    }
  }
  return items;
}

function inferMitreFromText(text) {
  const t = String(text || '').toLowerCase();
  const hits = {};
  if (/brute|ssh|password|auth|credential/.test(t)) hits.T1110 = 0.85;
  if (/sql|xss|traversal|lfi|rfi|rce|exploit|jndi|injection|web app/.test(t)) hits.T1190 = 0.85;
  if (/scan|recon|probe|nmap|masscan|directory/.test(t)) hits.T1595 = 0.8;
  if (/c2|beacon|trojan|malware|botnet|cobalt|meterpreter/.test(t)) hits.T1071 = 0.9;
  if (/lateral|smb|rdp|psexec|wmi/.test(t)) hits.T1021 = 0.85;
  if (/exfil|dns tunnel|data transfer/.test(t)) hits.T1041 = 0.8;
  if (/sudo|privilege|root|escalat/.test(t)) hits.T1548 = 0.85;
  if (/powershell|bash|cmd|script|exec/.test(t)) hits.T1059 = 0.85;
  return hits;
}

/**
 * Parse Suricata EVE JSON alerts into Vigil findings.
 * @param {string} rawText - EVE JSON / JSONL content.
 * @returns {Record<string, unknown>[]}
 */
export function parseSuricataEve(rawText) {
  const records = parseJsonLinesOrArray(rawText);
  const findings = [];
  for (const ev of records) {
    if (ev.event_type !== 'alert' || !ev.alert) continue;
    const sevNum = Number(ev.alert.severity || 3);
    const severity = sevNum <= 1 ? 'critical' : sevNum === 2 ? 'high' : sevNum === 3 ? 'medium' : 'low';
    const sig = String(ev.alert.signature || 'Suricata IDS Alert');
    const category = String(ev.alert.category || '');
    const mitre = {};
    const metaMitre = ev.alert.metadata?.mitre_technique_id;
    if (Array.isArray(metaMitre)) {
      for (const m of metaMitre) {
        const id = String(m).replace(/_/g, '.').toUpperCase();
        if (/^T1\d{3}(?:\.\d{3})?$/.test(id)) mitre[id] = 0.92;
      }
    }
    if (Object.keys(mitre).length === 0) Object.assign(mitre, inferMitreFromText(`${sig} ${category}`));

    const iocs = {};
    if (ev.src_ip) iocs.src_ip = ev.src_ip;
    if (ev.dest_ip) iocs.dst_ip = ev.dest_ip;
    if (ev.dest_port) iocs.dst_port = ev.dest_port;
    if (ev.proto) iocs.protocol = ev.proto;
    if (ev.http?.hostname) iocs.domain = ev.http.hostname;
    if (ev.dns?.rrname) iocs.domain = ev.dns.rrname;

    findings.push(buildVigilFinding({
      id: stableFindingId('suricata', `${ev.timestamp || ''}|${ev.flow_id || ''}|${ev.alert.signature_id || sig}|${ev.src_ip || ''}|${ev.dest_ip || ''}`),
      title: `Suricata: ${sig}`,
      description: `${category ? `[${category}] ` : ''}${sig} (${ev.src_ip || '?'}:${ev.src_port || '?'} -> ${ev.dest_ip || '?'}:${ev.dest_port || '?'} ${ev.proto || ''})`,
      severity,
      source: 'suricata-eve',
      timestamp: ev.timestamp || new Date().toISOString(),
      mitre_techniques: mitre,
      iocs,
      raw_data: ev,
    }));
  }
  return findings;
}

/**
 * Parse Wazuh alerts.json events into Vigil findings.
 * @param {string} rawText - Wazuh JSON / JSONL content.
 * @param {{ minLevel?: number }} [opts] - Filter options.
 * @returns {Record<string, unknown>[]}
 */
export function parseWazuhAlerts(rawText, opts = {}) {
  const minLevel = Number.isFinite(Number(opts.minLevel)) ? Number(opts.minLevel) : 5;
  const records = parseJsonLinesOrArray(rawText);
  const findings = [];
  for (const ev of records) {
    if (!ev.rule || typeof ev.rule !== 'object') continue;
    const level = Number(ev.rule.level || 0);
    if (level < minLevel) continue;
    const severity = level >= 12 ? 'critical' : level >= 9 ? 'high' : level >= 6 ? 'medium' : 'low';
    const desc = String(ev.rule.description || `Wazuh Rule ${ev.rule.id || ''}`);
    const mitre = {};
    for (const id of ev.rule.mitre?.id || []) {
      const clean = String(id).trim().toUpperCase();
      if (/^T1\d{3}(?:\.\d{3})?$/.test(clean)) mitre[clean] = 0.92;
    }
    if (Object.keys(mitre).length === 0) Object.assign(mitre, inferMitreFromText(desc));

    const iocs = {};
    if (ev.agent?.name) iocs.hostname = ev.agent.name;
    if (ev.agent?.ip) iocs.host_ip = ev.agent.ip;
    if (ev.data?.srcip) iocs.src_ip = ev.data.srcip;
    if (ev.data?.dstip) iocs.dst_ip = ev.data.dstip;
    if (ev.data?.srcuser || ev.data?.dstuser) iocs.username = ev.data.srcuser || ev.data.dstuser;

    findings.push(buildVigilFinding({
      id: stableFindingId('wazuh', `${ev.id || ''}|${ev.timestamp || ''}|${ev.rule.id || ''}|${ev.agent?.name || ''}`),
      title: `Wazuh [L${level}]: ${desc}`,
      description: `Agent ${ev.agent?.name || 'unknown'} (${ev.agent?.ip || 'n/a'}) — Rule ${ev.rule.id || '?'}: ${desc}${ev.full_log ? `\nLog: ${String(ev.full_log).slice(0, 400)}` : ''}`,
      severity,
      source: 'wazuh',
      timestamp: ev.timestamp || new Date().toISOString(),
      mitre_techniques: mitre,
      iocs,
      raw_data: ev,
    }));
  }
  return findings;
}

/**
 * Parse Zeek JSON notice.log / weird.log events into Vigil findings.
 * @param {string} rawText - Zeek JSONL content.
 * @returns {Record<string, unknown>[]}
 */
export function parseZeekLogs(rawText) {
  const records = parseJsonLinesOrArray(rawText);
  const findings = [];
  for (const ev of records) {
    const note = ev.note || ev.name;
    if (!note) continue;
    const ts = typeof ev.ts === 'number'
      ? new Date(ev.ts * 1000).toISOString()
      : (ev.ts ? String(ev.ts) : new Date().toISOString());
    const srcIp = ev['id.orig_h'] || ev.src || '';
    const dstIp = ev['id.resp_h'] || ev.dst || '';
    const dstPort = ev['id.resp_p'] || ev.p || '';
    const msg = String(ev.msg || ev.sub || note);
    const severity = /scan|brute|exploit|attack|c2|exfil|shell|inject/i.test(`${note} ${msg}`) ? 'high' : 'medium';

    findings.push(buildVigilFinding({
      id: stableFindingId('zeek', `${ev.uid || ''}|${ts}|${note}|${srcIp}|${dstIp}`),
      title: `Zeek: ${note}`,
      description: `${msg} (${srcIp || '?'} -> ${dstIp || '?'}:${dstPort || '?'})`,
      severity,
      source: 'zeek',
      timestamp: ts,
      mitre_techniques: inferMitreFromText(`${note} ${msg}`),
      iocs: {
        ...(srcIp ? { src_ip: srcIp } : {}),
        ...(dstIp ? { dst_ip: dstIp } : {}),
        ...(dstPort ? { dst_port: dstPort } : {}),
      },
      raw_data: ev,
    }));
  }
  return findings;
}

/**
 * Parse Linux auth.log / secure / journald syslog lines and run built-in defensive detections.
 * @param {string} rawText - Syslog auth text.
 * @param {{ bruteThreshold?: number }} [opts] - Threshold for SSH brute-force aggregation.
 * @returns {Record<string, unknown>[]}
 */
export function parseSyslogAuth(rawText, opts = {}) {
  const bruteThreshold = Math.max(2, Number(opts.bruteThreshold || 5) || 5);
  const lines = String(rawText || '').split(/\r?\n/).filter((l) => l.trim());
  const failedByIp = new Map();
  const findings = [];

  for (const line of lines) {
    const failedMatch = /sshd\[\d+\]:.*(?:Failed password|Invalid user|authentication failure).*from\s+((?:\d{1,3}\.){3}\d{1,3})/i.exec(line);
    if (failedMatch) {
      const ip = failedMatch[1];
      const userMatch = /(?:for\s+invalid\s+user\s+|for\s+|Invalid user\s+)([A-Za-z0-9_.-]+)/i.exec(line);
      const entry = failedByIp.get(ip) || { count: 0, users: new Set(), sample: line };
      entry.count += 1;
      if (userMatch?.[1]) entry.users.add(userMatch[1]);
      failedByIp.set(ip, entry);
      continue;
    }

    const rootLogin = /sshd\[\d+\]:\s+Accepted\s+(password|publickey)\s+for\s+root\s+from\s+((?:\d{1,3}\.){3}\d{1,3})/i.exec(line);
    if (rootLogin) {
      findings.push(buildVigilFinding({
        id: stableFindingId('auth-root', line),
        title: `Direct SSH root login via ${rootLogin[1]} from ${rootLogin[2]}`,
        description: line,
        severity: rootLogin[1].toLowerCase() === 'password' ? 'high' : 'medium',
        source: 'syslog-auth',
        mitre_techniques: { T1078: 0.9, 'T1021.004': 0.85 },
        iocs: { src_ip: rootLogin[2], username: 'root', auth_method: rootLogin[1] },
        raw_data: { line },
      }));
      continue;
    }

    if (/sudo:.*(?:user NOT in sudoers|3 incorrect password attempts|authentication failure)/i.test(line)) {
      const userMatch = /sudo:\s*([A-Za-z0-9_.-]+)/i.exec(line);
      findings.push(buildVigilFinding({
        id: stableFindingId('auth-sudo', line),
        title: `Unauthorized sudo escalation attempt by ${userMatch?.[1] || 'unknown'}`,
        description: line,
        severity: 'high',
        source: 'syslog-auth',
        mitre_techniques: { 'T1548.003': 0.9 },
        iocs: { ...(userMatch?.[1] ? { username: userMatch[1] } : {}) },
        raw_data: { line },
      }));
      continue;
    }

    if (/(?:useradd|adduser|usermod)\[\d+\]:.*(?:new user|add .* to group '?(?:sudo|wheel|docker|root))/i.test(line)) {
      findings.push(buildVigilFinding({
        id: stableFindingId('auth-acct', line),
        title: 'Local account creation or privileged group modification detected',
        description: line,
        severity: 'high',
        source: 'syslog-auth',
        mitre_techniques: { 'T1136.001': 0.85, T1098: 0.85 },
        iocs: {},
        raw_data: { line },
      }));
    }
  }

  for (const [ip, info] of failedByIp.entries()) {
    if (info.count >= bruteThreshold) {
      const users = [...info.users].slice(0, 10);
      findings.push(buildVigilFinding({
        id: stableFindingId('auth-brute', `${ip}|${info.count}|${users.join(',')}`),
        title: `SSH brute-force from ${ip} (${info.count} failed attempts)`,
        description: `Detected ${info.count} failed SSH authentication attempts from ${ip}${users.length ? ` targeting users: ${users.join(', ')}` : ''}. Sample: ${info.sample}`,
        severity: info.count >= 25 ? 'critical' : 'high',
        source: 'syslog-auth',
        mitre_techniques: { 'T1110.001': 0.92, 'T1021.004': 0.8 },
        iocs: { src_ip: ip, attempted_users: users, attempt_count: info.count },
        raw_data: { src_ip: ip, count: info.count, users, sample_line: info.sample },
      }));
    }
  }

  return findings;
}

/**
 * Parse Nginx/Apache combined access logs and detect SQLi, LFI/traversal, RCE/Log4Shell, and scanner bursts.
 * @param {string} rawText - Web access log lines.
 * @param {{ scanThreshold?: number }} [opts] - 404/401/403 probe burst threshold.
 * @returns {Record<string, unknown>[]}
 */
export function parseWebAccessLogs(rawText, opts = {}) {
  const scanThreshold = Math.max(5, Number(opts.scanThreshold || 15) || 15);
  const lines = String(rawText || '').split(/\r?\n/).filter((l) => l.trim());
  const logRe = /^((?:\d{1,3}\.){3}\d{1,3})\s+\S+\s+\S+\s+\[([^\]]+)\]\s+"([A-Z]+)\s+([^"\s]+)\s+[^"]+"\s+(\d{3})\s+(\d+|-)/;

  const patterns = [
    { name: 'SQL Injection Attempt', re: /(?:union(?:\+|%20|\s)+select|'\s*or\s*['"]?1['"]?\s*=\s*['"]?1|information_schema|sleep\(\d+\)|benchmark\()/i, sev: 'high', mitre: { T1190: 0.9 } },
    { name: 'Path Traversal / LFI Attempt', re: /(?:\.\.(?:\/|%2f|%5c)|\/etc\/passwd|\/proc\/self\/environ|win\.ini)/i, sev: 'high', mitre: { T1190: 0.9 } },
    { name: 'Command Injection / Log4Shell Probe', re: /(?:\$\{jndi:(?:ldap|rmi|dns):|(?:%3b|;)\s*(?:cat|id|whoami|wget|curl|sh)\b|\/cgi-bin\/.*\.\.)/i, sev: 'critical', mitre: { T1190: 0.95, T1059: 0.85 } },
  ];

  const probeCounts = new Map();
  const findings = [];

  for (const line of lines) {
    const m = logRe.exec(line);
    if (!m) continue;
    const [, ip, _ts, method, uri, statusStr] = m;
    const status = Number(statusStr);
    const decoded = (() => {
      try { return decodeURIComponent(uri); } catch (_err) { return uri; }
    })();

    let matchedAttack = false;
    for (const pat of patterns) {
      if (pat.re.test(uri) || pat.re.test(decoded)) {
        matchedAttack = true;
        findings.push(buildVigilFinding({
          id: stableFindingId('web-atk', `${ip}|${pat.name}|${uri.slice(0, 120)}`),
          title: `Web ${pat.name} from ${ip}`,
          description: `${method} ${uri} -> HTTP ${status} from ${ip}`,
          severity: pat.sev,
          source: 'web-access',
          mitre_techniques: pat.mitre,
          iocs: { src_ip: ip, url_path: uri, http_status: status },
          raw_data: { line },
        }));
        break;
      }
    }

    if (!matchedAttack && (status === 404 || status === 401 || status === 403)) {
      const entry = probeCounts.get(ip) || { count: 0, paths: new Set() };
      entry.count += 1;
      if (entry.paths.size < 10) entry.paths.add(uri);
      probeCounts.set(ip, entry);
    }
  }

  for (const [ip, info] of probeCounts.entries()) {
    if (info.count >= scanThreshold) {
      findings.push(buildVigilFinding({
        id: stableFindingId('web-scan', `${ip}|${info.count}`),
        title: `Web directory/auth probing burst from ${ip} (${info.count} 401/403/404 responses)`,
        description: `Client ${ip} triggered ${info.count} denied/missing HTTP responses. Sample paths: ${[...info.paths].join(', ')}`,
        severity: 'medium',
        source: 'web-access',
        mitre_techniques: { 'T1595.002': 0.85 },
        iocs: { src_ip: ip, sample_paths: [...info.paths], probe_count: info.count },
        raw_data: { src_ip: ip, count: info.count, paths: [...info.paths] },
      }));
    }
  }

  return findings;
}

/**
 * Normalize generic JSON or JSONL security alert objects into Vigil findings.
 * @param {string} rawText - Generic JSON / JSONL alerts.
 * @returns {Record<string, unknown>[]}
 */
export function parseGenericJsonl(rawText) {
  const records = parseJsonLinesOrArray(rawText);
  return records.map((obj) => {
    const title = obj.title || obj.alert_name || obj.signature || obj.rule_name || obj.message || 'Imported Telemetry Alert';
    const desc = obj.description || obj.summary || obj.message || JSON.stringify(obj).slice(0, 500);
    const iocs = obj.iocs && typeof obj.iocs === 'object' ? { ...obj.iocs } : {};
    if (obj.src_ip && !iocs.src_ip) iocs.src_ip = obj.src_ip;
    if (obj.dst_ip && !iocs.dst_ip) iocs.dst_ip = obj.dst_ip;
    if (obj.hostname && !iocs.hostname) iocs.hostname = obj.hostname;
    if (obj.domain && !iocs.domain) iocs.domain = obj.domain;

    return buildVigilFinding({
      id: obj.id,
      title,
      description: desc,
      severity: obj.severity || obj.level || 'medium',
      source: obj.source || obj.data_source || 'jsonl-ingest',
      timestamp: obj.timestamp || obj['@timestamp'] || new Date().toISOString(),
      mitre_techniques: obj.mitre_techniques || obj.mitre || inferMitreFromText(`${title} ${desc}`),
      iocs,
      raw_data: obj,
    });
  });
}

/**
 * Auto-detect log format and parse into Vigil-ready findings.
 * @param {string} rawText - Raw log content.
 * @param {string} [format] - Explicit format or 'auto'.
 * @param {Record<string, unknown>} [opts] - Parser threshold options.
 * @returns {{ detected_format: string, findings: Record<string, unknown>[] }}
 */
export function parseTelemetry(rawText, format = 'auto', opts = {}) {
  const requested = String(format || 'auto').trim().toLowerCase();
  if (requested === 'suricata_eve') return { detected_format: 'suricata_eve', findings: parseSuricataEve(rawText) };
  if (requested === 'wazuh') return { detected_format: 'wazuh', findings: parseWazuhAlerts(rawText, opts) };
  if (requested === 'zeek') return { detected_format: 'zeek', findings: parseZeekLogs(rawText) };
  if (requested === 'syslog_auth') return { detected_format: 'syslog_auth', findings: parseSyslogAuth(rawText, opts) };
  if (requested === 'web_access') return { detected_format: 'web_access', findings: parseWebAccessLogs(rawText, opts) };
  if (requested === 'jsonl' || requested === 'json') return { detected_format: 'jsonl', findings: parseGenericJsonl(rawText) };

  // Auto-detect from content
  const jsonRecords = parseJsonLinesOrArray(rawText);
  if (jsonRecords.length > 0) {
    if (jsonRecords.some((r) => r.event_type && (r.alert || r.flow_id))) {
      return { detected_format: 'suricata_eve', findings: parseSuricataEve(rawText) };
    }
    if (jsonRecords.some((r) => r.rule && r.agent)) {
      return { detected_format: 'wazuh', findings: parseWazuhAlerts(rawText, opts) };
    }
    if (jsonRecords.some((r) => (r['id.orig_h'] || r.uid) && (r.note || r.name))) {
      return { detected_format: 'zeek', findings: parseZeekLogs(rawText) };
    }
    return { detected_format: 'jsonl', findings: parseGenericJsonl(rawText) };
  }

  if (/sshd\[\d+\]:|sudo:|useradd\[\d+\]:|usermod\[\d+\]:/i.test(rawText)) {
    return { detected_format: 'syslog_auth', findings: parseSyslogAuth(rawText, opts) };
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}\s+\S+\s+\S+\s+\[[^\]]+\]\s+"(?:GET|POST|PUT|HEAD|DELETE|OPTIONS)\s+/m.test(rawText)) {
    return { detected_format: 'web_access', findings: parseWebAccessLogs(rawText, opts) };
  }

  return { detected_format: 'unknown', findings: [] };
}
