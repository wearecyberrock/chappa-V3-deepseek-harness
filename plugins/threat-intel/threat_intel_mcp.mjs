#!/usr/bin/env node
/**
 * Zero-dependency Defensive Threat Intelligence MCP stdio server (`@chappa/threat-intel`).
 *
 * Keyless live sources (work out of the box with zero API keys):
 *   - Shodan InternetDB (open ports, CPEs, CVEs, hostnames, tags)
 *   - CISA KEV (Known Exploited Vulnerabilities catalog)
 *   - FIRST EPSS (30-day exploitation probability + percentile)
 *   - NIST NVD CVE API v2 (CVSS scores, CWEs, advisories)
 *   - Google OSV.dev (package & batch lockfile vulnerability queries)
 *   - RDAP (official IP netblock & domain registration/registrar/age/abuse)
 *   - RIPEstat (BGP prefix, ASN, organization holder, announced prefixes)
 *   - Live blocklists: Feodo Tracker (botnet C2), SSLBL (SSL C2), Spamhaus DROP
 *     (CIDR hijack/criminal netblocks), CINSscore Badguys, Tor Exit Nodes
 *   - Native DNS (A/AAAA/MX/TXT/NS/PTR/CAA + SPF/DMARC email security posture)
 *
 * Optional API-keyed enrichers (automatically enabled via env vars):
 *   - VIRUSTOTAL_API_KEY, ABUSEIPDB_API_KEY, GREYNOISE_API_KEY,
 *     OTX_API_KEY, ABUSECH_AUTH_KEY, NVD_API_KEY
 *
 * All diagnostics go strictly to stderr so stdout remains clean newline-delimited JSON-RPC 2.0.
 */

import dns from 'node:dns/promises';
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const SERVER_NAME = 'threat-intel';
const SERVER_VERSION = '0.1.0';
const USER_AGENT = 'chappa-threat-intel/0.1.0 (+https://github.com/wearecyberrock/deepseek-harness)';

const DEFAULT_CACHE_TTL_MS = Math.max(
  10_000,
  Number(process.env.THREAT_INTEL_CACHE_TTL_MS || 900_000) || 900_000,
);
const DEFAULT_TIMEOUT_MS = Math.max(
  1000,
  Number(process.env.THREAT_INTEL_TIMEOUT_MS || 10_000) || 10_000,
);

const FEED_URLS = {
  cisaKev: 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json',
  feodo: 'https://feodotracker.abuse.ch/downloads/ipblocklist_recommended.json',
  sslbl: 'https://sslbl.abuse.ch/blacklist/sslipblacklist.csv',
  spamhausDrop: 'https://www.spamhaus.org/drop/drop.txt',
  cinsBadguys: 'https://cinsscore.com/list/ci-badguys.txt',
  torExits: 'https://check.torproject.org/torbulkexitlist',
};

const feedCache = new Map();

function log(message) {
  process.stderr.write(`[threat-intel] ${message}\n`);
}

function getOptionalKeys() {
  return {
    virustotal: (process.env.VIRUSTOTAL_API_KEY || '').trim(),
    abuseipdb: (process.env.ABUSEIPDB_API_KEY || '').trim(),
    greynoise: (process.env.GREYNOISE_API_KEY || '').trim(),
    otx: (process.env.OTX_API_KEY || '').trim(),
    abusech: (process.env.ABUSECH_AUTH_KEY || '').trim(),
    nvd: (process.env.NVD_API_KEY || '').trim(),
  };
}

/**
 * Convert a dotted IPv4 address into an unsigned 32-bit integer, or null if invalid.
 * @param {string} ip - IPv4 string.
 * @returns {number | null}
 */
export function ipv4ToUint32(ip) {
  if (typeof ip !== 'string' || net.isIPv4(ip.trim()) === false) return null;
  const parts = ip.trim().split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return (((parts[0] << 24) >>> 0) + ((parts[1] << 16) >>> 0) + ((parts[2] << 8) >>> 0) + parts[3]) >>> 0;
}

/**
 * Determine whether an IPv4 address belongs to private, loopback, link-local, CGNAT, or documentation space.
 * @param {string} ip - IPv4 string.
 * @returns {boolean}
 */
export function isPrivateOrReservedIpv4(ip) {
  const num = ipv4ToUint32(ip);
  if (num === null) return false;
  const reservedCidrs = [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24],
    ['192.0.2.0', 24],
    ['192.168.0.0', 16],
    ['198.18.0.0', 15],
    ['198.51.100.0', 24],
    ['203.0.113.0', 24],
    ['224.0.0.0', 4],
    ['240.0.0.0', 4],
  ];
  return reservedCidrs.some(([base, prefix]) => cidrContains(num, base, prefix));
}

/**
 * Check if an unsigned 32-bit IPv4 integer falls within an IPv4 CIDR block.
 * @param {number} ipNum - Unsigned 32-bit IPv4 integer.
 * @param {string} cidrBase - Base IPv4 string.
 * @param {number} prefixLen - Prefix bits (0-32).
 * @returns {boolean}
 */
export function cidrContains(ipNum, cidrBase, prefixLen) {
  const baseNum = ipv4ToUint32(cidrBase);
  if (baseNum === null || !Number.isInteger(prefixLen) || prefixLen < 0 || prefixLen > 32) return false;
  const mask = prefixLen === 0 ? 0 : ((0xffffffff << (32 - prefixLen)) >>> 0);
  return ((ipNum & mask) >>> 0) === ((baseNum & mask) >>> 0);
}

/**
 * Defang-aware normalization for raw security text (`hxxp`, `[.]`, `[:]`, `(dot)`, `[@]`).
 * @param {string} text - Raw text or log blob.
 * @returns {string} Refanged text for extraction.
 */
export function refangText(text) {
  return String(text || '')
    .replace(/\bhxxps(?=\[?:?\]?\/\/)/gi, 'https')
    .replace(/\bhxxp(?=\[?:?\]?\/\/)/gi, 'http')
    .replace(/\[\.\]/g, '.')
    .replace(/\(\.\)/g, '.')
    .replace(/\[dot\]|\(dot\)/gi, '.')
    .replace(/\[:\]/g, ':')
    .replace(/\[@\]|\(at\)/gi, '@');
}

/**
 * Extract deduplicated IOCs (IPs, domains, URLs, hashes, CVEs, MITRE techniques) from arbitrary text.
 * @param {string} rawText - Raw logs, alert JSON, or incident notes.
 * @returns {Record<string, unknown>}
 */
export function extractIocsFromText(rawText) {
  const text = refangText(rawText);
  const uniq = (arr) => [...new Set(arr)];

  const urls = uniq((text.match(/\bhttps?:\/\/[^\s"'<>)\]]+/gi) || []).map((u) => u.replace(/[.,;]+$/, '')));
  const cves = uniq((text.match(/\bCVE-\d{4}-\d{4,7}\b/gi) || []).map((c) => c.toUpperCase()));
  const mitre = uniq((text.match(/\bT1\d{3}(?:\.\d{3})?\b/g) || []));

  const sha256 = uniq((text.match(/\b[a-f0-9]{64}\b/gi) || []).map((h) => h.toLowerCase()));
  const sha1 = uniq(
    (text.match(/\b[a-f0-9]{40}\b/gi) || [])
      .map((h) => h.toLowerCase())
      .filter((h) => !sha256.some((s) => s.includes(h))),
  );
  const md5 = uniq(
    (text.match(/\b[a-f0-9]{32}\b/gi) || [])
      .map((h) => h.toLowerCase())
      .filter((h) => !sha256.some((s) => s.includes(h)) && !sha1.some((s) => s.includes(h))),
  );

  const rawIps = uniq(text.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) || []).filter((ip) => ipv4ToUint32(ip) !== null);
  const publicIpv4s = rawIps.filter((ip) => !isPrivateOrReservedIpv4(ip));
  const privateIpv4s = rawIps.filter((ip) => isPrivateOrReservedIpv4(ip));

  const ignoreExts = new Set([
    'exe', 'dll', 'js', 'mjs', 'cjs', 'ts', 'py', 'sh', 'ps1', 'bat', 'json', 'jsonl',
    'yaml', 'yml', 'xml', 'csv', 'txt', 'log', 'md', 'pdf', 'zip', 'tar', 'gz', 'png',
    'jpg', 'jpeg', 'svg', 'css', 'html', 'htm', 'raw', 'pcap', 'evtx', 'sys', 'cfg',
  ]);
  const domainMatches = text.match(/\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,24})\b/gi) || [];
  const domains = uniq(
    domainMatches
      .map((d) => d.toLowerCase())
      .filter((d) => {
        const tld = d.split('.').pop() || '';
        return !ignoreExts.has(tld) && !/^\d+$/.test(tld);
      }),
  );

  return {
    public_ipv4s: publicIpv4s,
    private_ipv4s: privateIpv4s,
    domains,
    urls,
    hashes: { sha256, sha1, md5 },
    cves,
    mitre_techniques: mitre,
    counts: {
      public_ipv4s: publicIpv4s.length,
      private_ipv4s: privateIpv4s.length,
      domains: domains.length,
      urls: urls.length,
      hashes: sha256.length + sha1.length + md5.length,
      cves: cves.length,
      mitre_techniques: mitre.length,
    },
  };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      headers: {
        'User-Agent': USER_AGENT,
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const res = await fetchWithTimeout(url, {
    ...options,
    headers: { Accept: 'application/json', ...(options.headers || {}) },
  }, timeoutMs);
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}: ${text.slice(0, 180)}`);
  }
  return text.trim() ? JSON.parse(text) : {};
}

async function fetchText(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const res = await fetchWithTimeout(url, options, timeoutMs);
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}: ${text.slice(0, 180)}`);
  }
  return text;
}

async function getCachedFeed(key, loader) {
  const existing = feedCache.get(key);
  if (existing && (Date.now() - existing.loadedAt) < DEFAULT_CACHE_TTL_MS) {
    return existing.data;
  }
  const data = await loader();
  feedCache.set(key, { data, loadedAt: Date.now() });
  return data;
}

async function loadCisaKev() {
  return getCachedFeed('cisaKev', async () => {
    const raw = await fetchJson(FEED_URLS.cisaKev, {}, 15_000);
    const vulns = Array.isArray(raw.vulnerabilities) ? raw.vulnerabilities : [];
    const byCve = new Map();
    for (const v of vulns) {
      if (v?.cveID) byCve.set(String(v.cveID).toUpperCase(), v);
    }
    return {
      catalogVersion: raw.catalogVersion || '',
      dateReleased: raw.dateReleased || '',
      count: vulns.length,
      vulnerabilities: vulns,
      byCve,
    };
  });
}

async function loadFeodoFeed() {
  return getCachedFeed('feodo', async () => {
    const raw = await fetchJson(FEED_URLS.feodo, {}, 12_000);
    const rows = Array.isArray(raw) ? raw : [];
    const byIp = new Map();
    for (const row of rows) {
      if (row?.ip_address) byIp.set(String(row.ip_address).trim(), row);
    }
    return { count: byIp.size, byIp };
  });
}

async function loadSslblFeed() {
  return getCachedFeed('sslbl', async () => {
    const text = await fetchText(FEED_URLS.sslbl, {}, 12_000);
    const byIp = new Map();
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const [firstSeen, ip, port] = trimmed.split(',').map((s) => s.trim());
      if (ip && ipv4ToUint32(ip) !== null) {
        byIp.set(ip, { first_seen: firstSeen || '', port: port ? Number(port) : null });
      }
    }
    return { count: byIp.size, byIp };
  });
}

async function loadSpamhausDropFeed() {
  return getCachedFeed('spamhausDrop', async () => {
    const text = await fetchText(FEED_URLS.spamhausDrop, {}, 12_000);
    const cidrs = [];
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith(';')) continue;
      const [cidrPart, sblPart] = trimmed.split(';').map((s) => s.trim());
      const [base, prefixStr] = (cidrPart || '').split('/');
      const prefix = Number(prefixStr);
      if (base && Number.isInteger(prefix) && ipv4ToUint32(base) !== null) {
        cidrs.push({ cidr: cidrPart, base, prefix, sbl: sblPart || '' });
      }
    }
    return { count: cidrs.length, cidrs };
  });
}

async function loadCinsFeed() {
  return getCachedFeed('cinsBadguys', async () => {
    const text = await fetchText(FEED_URLS.cinsBadguys, {}, 12_000);
    const ips = new Set();
    for (const line of text.split(/\r?\n/)) {
      const ip = line.trim();
      if (ip && !ip.startsWith('#') && ipv4ToUint32(ip) !== null) ips.add(ip);
    }
    return { count: ips.size, ips };
  });
}

async function loadTorExitsFeed() {
  return getCachedFeed('torExits', async () => {
    const text = await fetchText(FEED_URLS.torExits, {}, 12_000);
    const ips = new Set();
    for (const line of text.split(/\r?\n/)) {
      const ip = line.trim();
      if (ip && !ip.startsWith('#') && ipv4ToUint32(ip) !== null) ips.add(ip);
    }
    return { count: ips.size, ips };
  });
}

async function checkIpAgainstBlocklists(ips) {
  const [feodoRes, sslblRes, dropRes, cinsRes, torRes] = await Promise.allSettled([
    loadFeodoFeed(),
    loadSslblFeed(),
    loadSpamhausDropFeed(),
    loadCinsFeed(),
    loadTorExitsFeed(),
  ]);

  const errors = {};
  const feodo = feodoRes.status === 'fulfilled' ? feodoRes.value : (errors.feodo = feodoRes.reason?.message, null);
  const sslbl = sslblRes.status === 'fulfilled' ? sslblRes.value : (errors.sslbl = sslblRes.reason?.message, null);
  const drop = dropRes.status === 'fulfilled' ? dropRes.value : (errors.spamhaus_drop = dropRes.reason?.message, null);
  const cins = cinsRes.status === 'fulfilled' ? cinsRes.value : (errors.cins = cinsRes.reason?.message, null);
  const tor = torRes.status === 'fulfilled' ? torRes.value : (errors.tor_exits = torRes.reason?.message, null);

  const matches = {};
  for (const ip of ips) {
    const num = ipv4ToUint32(ip);
    if (num === null) {
      matches[ip] = { error: 'invalid IPv4 address', hits: [] };
      continue;
    }
    const hits = [];
    const details = {};
    if (feodo?.byIp.has(ip)) {
      hits.push('feodo_tracker_c2');
      details.feodo_tracker_c2 = feodo.byIp.get(ip);
    }
    if (sslbl?.byIp.has(ip)) {
      hits.push('sslbl_botnet_c2');
      details.sslbl_botnet_c2 = sslbl.byIp.get(ip);
    }
    if (drop) {
      const matchedCidr = drop.cidrs.find((entry) => cidrContains(num, entry.base, entry.prefix));
      if (matchedCidr) {
        hits.push('spamhaus_drop');
        details.spamhaus_drop = { cidr: matchedCidr.cidr, sbl: matchedCidr.sbl };
      }
    }
    if (cins?.ips.has(ip)) {
      hits.push('cinsscore_badguys');
      details.cinsscore_badguys = true;
    }
    if (tor?.ips.has(ip)) {
      hits.push('tor_exit_node');
      details.tor_exit_node = true;
    }
    matches[ip] = { hits, hit_count: hits.length, details };
  }

  return {
    matches,
    feeds_checked: {
      feodo_tracker: feodo ? feodo.count : null,
      sslbl_botnet_c2: sslbl ? sslbl.count : null,
      spamhaus_drop_cidrs: drop ? drop.count : null,
      cinsscore_badguys: cins ? cins.count : null,
      tor_exit_nodes: tor ? tor.count : null,
    },
    ...(Object.keys(errors).length > 0 ? { feed_errors: errors } : {}),
  };
}

function summarizeRdapEntity(rdap) {
  const events = {};
  for (const ev of rdap.events || []) {
    if (ev?.eventAction && ev?.eventDate) events[ev.eventAction] = ev.eventDate;
  }
  const nameservers = (rdap.nameservers || []).map((ns) => ns.ldhName).filter(Boolean);
  let registrar = '';
  let abuseEmail = '';
  for (const ent of rdap.entities || []) {
    const roles = Array.isArray(ent.roles) ? ent.roles : [];
    const vcard = Array.isArray(ent.vcardArray?.[1]) ? ent.vcardArray[1] : [];
    const fnEntry = vcard.find((item) => item?.[0] === 'fn');
    const emailEntry = vcard.find((item) => item?.[0] === 'email');
    if (roles.includes('registrar') && fnEntry?.[3]) registrar = String(fnEntry[3]);
    if (roles.includes('abuse') && emailEntry?.[3]) abuseEmail = String(emailEntry[3]);
    for (const sub of ent.entities || []) {
      const subRoles = Array.isArray(sub.roles) ? sub.roles : [];
      const subVcard = Array.isArray(sub.vcardArray?.[1]) ? sub.vcardArray[1] : [];
      const subEmail = subVcard.find((item) => item?.[0] === 'email');
      if (subRoles.includes('abuse') && subEmail?.[3]) abuseEmail = String(subEmail[3]);
    }
  }
  const registrationDate = events.registration || '';
  let ageDays = null;
  if (registrationDate) {
    const ts = Date.parse(registrationDate);
    if (Number.isFinite(ts)) ageDays = Math.floor((Date.now() - ts) / 86_400_000);
  }
  return {
    handle: rdap.handle || '',
    name: rdap.name || rdap.ldhName || '',
    country: rdap.country || '',
    cidr: (rdap.cidr0_cidrs || []).map((c) => `${c.v4prefix || c.v6prefix}/${c.length}`),
    status: rdap.status || [],
    registrar,
    abuse_email: abuseEmail,
    events,
    age_days: ageDays,
    nameservers,
  };
}

async function queryOptionalIpProviders(ip, keys) {
  const results = {};
  const tasks = [];

  if (keys.virustotal) {
    tasks.push((async () => {
      try {
        const data = await fetchJson(
          `https://www.virustotal.com/api/v3/ip_addresses/${encodeURIComponent(ip)}`,
          { headers: { 'x-apikey': keys.virustotal } },
        );
        const attr = data?.data?.attributes || {};
        results.virustotal = {
          last_analysis_stats: attr.last_analysis_stats || {},
          reputation: attr.reputation ?? null,
          as_owner: attr.as_owner || '',
          country: attr.country || '',
        };
      } catch (err) {
        results.virustotal = { error: err.message };
      }
    })());
  }

  if (keys.abuseipdb) {
    tasks.push((async () => {
      try {
        const data = await fetchJson(
          `https://api.abuseipdb.com/api/v2/check?ipAddress=${encodeURIComponent(ip)}&maxAgeInDays=90`,
          { headers: { Key: keys.abuseipdb } },
        );
        const d = data?.data || {};
        results.abuseipdb = {
          abuse_confidence_score: d.abuseConfidenceScore ?? null,
          total_reports: d.totalReports ?? 0,
          isp: d.isp || '',
          usage_type: d.usageType || '',
          country_code: d.countryCode || '',
          is_whitelisted: Boolean(d.isWhitelisted),
        };
      } catch (err) {
        results.abuseipdb = { error: err.message };
      }
    })());
  }

  if (keys.greynoise) {
    tasks.push((async () => {
      try {
        const data = await fetchJson(
          `https://api.greynoise.io/v3/community/${encodeURIComponent(ip)}`,
          { headers: { key: keys.greynoise } },
        );
        results.greynoise = {
          noise: Boolean(data.noise),
          riot: Boolean(data.riot),
          classification: data.classification || '',
          name: data.name || '',
          last_seen: data.last_seen || '',
        };
      } catch (err) {
        results.greynoise = { error: err.message };
      }
    })());
  }

  if (keys.otx) {
    tasks.push((async () => {
      try {
        const data = await fetchJson(
          `https://otx.alienvault.com/api/v1/indicators/IPv4/${encodeURIComponent(ip)}/general`,
          { headers: { 'X-OTX-API-KEY': keys.otx } },
        );
        results.alienvault_otx = {
          pulse_count: data?.pulse_info?.count ?? 0,
          pulses: (data?.pulse_info?.pulses || []).slice(0, 5).map((p) => p.name),
          country: data?.country_code || '',
        };
      } catch (err) {
        results.alienvault_otx = { error: err.message };
      }
    })());
  }

  await Promise.allSettled(tasks);
  return results;
}

async function handleEnrichIp(args) {
  const ip = refangText(String(args.ip || '')).trim();
  if (ipv4ToUint32(ip) === null) {
    throw new Error(`Invalid IPv4 address: ${ip}`);
  }
  if (isPrivateOrReservedIpv4(ip)) {
    return {
      ip,
      is_private: true,
      risk_verdict: 'internal_or_reserved',
      summary: `${ip} is a private, loopback, link-local, or reserved IPv4 address; external threat-intel lookup skipped.`,
    };
  }

  const keys = getOptionalKeys();
  const [shodanRes, ripeRes, rdapRes, ptrRes, blRes, optRes] = await Promise.allSettled([
    fetchJson(`https://internetdb.shodan.io/${encodeURIComponent(ip)}`),
    fetchJson(`https://stat.ripe.net/data/network-info/data.json?resource=${encodeURIComponent(ip)}`),
    fetchJson(`https://rdap.org/ip/${encodeURIComponent(ip)}`),
    dns.reverse(ip),
    checkIpAgainstBlocklists([ip]),
    queryOptionalIpProviders(ip, keys),
  ]);

  const errors = {};
  const shodan = shodanRes.status === 'fulfilled'
    ? shodanRes.value
    : (errors.shodan_internetdb = shodanRes.reason?.message, null);
  const ripeData = ripeRes.status === 'fulfilled'
    ? ripeRes.value?.data || null
    : (errors.ripestat = ripeRes.reason?.message, null);
  const rdap = rdapRes.status === 'fulfilled'
    ? summarizeRdapEntity(rdapRes.value)
    : (errors.rdap = rdapRes.reason?.message, null);
  const ptr = ptrRes.status === 'fulfilled' ? ptrRes.value : [];
  const blocklist = blRes.status === 'fulfilled'
    ? blRes.value.matches[ip]
    : { hits: [], hit_count: 0, details: {} };
  const optionalProviders = optRes.status === 'fulfilled' ? optRes.value : {};

  // Compute transparent risk verdict
  const reasons = [];
  let verdict = 'benign_or_unlisted';
  const hits = blocklist?.hits || [];
  if (hits.includes('feodo_tracker_c2') || hits.includes('sslbl_botnet_c2') || hits.includes('spamhaus_drop')) {
    verdict = 'malicious';
    reasons.push(`Matched high-confidence blocklist(s): ${hits.join(', ')}`);
  } else if (hits.includes('cinsscore_badguys')) {
    verdict = 'suspicious';
    reasons.push('Listed on CINSscore active malicious attacker feed');
  } else if (hits.includes('tor_exit_node')) {
    verdict = 'scanner_or_tor';
    reasons.push('Active Tor exit node');
  }

  const vtMalicious = optionalProviders.virustotal?.last_analysis_stats?.malicious || 0;
  if (vtMalicious >= 3) {
    verdict = 'malicious';
    reasons.push(`VirusTotal: ${vtMalicious} vendor detections`);
  } else if (vtMalicious > 0 && verdict === 'benign_or_unlisted') {
    verdict = 'suspicious';
    reasons.push(`VirusTotal: ${vtMalicious} vendor detection(s)`);
  }

  const abuseScore = optionalProviders.abuseipdb?.abuse_confidence_score || 0;
  if (abuseScore >= 75) {
    verdict = 'malicious';
    reasons.push(`AbuseIPDB confidence ${abuseScore}%`);
  } else if (abuseScore >= 25 && verdict === 'benign_or_unlisted') {
    verdict = 'suspicious';
    reasons.push(`AbuseIPDB confidence ${abuseScore}%`);
  }

  if (Array.isArray(shodan?.vulns) && shodan.vulns.length > 0) {
    reasons.push(`Shodan InternetDB reports ${shodan.vulns.length} exposed CVE(s): ${shodan.vulns.slice(0, 5).join(', ')}`);
  }
  if (Array.isArray(shodan?.tags) && shodan.tags.length > 0) {
    reasons.push(`Shodan tags: ${shodan.tags.join(', ')}`);
  }

  return {
    ip,
    is_private: false,
    risk_verdict: verdict,
    reasons,
    blocklists: blocklist,
    shodan_internetdb: shodan
      ? {
          ports: shodan.ports || [],
          hostnames: shodan.hostnames || [],
          cpes: shodan.cpes || [],
          vulns: shodan.vulns || [],
          tags: shodan.tags || [],
        }
      : null,
    bgp_network: ripeData
      ? {
          asns: ripeData.asns || [],
          prefix: ripeData.prefix || '',
        }
      : null,
    rdap,
    reverse_dns: ptr,
    optional_providers: optionalProviders,
    ...(Object.keys(errors).length > 0 ? { provider_errors: errors } : {}),
  };
}

async function inspectDnsAndEmail(domain) {
  const [aRes, aaaaRes, mxRes, txtRes, nsRes, caaRes] = await Promise.allSettled([
    dns.resolve4(domain),
    dns.resolve6(domain),
    dns.resolveMx(domain),
    dns.resolveTxt(domain),
    dns.resolveNs(domain),
    dns.resolveCaa(domain),
  ]);
  const dmarcRes = await dns.resolveTxt(`_dmarc.${domain}`).catch(() => []);

  const txtRecords = txtRes.status === 'fulfilled' ? txtRes.value.map((parts) => parts.join('')) : [];
  const dmarcRecords = Array.isArray(dmarcRes) ? dmarcRes.map((parts) => parts.join('')) : [];
  const spfRecords = txtRecords.filter((t) => /^v=spf1\b/i.test(t));

  const spf = spfRecords[0] || '';
  const dmarc = dmarcRecords.find((t) => /^v=DMARC1\b/i.test(t)) || '';
  const dmarcPolicyMatch = /\bp=(none|quarantine|reject)\b/i.exec(dmarc);
  const dmarcPolicy = dmarcPolicyMatch ? dmarcPolicyMatch[1].toLowerCase() : 'missing';

  const findings = [];
  if (!spf) findings.push('Missing SPF record (spoofing risk)');
  else if (/\+all\b/i.test(spf)) findings.push('Weak SPF uses +all (allows any sender)');
  else if (/\?all\b/i.test(spf)) findings.push('Neutral SPF uses ?all');

  if (!dmarc) findings.push('Missing DMARC record at _dmarc.' + domain);
  else if (dmarcPolicy === 'none') findings.push('DMARC is monitor-only (p=none)');

  const caa = caaRes.status === 'fulfilled' ? caaRes.value : [];
  if (caa.length === 0) findings.push('No CAA records restricting TLS certificate issuance');

  return {
    domain,
    a: aRes.status === 'fulfilled' ? aRes.value : [],
    aaaa: aaaaRes.status === 'fulfilled' ? aaaaRes.value : [],
    mx: mxRes.status === 'fulfilled' ? mxRes.value.sort((x, y) => x.priority - y.priority) : [],
    ns: nsRes.status === 'fulfilled' ? nsRes.value : [],
    caa,
    email_security: {
      spf_present: Boolean(spf),
      spf_record: spf,
      dmarc_present: Boolean(dmarc),
      dmarc_policy: dmarcPolicy,
      dmarc_record: dmarc,
      posture_findings: findings,
    },
  };
}

async function handleEnrichDomain(args) {
  const domain = refangText(String(args.domain || ''))
    .trim()
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .toLowerCase();
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,24}$/i.test(domain)) {
    throw new Error(`Invalid domain name: ${domain}`);
  }

  const keys = getOptionalKeys();
  const [dnsInfo, rdapRes] = await Promise.allSettled([
    inspectDnsAndEmail(domain),
    fetchJson(`https://rdap.org/domain/${encodeURIComponent(domain)}`),
  ]);

  const dnsData = dnsInfo.status === 'fulfilled' ? dnsInfo.value : { domain, a: [], email_security: {} };
  const rdap = rdapRes.status === 'fulfilled' ? summarizeRdapEntity(rdapRes.value) : null;

  const resolvedIps = (dnsData.a || []).filter((ip) => !isPrivateOrReservedIpv4(ip)).slice(0, 5);
  const blocklistPivot = resolvedIps.length > 0 ? await checkIpAgainstBlocklists(resolvedIps) : null;

  const optionalProviders = {};
  if (keys.virustotal) {
    try {
      const vt = await fetchJson(
        `https://www.virustotal.com/api/v3/domains/${encodeURIComponent(domain)}`,
        { headers: { 'x-apikey': keys.virustotal } },
      );
      optionalProviders.virustotal = {
        last_analysis_stats: vt?.data?.attributes?.last_analysis_stats || {},
        reputation: vt?.data?.attributes?.reputation ?? null,
        categories: vt?.data?.attributes?.categories || {},
      };
    } catch (err) {
      optionalProviders.virustotal = { error: err.message };
    }
  }
  if (keys.otx) {
    try {
      const otx = await fetchJson(
        `https://otx.alienvault.com/api/v1/indicators/domain/${encodeURIComponent(domain)}/general`,
        { headers: { 'X-OTX-API-KEY': keys.otx } },
      );
      optionalProviders.alienvault_otx = {
        pulse_count: otx?.pulse_info?.count ?? 0,
        pulses: (otx?.pulse_info?.pulses || []).slice(0, 5).map((p) => p.name),
      };
    } catch (err) {
      optionalProviders.alienvault_otx = { error: err.message };
    }
  }

  const riskSignals = [];
  if (rdap?.age_days !== null && rdap?.age_days !== undefined && rdap.age_days < 30) {
    riskSignals.push(`Newly registered domain (${rdap.age_days} days old)`);
  }
  if (blocklistPivot) {
    for (const [ip, res] of Object.entries(blocklistPivot.matches)) {
      if (res.hit_count > 0) {
        riskSignals.push(`Resolved IP ${ip} matched blocklists: ${res.hits.join(', ')}`);
      }
    }
  }
  const vtMal = optionalProviders.virustotal?.last_analysis_stats?.malicious || 0;
  if (vtMal > 0) riskSignals.push(`VirusTotal: ${vtMal} malicious vendor detection(s)`);

  return {
    domain,
    risk_signals: riskSignals,
    dns: dnsData,
    rdap,
    resolved_ip_blocklists: blocklistPivot?.matches || {},
    optional_providers: optionalProviders,
  };
}

async function handleEnrichHash(args) {
  const hash = String(args.hash || '').trim().toLowerCase();
  const hashType = /^[a-f0-9]{64}$/.test(hash)
    ? 'sha256'
    : /^[a-f0-9]{40}$/.test(hash)
      ? 'sha1'
      : /^[a-f0-9]{32}$/.test(hash)
        ? 'md5'
        : '';
  if (!hashType) {
    throw new Error(`Invalid hash format (expected MD5, SHA1, or SHA256 hex): ${hash}`);
  }

  const keys = getOptionalKeys();
  const providers = {};
  const tasks = [];

  if (keys.virustotal) {
    tasks.push((async () => {
      try {
        const vt = await fetchJson(
          `https://www.virustotal.com/api/v3/files/${encodeURIComponent(hash)}`,
          { headers: { 'x-apikey': keys.virustotal } },
        );
        const attr = vt?.data?.attributes || {};
        providers.virustotal = {
          last_analysis_stats: attr.last_analysis_stats || {},
          meaningful_name: attr.meaningful_name || '',
          type_description: attr.type_description || '',
          popular_threat_classification: attr.popular_threat_classification || null,
          sha256: attr.sha256 || '',
        };
      } catch (err) {
        providers.virustotal = { error: err.message };
      }
    })());
  }

  if (keys.abusech) {
    tasks.push((async () => {
      try {
        const body = new URLSearchParams({ query: 'get_info', hash }).toString();
        const mb = await fetchJson('https://mb-api.abuse.ch/api/v1/', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Auth-Key': keys.abusech,
          },
          body,
        });
        providers.malwarebazaar = {
          query_status: mb.query_status || '',
          matches: (mb.data || []).slice(0, 3).map((d) => ({
            signature: d.signature,
            file_name: d.file_name,
            file_type: d.file_type,
            first_seen: d.first_seen,
            tags: d.tags || [],
          })),
        };
      } catch (err) {
        providers.malwarebazaar = { error: err.message };
      }
    })());
  }

  if (keys.otx) {
    tasks.push((async () => {
      try {
        const otx = await fetchJson(
          `https://otx.alienvault.com/api/v1/indicators/file/${encodeURIComponent(hash)}/general`,
          { headers: { 'X-OTX-API-KEY': keys.otx } },
        );
        providers.alienvault_otx = {
          pulse_count: otx?.pulse_info?.count ?? 0,
          pulses: (otx?.pulse_info?.pulses || []).slice(0, 5).map((p) => p.name),
        };
      } catch (err) {
        providers.alienvault_otx = { error: err.message };
      }
    })());
  }

  await Promise.allSettled(tasks);
  const activeCount = Object.keys(providers).length;
  return {
    hash,
    hash_type: hashType,
    providers_queried: Object.keys(providers),
    providers,
    ...(activeCount === 0
      ? {
          note: 'No hash-lookup API keys configured yet. Export VIRUSTOTAL_API_KEY, ABUSECH_AUTH_KEY (free MalwareBazaar key), or OTX_API_KEY to enable live malware hash lookups.',
        }
      : {}),
  };
}

function extractCvss(metrics = {}) {
  const list =
    metrics.cvssMetricV40 ||
    metrics.cvssMetricV31 ||
    metrics.cvssMetricV30 ||
    metrics.cvssMetricV2 ||
    [];
  const first = list[0];
  if (!first?.cvssData) return null;
  return {
    version: first.cvssData.version || '',
    base_score: first.cvssData.baseScore ?? null,
    base_severity: first.cvssData.baseSeverity || first.baseSeverity || '',
    vector: first.cvssData.vectorString || '',
  };
}

async function handleLookupCve(args) {
  const cve = String(args.cve_id || args.cve || '').trim().toUpperCase();
  if (!/^CVE-\d{4}-\d{4,7}$/.test(cve)) {
    throw new Error(`Invalid CVE ID (expected CVE-YYYY-NNNN): ${cve}`);
  }

  const keys = getOptionalKeys();
  const nvdHeaders = keys.nvd ? { apiKey: keys.nvd } : {};
  const [nvdRes, kevRes, epssRes] = await Promise.allSettled([
    fetchJson(`https://services.nvd.nist.gov/rest/json/cves/2.0?cveId=${encodeURIComponent(cve)}`, { headers: nvdHeaders }, 12_000),
    loadCisaKev(),
    fetchJson(`https://api.first.org/data/v1/epss?cve=${encodeURIComponent(cve)}`),
  ]);

  const errors = {};
  const nvdItem = nvdRes.status === 'fulfilled'
    ? nvdRes.value?.vulnerabilities?.[0]?.cve || null
    : (errors.nvd = nvdRes.reason?.message, null);
  const kevEntry = kevRes.status === 'fulfilled'
    ? kevRes.value.byCve.get(cve) || null
    : (errors.cisa_kev = kevRes.reason?.message, null);
  const epssEntry = epssRes.status === 'fulfilled'
    ? epssRes.value?.data?.[0] || null
    : (errors.first_epss = epssRes.reason?.message, null);

  const cvss = nvdItem ? extractCvss(nvdItem.metrics) : null;
  const epssScore = epssEntry?.epss !== undefined ? Number(epssEntry.epss) : null;
  const epssPercentile = epssEntry?.percentile !== undefined ? Number(epssEntry.percentile) : null;

  let priority = 'P4_LOW';
  if (kevEntry) priority = 'P0_EXPLOITED_KEV';
  else if ((epssScore !== null && epssScore >= 0.5) || (cvss?.base_score !== null && cvss?.base_score >= 9.0)) {
    priority = 'P1_CRITICAL_OR_HIGH_EPSS';
  } else if (cvss?.base_score !== null && cvss?.base_score >= 7.0) {
    priority = 'P2_HIGH';
  } else if (cvss?.base_score !== null && cvss?.base_score >= 4.0) {
    priority = 'P3_MODERATE';
  }

  const description = (nvdItem?.descriptions || []).find((d) => d.lang === 'en')?.value || '';
  const cwes = [...new Set(
    (nvdItem?.weaknesses || [])
      .flatMap((w) => w.description || [])
      .map((d) => d.value)
      .filter((v) => v && v !== 'NVD-CWE-noinfo'),
  )];
  const references = (nvdItem?.references || []).slice(0, 8).map((r) => r.url);

  return {
    cve_id: cve,
    priority,
    in_cisa_kev: Boolean(kevEntry),
    cisa_kev: kevEntry
      ? {
          vendor_project: kevEntry.vendorProject,
          product: kevEntry.product,
          vulnerability_name: kevEntry.vulnerabilityName,
          date_added: kevEntry.dateAdded,
          due_date: kevEntry.dueDate,
          known_ransomware_use: kevEntry.knownRansomwareCampaignUse,
          required_action: kevEntry.requiredAction,
        }
      : null,
    epss: epssScore !== null
      ? {
          probability: epssScore,
          probability_pct: `${(epssScore * 100).toFixed(2)}%`,
          percentile: epssPercentile,
          date: epssEntry.date || '',
        }
      : null,
    cvss,
    cwes,
    published: nvdItem?.published || '',
    last_modified: nvdItem?.lastModified || '',
    description,
    references,
    ...(Object.keys(errors).length > 0 ? { provider_errors: errors } : {}),
  };
}

async function handleSearchCisaKev(args) {
  const kev = await loadCisaKev();
  const query = String(args.query || '').trim().toLowerCase();
  const vendor = String(args.vendor || '').trim().toLowerCase();
  const ransomwareOnly = Boolean(args.ransomware_only);
  const limit = Math.max(1, Math.min(Number(args.limit || 20) || 20, 100));

  let filtered = kev.vulnerabilities;
  if (vendor) {
    filtered = filtered.filter((v) => String(v.vendorProject || '').toLowerCase().includes(vendor));
  }
  if (query) {
    filtered = filtered.filter((v) =>
      `${v.cveID} ${v.vendorProject} ${v.product} ${v.vulnerabilityName} ${v.shortDescription}`
        .toLowerCase()
        .includes(query),
    );
  }
  if (ransomwareOnly) {
    filtered = filtered.filter((v) => String(v.knownRansomwareCampaignUse || '').toLowerCase() === 'known');
  }

  const sorted = [...filtered].sort((a, b) => String(b.dateAdded || '').localeCompare(String(a.dateAdded || '')));
  return {
    catalog_version: kev.catalogVersion,
    date_released: kev.dateReleased,
    total_catalog_entries: kev.count,
    matched_count: sorted.length,
    truncated: sorted.length > limit,
    vulnerabilities: sorted.slice(0, limit).map((v) => ({
      cve_id: v.cveID,
      vendor: v.vendorProject,
      product: v.product,
      name: v.vulnerabilityName,
      date_added: v.dateAdded,
      due_date: v.dueDate,
      known_ransomware_use: v.knownRansomwareCampaignUse,
      required_action: v.requiredAction,
    })),
  };
}

async function handleCheckPackageVulns(args) {
  const ecosystem = String(args.ecosystem || '').trim();
  const pkgName = String(args.package_name || '').trim();
  const version = args.version ? String(args.version).trim() : '';
  if (!ecosystem || !pkgName) {
    throw new Error('ecosystem and package_name are required (e.g., ecosystem="npm", package_name="lodash")');
  }

  const body = {
    package: { name: pkgName, ecosystem },
    ...(version ? { version } : {}),
  };
  const data = await fetchJson('https://api.osv.dev/v1/query', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }, 12_000);

  const vulns = (data.vulns || []).map((v) => ({
    id: v.id,
    aliases: v.aliases || [],
    summary: v.summary || '',
    published: v.published || '',
    modified: v.modified || '',
    severity: v.severity || [],
    fixed_versions: (v.affected || [])
      .flatMap((a) => a.ranges || [])
      .flatMap((r) => r.events || [])
      .map((e) => e.fixed)
      .filter(Boolean),
  }));

  return {
    ecosystem,
    package_name: pkgName,
    version: version || '(all versions)',
    vulnerability_count: vulns.length,
    vulnerabilities: vulns.slice(0, 50),
    truncated: vulns.length > 50,
  };
}

function parseDependencyManifest(filePath) {
  const abs = path.resolve(filePath);
  if (!existsSync(abs)) throw new Error(`Dependency file not found: ${abs}`);
  const base = path.basename(abs).toLowerCase();
  const raw = readFileSync(abs, 'utf8');
  const deps = [];

  if (base === 'package-lock.json') {
    const parsed = JSON.parse(raw);
    const seen = new Set();
    if (parsed.packages && typeof parsed.packages === 'object') {
      for (const [pkgPath, meta] of Object.entries(parsed.packages)) {
        if (!pkgPath || !meta?.version) continue;
        const name = meta.name || pkgPath.split('node_modules/').pop();
        if (!name || seen.has(`${name}@${meta.version}`)) continue;
        seen.add(`${name}@${meta.version}`);
        deps.push({ ecosystem: 'npm', name, version: String(meta.version) });
      }
    }
  } else if (base === 'package.json') {
    const parsed = JSON.parse(raw);
    const merged = { ...(parsed.dependencies || {}), ...(parsed.devDependencies || {}) };
    for (const [name, spec] of Object.entries(merged)) {
      const cleaned = String(spec).replace(/^[~^>=<\s]+/, '').split(/\s+/)[0];
      if (/^\d+\.\d+/.test(cleaned)) {
        deps.push({ ecosystem: 'npm', name, version: cleaned });
      }
    }
  } else if (base.endsWith('.txt') || base.includes('requirements')) {
    for (const line of raw.split(/\r?\n/)) {
      const cleaned = line.split('#')[0].trim();
      if (!cleaned || cleaned.startsWith('-')) continue;
      const match = /^([A-Za-z0-9_.-]+)\s*==\s*([A-Za-z0-9_.+-]+)/.exec(cleaned);
      if (match) deps.push({ ecosystem: 'PyPI', name: match[1], version: match[2] });
    }
  } else if (base === 'go.mod') {
    for (const line of raw.split(/\r?\n/)) {
      const cleaned = line.split('//')[0].trim();
      const match = /^(?:require\s+)?([a-z0-9.-]+\/[^\s]+)\s+v([0-9][^\s]*)$/i.exec(cleaned);
      if (match) deps.push({ ecosystem: 'Go', name: match[1], version: match[2] });
    }
  } else {
    throw new Error(`Unsupported dependency manifest '${base}'. Supported: package.json, package-lock.json, requirements.txt, go.mod.`);
  }

  return { file: abs, deps };
}

async function handleAuditDependencyFile(args) {
  const { file, deps } = parseDependencyManifest(String(args.file_path || ''));
  const maxDeps = Math.min(deps.length, 250);
  const slice = deps.slice(0, maxDeps);
  if (slice.length === 0) {
    return { file, dependencies_scanned: 0, vulnerable_packages: [], note: 'No pinned package versions found.' };
  }

  const queries = slice.map((d) => ({
    package: { name: d.name, ecosystem: d.ecosystem },
    version: d.version,
  }));
  const batch = await fetchJson('https://api.osv.dev/v1/querybatch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ queries }),
  }, 15_000);

  const vulnerable = [];
  const results = Array.isArray(batch.results) ? batch.results : [];
  for (let i = 0; i < slice.length; i += 1) {
    const hits = results[i]?.vulns || [];
    if (hits.length > 0) {
      vulnerable.push({
        ecosystem: slice[i].ecosystem,
        package_name: slice[i].name,
        version: slice[i].version,
        advisory_ids: hits.map((h) => h.id),
        advisory_count: hits.length,
      });
    }
  }

  return {
    file,
    dependencies_total: deps.length,
    dependencies_scanned: slice.length,
    truncated: deps.length > maxDeps,
    vulnerable_package_count: vulnerable.length,
    vulnerable_packages: vulnerable,
  };
}

async function handleLookupAsn(args) {
  const raw = String(args.asn || '').trim().toUpperCase();
  const asnNum = raw.replace(/^AS/, '');
  if (!/^\d{1,10}$/.test(asnNum)) {
    throw new Error(`Invalid ASN (expected e.g. AS13335 or 13335): ${raw}`);
  }
  const [overviewRes, prefixesRes] = await Promise.allSettled([
    fetchJson(`https://stat.ripe.net/data/as-overview/data.json?resource=AS${asnNum}`),
    fetchJson(`https://stat.ripe.net/data/announced-prefixes/data.json?resource=AS${asnNum}`),
  ]);

  const overview = overviewRes.status === 'fulfilled' ? overviewRes.value?.data || {} : {};
  const prefixes = prefixesRes.status === 'fulfilled'
    ? (prefixesRes.value?.data?.prefixes || []).map((p) => p.prefix)
    : [];

  return {
    asn: `AS${asnNum}`,
    holder: overview.holder || '',
    announced: Boolean(overview.announced),
    block: overview.block || null,
    announced_prefix_count: prefixes.length,
    announced_prefixes_sample: prefixes.slice(0, 30),
    truncated: prefixes.length > 30,
  };
}

async function handleCheckBlocklists(args) {
  const rawIps = Array.isArray(args.ips) ? args.ips : [];
  if (rawIps.length === 0) throw new Error('ips array must contain at least one IPv4 address');
  const ips = [...new Set(rawIps.map((x) => refangText(String(x)).trim()).filter(Boolean))].slice(0, 50);
  const res = await checkIpAgainstBlocklists(ips);
  const flagged = Object.entries(res.matches)
    .filter(([, v]) => v.hit_count > 0)
    .map(([ip, v]) => ({ ip, hits: v.hits, details: v.details }));
  return {
    checked_count: ips.length,
    flagged_count: flagged.length,
    flagged,
    matches: res.matches,
    feeds_checked: res.feeds_checked,
    ...(res.feed_errors ? { feed_errors: res.feed_errors } : {}),
  };
}

async function handleFeedStatus() {
  const keys = getOptionalKeys();
  const cacheSummary = {};
  for (const [key, entry] of feedCache.entries()) {
    cacheSummary[key] = {
      age_seconds: Math.floor((Date.now() - entry.loadedAt) / 1000),
      count: entry.data?.count ?? null,
    };
  }
  return {
    server: SERVER_NAME,
    version: SERVER_VERSION,
    cache_ttl_ms: DEFAULT_CACHE_TTL_MS,
    timeout_ms: DEFAULT_TIMEOUT_MS,
    keyless_providers: [
      'shodan_internetdb',
      'cisa_kev',
      'first_epss',
      'nvd_cve_v2',
      'osv_dev',
      'rdap',
      'ripestat',
      'feodo_tracker_c2',
      'sslbl_botnet_c2',
      'spamhaus_drop',
      'cinsscore_badguys',
      'tor_exit_nodes',
      'native_dns_spf_dmarc',
    ],
    optional_keyed_providers: {
      virustotal: Boolean(keys.virustotal),
      abuseipdb: Boolean(keys.abuseipdb),
      greynoise: Boolean(keys.greynoise),
      alienvault_otx: Boolean(keys.otx),
      malwarebazaar_abusech: Boolean(keys.abusech),
      nvd_api_key: Boolean(keys.nvd),
    },
    loaded_feed_caches: cacheSummary,
  };
}

export const TOOLS = [
  {
    name: 'enrich_ip',
    description: 'Enrich a public IPv4 address across Shodan InternetDB (ports/CPEs/CVEs), RIPEstat BGP/ASN, RDAP, reverse DNS, 5 live keyless blocklists (Feodo C2, SSLBL C2, Spamhaus DROP CIDR, CINSscore, Tor exits), plus optional VirusTotal/AbuseIPDB/GreyNoise/OTX.',
    inputSchema: {
      type: 'object',
      properties: { ip: { type: 'string', description: 'IPv4 address (supports defanged format like 1[.]2[.]3[.]4)' } },
      required: ['ip'],
    },
    handler: handleEnrichIp,
  },
  {
    name: 'enrich_domain',
    description: 'Enrich a domain across DNS (A/AAAA/MX/NS/TXT/CAA), SPF/DMARC email posture, RDAP registration & domain age, resolved-IP blocklist pivot, plus optional VirusTotal & AlienVault OTX.',
    inputSchema: {
      type: 'object',
      properties: { domain: { type: 'string', description: 'Domain name (supports defanged format)' } },
      required: ['domain'],
    },
    handler: handleEnrichDomain,
  },
  {
    name: 'enrich_hash',
    description: 'Look up an MD5, SHA1, or SHA256 file hash across configured keyed malware providers (VirusTotal, MalwareBazaar, AlienVault OTX).',
    inputSchema: {
      type: 'object',
      properties: { hash: { type: 'string', description: 'MD5, SHA1, or SHA256 hex digest' } },
      required: ['hash'],
    },
    handler: handleEnrichHash,
  },
  {
    name: 'lookup_cve',
    description: 'Build a full vulnerability dossier for a CVE ID combining NIST NVD v2 (CVSS/CWE/references), CISA Known Exploited Vulnerabilities (KEV + ransomware flag), and FIRST EPSS exploitation probability.',
    inputSchema: {
      type: 'object',
      properties: { cve_id: { type: 'string', description: 'CVE identifier (e.g., CVE-2021-44228)' } },
      required: ['cve_id'],
    },
    handler: handleLookupCve,
  },
  {
    name: 'search_cisa_kev',
    description: 'Search or list recent entries in the live CISA Known Exploited Vulnerabilities (KEV) catalog by keyword, vendor, or ransomware campaign usage.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional keyword matching CVE, vendor, product, or description' },
        vendor: { type: 'string', description: 'Optional vendor filter (e.g., Microsoft, Cisco, Ivanti)' },
        ransomware_only: { type: 'boolean', description: 'If true, return only CVEs with Known ransomware campaign use' },
        limit: { type: 'integer', description: 'Max entries to return (1-100, default 20)' },
      },
    },
    handler: handleSearchCisaKev,
  },
  {
    name: 'check_package_vulns',
    description: 'Query Google OSV.dev for known vulnerabilities affecting an open-source package and optional exact version.',
    inputSchema: {
      type: 'object',
      properties: {
        ecosystem: { type: 'string', description: 'OSV ecosystem (npm, PyPI, Go, crates.io, Maven, NuGet, Debian, Ubuntu, Alpine)' },
        package_name: { type: 'string', description: 'Exact package name' },
        version: { type: 'string', description: 'Optional exact package version' },
      },
      required: ['ecosystem', 'package_name'],
    },
    handler: handleCheckPackageVulns,
  },
  {
    name: 'audit_dependency_file',
    description: 'Parse a local package.json, package-lock.json, requirements.txt, or go.mod and batch-query OSV.dev for all known vulnerable dependencies.',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: { type: 'string', description: 'Path to package.json, package-lock.json, requirements.txt, or go.mod' },
      },
      required: ['file_path'],
    },
    handler: handleAuditDependencyFile,
  },
  {
    name: 'lookup_asn',
    description: 'Look up an Autonomous System Number (ASN) via RIPEstat for holder organization and announced BGP prefixes.',
    inputSchema: {
      type: 'object',
      properties: { asn: { type: 'string', description: 'ASN such as AS13335 or 13335' } },
      required: ['asn'],
    },
    handler: handleLookupAsn,
  },
  {
    name: 'check_blocklists',
    description: 'Batch-check up to 50 IPv4 addresses against live Feodo Tracker C2, SSLBL C2, Spamhaus DROP CIDRs, CINSscore Badguys, and Tor Exit Nodes.',
    inputSchema: {
      type: 'object',
      properties: {
        ips: { type: 'array', items: { type: 'string' }, description: 'List of IPv4 addresses to check' },
      },
      required: ['ips'],
    },
    handler: handleCheckBlocklists,
  },
  {
    name: 'extract_iocs',
    description: 'Extract deduplicated public/private IPv4s, domains, URLs, MD5/SHA1/SHA256 hashes, CVEs, and MITRE ATT&CK technique IDs from raw logs or text (defang-aware).',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string', description: 'Raw text, alert JSON, email headers, or log excerpt' } },
      required: ['text'],
    },
    handler: async (args) => extractIocsFromText(String(args.text || '')),
  },
  {
    name: 'check_dns_email_security',
    description: 'Inspect DNS records (A, AAAA, MX, NS, CAA) and SPF/DMARC email anti-spoofing posture for a domain.',
    inputSchema: {
      type: 'object',
      properties: { domain: { type: 'string', description: 'Target domain name' } },
      required: ['domain'],
    },
    handler: async (args) => {
      const domain = refangText(String(args.domain || '')).trim().toLowerCase();
      if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,24}$/i.test(domain)) {
        throw new Error(`Invalid domain name: ${domain}`);
      }
      return inspectDnsAndEmail(domain);
    },
  },
  {
    name: 'feed_status',
    description: 'Report active keyless threat-intel feeds, cache ages/sizes, and which optional API-keyed providers are enabled.',
    inputSchema: { type: 'object', properties: {} },
    handler: handleFeedStatus,
  },
];

const TOOL_MAP = new Map(TOOLS.map((t) => [t.name, t]));

/**
 * Handle a single JSON-RPC 2.0 MCP message and return a response object (or null for notifications).
 * @param {Record<string, unknown>} msg - Parsed JSON-RPC request or notification.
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
  log(`MCP stdio ready (${TOOLS.length} defensive threat-intel tools)`);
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
