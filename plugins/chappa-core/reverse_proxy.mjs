/**
 * Same-origin full-method reverse proxy for Chappa V3's real upstream apps:
 *   - `/chappa-core/godseye/*` -> Full God's Eye View (photorealistic 3D Cesium globe)
 *   - `/chappa-core/vigil/*`   -> Full Vigil AI SOC (FastAPI + PostgreSQL + React SOC console)
 *
 * Ported directly from Chappa V2's `reverse_proxy.py`: rewrites root-relative asset paths,
 * injects `window.CESIUM_BASE_URL` + subpath fetch/XHR/EventSource/Worker shims + `chappa:flyTo`
 * smooth camera flights with ZERO modifications to the upstream git submodules.
 *
 * @module @chappa/core/reverse_proxy
 */

import http from 'node:http';

const MAX_BODY_BYTES = 16 * 1024 * 1024;
const HOP_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'trailers', 'transfer-encoding', 'upgrade',
]);
const DROP_IN = new Set([...HOP_HEADERS, 'host', 'accept-encoding', 'content-length']);
const DROP_OUT = new Set([
  ...HOP_HEADERS, 'content-length', 'content-encoding',
  'x-frame-options', 'content-security-policy', 'content-security-policy-report-only',
]);

const GEV_HTML_ATTR_RE = /(\b(?:href|src|action|data-logo-src)\s*=\s*["'])(\/(?!\/))/gi;

function buildGodsEyeShim(publicBase) {
  const baseJson = JSON.stringify(publicBase.replace(/\/+$/u, ''));
  return `/* Chappa V3 subpath bootstrapper for Full God's Eye View (zero upstream edits) */
(function () {
  var BASE = ${baseJson};
  if (!BASE) return;
  window.CESIUM_BASE_URL = BASE + '/cesium/';

  var PREFIXES = [
    '/assets/', '/api/', '/cesium/', '/data/', '/icons/',
    '/logo.svg', '/mic.svg', '/manifest.webmanifest', '/mcp',
    '/textures/', '/models/', '/fonts/', '/workers/', '/shaders/', '/@vite/', '/src/', '/node_modules/'
  ];
  function shouldPrefix(p) {
    if (!p || p.indexOf(BASE + '/') === 0 || p === BASE) return false;
    for (var i = 0; i < PREFIXES.length; i++) {
      if (p.indexOf(PREFIXES[i]) === 0) return true;
    }
    return false;
  }
  function rewriteUrl(input) {
    if (typeof input === 'string') {
      if (input.indexOf('//') === 0) return input;
      if (input.charAt(0) === '/') return shouldPrefix(input) ? (BASE + input) : input;
      if (input.indexOf(window.location.origin + '/') === 0) {
        var rel = input.slice(window.location.origin.length);
        return shouldPrefix(rel) ? (window.location.origin + BASE + rel) : input;
      }
      return input;
    }
    if (typeof URL !== 'undefined' && input instanceof URL) {
      if (input.origin === window.location.origin && shouldPrefix(input.pathname)) {
        return new URL(BASE + input.pathname + input.search + input.hash, input.origin);
      }
    }
    return input;
  }

  var origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (input, init) {
      try {
        if (typeof input === 'string' || (typeof URL !== 'undefined' && input instanceof URL)) {
          input = rewriteUrl(input);
        } else if (input && typeof Request !== 'undefined' && input instanceof Request) {
          var next = rewriteUrl(input.url);
          if (next !== input.url) input = new Request(next, input);
        }
      } catch (_) {}
      return origFetch.call(this, input, init);
    };
  }
  var origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    var args = Array.prototype.slice.call(arguments);
    try { args[1] = rewriteUrl(url); } catch (_) {}
    return origOpen.apply(this, args);
  };
  if (typeof window.EventSource === 'function') {
    var OrigES = window.EventSource;
    window.EventSource = function (url, cfg) { return new OrigES(rewriteUrl(url), cfg); };
    window.EventSource.prototype = OrigES.prototype;
  }
  if (typeof window.Worker === 'function') {
    var OrigW = window.Worker;
    window.Worker = function (url, opts) { return new OrigW(rewriteUrl(url), opts); };
    window.Worker.prototype = OrigW.prototype;
  }
  if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    var origBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (url, data) { return origBeacon(rewriteUrl(url), data); };
  }
  var origSetAttr = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    if ((name === 'href' || name === 'src' || name === 'data-logo-src') && typeof value === 'string') {
      value = rewriteUrl(value);
    }
    return origSetAttr.call(this, name, value);
  };
  function patchProp(proto, prop) {
    if (!proto) return;
    var desc = Object.getOwnPropertyDescriptor(proto, prop);
    if (!desc || !desc.set) return;
    Object.defineProperty(proto, prop, {
      configurable: true, enumerable: desc.enumerable, get: desc.get,
      set: function (v) { return desc.set.call(this, typeof v === 'string' ? rewriteUrl(v) : v); }
    });
  }
  patchProp(HTMLLinkElement.prototype, 'href');
  patchProp(HTMLScriptElement.prototype, 'src');
  patchProp(HTMLImageElement.prototype, 'src');

  window.addEventListener('message', function (ev) {
    var d = ev && ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'chappa:flyTo' && typeof d.lat === 'number' && typeof d.lon === 'number') {
      var alt = typeof d.alt === 'number' ? d.alt : 850000;
      var hash = '#v=2&lat=' + d.lat.toFixed(5) + '&lon=' + d.lon.toFixed(5) + '&alt=' + Math.round(alt);
      if (window.location.hash !== hash) {
        window.location.hash = hash;
        try { window.dispatchEvent(new HashChangeEvent('hashchange')); } catch (_) {}
      }
    }
  });
})();`;
}

function buildVigilShim() {
  return `/* Chappa V3 -> Full Vigil SOC embed bootstrapper */
(function () {
  try {
    if (!window.localStorage.getItem('vigil.setupDismissed')) window.localStorage.setItem('vigil.setupDismissed', '1');
    if (!window.localStorage.getItem('vigil.consoleTourSeen')) window.localStorage.setItem('vigil.consoleTourSeen', '1');
  } catch (_) {}
})();`;
}

function bootingHtml(appName, subtitle, error = '', autoRefresh = true) {
  const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(appName)}</title>
${autoRefresh ? '<meta http-equiv="refresh" content="2">' : ''}
<style>
  html,body{margin:0;height:100%;background:#060208;color:#f5eef8;font:13px/1.55 ui-monospace,Menlo,monospace;display:grid;place-items:center}
  .box{max-width:520px;padding:26px 30px;border-radius:14px;border:1px solid rgba(255,35,64,.46);background:rgba(16,4,10,.94);box-shadow:0 0 44px rgba(255,35,64,.18);text-align:center}
  .dot{display:inline-block;width:10px;height:10px;border-radius:50%;background:#ff2340;box-shadow:0 0 14px #ff2340;margin-right:8px;animation:p 1s infinite alternate}
  @keyframes p{from{opacity:.4;transform:scale(.85)}to{opacity:1;transform:scale(1.2)}}
  h2{margin:0 0 8px;font-size:15px;letter-spacing:.12em}
  p{margin:8px 0;color:#b8a5b4}
  .err{color:#ff8696;font-size:11.5px;margin-top:12px;padding:10px;border-radius:8px;background:rgba(255,35,64,.1);border:1px solid rgba(255,35,64,.3)}
</style></head>
<body><div class="box"><h2><span class="dot"></span>${esc(appName)}</h2>
<p>${esc(subtitle)}</p>${error ? `<div class="err">${esc(error)}</div>` : '<p>Auto-connecting as soon as the live server responds…</p>'}</div></body></html>`;
}

function readReqBody(req) {
  return new Promise((resolve, reject) => {
    const method = String(req.method || 'GET').toUpperCase();
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return resolve(null);
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Proxy body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function forwardHttp(targetUrl, method, reqHeaders, bodyBuf) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const headers = {};
    for (const [k, v] of Object.entries(reqHeaders || {})) {
      if (!v || DROP_IN.has(k.toLowerCase())) continue;
      headers[k] = v;
    }
    headers.host = parsed.host;
    if (bodyBuf) headers['content-length'] = String(bodyBuf.length);

    const outReq = http.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || 80,
        path: `${parsed.pathname}${parsed.search}`,
        method,
        headers,
        timeout: 45_000,
      },
      (upRes) => {
        const chunks = [];
        upRes.on('data', (c) => chunks.push(c));
        upRes.on('end', () => resolve({
          status: upRes.statusCode || 502,
          headers: upRes.headers,
          body: Buffer.concat(chunks),
        }));
      },
    );
    outReq.on('error', reject);
    outReq.on('timeout', () => { outReq.destroy(new Error('Upstream proxy timeout')); });
    if (bodyBuf && bodyBuf.length) outReq.write(bodyBuf);
    outReq.end();
  });
}

/**
 * Proxy `/chappa-core/godseye/*` directly to the live Full God's Eye View 3D Cesium app.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {{ basePath: string, subPath: string, query: string, supervisor: any }} opts
 */
export async function proxyGodsEye(req, res, opts) {
  const publicBase = `${opts.basePath}/godseye`;
  const rel = opts.subPath || '/';
  const method = String(req.method || 'GET').toUpperCase();

  if (opts.subPath === '') {
    res.statusCode = 302;
    res.setHeader('location', `${publicBase}/${opts.query || '?welcome=0'}`);
    res.end();
    return;
  }
  if (rel === '/__chappa_base.js') {
    const js = buildGodsEyeShim(publicBase);
    res.statusCode = 200;
    res.setHeader('content-type', 'application/javascript; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.end(js);
    return;
  }

  let upstreamBase = await opts.supervisor.resolveGodsEyeLiveUrl();
  if (!upstreamBase) {
    const started = await opts.supervisor.startService('godseye');
    if (started.live && started.url) {
      upstreamBase = started.url;
    } else {
      const st = (await opts.supervisor.getStatus()).godseye;
      if (rel.startsWith('/api/') || rel.startsWith('/mcp')) {
        res.statusCode = 503;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ ok: false, error: st.error || "Full God's Eye View booting", godseye: st }));
      } else {
        res.statusCode = 200;
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.setHeader('cache-control', 'no-store');
        res.end(bootingHtml(
          "FULL GOD'S EYE VIEW · 3D CESIUM",
          'Booting Photorealistic 3D Cesium Globe + 30 Live Spatial Intelligence Feeds…',
          st.error,
          st.installed || st.booting,
        ));
      }
      return;
    }
  }

  const targetUrl = `${upstreamBase.replace(/\/+$/u, '')}${rel}${opts.query || ''}`;
  const reqBody = await readReqBody(req);
  let up;
  try {
    up = await forwardHttp(targetUrl, method, req.headers, reqBody);
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(bootingHtml("FULL GOD'S EYE VIEW", 'Reconnecting to Cesium 3D server…', err?.message || String(err), true));
    return;
  }

  let outBody = up.body;
  const ctype = String(up.headers['content-type'] || '').toLowerCase();
  if (ctype.includes('text/html') && outBody.length) {
    let txt = outBody.toString('utf8');
    txt = txt.replace(GEV_HTML_ATTR_RE, (_m, attr, slash) => `${attr}${publicBase}${slash}`);
    const shimTag = `<script src="${publicBase}/__chappa_base.js"></script>`;
    if (!txt.includes(shimTag)) {
      if (txt.includes('<head>')) txt = txt.replace('<head>', `<head>\n  ${shimTag}`);
      else if (txt.includes('<HEAD>')) txt = txt.replace('<HEAD>', `<HEAD>\n  ${shimTag}`);
    }
    outBody = Buffer.from(txt, 'utf8');
  }

  res.statusCode = up.status;
  for (const [k, v] of Object.entries(up.headers)) {
    const kl = k.toLowerCase();
    if (!v || DROP_OUT.has(kl)) continue;
    let val = v;
    if (kl === 'location' && typeof val === 'string' && val.startsWith('/') && !val.startsWith(publicBase)) {
      val = publicBase + val;
    }
    res.setHeader(k, val);
  }
  res.setHeader('content-length', String(outBody.length));
  res.end(method === 'HEAD' ? undefined : outBody);
}

/**
 * Proxy `/chappa-core/vigil/*` directly to the live Full Vigil AI SOC FastAPI + React app.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {{ basePath: string, subPath: string, query: string, supervisor: any }} opts
 */
export async function proxyVigil(req, res, opts) {
  const publicBase = `${opts.basePath}/vigil`;
  const rel = opts.subPath || '/';
  const method = String(req.method || 'GET').toUpperCase();

  if (opts.subPath === '') {
    res.statusCode = 302;
    res.setHeader('location', `${publicBase}/cases`);
    res.end();
    return;
  }
  if (rel === '/__chappa_vigil_shim.js') {
    const js = buildVigilShim();
    res.statusCode = 200;
    res.setHeader('content-type', 'application/javascript; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.end(js);
    return;
  }

  let upstreamBase = await opts.supervisor.resolveVigilLiveUrl();
  if (!upstreamBase) {
    const started = await opts.supervisor.startService('vigil');
    if (started.live && started.url) {
      upstreamBase = started.url;
    } else {
      const st = (await opts.supervisor.getStatus()).vigil;
      if (rel.startsWith('/api/') || rel.startsWith('/mcp')) {
        res.statusCode = 503;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ ok: false, error: st.error || 'Full Vigil AI SOC booting', vigil: st }));
      } else {
        res.statusCode = 200;
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.setHeader('cache-control', 'no-store');
        res.end(bootingHtml(
          'FULL VIGIL AI SOC',
          'Booting FastAPI + Local PostgreSQL + React SOC Console…',
          st.error,
          st.installed || st.booting,
        ));
      }
      return;
    }
  }

  const targetUrl = `${upstreamBase.replace(/\/+$/u, '')}${rel}${opts.query || ''}`;
  const reqBody = await readReqBody(req);
  let up;
  try {
    up = await forwardHttp(targetUrl, method, req.headers, reqBody);
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(bootingHtml('FULL VIGIL AI SOC', 'Reconnecting to Vigil AI SOC…', err?.message || String(err), true));
    return;
  }

  let outBody = up.body;
  const ctype = String(up.headers['content-type'] || '').toLowerCase();
  if (ctype.includes('text/html') && outBody.length) {
    let txt = outBody.toString('utf8');
    txt = txt.replace('<base href="/">', `<base href="${publicBase}/">`);
    txt = txt.replace('<meta name="vigil-base-path" content="">', `<meta name="vigil-base-path" content="${publicBase}">`);
    const shimTag = `<script src="${publicBase}/__chappa_vigil_shim.js"></script>`;
    if (!txt.includes(shimTag)) {
      if (txt.includes('<head>')) txt = txt.replace('<head>', `<head>\n  ${shimTag}`);
      else if (txt.includes('</head>')) txt = txt.replace('</head>', `  ${shimTag}\n</head>`);
    }
    outBody = Buffer.from(txt, 'utf8');
  }

  res.statusCode = up.status;
  for (const [k, v] of Object.entries(up.headers)) {
    const kl = k.toLowerCase();
    if (!v || DROP_OUT.has(kl)) continue;
    let val = v;
    if (kl === 'location' && typeof val === 'string' && val.startsWith('/') && !val.startsWith(publicBase)) {
      val = publicBase + val;
    }
    res.setHeader(k, val);
  }
  res.setHeader('content-length', String(outBody.length));
  res.end(method === 'HEAD' ? undefined : outBody);
}
