/**
 * Shared HUD Hologram Event Bus, God's Eye View Pin Store, and passive Email/Domain OSINT lookup
 * for `@chappa/core`.
 *
 * File-backed under `$CHAPPA_HOME` (default `~/.chappa`, `0600` owner-only) so both the in-process
 * DeepSeek Harness `webServer` handler and the out-of-process stdio MCP server (`hud_mcp.mjs`) share
 * the same live hologram stream and God's Eye View state with zero extra ports or credentials.
 *
 * @module @chappa/core/hud_bus
 */

import { createHash } from 'node:crypto';
import dns from 'node:dns/promises';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
function resolveHackingToolCatalog() {
  const candidates = [
    process.env.CHAPPA_HACKINGTOOL_CATALOG || '',
    process.env.CHAPPA_PLUGINS_DIR ? path.join(process.env.CHAPPA_PLUGINS_DIR, 'hackingtool', 'tools_catalog.json') : '',
    path.resolve(THIS_DIR, '..', 'hackingtool', 'tools_catalog.json'),
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return candidates[candidates.length - 1];
}
export const CHAPPA_V3_VERSION = '3.0.5';
const GITHUB_RELEASES_API = 'https://api.github.com/repos/wearecyberrock/chappa-V3-deepseek-harness/releases?per_page=8';

const MAX_BUS_EVENTS = 160;
const MAX_PINS = 120;
const MAX_ARCS = 80;
const EMAIL_RE = /^[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,253}\.[A-Z]{2,63}$/iu;

const PROVIDER_PROFILES = Object.freeze({
  'gmail.com': {
    provider: 'Google Gmail',
    infrastructure: 'Google Global Edge (AS15169)',
    hq: { label: 'Google Cloud · Mountain View, US', lat: 37.422, lon: -122.0841 },
    notes: [
      'Google consumer mail infrastructure with strict TLS, SPF, DKIM, and DMARC enforcement.',
      'Dots in the local part are ignored by Gmail routing; plus-tags (`user+tag`) route to the same inbox.',
    ],
    surfaceChecks: ['Google Calendar / Docs sharing', 'Gravatar hash profile', 'GitHub commit author match', 'Public breach corpus (HIBP)'],
  },
  'googlemail.com': {
    provider: 'Google Gmail (Alias Domain)',
    infrastructure: 'Google Global Edge (AS15169)',
    hq: { label: 'Google Cloud · Mountain View, US', lat: 37.422, lon: -122.0841 },
    notes: ['Alias domain mapped to Google consumer Gmail routing.'],
    surfaceChecks: ['Google Workspace / Drive metadata', 'Gravatar hash profile', 'GitHub commit author match'],
  },
  'outlook.com': {
    provider: 'Microsoft Outlook / Exchange Online',
    infrastructure: 'Microsoft Azure Global (AS8075)',
    hq: { label: 'Microsoft · Redmond, US', lat: 47.6423, lon: -122.1391 },
    notes: ['Microsoft consumer mail infrastructure with EOP filtering.'],
    surfaceChecks: ['Microsoft Teams / Skype federation', 'Gravatar hash profile', 'Public breach corpus'],
  },
  'proton.me': {
    provider: 'Proton Mail (Encrypted)',
    infrastructure: 'Proton AG · Switzerland (AS62371)',
    hq: { label: 'Proton AG · Geneva, CH', lat: 46.2044, lon: 6.1432 },
    notes: ['End-to-end PGP capable Swiss mail provider; public PGP keys may be published via WKD.'],
    surfaceChecks: ['Proton WKD OpenPGP key lookup', 'Gravatar hash profile'],
  },
  'protonmail.com': {
    provider: 'Proton Mail (Encrypted)',
    infrastructure: 'Proton AG · Switzerland (AS62371)',
    hq: { label: 'Proton AG · Geneva, CH', lat: 46.2044, lon: 6.1432 },
    notes: ['End-to-end PGP capable Swiss mail provider; public PGP keys may be published via WKD.'],
    surfaceChecks: ['Proton WKD OpenPGP key lookup', 'Gravatar hash profile'],
  },
  'icloud.com': {
    provider: 'Apple iCloud Mail',
    infrastructure: 'Apple Global Network (AS714)',
    hq: { label: 'Apple Park · Cupertino, US', lat: 37.3346, lon: -122.009 },
    notes: ['Apple iCloud consumer mail infrastructure.'],
    surfaceChecks: ['Gravatar hash profile', 'Public breach corpus'],
  },
});

/** @returns {string} Active Chappa home directory. */
export function chappaHomeDir() {
  return process.env.CHAPPA_HOME || path.join(os.homedir(), '.chappa');
}

/** @returns {string} Path to the shared HUD hologram event bus NDJSON file. */
export function hudBusFile() {
  return path.join(chappaHomeDir(), 'hud-bus.jsonl');
}

/** @returns {string} Path to the persisted God's Eye View tactical pin store. */
export function godsEyeStateFile() {
  return path.join(chappaHomeDir(), 'godseye-state.json');
}

function ensureHomeDir() {
  mkdirSync(chappaHomeDir(), { recursive: true, mode: 0o700 });
}

function secureChmod(filePath) {
  try {
    chmodSync(filePath, 0o600);
  } catch {
    // Windows ignores POSIX mode bits; directory lives in user profile.
  }
}

function writeAtomic(filePath, text) {
  ensureHomeDir();
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, text, { mode: 0o600 });
  renameSync(tmp, filePath);
  secureChmod(filePath);
}

function readAllBusEvents() {
  const file = hudBusFile();
  if (!existsSync(file)) return [];
  let raw = '';
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    // Missing or concurrently rotated file; treat as empty stream.
    return [];
  }
  const out = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed.seq === 'number' && typeof parsed.type === 'string') {
        out.push(parsed);
      }
    } catch {
      // Ignore partial trailing line during concurrent write.
    }
  }
  return out;
}

/**
 * Append a HUD event (hologram summon, dismiss, view switch, God's Eye plot/fly, mask state).
 * @param {Record<string, unknown>} event - Event payload with `type`.
 * @returns {Record<string, unknown>} Stored event with monotonic `seq` and `ts`.
 */
export function pushHudEvent(event) {
  ensureHomeDir();
  const existing = readAllBusEvents();
  const lastSeq = existing.length ? existing[existing.length - 1].seq : 0;
  const record = {
    ...event,
    type: String(event?.type || 'summon_panel'),
    seq: lastSeq + 1,
    ts: Date.now(),
  };
  const file = hudBusFile();
  if (existing.length >= MAX_BUS_EVENTS) {
    const trimmed = existing.slice(-(MAX_BUS_EVENTS - 20));
    trimmed.push(record);
    writeAtomic(file, `${trimmed.map((e) => JSON.stringify(e)).join('\n')}\n`);
  } else {
    appendFileSync(file, `${JSON.stringify(record)}\n`, { mode: 0o600 });
    secureChmod(file);
  }
  return record;
}

/**
 * Read HUD events newer than `sinceSeq`.
 * @param {number} [sinceSeq] - Last seen sequence number (`-1` or `0` to read recent tail).
 * @returns {{ ok: true, seq: number, events: Array<Record<string, unknown>> }}
 */
export function pollHudEvents(sinceSeq = -1) {
  const all = readAllBusEvents();
  const latest = all.length ? all[all.length - 1].seq : 0;
  const cursor = Number.isFinite(Number(sinceSeq)) ? Number(sinceSeq) : -1;
  if (cursor < 0) {
    return { ok: true, seq: latest, events: [] };
  }
  const events = all.filter((e) => e.seq > cursor);
  return { ok: true, seq: latest, events };
}

/**
 * Validate and normalize a tactical geospatial pin.
 * @param {Record<string, unknown>} raw - Raw pin payload.
 * @returns {Record<string, unknown> | null} Normalized pin, or null when coordinates are invalid.
 */
export function normalizePin(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const lat = Number(raw.lat);
  const lon = Number(raw.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return null;
  }
  const sevRaw = String(raw.severity || 'info').toLowerCase();
  const severity = ['critical', 'high', 'medium', 'low', 'info', 'ok'].includes(sevRaw) ? sevRaw : 'info';
  const id = String(raw.id || `${lat.toFixed(3)},${lon.toFixed(3)}:${String(raw.label || 'pin').slice(0, 24)}`).slice(0, 80);
  return {
    id,
    label: String(raw.label || 'TARGET').slice(0, 80),
    lat: Number(lat.toFixed(5)),
    lon: Number(lon.toFixed(5)),
    severity,
    kind: String(raw.kind || 'ioc').slice(0, 32),
    ip: raw.ip ? String(raw.ip).slice(0, 64) : '',
    asn: raw.asn ? String(raw.asn).slice(0, 80) : '',
    notes: raw.notes ? String(raw.notes).slice(0, 280) : '',
    ts: Number(raw.ts) || Date.now(),
  };
}

/**
 * Validate and normalize a great-circle arc between two coordinates.
 * @param {Record<string, unknown>} raw - Raw arc payload.
 * @returns {Record<string, unknown> | null}
 */
export function normalizeArc(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const fromLat = Number(raw.fromLat);
  const fromLon = Number(raw.fromLon);
  const toLat = Number(raw.toLat);
  const toLon = Number(raw.toLon);
  if (
    !Number.isFinite(fromLat) || !Number.isFinite(fromLon)
    || !Number.isFinite(toLat) || !Number.isFinite(toLon)
    || Math.abs(fromLat) > 90 || Math.abs(toLat) > 90
    || Math.abs(fromLon) > 180 || Math.abs(toLon) > 180
  ) {
    return null;
  }
  return {
    fromLat: Number(fromLat.toFixed(5)),
    fromLon: Number(fromLon.toFixed(5)),
    toLat: Number(toLat.toFixed(5)),
    toLon: Number(toLon.toFixed(5)),
    label: String(raw.label || '').slice(0, 64),
    severity: String(raw.severity || 'high').toLowerCase(),
  };
}

/**
 * Read current persisted God's Eye View pins, arcs, and camera focus.
 * @returns {{ pins: Array<Record<string, unknown>>, arcs: Array<Record<string, unknown>>, focus: Record<string, unknown> | null }}
 */
export function getGodsEyeState() {
  const file = godsEyeStateFile();
  if (!existsSync(file)) return { pins: [], arcs: [], focus: null };
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return {
      pins: Array.isArray(parsed.pins) ? parsed.pins : [],
      arcs: Array.isArray(parsed.arcs) ? parsed.arcs : [],
      focus: parsed.focus && typeof parsed.focus === 'object' ? parsed.focus : null,
    };
  } catch {
    // Corrupted state file: fall back to clean store.
    return { pins: [], arcs: [], focus: null };
  }
}

function saveGodsEyeState(state) {
  writeAtomic(godsEyeStateFile(), `${JSON.stringify(state, null, 2)}\n`);
}

/**
 * Plot tactical pins and/or great-circle arcs onto God's Eye View and broadcast via HUD bus.
 * @param {{
 *   pins?: Array<Record<string, unknown>>,
 *   arcs?: Array<Record<string, unknown>>,
 *   focus?: Record<string, unknown>,
 *   replace?: boolean,
 *   switchView?: boolean,
 *   openHologram?: boolean,
 *   title?: string,
 * }} input - Plot instructions.
 * @returns {{ state: ReturnType<typeof getGodsEyeState>, event: Record<string, unknown> }}
 */
export function plotGodsEye(input = {}) {
  const current = getGodsEyeState();
  const incomingPins = (Array.isArray(input.pins) ? input.pins : []).map(normalizePin).filter(Boolean);
  const incomingArcs = (Array.isArray(input.arcs) ? input.arcs : []).map(normalizeArc).filter(Boolean);

  const byId = new Map();
  if (!input.replace) {
    for (const p of current.pins) byId.set(p.id, p);
  }
  for (const p of incomingPins) byId.set(p.id, p);
  const pins = Array.from(byId.values()).slice(-MAX_PINS);
  const arcs = (input.replace ? incomingArcs : [...current.arcs, ...incomingArcs]).slice(-MAX_ARCS);

  let focus = current.focus;
  if (input.focus && typeof input.focus === 'object') {
    const lat = Number(input.focus.lat);
    const lon = Number(input.focus.lon);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      focus = {
        lat: Number(lat.toFixed(5)),
        lon: Number(lon.toFixed(5)),
        alt: Math.max(5000, Number(input.focus.alt) || 850000),
        label: String(input.focus.label || 'TARGET').slice(0, 80),
      };
    }
  } else if (incomingPins.length > 0) {
    const first = incomingPins[incomingPins.length - 1];
    focus = { lat: first.lat, lon: first.lon, alt: 850000, label: first.label };
  }

  const state = { pins, arcs, focus };
  saveGodsEyeState(state);

  const event = pushHudEvent({
    type: 'godseye_plot',
    pins: incomingPins,
    arcs: incomingArcs,
    focus,
    switchView: Boolean(input.switchView),
    openHologram: Boolean(input.openHologram),
    title: String(input.title || "God's Eye View · Tactical Plot").slice(0, 96),
  });
  return { state, event };
}

/**
 * Focus the God's Eye View camera on coordinates and optionally switch view.
 * @param {{ lat: number, lon: number, alt?: number, label?: string, switchView?: boolean }} input - Target.
 * @returns {{ focus: Record<string, unknown>, event: Record<string, unknown> }}
 */
export function focusGodsEye(input) {
  const lat = Number(input?.lat);
  const lon = Number(input?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new Error('Valid lat (-90..90) and lon (-180..180) are required');
  }
  const focus = {
    lat: Number(lat.toFixed(5)),
    lon: Number(lon.toFixed(5)),
    alt: Math.max(5000, Number(input?.alt) || 750000),
    label: String(input?.label || 'FOCUS').slice(0, 80),
  };
  const current = getGodsEyeState();
  saveGodsEyeState({ ...current, focus });
  const event = pushHudEvent({
    type: 'godseye_fly',
    ...focus,
    switchView: Boolean(input?.switchView),
  });
  return { focus, event };
}

/**
 * Probe whether a local service URL (such as Vigil SOC or God's Eye View) is reachable.
 * Only probes loopback addresses to prevent unintended outbound SSRF.
 * @param {string} rawUrl - Configured service URL.
 * @param {number} [timeoutMs] - Probe timeout in ms.
 * @param {typeof fetch} [fetchImpl] - Fetch implementation.
 * @returns {Promise<{ live: boolean, url: string, status: number }>}
 */
export async function probeLocalService(rawUrl, timeoutMs = 650, fetchImpl = fetch) {
  const url = String(rawUrl || '').trim();
  if (!url) return { live: false, url: '', status: 0 };
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return { live: false, url, status: 0 };
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1') {
    return { live: false, url, status: 0 };
  }
  try {
    const res = await fetchImpl(url, { method: 'GET', signal: AbortSignal.timeout(timeoutMs) });
    return { live: res.status >= 200 && res.status < 500, url, status: res.status };
  } catch {
    // Service offline or unreachable on loopback.
    return { live: false, url, status: 0 };
  }
}

/**
 * Passive, read-only OSINT & mail-posture lookup for an email address (e.g. Gmail).
 * Uses only passive DNS (MX, SPF, DMARC, A) and deterministic Gravatar/provider fingerprinting;
 * never sends email, never probes login forms, and never accesses private data.
 *
 * @param {string} rawEmail - Email address to inspect.
 * @param {{ resolver?: { resolveMx: Function, resolveTxt: Function, resolve4: Function } }} [opts]
 * @returns {Promise<Record<string, unknown>>} Structured hologram dossier payload.
 */
export async function lookupEmailOsint(rawEmail, opts = {}) {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) {
    throw new Error('Provide a valid email address (e.g. analyst@gmail.com)');
  }
  const [localPart, domain] = email.split('@');
  const resolver = opts.resolver || dns;

  const isGmail = domain === 'gmail.com' || domain === 'googlemail.com';
  const canonicalLocal = isGmail ? localPart.split('+')[0].replaceAll('.', '') : localPart.split('+')[0];
  const plusTag = localPart.includes('+') ? localPart.slice(localPart.indexOf('+') + 1) : '';
  const canonicalEmail = `${canonicalLocal}@${domain}`;

  const gravatarSha256 = createHash('sha256').update(email).digest('hex');
  const gravatarMd5 = createHash('md5').update(email).digest('hex');
  const profile = PROVIDER_PROFILES[domain] || null;

  let mxRecords = [];
  let spfRecord = '';
  let dmarcRecord = '';
  let domainIps = [];
  let dnsOnline = true;

  try {
    const mx = await resolver.resolveMx(domain);
    mxRecords = (Array.isArray(mx) ? mx : [])
      .sort((a, b) => (a.priority || 0) - (b.priority || 0))
      .slice(0, 6)
      .map((m) => ({ priority: m.priority, exchange: String(m.exchange || '') }));
  } catch {
    dnsOnline = false;
  }

  try {
    const txt = await resolver.resolveTxt(domain);
    const flat = (Array.isArray(txt) ? txt : []).map((chunks) => (Array.isArray(chunks) ? chunks.join('') : String(chunks)));
    spfRecord = flat.find((s) => /^v=spf1\b/i.test(s)) || '';
  } catch {
    // No SPF TXT record or DNS unavailable.
  }

  try {
    const dmarc = await resolver.resolveTxt(`_dmarc.${domain}`);
    const flat = (Array.isArray(dmarc) ? dmarc : []).map((chunks) => (Array.isArray(chunks) ? chunks.join('') : String(chunks)));
    dmarcRecord = flat.find((s) => /^v=dmarc1\b/i.test(s)) || '';
  } catch {
    // No DMARC record or DNS unavailable.
  }

  try {
    const ips = await resolver.resolve4(mxRecords[0]?.exchange || domain);
    domainIps = (Array.isArray(ips) ? ips : []).slice(0, 4);
  } catch {
    // No A record resolved.
  }

  const inferredProvider = profile
    ? profile.provider
    : mxRecords.some((m) => /google\.com|googlemail\.com/i.test(m.exchange))
      ? 'Google Workspace (Custom Domain)'
      : mxRecords.some((m) => /protection\.outlook\.com|mail\.protection/i.test(m.exchange))
        ? 'Microsoft 365 / Exchange Online'
        : mxRecords.some((m) => /protonmail\.ch/i.test(m.exchange))
          ? 'Proton Mail (Custom Domain)'
          : mxRecords.length
            ? `Custom MX (${mxRecords[0].exchange})`
            : 'Unresolved / Offline DNS';

  let riskScore = 18;
  if (!mxRecords.length && dnsOnline) riskScore += 42;
  if (!spfRecord && dnsOnline) riskScore += 14;
  if (!dmarcRecord && dnsOnline) riskScore += 18;
  if (plusTag) riskScore += 5;
  if (/^(admin|root|security|billing|support|noreply|postmaster)$/i.test(canonicalLocal)) riskScore += 8;
  riskScore = Math.min(100, Math.max(5, riskScore));

  const verdict = riskScore >= 70 ? 'HIGH RISK' : riskScore >= 40 ? 'ELEVATED' : 'VERIFIED MAIL INFRA';
  const severity = riskScore >= 70 ? 'high' : riskScore >= 40 ? 'medium' : 'ok';

  const geo = profile?.hq
    || (inferredProvider.includes('Google')
      ? { label: `Google Workspace MX · ${domain}`, lat: 37.422, lon: -122.0841 }
      : inferredProvider.includes('Microsoft')
        ? { label: `Microsoft 365 MX · ${domain}`, lat: 47.6423, lon: -122.1391 }
        : { label: `Mail Infrastructure · ${domain}`, lat: 50.1109, lon: 8.6821 });

  const pin = {
    id: `osint-email:${email}`,
    label: `${email} (${inferredProvider.split(' ')[0]})`,
    lat: geo.lat,
    lon: geo.lon,
    severity,
    kind: 'email-osint',
    ip: domainIps[0] || '',
    asn: profile?.infrastructure || (mxRecords[0]?.exchange || domain),
    notes: `${inferredProvider} · MX:${mxRecords.length} · SPF:${spfRecord ? 'PASS' : 'N/A'} · DMARC:${dmarcRecord ? 'PASS' : 'N/A'}`,
  };

  return {
    kind: 'email-osint',
    target: email,
    canonical: canonicalEmail,
    entityType: isGmail ? 'GMAIL OSINT DOSSIER' : 'EMAIL OSINT DOSSIER',
    verdict,
    severity,
    riskScore,
    summary: `${email} resolves to ${inferredProvider}. Passive posture check inspected MX routing (${mxRecords.length} hosts), SPF, DMARC, and deterministic public identity hashes.`,
    metrics: [
      { label: 'Provider', value: inferredProvider },
      { label: 'Canonical Address', value: canonicalEmail + (plusTag ? ` (+${plusTag})` : '') },
      { label: 'MX Gateways', value: mxRecords.length ? mxRecords.map((m) => `${m.priority} ${m.exchange}`).slice(0, 2).join(' · ') : (dnsOnline ? 'None published' : 'DNS offline / sandboxed') },
      { label: 'SPF Policy', value: spfRecord ? spfRecord.slice(0, 96) : (dnsOnline ? 'Missing' : 'Not queried offline') },
      { label: 'DMARC Policy', value: dmarcRecord ? dmarcRecord.slice(0, 96) : (dnsOnline ? 'Missing' : 'Not queried offline') },
      { label: 'Resolved MX IP', value: domainIps.join(', ') || 'Unresolved' },
      { label: 'Gravatar SHA-256', value: `${gravatarSha256.slice(0, 16)}…` },
      { label: 'Infrastructure', value: profile?.infrastructure || domain },
    ],
    tags: [
      isGmail ? 'GMAIL' : 'EMAIL',
      spfRecord ? 'SPF:OK' : 'SPF:CHECK',
      dmarcRecord ? 'DMARC:OK' : 'DMARC:CHECK',
      mxRecords.length ? `MX:${mxRecords.length}` : 'MX:OFFLINE',
      ...(plusTag ? [`TAG:+${plusTag}`] : []),
    ],
    pivots: (profile?.surfaceChecks || ['Gravatar hash lookup', 'GitHub public commits', 'Domain WHOIS / RDAP', 'Threat-Intel domain check']).map((p) => ({
      label: p,
      status: 'READY',
    })),
    notes: profile?.notes || ['Passive read-only DNS & mail authentication inspection completed.'],
    gravatarUrl: `https://www.gravatar.com/avatar/${gravatarMd5}?d=identicon`,
    pin,
    diagram: [
      'graph LR',
      `  E["${email}"] -->|MX Route| M["${inferredProvider}"]`,
      `  M -->|SPF| S["${spfRecord ? 'SPF Verified' : 'SPF Unverified'}"]`,
      `  M -->|DMARC| D["${dmarcRecord ? 'DMARC Policy' : 'DMARC Missing'}"]`,
      `  E -->|Hash Pivot| G["Gravatar ${gravatarSha256.slice(0, 8)}"]`,
      `  M -->|Geo Edge| L["${geo.label}"]`,
    ].join('\n'),
  };
}

const HOST_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/iu;

function probeTlsCert(host, timeoutMs = 4500) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    try {
      const sock = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: false, timeout: timeoutMs }, () => {
        try {
          const cert = sock.getPeerCertificate(false);
          const protocol = sock.getProtocol() || '';
          const authorized = sock.authorized;
          sock.end();
          finish({
            ok: true,
            authorized,
            protocol,
            subject: cert?.subject?.CN || '',
            issuer: cert?.issuer?.O || cert?.issuer?.CN || '',
            validFrom: cert?.valid_from || '',
            validTo: cert?.valid_to || '',
          });
        } catch {
          sock.destroy();
          finish({ ok: false, error: 'Unable to parse peer certificate' });
        }
      });
      sock.on('timeout', () => { sock.destroy(); finish({ ok: false, error: 'TLS handshake timeout' }); });
      sock.on('error', (err) => { sock.destroy(); finish({ ok: false, error: err?.message || 'TLS error' }); });
    } catch (err) {
      finish({ ok: false, error: err?.message || 'TLS connect error' });
    }
  });
}

/**
 * Passive, read-only defensive posture inspection (DNS + TLS certificate + HTTP security headers).
 * @param {string} rawTarget - Hostname or URL to inspect.
 * @param {{ resolver?: any, fetchImpl?: typeof fetch, tlsProbe?: Function }} [opts]
 * @returns {Promise<Record<string, unknown>>} Structured hologram dossier + posture score.
 */
export async function inspectHostPosture(rawTarget, opts = {}) {
  let cleaned = String(rawTarget || '').trim().toLowerCase();
  cleaned = cleaned.replace(/^https?:\/\//u, '').replace(/[/?#].*$/u, '').replace(/:\d+$/u, '');
  if (!HOST_RE.test(cleaned)) {
    throw new Error('Provide a valid public hostname (e.g. example.com)');
  }
  const resolver = opts.resolver || dns;
  const fetchImpl = opts.fetchImpl || fetch;
  const tlsProbe = opts.tlsProbe || probeTlsCert;

  const [aRes, mxRes, txtRes, tlsInfo] = await Promise.all([
    resolver.resolve4(cleaned).catch(() => []),
    resolver.resolveMx(cleaned).catch(() => []),
    resolver.resolveTxt(cleaned).catch(() => []),
    tlsProbe(cleaned).catch(() => ({ ok: false, error: 'TLS probe skipped' })),
  ]);

  const flatTxt = (Array.isArray(txtRes) ? txtRes : []).map((r) => (Array.isArray(r) ? r.join('') : String(r)));
  const spf = flatTxt.find((t) => /^v=spf1\b/i.test(t)) || '';
  let dmarc = '';
  try {
    const dm = await resolver.resolveTxt(`_dmarc.${cleaned}`);
    dmarc = (Array.isArray(dm) ? dm : []).map((r) => (Array.isArray(r) ? r.join('') : String(r))).find((t) => /^v=dmarc1\b/i.test(t)) || '';
  } catch {
    // Missing DMARC or offline DNS.
  }

  const secHeaders = {};
  let httpStatus = 0;
  try {
    const res = await fetchImpl(`https://${cleaned}/`, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(4500) });
    httpStatus = res.status;
    for (const h of ['strict-transport-security', 'content-security-policy', 'x-frame-options', 'x-content-type-options', 'referrer-policy', 'permissions-policy', 'server']) {
      const val = res.headers.get(h);
      if (val) secHeaders[h] = val.slice(0, 140);
    }
  } catch {
    // Offline or non-HTTPS host.
  }

  let score = 100;
  const findings = [];
  if (!tlsInfo.ok) { score -= 35; findings.push('HTTPS / TLS handshake failed or unavailable on port 443.'); }
  else if (!tlsInfo.authorized) { score -= 20; findings.push('TLS certificate is self-signed or failed chain validation.'); }
  if (!secHeaders['strict-transport-security']) { score -= 12; findings.push('Missing Strict-Transport-Security (HSTS) header.'); }
  if (!secHeaders['content-security-policy']) { score -= 12; findings.push('Missing Content-Security-Policy (CSP) header.'); }
  if (!secHeaders['x-frame-options']) { score -= 6; findings.push('Missing X-Frame-Options clickjacking guard.'); }
  if (!secHeaders['x-content-type-options']) { score -= 6; findings.push('Missing X-Content-Type-Options: nosniff.'); }
  if (!spf) { score -= 8; findings.push('No SPF mail authorization TXT record published.'); }
  if (!dmarc) { score -= 8; findings.push('No DMARC policy found at _dmarc.' + cleaned); }

  score = Math.max(5, Math.min(100, score));
  const riskScore = 100 - score;
  const grade = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 58 ? 'C' : score >= 40 ? 'D' : 'F';
  const severity = score >= 75 ? 'ok' : score >= 50 ? 'medium' : 'high';

  return {
    kind: 'host-posture',
    target: cleaned,
    entityType: 'DEFENSIVE POSTURE CHECK',
    grade,
    score,
    riskScore,
    verdict: `GRADE ${grade} · ${score}/100`,
    severity,
    summary: `Read-only posture inspection for ${cleaned} scored ${score}/100 (Grade ${grade}). Checked DNS (A:${aRes.length}, MX:${mxRes.length}), TLS (${tlsInfo.ok ? tlsInfo.protocol || 'HTTPS' : 'offline'}), and HTTP security headers.`,
    metrics: [
      { label: 'Resolved IPs (A)', value: aRes.slice(0, 4).join(', ') || 'Unresolved' },
      { label: 'TLS / Protocol', value: tlsInfo.ok ? `${tlsInfo.protocol || 'TLS'} · ${tlsInfo.issuer || tlsInfo.subject || 'Valid'}` : (tlsInfo.error || 'Unavailable') },
      { label: 'Cert Expires', value: tlsInfo.validTo || 'N/A' },
      { label: 'HTTP Status / Server', value: httpStatus ? `${httpStatus} · ${secHeaders.server || 'hidden'}` : 'Not queried / Offline' },
      { label: 'HSTS', value: secHeaders['strict-transport-security'] ? 'Present' : 'Missing' },
      { label: 'CSP', value: secHeaders['content-security-policy'] ? 'Present' : 'Missing' },
      { label: 'SPF / DMARC', value: `${spf ? 'SPF OK' : 'No SPF'} · ${dmarc ? 'DMARC OK' : 'No DMARC'}` },
      { label: 'MX Hosts', value: mxRes.length ? mxRes.slice(0, 2).map((m) => m.exchange).join(', ') : 'None' },
    ],
    tags: [`GRADE:${grade}`, tlsInfo.ok ? 'TLS:OK' : 'TLS:CHECK', secHeaders['strict-transport-security'] ? 'HSTS' : 'NO-HSTS', secHeaders['content-security-policy'] ? 'CSP' : 'NO-CSP'],
    notes: findings.length ? findings : ['All checked defensive TLS, HSTS, CSP, and mail authentication controls are present.'],
    pivots: [
      { label: 'SSL Labs / CT Logs' },
      { label: 'Shodan / Censys Passive' },
      { label: 'Vigil Asset Correlation' },
    ],
    diagram: [
      'graph LR',
      `  H["${cleaned}"] -->|A| IP["${aRes[0] || 'DNS'}"]`,
      `  H -->|443| T["${tlsInfo.ok ? (tlsInfo.protocol || 'TLS OK') : 'TLS Check'}"]`,
      `  T -->|Headers| S["HSTS:${secHeaders['strict-transport-security'] ? 'ON' : 'OFF'} · CSP:${secHeaders['content-security-policy'] ? 'ON' : 'OFF'}"]`,
      `  H -->|Mail Auth| M["SPF:${spf ? 'OK' : 'NO'} · DMARC:${dmarc ? 'OK' : 'NO'}"]`,
    ].join('\n'),
  };
}

let cachedCatalog = null;

function loadToolsCatalog() {
  if (cachedCatalog) return cachedCatalog;
  const catalogPath = resolveHackingToolCatalog();
  if (!existsSync(catalogPath)) {
    return { stats: { tools: 0, categories: 0, red: 0, blue: 0, both: 0 }, categories: [], tools: [] };
  }
  try {
    cachedCatalog = JSON.parse(readFileSync(catalogPath, 'utf8'));
    return cachedCatalog;
  } catch {
    return { stats: { tools: 0, categories: 0, red: 0, blue: 0, both: 0 }, categories: [], tools: [] };
  }
}

/**
 * Search the bundled 315-tool HackingTool security catalog (`plugins/hackingtool/tools_catalog.json`).
 * @param {{ q?: string, team?: string, category?: string, limit?: number }} [query]
 * @returns {{ stats: object, categories: object[], total: number, tools: object[] }}
 */
export function searchHackingTools(query = {}) {
  const cat = loadToolsCatalog();
  const q = String(query.q || '').trim().toLowerCase();
  const team = String(query.team || '').trim().toLowerCase();
  const category = String(query.category || '').trim().toLowerCase();
  const limit = Math.max(1, Math.min(200, Number(query.limit) || 40));

  const matched = (cat.tools || []).filter((t) => {
    if (team && team !== 'all' && String(t.team || '').toLowerCase() !== team && String(t.team || '').toLowerCase() !== 'both') {
      return false;
    }
    if (category && category !== 'all' && String(t.category_id || '').toLowerCase() !== category) {
      return false;
    }
    if (!q) return true;
    const hay = `${t.title || ''} ${t.id || ''} ${t.description || ''} ${t.category || ''} ${(t.tags || []).join(' ')}`.toLowerCase();
    return hay.includes(q);
  });

  return {
    stats: cat.stats || { tools: (cat.tools || []).length, categories: (cat.categories || []).length },
    categories: (cat.categories || []).map((c) => ({ id: c.id, title: c.title, team: c.team, count: c.tool_count })),
    total: matched.length,
    tools: matched.slice(0, limit).map((t) => ({
      id: t.id,
      title: t.title,
      team: t.team,
      phase: t.phase,
      category: t.category,
      category_id: t.category_id,
      description: t.description,
      run: Array.isArray(t.run) ? t.run[0] || '' : '',
      install: t.install && Array.isArray(t.install.commands) ? t.install.commands[0] || '' : '',
      usage: Array.isArray(t.usage) ? t.usage.slice(0, 3) : [],
      url: t.url || '',
      tags: Array.isArray(t.tags) ? t.tags.slice(0, 5) : [],
    })),
  };
}

/**
 * List user drop-in hot modules and custom 3D `.obj` mask files in `~/.chappa/modules`.
 * @returns {{ dir: string, modules: Array<{ name: string, kind: string, size: number }>, customMaskObj: string | null }}
 */
export function listHotModules() {
  const dir = path.join(chappaHomeDir(), 'modules');
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  } catch {
    // Directory creation best-effort.
  }
  const modules = [];
  let customMaskObj = null;
  if (existsSync(dir)) {
    for (const entry of readdirSync(dir)) {
      if (entry.startsWith('.')) continue;
      const full = path.join(dir, entry);
      try {
        const st = statSync(full);
        if (!st.isFile()) continue;
        const ext = path.extname(entry).toLowerCase();
        const kind = ext === '.obj' ? 'mask-obj' : ext === '.js' || ext === '.mjs' ? 'script' : ext === '.css' ? 'style' : 'asset';
        if (ext === '.obj' && !customMaskObj) customMaskObj = entry;
        modules.push({ name: entry, kind, size: st.size });
      } catch {
        // Ignore transient or unreadable file.
      }
    }
  }
  return { dir, modules, customMaskObj };
}

/**
 * Read the first custom `.obj` 3D mask mesh from `~/.chappa/modules`, if present.
 * @returns {{ name: string, content: string } | null}
 */
export function readCustomMaskObj() {
  const { dir, customMaskObj } = listHotModules();
  if (!customMaskObj) return null;
  try {
    return { name: customMaskObj, content: readFileSync(path.join(dir, customMaskObj), 'utf8') };
  } catch {
    return null;
  }
}

function parseSemver(tag) {
  const m = String(tag || '').replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
}

function isNewerSemver(latest, current) {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

/**
 * Check GitHub Releases for a newer Chappa V3 Desktop Installer (`.exe`) build.
 * @param {string} [currentVersion]
 * @param {{ fetchImpl?: typeof fetch }} [opts]
 * @returns {Promise<Record<string, unknown>>}
 */
export async function checkGithubReleaseUpdate(currentVersion = CHAPPA_V3_VERSION, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  try {
    const res = await fetchImpl(GITHUB_RELEASES_API, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'Chappa-V3-Updater' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      return {
        ok: false,
        currentVersion,
        updateAvailable: false,
        error: `GitHub Releases returned HTTP ${res.status}`,
        releasesPage: 'https://github.com/wearecyberrock/chappa-V3-deepseek-harness/releases',
      };
    }
    const list = await res.json();
    const releases = Array.isArray(list) ? list.filter((r) => !r.draft) : [];
    const latest = releases[0];
    if (!latest) {
      return {
        ok: true,
        currentVersion,
        latestVersion: currentVersion,
        updateAvailable: false,
        releasesPage: 'https://github.com/wearecyberrock/chappa-V3-deepseek-harness/releases',
      };
    }
    const tag = String(latest.tag_name || '').replace(/^v/i, '');
    const assets = Array.isArray(latest.assets) ? latest.assets : [];
    const exeAsset = assets.find((a) => /\.exe$/i.test(String(a.name || '')));
    return {
      ok: true,
      currentVersion,
      latestVersion: tag || currentVersion,
      updateAvailable: isNewerSemver(tag, currentVersion),
      releaseName: latest.name || latest.tag_name || '',
      releaseUrl: latest.html_url || 'https://github.com/wearecyberrock/chappa-V3-deepseek-harness/releases',
      downloadUrl: exeAsset ? exeAsset.browser_download_url : (latest.html_url || ''),
      assetName: exeAsset ? exeAsset.name : '',
      assetSize: exeAsset ? exeAsset.size : 0,
      publishedAt: latest.published_at || '',
      notes: String(latest.body || '').slice(0, 600),
    };
  } catch (err) {
    return {
      ok: false,
      currentVersion,
      updateAvailable: false,
      error: err?.message || 'Unable to reach GitHub Releases',
      releasesPage: 'https://github.com/wearecyberrock/chappa-V3-deepseek-harness/releases',
    };
  }
}
