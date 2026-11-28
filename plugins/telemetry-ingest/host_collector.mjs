/**
 * Read-only, zero-root local host defensive telemetry collector.
 *
 * Inspects:
 *   1. Listening TCP/UDP sockets (flags non-loopback 0.0.0.0 / :: exposures).
 *   2. Active established network connections (extracts unique public remote IPv4 peers
 *      ready to pass into `@chappa/threat-intel` for enrichment).
 *   3. Running processes (flags suspicious /tmp or /dev/shm binaries and shell/LOLBin patterns).
 *   4. Readable auth logs (best-effort tail of /var/log/auth.log or /var/log/secure).
 *
 * Strictly read-only; never modifies host configuration or processes.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';

import { buildVigilFinding, parseSyslogAuth, stableFindingId } from './parsers.mjs';

function isPrivateIpv4(ip) {
  if (!net.isIPv4(ip)) return true;
  const [a, b] = ip.split('.').map(Number);
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function runCmd(cmd, args, timeoutMs = 4000) {
  const res = spawnSync(cmd, args, {
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
  });
  if (res.error || res.status !== 0) return '';
  return String(res.stdout || '');
}

function splitHostPort(addr) {
  const trimmed = String(addr || '').trim();
  if (!trimmed) return { host: '', port: 0 };
  if (trimmed.startsWith('[')) {
    const close = trimmed.indexOf(']:');
    if (close > 0) {
      return { host: trimmed.slice(1, close), port: Number(trimmed.slice(close + 2)) || 0 };
    }
  }
  const idx = trimmed.lastIndexOf(':');
  if (idx <= 0) return { host: trimmed, port: 0 };
  return {
    host: trimmed.slice(0, idx).replace(/^::ffff:/i, ''),
    port: Number(trimmed.slice(idx + 1)) || 0,
  };
}

/**
 * Audit listening sockets and established remote peers on the local host (read-only).
 * @returns {{
 *   hostname: string,
 *   platform: string,
 *   listening_sockets: Record<string, unknown>[],
 *   exposed_listeners: Record<string, unknown>[],
 *   established_connections: Record<string, unknown>[],
 *   public_remote_ips: string[],
 * }}
 */
export function scanNetworkConnections() {
  const listening = [];
  const established = [];

  if (process.platform === 'linux') {
    const listenOut = runCmd('ss', ['-tulnp']) || runCmd('ss', ['-tuln']);
    for (const line of listenOut.split(/\r?\n/).slice(1)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 5) continue;
      const proto = parts[0];
      const state = parts[1];
      const local = splitHostPort(parts[4]);
      const proc = parts.slice(6).join(' ');
      if (!local.port) continue;
      listening.push({ proto, state, host: local.host, port: local.port, process: proc });
    }

    const estOut = runCmd('ss', ['-tunp', 'state', 'established']) || runCmd('ss', ['-tun', 'state', 'established']);
    for (const line of estOut.split(/\r?\n/).slice(1)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 5) continue;
      const proto = parts[0];
      const local = splitHostPort(parts[3]);
      const remote = splitHostPort(parts[4]);
      const proc = parts.slice(5).join(' ');
      if (!remote.host) continue;
      established.push({ proto, local_host: local.host, local_port: local.port, remote_host: remote.host, remote_port: remote.port, process: proc });
    }
  } else if (process.platform === 'darwin') {
    const out = runCmd('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN']);
    for (const line of out.split(/\r?\n/).slice(1)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 9) continue;
      const local = splitHostPort(parts[8].replace(/^\*/, '0.0.0.0'));
      listening.push({ proto: 'tcp', state: 'LISTEN', host: local.host, port: local.port, process: `${parts[0]}(pid=${parts[1]})` });
    }
    const estOut = runCmd('lsof', ['-nP', '-iTCP', '-sTCP:ESTABLISHED']);
    for (const line of estOut.split(/\r?\n/).slice(1)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 9 || !parts[8].includes('->')) continue;
      const [lPart, rPart] = parts[8].split('->');
      const local = splitHostPort(lPart);
      const remote = splitHostPort(rPart);
      established.push({ proto: 'tcp', local_host: local.host, local_port: local.port, remote_host: remote.host, remote_port: remote.port, process: `${parts[0]}(pid=${parts[1]})` });
    }
  } else if (process.platform === 'win32') {
    const out = runCmd('netstat', ['-ano']);
    for (const line of out.split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 4) continue;
      const proto = parts[0].toLowerCase();
      if (proto !== 'tcp' && proto !== 'udp') continue;
      const local = splitHostPort(parts[1]);
      const remote = splitHostPort(parts[2]);
      if (proto === 'tcp' && parts.length >= 5) {
        const state = parts[3].toUpperCase();
        const pid = parts[4];
        if (state === 'LISTENING' && local.port) {
          listening.push({ proto, state: 'LISTEN', host: local.host, port: local.port, process: `pid=${pid}` });
        } else if (state === 'ESTABLISHED' && remote.host) {
          established.push({
            proto,
            local_host: local.host,
            local_port: local.port,
            remote_host: remote.host,
            remote_port: remote.port,
            process: `pid=${pid}`,
          });
        }
      } else if (proto === 'udp' && local.port) {
        listening.push({ proto, state: 'UNCONN', host: local.host, port: local.port, process: `pid=${parts[3]}` });
      }
    }
  }

  const exposed = listening.filter((s) => ['0.0.0.0', '*', '::', '[::]'].includes(String(s.host)));
  const publicRemoteIps = [...new Set(
    established
      .map((c) => String(c.remote_host || ''))
      .filter((ip) => net.isIPv4(ip) && !isPrivateIpv4(ip)),
  )];

  return {
    hostname: os.hostname(),
    platform: process.platform,
    listening_sockets: listening.slice(0, 100),
    exposed_listeners: exposed.slice(0, 50),
    established_connections: established.slice(0, 100),
    public_remote_ips: publicRemoteIps,
  };
}

function inspectRunningProcesses() {
  const suspicious = [];
  const patterns = [
    { label: 'Process executing from /tmp or /dev/shm', re: /(?:^|\s)(?:\/tmp|\/dev\/shm|\/var\/tmp)\/\S+/, sev: 'high', mitre: { T1059: 0.85 } },
    { label: 'Interactive reverse-shell command pattern', re: /(?:bash\s+-i\s+>&\s*\/dev\/tcp\/|\bnc\s+.*-e\s+\/bin\/|mkfifo\s+\/tmp\/.*nc\b)/i, sev: 'critical', mitre: { 'T1059.004': 0.95 } },
    { label: 'Pipe-to-shell remote download execution', re: /(?:curl|wget)\s+[^|]+\|\s*(?:ba)?sh\b/i, sev: 'high', mitre: { 'T1059.004': 0.9, T1105: 0.85 } },
    { label: 'Encoded PowerShell invocation', re: /powershell(?:\.exe)?\s+.*-(?:e|enc|encodedcommand)\s+[A-Za-z0-9+/=]{20,}/i, sev: 'high', mitre: { 'T1059.001': 0.9 } },
  ];

  let total = 0;
  const checkCmd = (pid, ppid, user, cmd) => {
    if (Number(pid) === process.pid) return;
    for (const pat of patterns) {
      if (pat.re.test(cmd)) {
        suspicious.push({
          pid: Number(pid),
          ppid: Number(ppid) || 0,
          user: user || 'unknown',
          command: cmd.slice(0, 300),
          reason: pat.label,
          severity: pat.sev,
          mitre: pat.mitre,
        });
        break;
      }
    }
  };

  if (process.platform === 'win32') {
    const psOut = runCmd(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$($_.ParentProcessId)`t$($_.Name)`t$($_.CommandLine)" }',
      ],
      4000,
    );
    if (psOut.trim()) {
      for (const line of psOut.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const [pid, ppid, name, ...rest] = trimmed.split('\t');
        if (!/^\d+$/.test(pid || '')) continue;
        total += 1;
        checkCmd(pid, ppid, os.userInfo().username, rest.join('\t') || name || '');
      }
    }
    if (total === 0) {
      const csvOut = runCmd('tasklist', ['/FO', 'CSV', '/NH'], 4000);
      for (const line of csvOut.split(/\r?\n/)) {
        const m = /^"([^"]+)","(\d+)"/.exec(line.trim());
        if (!m) continue;
        total += 1;
        checkCmd(m[2], 0, os.userInfo().username, m[1]);
      }
    }
    return { total_processes: total, suspicious_processes: suspicious };
  }

  const out = runCmd('ps', ['-eo', 'pid=,ppid=,user=,args=']);
  for (const line of out.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    total += 1;
    const m = /^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(trimmed);
    if (!m) continue;
    const [, pid, ppid, user, cmd] = m;
    checkCmd(pid, ppid, user, cmd);
  }
  return { total_processes: total, suspicious_processes: suspicious };
}

function readTailIfAccessible(filePath, maxBytes = 128 * 1024) {
  try {
    if (!existsSync(filePath)) return { path: filePath, status: 'not_found', content: '' };
    const raw = readFileSync(filePath, 'utf8');
    const content = raw.length > maxBytes ? raw.slice(-maxBytes) : raw;
    return { path: filePath, status: 'read', content };
  } catch (err) {
    return { path: filePath, status: `unreadable (${err.code || err.message})`, content: '' };
  }
}

/**
 * Collect live defensive telemetry from the local host and generate Vigil-ready findings for anomalies.
 * @param {{ includeAuthLogs?: boolean, authLogPath?: string }} [opts] - Collector options.
 * @returns {Record<string, unknown>}
 */
export function collectHostTelemetry(opts = {}) {
  const host = os.hostname();
  const network = scanNetworkConnections();
  const processes = inspectRunningProcesses();
  const findings = [];

  const sensitivePorts = new Set([21, 23, 445, 1433, 2375, 3306, 3389, 5432, 5900, 6379, 9200, 27017]);
  for (const sock of network.exposed_listeners) {
    if (sensitivePorts.has(Number(sock.port))) {
      findings.push(buildVigilFinding({
        id: stableFindingId('host-port', `${host}|${sock.proto}|${sock.host}|${sock.port}`),
        title: `Sensitive port ${sock.port}/${sock.proto} exposed on ${sock.host} (${host})`,
        description: `Host ${host} has ${sock.proto} port ${sock.port} listening on all interfaces (${sock.host}). Process: ${sock.process || 'unknown'}`,
        severity: [23, 2375, 6379, 27017].includes(Number(sock.port)) ? 'high' : 'medium',
        source: 'host-collector',
        mitre_techniques: { T1190: 0.75, T1133: 0.75 },
        iocs: { hostname: host, bind_host: sock.host, dst_port: sock.port, process: sock.process },
        raw_data: sock,
      }));
    }
  }

  for (const proc of processes.suspicious_processes) {
    findings.push(buildVigilFinding({
      id: stableFindingId('host-proc', `${host}|${proc.pid}|${proc.command}`),
      title: `${proc.reason} on ${host} (PID ${proc.pid})`,
      description: `User ${proc.user} (PID ${proc.pid}, PPID ${proc.ppid}): ${proc.command}`,
      severity: proc.severity,
      source: 'host-collector',
      mitre_techniques: proc.mitre,
      iocs: { hostname: host, username: proc.user, pid: proc.pid },
      raw_data: proc,
    }));
  }

  const authLogChecks = [];
  if (opts.includeAuthLogs !== false) {
    const candidates = opts.authLogPath
      ? [opts.authLogPath]
      : ['/var/log/auth.log', '/var/log/secure'];
    for (const logPath of candidates) {
      const res = readTailIfAccessible(logPath);
      authLogChecks.push({ path: res.path, status: res.status });
      if (res.status === 'read' && res.content) {
        const authFindings = parseSyslogAuth(res.content);
        findings.push(...authFindings);
      }
    }
  }

  return {
    collected_at: new Date().toISOString(),
    host: {
      hostname: host,
      platform: process.platform,
      arch: process.arch,
      uptime_seconds: Math.floor(os.uptime()),
      user: os.userInfo().username,
    },
    network,
    processes,
    auth_logs: authLogChecks,
    detected_finding_count: findings.length,
    findings,
  };
}
