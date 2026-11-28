/* ==========================================================================================
 * Chappa V3 — Assimilis / JARVIS Hologram Projection Engine (@chappa/core)
 *
 * Summons draggable, resizable, shape-cycling 3D holographic popups over DeepSeek Harness
 * or the Full-Bleed Chappa 3D Core Stage:
 *   - OSINT / Gmail / Threat Intel Dossier cards (with Plot on God's Eye & Diagram pivots)
 *   - Interactive Mermaid / JSON / SVG Holographic Diagrams (with live Split Code Editor,
 *     pan/zoom, LR/TD layout toggle, and SVG export)
 *   - Holographic Telemetry Charts (Line / Bar with Split JSON Editor)
 *   - Floating God's Eye View 3D Globe Holograms (syncs seamlessly with full workspace)
 *   - Sandboxed HTML/JS/Canvas, Code, Tables, Markdown, Images, Video, and Iframes
 *
 * Respects prefers-reduced-motion and cleans up mounted canvases on dismiss.
 * ======================================================================================== */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.ChappaHolo) return;

  const SHAPES = ['chamfer', 'glass', 'pill', 'minimal'];
  let audioCtx = null;
  let noiseBuf = null;
  let lastSoundAt = 0;
  let topZ = 10;
  let lastSummon = { key: '', t: 0 };
  const activePanels = new Set();
  const countListeners = new Set();

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  const reduced = () => Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function soundEnabled() {
    try {
      const s = window.ChappaCore && window.ChappaCore.settings ? window.ChappaCore.settings() : null;
      return !s || s.holoSound !== false;
    } catch { return true; }
  }

  function ensureStage() {
    let root = document.getElementById('chappa-core-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'chappa-core-root';
      document.body.appendChild(root);
    }
    let stage = document.getElementById('cc-holo-stage');
    if (!stage) {
      stage = document.createElement('div');
      stage.id = 'cc-holo-stage';
      root.appendChild(stage);
    }
    return stage;
  }

  function notifyCount() {
    const n = activePanels.size;
    for (const fn of countListeners) {
      try { fn(n); } catch { /* ignore listener error */ }
    }
  }

  // --- Tactile Assimilis Web Audio Synth (whoosh + velvet thock) ----------------------------
  function ensureAudio() {
    if (!audioCtx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      audioCtx = new C();
    }
    if (audioCtx.state === 'suspended') { try { audioCtx.resume(); } catch { /* autoplay blocked */ } }
    if (audioCtx.state !== 'running') return null;
    if (!noiseBuf) {
      const len = Math.max(1, Math.floor(audioCtx.sampleRate * 0.025));
      noiseBuf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
      const ch = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
    }
    return audioCtx;
  }

  function playSound(up, soft) {
    if (!soundEnabled()) return;
    try {
      const nowMs = Date.now();
      if (nowMs - lastSoundAt < 100) return;
      const ctx = ensureAudio();
      if (!ctx) return;
      lastSoundAt = nowMs;
      const scale = soft ? 0.58 : 0.9;
      const t0 = ctx.currentTime + 0.005;
      const master = ctx.createBiquadFilter();
      master.type = 'lowpass';
      master.frequency.setValueAtTime(2500, t0);
      master.connect(ctx.destination);

      const tone = (at, f0, f1, dur, peak, type) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = type || 'sine';
        o.frequency.setValueAtTime(f0, at);
        if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, at + Math.min(dur * 0.45, 0.06));
        g.gain.setValueAtTime(0.0001, at);
        g.gain.linearRampToValueAtTime(peak * scale, at + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
        o.connect(g);
        g.connect(master);
        o.start(at);
        o.stop(at + dur + 0.02);
      };

      if (up !== false) {
        tone(t0, 246.94, 236, 0.11, 0.1, 'sine');
        tone(t0 + 0.068, 369.99, 368, 0.26, 0.12, 'sine');
        tone(t0 + 0.068, 554.37, 554.37, 0.2, 0.04, 'triangle');
      } else {
        tone(t0, 329.63, 318, 0.09, 0.07, 'sine');
        tone(t0 + 0.055, 220, 208, 0.15, 0.08, 'sine');
      }
    } catch { /* audio optional */ }
  }

  function safeSrc(src) {
    const s = String(src || '').trim();
    if (/^https?:\/\//i.test(s) || /^data:image\//i.test(s) || (s.startsWith('/') && !s.startsWith('//'))) return s;
    return '';
  }

  function sanitizeSvg(raw) {
    return String(raw || '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/javascript:/gi, '');
  }

  // --- Lightweight Markdown Renderer --------------------------------------------------------
  function renderMarkdown(md) {
    const lines = String(md || '').split('\n');
    const out = [];
    let inList = false;
    let inCode = false;
    let buf = [];
    const inline = (s) => esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/\*([^*]+)\*/g, '<i>$1</i>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener" style="color:var(--cc-holo-2)">$1</a>');
    for (const ln of lines) {
      if (ln.trim().startsWith('```')) {
        if (inCode) { out.push(`<pre class="cc-holo-code">${esc(buf.join('\n'))}</pre>`); buf = []; }
        inCode = !inCode;
        continue;
      }
      if (inCode) { buf.push(ln); continue; }
      const li = ln.match(/^\s*[-*]\s+(.*)/);
      if (li) {
        if (!inList) { out.push('<ul style="margin:6px 0;padding-left:18px">'); inList = true; }
        out.push(`<li>${inline(li[1])}</li>`);
        continue;
      }
      if (inList) { out.push('</ul>'); inList = false; }
      const h = ln.match(/^(#{1,3})\s+(.*)/);
      if (h) out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
      else if (ln.trim()) out.push(`<p style="margin:6px 0">${inline(ln)}</p>`);
    }
    if (inList) out.push('</ul>');
    if (inCode) out.push(`<pre class="cc-holo-code">${esc(buf.join('\n'))}</pre>`);
    return out.join('');
  }

  // --- Interactive Mermaid / JSON / SVG Holographic Diagram Engine --------------------------
  function parseNodeToken(token) {
    const raw = String(token || '').trim();
    if (!raw) return null;
    const patterns = [
      { re: /^([A-Za-z0-9_-]+)\[\((.+)\)\]$/, shape: 'db' },
      { re: /^([A-Za-z0-9_-]+)\(\((.+)\)\)$/, shape: 'circle' },
      { re: /^([A-Za-z0-9_-]+)\{(.+)\}$/, shape: 'diamond' },
      { re: /^([A-Za-z0-9_-]+)\((.+)\)$/, shape: 'round' },
      { re: /^([A-Za-z0-9_-]+)\[(.+)\]$/, shape: 'rect' },
      { re: /^([A-Za-z0-9_-]+)$/, shape: 'rect' },
    ];
    for (const p of patterns) {
      const m = p.re.exec(raw);
      if (m) {
        const id = m[1];
        const label = (m[2] || id).replace(/^["']|["']$/g, '').trim();
        return { id, label, shape: p.shape };
      }
    }
    return null;
  }

  function parseDiagramSpec(raw, preferredLayout) {
    const text = String(raw || '').trim();
    if (!text) return { kind: 'empty', nodes: [], edges: [], dir: preferredLayout || 'LR' };
    if (/^<svg\b/i.test(text)) return { kind: 'svg', svg: sanitizeSvg(text) };

    if (text.startsWith('{')) {
      try {
        const j = JSON.parse(text);
        if (Array.isArray(j.nodes)) {
          return {
            kind: 'graph',
            dir: preferredLayout || j.direction || j.layout || 'LR',
            nodes: j.nodes.map((n) => ({
              id: String(n.id || n.label),
              label: String(n.label || n.id),
              shape: n.shape || (n.kind === 'database' ? 'db' : n.kind === 'decision' ? 'diamond' : 'rect'),
              status: n.status || '',
            })),
            edges: (Array.isArray(j.edges) ? j.edges : []).map((e) => ({
              from: String(e.from || e.source),
              to: String(e.to || e.target),
              label: String(e.label || ''),
              style: e.style || 'solid',
            })),
          };
        }
      } catch { /* fall through to DSL parser */ }
    }

    const lines = text.split(/\r?\n/);
    let dir = preferredLayout || 'LR';
    const nodeMap = new Map();
    const edges = [];

    const upsert = (tok) => {
      const parsed = parseNodeToken(tok);
      if (!parsed) return null;
      if (!nodeMap.has(parsed.id)) nodeMap.set(parsed.id, parsed);
      else if (parsed.label !== parsed.id) {
        const cur = nodeMap.get(parsed.id);
        cur.label = parsed.label;
        if (parsed.shape !== 'rect') cur.shape = parsed.shape;
      }
      return parsed.id;
    };

    for (const rawLine of lines) {
      const line = rawLine.replace(/%%.*$/, '').trim().replace(/;$/, '');
      if (!line || line.startsWith('subgraph') || line === 'end' || line.startsWith('classDef') || line.startsWith('style ')) continue;
      const head = /^(?:graph|flowchart)\s+(LR|RL|TD|TB|BT)\b/i.exec(line);
      if (head) {
        const d = head[1].toUpperCase();
        if (!preferredLayout) dir = (d === 'TD' || d === 'TB' || d === 'BT') ? 'TD' : 'LR';
        continue;
      }
      // Match edge styles: A -->|label| B, A -- label --> B, A -.-> B, A ==> B, A --> B
      const edgeRe = /^(.+?)\s*(-->|-\.->|==>|---)\s*(?:\|([^|]+)\|\s*)?(.+)$/;
      const edgeAltRe = /^(.+?)\s*--\s+([^->]+?)\s*(-->|-\.->|==>)\s*(.+)$/;
      const mAlt = edgeAltRe.exec(line);
      if (mAlt) {
        const a = upsert(mAlt[1]);
        const b = upsert(mAlt[4]);
        if (a && b) edges.push({ from: a, to: b, label: mAlt[2].trim(), style: mAlt[3] === '-.->' ? 'dashed' : mAlt[3] === '==>' ? 'thick' : 'solid' });
        continue;
      }
      const m = edgeRe.exec(line);
      if (m) {
        const a = upsert(m[1]);
        const b = upsert(m[4]);
        if (a && b) edges.push({ from: a, to: b, label: (m[3] || '').trim(), style: m[2] === '-.->' ? 'dashed' : m[2] === '==>' ? 'thick' : 'solid' });
        continue;
      }
      upsert(line);
    }

    return { kind: 'graph', dir, nodes: Array.from(nodeMap.values()), edges };
  }

  function buildDiagramSvg(raw, preferredLayout) {
    const spec = parseDiagramSpec(raw, preferredLayout);
    if (spec.kind === 'svg') return spec.svg;
    if (!spec.nodes.length) {
      return '<div class="cc-holo-text">No diagram nodes found. Switch to <b>Code</b> or <b>Split</b> view and write Mermaid syntax such as <code>graph LR; A[Client] --&gt; B[Core]</code>.</div>';
    }

    const cs = getComputedStyle(document.documentElement);
    const accent = (cs.getPropertyValue('--chappa-accent') || '#ff2340').trim() || '#ff2340';
    const accent2 = (cs.getPropertyValue('--chappa-accent-2') || '#ff6b7d').trim() || '#ff6b7d';
    const rgb = (cs.getPropertyValue('--chappa-accent-rgb') || '255, 35, 64').trim() || '255, 35, 64';
    const isTD = spec.dir === 'TD';

    // Topological layer assignment (cycle-safe BFS)
    const inDeg = new Map(spec.nodes.map((n) => [n.id, 0]));
    const adj = new Map(spec.nodes.map((n) => [n.id, []]));
    for (const e of spec.edges) {
      if (adj.has(e.from) && inDeg.has(e.to)) {
        adj.get(e.from).push(e.to);
        inDeg.set(e.to, inDeg.get(e.to) + 1);
      }
    }
    const layer = new Map();
    const queue = [];
    for (const n of spec.nodes) {
      if ((inDeg.get(n.id) || 0) === 0) { layer.set(n.id, 0); queue.push(n.id); }
    }
    if (!queue.length && spec.nodes.length) { layer.set(spec.nodes[0].id, 0); queue.push(spec.nodes[0].id); }
    let guard = 0;
    while (queue.length && guard++ < 500) {
      const u = queue.shift();
      const lu = layer.get(u) || 0;
      for (const v of adj.get(u) || []) {
        const nextL = lu + 1;
        if (!layer.has(v) || (layer.get(v) < nextL && nextL < spec.nodes.length)) {
          layer.set(v, nextL);
          queue.push(v);
        }
      }
    }
    for (const n of spec.nodes) { if (!layer.has(n.id)) layer.set(n.id, 0); }

    const buckets = new Map();
    for (const n of spec.nodes) {
      const l = layer.get(n.id) || 0;
      if (!buckets.has(l)) buckets.set(l, []);
      buckets.get(l).push(n);
    }

    const nodeW = 166;
    const nodeH = 54;
    const gapX = isTD ? 46 : 86;
    const gapY = isTD ? 78 : 34;
    const pad = 44;

    const coords = new Map();
    const layers = Array.from(buckets.keys()).sort((a, b) => a - b);
    const maxBucket = Math.max(1, ...layers.map((l) => buckets.get(l).length));

    for (let li = 0; li < layers.length; li++) {
      const list = buckets.get(layers[li]);
      const span = list.length;
      for (let bi = 0; bi < span; bi++) {
        const n = list[bi];
        if (isTD) {
          const totalW = maxBucket * nodeW + (maxBucket - 1) * gapX;
          const rowW = span * nodeW + (span - 1) * gapX;
          const x = pad + (totalW - rowW) / 2 + bi * (nodeW + gapX) + nodeW / 2;
          const y = pad + li * (nodeH + gapY) + nodeH / 2;
          coords.set(n.id, { x, y, n });
        } else {
          const totalH = maxBucket * nodeH + (maxBucket - 1) * gapY;
          const colH = span * nodeH + (span - 1) * gapY;
          const x = pad + li * (nodeW + gapX) + nodeW / 2;
          const y = pad + (totalH - colH) / 2 + bi * (nodeH + gapY) + nodeH / 2;
          coords.set(n.id, { x, y, n });
        }
      }
    }

    const W = isTD
      ? pad * 2 + maxBucket * nodeW + Math.max(0, maxBucket - 1) * gapX
      : pad * 2 + layers.length * nodeW + Math.max(0, layers.length - 1) * gapX;
    const H = isTD
      ? pad * 2 + layers.length * nodeH + Math.max(0, layers.length - 1) * gapY
      : pad * 2 + maxBucket * nodeH + Math.max(0, maxBucket - 1) * gapY;

    const edgeSvg = [];
    for (const e of spec.edges) {
      const a = coords.get(e.from);
      const b = coords.get(e.to);
      if (!a || !b) continue;
      let sx = a.x;
      let sy = a.y;
      let tx = b.x;
      let ty = b.y;
      let pathD = '';
      if (isTD) {
        sy += nodeH / 2;
        ty -= nodeH / 2;
        const my = (sy + ty) / 2;
        pathD = `M ${sx} ${sy} C ${sx} ${my}, ${tx} ${my}, ${tx} ${ty}`;
      } else {
        sx += nodeW / 2;
        tx -= nodeW / 2;
        const mx = (sx + tx) / 2;
        pathD = `M ${sx} ${sy} C ${mx} ${sy}, ${mx} ${ty}, ${tx} ${ty}`;
      }
      const dash = e.style === 'dashed' ? 'stroke-dasharray="6 5"' : '';
      const sw = e.style === 'thick' ? 2.6 : 1.7;
      edgeSvg.push(`<path d="${pathD}" fill="none" stroke="${accent2}" stroke-opacity="0.82" stroke-width="${sw}" ${dash} marker-end="url(#cc-arrow)" filter="url(#cc-glow)"/>`);
      if (e.label) {
        const lx = (sx + tx) / 2;
        const ly = (sy + ty) / 2 - 6;
        const lw = Math.min(140, e.label.length * 6.5 + 14);
        edgeSvg.push(`<rect x="${lx - lw / 2}" y="${ly - 9}" width="${lw}" height="16" rx="4" fill="rgba(7,6,14,0.92)" stroke="rgba(${rgb},0.48)" stroke-width="1"/>`);
        edgeSvg.push(`<text x="${lx}" y="${ly + 2.5}" text-anchor="middle" fill="${accent2}" font-size="9.5" font-weight="700" font-family="ui-monospace,Menlo,monospace">${esc(e.label.slice(0, 22))}</text>`);
      }
    }

    const nodeSvg = [];
    for (const { x, y, n } of coords.values()) {
      const x0 = x - nodeW / 2;
      const y0 = y - nodeH / 2;
      const fill = `rgba(${rgb}, 0.14)`;
      let shapeEl = '';
      if (n.shape === 'diamond') {
        shapeEl = `<polygon points="${x},${y0 - 4} ${x + nodeW / 2 + 6},${y} ${x},${y0 + nodeH + 4} ${x - nodeW / 2 - 6},${y}" fill="${fill}" stroke="${accent}" stroke-width="1.6" filter="url(#cc-glow)"/>`;
      } else if (n.shape === 'round') {
        shapeEl = `<rect x="${x0}" y="${y0}" width="${nodeW}" height="${nodeH}" rx="27" fill="${fill}" stroke="${accent}" stroke-width="1.6" filter="url(#cc-glow)"/>`;
      } else if (n.shape === 'circle') {
        shapeEl = `<ellipse cx="${x}" cy="${y}" rx="${nodeW / 2}" ry="${nodeH / 2 + 2}" fill="${fill}" stroke="${accent}" stroke-width="1.6" filter="url(#cc-glow)"/>`;
      } else if (n.shape === 'db') {
        shapeEl = `<path d="M ${x0} ${y0 + 9} C ${x0} ${y0 - 1}, ${x0 + nodeW} ${y0 - 1}, ${x0 + nodeW} ${y0 + 9} L ${x0 + nodeW} ${y0 + nodeH - 9} C ${x0 + nodeW} ${y0 + nodeH + 1}, ${x0} ${y0 + nodeH + 1}, ${x0} ${y0 + nodeH - 9} Z" fill="${fill}" stroke="${accent}" stroke-width="1.6" filter="url(#cc-glow)"/><ellipse cx="${x}" cy="${y0 + 9}" rx="${nodeW / 2}" ry="7" fill="rgba(${rgb},0.22)" stroke="${accent2}" stroke-width="1"/>`;
      } else {
        // Chamfered Iron-Man HUD node box
        const c = 10;
        shapeEl = `<polygon points="${x0},${y0} ${x0 + nodeW - c},${y0} ${x0 + nodeW},${y0 + c} ${x0 + nodeW},${y0 + nodeH} ${x0 + c},${y0 + nodeH} ${x0},${y0 + nodeH - c}" fill="${fill}" stroke="${accent}" stroke-width="1.6" filter="url(#cc-glow)"/>`;
      }
      const lbl = String(n.label || n.id);
      const line1 = lbl.length > 22 ? lbl.slice(0, 21) : lbl;
      const line2 = lbl.length > 22 ? lbl.slice(21, 42) : '';
      const textEl = line2
        ? `<text x="${x}" y="${y - 4}" text-anchor="middle" fill="#ffffff" font-size="11" font-weight="700" font-family="ui-monospace,Menlo,monospace">${esc(line1)}</text><text x="${x}" y="${y + 12}" text-anchor="middle" fill="${accent2}" font-size="10" font-family="ui-monospace,Menlo,monospace">${esc(line2)}</text>`
        : `<text x="${x}" y="${y + 4}" text-anchor="middle" fill="#ffffff" font-size="11.5" font-weight="700" font-family="ui-monospace,Menlo,monospace">${esc(line1)}</text>`;
      nodeSvg.push(`<g>${shapeEl}${textEl}</g>`);
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.round(W)} ${Math.round(H)}" width="${Math.round(W)}" height="${Math.round(H)}" role="img" aria-label="Holographic Diagram">
      <defs>
        <filter id="cc-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="0" stdDeviation="3.2" flood-color="${accent}" flood-opacity="0.55"/>
        </filter>
        <marker id="cc-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="${accent2}"/>
        </marker>
      </defs>
      ${edgeSvg.join('')}
      ${nodeSvg.join('')}
    </svg>`;
  }

  // --- Holographic Telemetry Chart (Line / Bar) ---------------------------------------------
  function buildChartSvg(raw) {
    let d = raw;
    if (typeof d === 'string') {
      try { d = JSON.parse(d); } catch { return '<div class="cc-holo-text">Invalid chart JSON. Switch to <b>Code</b> view to edit.</div>'; }
    }
    d = d || {};
    const labels = Array.isArray(d.labels) ? d.labels.map(String) : [];
    let series = Array.isArray(d.series) ? d.series : (Array.isArray(d.values) ? [{ name: d.name || 'TELEMETRY', values: d.values }] : []);
    series = series.filter((s) => s && Array.isArray(s.values)).map((s) => ({ name: String(s.name || ''), values: s.values.map(Number) }));
    if (!series.length) return '<div class="cc-holo-text">No telemetry series values.</div>';

    const cs = getComputedStyle(document.documentElement);
    const c1 = (cs.getPropertyValue('--chappa-accent') || '#ff2340').trim() || '#ff2340';
    const c2 = (cs.getPropertyValue('--chappa-accent-2') || '#ff6b7d').trim() || '#ff6b7d';
    const palette = [c1, '#00e5ff', '#2ee59d', '#ffb84d', c2];

    const n = Math.max(labels.length, ...series.map((s) => s.values.length));
    const all = series.flatMap((s) => s.values.filter(Number.isFinite));
    const lo = Math.min(0, ...all);
    const hi = Math.max(...all, lo + 1);
    const W = 760;
    const H = 370;
    const L = 58;
    const R = 24;
    const T = 36;
    const B = 42;
    const x = (i) => L + (n <= 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1));
    const y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
    const parts = [];

    for (let k = 0; k <= 4; k++) {
      const v = lo + ((hi - lo) * k) / 4;
      const yy = y(v);
      parts.push(`<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="${c1}" stroke-opacity="0.22" stroke-dasharray="3 4"/>`);
      parts.push(`<text x="${L - 8}" y="${yy + 4}" text-anchor="end" fill="#9ea8ba" font-size="11" font-family="ui-monospace,Menlo,monospace">${esc(+v.toFixed(1))}</text>`);
    }
    labels.slice(0, n).forEach((lb, i) => {
      if (n <= 14 || i % Math.ceil(n / 14) === 0) {
        parts.push(`<text x="${x(i)}" y="${H - B + 18}" text-anchor="middle" fill="#9ea8ba" font-size="11" font-family="ui-monospace,Menlo,monospace">${esc(lb.slice(0, 12))}</text>`);
      }
    });

    const isBar = d.kind === 'bar';
    series.forEach((s, si) => {
      const col = palette[si % palette.length];
      if (isBar) {
        const bw = Math.max(8, ((W - L - R) / Math.max(n, 1)) / (series.length + 1));
        s.values.forEach((v, i) => {
          if (!Number.isFinite(v)) return;
          const cx = x(i) - (bw * series.length) / 2 + bw * si;
          const top = Math.min(y(v), y(0));
          const ht = Math.abs(y(0) - y(v));
          parts.push(`<rect x="${cx}" y="${top}" width="${Math.max(4, bw - 3)}" height="${ht}" fill="${col}" fill-opacity="0.45" stroke="${col}" stroke-width="1.5"/>`);
        });
      } else {
        const pts = s.values.map((v, i) => (Number.isFinite(v) ? `${x(i)},${y(v)}` : '')).filter(Boolean);
        if (pts.length) {
          const area = `${x(0)},${y(0)} ${pts.join(' ')} ${x(s.values.length - 1)},${y(0)}`;
          parts.push(`<polygon points="${area}" fill="${col}" fill-opacity="0.1"/>`);
          parts.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="${col}" stroke-width="2.4" style="filter:drop-shadow(0 0 6px ${col})"/>`);
          s.values.forEach((v, i) => {
            if (!Number.isFinite(v)) return;
            parts.push(`<circle cx="${x(i)}" cy="${y(v)}" r="3.4" fill="#fff" stroke="${col}" stroke-width="1.8"/>`);
          });
        }
      }
      if (s.name) parts.push(`<text x="${L + 8 + si * 155}" y="${T - 12}" fill="${col}" font-size="11" font-weight="700" font-family="ui-monospace,Menlo,monospace">● ${esc(s.name)}</text>`);
    });

    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:100%;max-height:100%" role="img" aria-label="Holographic Chart">${parts.join('')}</svg>`;
  }

  // --- OSINT / Threat Intel Dossier Renderer ------------------------------------------------
  function buildDossierHtml(data) {
    const d = data || {};
    const risk = Math.max(0, Math.min(100, Number(d.riskScore) || 24));
    const sev = String(d.severity || (risk >= 70 ? 'high' : risk >= 40 ? 'medium' : 'ok')).toLowerCase();
    const ringCol = sev === 'critical' || sev === 'high' ? '#ff3b5c' : sev === 'medium' ? '#ffb84d' : '#2ee59d';
    const circ = 2 * Math.PI * 26;
    const offset = circ * (1 - risk / 100);
    const metrics = Array.isArray(d.metrics) ? d.metrics : [];
    const tags = Array.isArray(d.tags) ? d.tags : [];
    const pivots = Array.isArray(d.pivots) ? d.pivots : [];
    const notes = Array.isArray(d.notes) ? d.notes : [];

    return `<div class="cc-dossier">
      <div class="cc-dossier-top">
        <div class="cc-risk-ring" title="Risk Index ${risk}/100">
          <svg viewBox="0 0 64 64">
            <circle cx="32" cy="32" r="26" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="5"/>
            <circle cx="32" cy="32" r="26" fill="none" stroke="${ringCol}" stroke-width="5" stroke-linecap="round"
              stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"/>
          </svg>
          <span>${risk}</span>
        </div>
        <div class="cc-dossier-head">
          <div class="cc-dossier-kicker">${esc(d.entityType || 'INTELLIGENCE DOSSIER')} · ${esc(d.verdict || 'ACTIVE')}</div>
          <div class="cc-dossier-target">${esc(d.target || 'Unknown Target')}</div>
          <div class="cc-dossier-tags">
            <span class="cc-tag-pill ${esc(sev)}">${esc(d.verdict || sev.toUpperCase())}</span>
            ${tags.map((tg) => `<span class="cc-tag-pill">${esc(tg)}</span>`).join('')}
          </div>
        </div>
      </div>
      ${d.summary ? `<p class="cc-dossier-summary">${esc(d.summary)}</p>` : ''}
      ${metrics.length ? `<div class="cc-metric-grid">${metrics.map((m) => `<div class="cc-metric"><label>${esc(m.label)}</label><div>${esc(m.value)}</div></div>`).join('')}</div>` : ''}
      ${pivots.length ? `<div><div class="cc-dossier-kicker" style="margin-bottom:6px">OSINT &amp; VERIFICATION PIVOTS</div><div class="cc-pivots">${pivots.map((p) => `<span class="cc-pivot">◈ ${esc(p.label || p)}</span>`).join('')}</div></div>` : ''}
      ${notes.length ? `<div class="cc-holo-text" style="padding:0;font-size:12px;color:#aeb7c9">${notes.map((n) => `<div>• ${esc(n)}</div>`).join('')}</div>` : ''}
      <div class="cc-dossier-actions">
        ${d.pin ? '<button type="button" class="cc-act-btn primary" data-dact="godseye">◎ Plot on God\'s Eye View</button>' : ''}
        ${d.diagram ? '<button type="button" class="cc-act-btn" data-dact="diagram">❖ Project Diagram</button>' : ''}
        <button type="button" class="cc-act-btn" data-dact="speak">▶ Speak Brief</button>
        <button type="button" class="cc-act-btn" data-dact="vigil">⛨ Open Vigil SOC</button>
      </div>
    </div>`;
  }

  function buildTableHtml(data) {
    const cols = Array.isArray(data && data.columns) ? data.columns : [];
    const rows = Array.isArray(data && data.rows) ? data.rows : [];
    if (!cols.length && !rows.length) return '<div class="cc-holo-text">Empty telemetry table.</div>';
    const headers = cols.length ? cols : Object.keys(rows[0] || {});
    return `<div style="padding:10px"><table class="cc-holo-table"><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => {
      const cells = Array.isArray(r) ? r : headers.map((h) => r[h]);
      return `<tr>${cells.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`;
    }).join('')}</tbody></table></div>`;
  }

  function buildSandboxDoc(rawCode) {
    const cs = getComputedStyle(document.documentElement);
    const c1 = (cs.getPropertyValue('--chappa-accent') || '#ff2340').trim() || '#ff2340';
    const c2 = (cs.getPropertyValue('--chappa-accent-2') || '#ff6b7d').trim() || '#ff6b7d';
    const code = String(rawCode || '').trim();
    const isHtml = /<(?:!doctype|html|head|body|canvas|svg|div|style|script|section|main|h[1-6]|p|table)\b/i.test(code);
    const inner = isHtml ? code : `<canvas id="c"></canvas><script>\n${code.replace(/<\/script>/gi, '<\\/script>')}\n</script>`;
    const headCss = `<style>:root{--holo-accent:${c1};--holo-accent-2:${c2};}*{box-sizing:border-box}html,body{margin:0;padding:12px;width:100%;height:100%;background:transparent;color:#eef2fa;font:13px/1.5 ui-monospace,Menlo,monospace}canvas,svg{display:block;max-width:100%}</style>`;
    if (/<html\b/i.test(inner)) return inner.replace(/<head([^>]*)>/i, `<head$1>${headCss}`);
    return `<!doctype html><html lang="en"><head><meta charset="utf-8">${headCss}</head><body>${inner}</body></html>`;
  }

  // --- Boot Ticker & Window Drag/Resize -----------------------------------------------------
  function startBootTicker(el) {
    if (!el || reduced()) { if (el) el.remove(); return; }
    const lines = () => Array.from({ length: 3 }, () => `0x${Math.random().toString(16).slice(2, 8).toUpperCase()}  ${(Math.random() * 90).toFixed(4)}N ${(Math.random() * 180).toFixed(4)}W`);
    el.innerHTML = lines().join('<br>');
    const iv = setInterval(() => { el.innerHTML = lines().join('<br>'); }, 68);
    setTimeout(() => { clearInterval(iv); el.style.opacity = '0'; setTimeout(() => el.remove(), 650); }, 950);
  }

  function bringToFront(p) {
    topZ += 1;
    p.style.zIndex = String(topZ);
  }

  function setFullscreen(p, on) {
    if (!p) return;
    p.classList.toggle('fullscreen', !!on);
    const st = document.getElementById('cc-holo-stage');
    if (st) st.classList.toggle('has-fullscreen', !!st.querySelector('.cc-holo.fullscreen'));
  }

  function wireWindow(p, rawSrc) {
    p.addEventListener('pointerdown', () => bringToFront(p));
    const bar = p.querySelector('.cc-holo-bar');
    bar.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') || p.classList.contains('fullscreen')) return;
      const r = p.getBoundingClientRect();
      const ox = e.clientX - r.left;
      const oy = e.clientY - r.top;
      p.classList.add('moved');
      p.classList.remove('full');
      p.style.left = `${r.left}px`;
      p.style.top = `${r.top}px`;
      bar.setPointerCapture(e.pointerId);
      const move = (ev) => {
        p.style.left = `${Math.max(-r.width + 90, Math.min(window.innerWidth - 90, ev.clientX - ox))}px`;
        p.style.top = `${Math.max(4, Math.min(window.innerHeight - 40, ev.clientY - oy))}px`;
      };
      const up = () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); };
      bar.addEventListener('pointermove', move);
      bar.addEventListener('pointerup', up);
    });
    bar.addEventListener('dblclick', (e) => {
      if (e.target.closest('button')) return;
      if (p.classList.contains('fullscreen')) setFullscreen(p, false);
      else p.classList.toggle('full');
    });

    const grip = p.querySelector('.cc-holo-resize');
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (p.classList.contains('fullscreen')) return;
      const r = p.getBoundingClientRect();
      p.classList.add('moved');
      p.style.left = `${r.left}px`;
      p.style.top = `${r.top}px`;
      grip.setPointerCapture(e.pointerId);
      const move = (ev) => {
        p.style.width = `${Math.max(280, ev.clientX - r.left)}px`;
        p.style.height = `${Math.max(200, ev.clientY - r.top)}px`;
      };
      const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
    });

    p.querySelector('[data-h="shape"]').addEventListener('click', () => {
      const now = SHAPES.find((s) => p.classList.contains(`shape-${s}`)) || 'chamfer';
      const next = SHAPES[(SHAPES.indexOf(now) + 1) % SHAPES.length];
      SHAPES.forEach((s) => p.classList.remove(`shape-${s}`));
      if (next !== 'chamfer') p.classList.add(`shape-${next}`);
    });
    p.querySelector('[data-h="full"]').addEventListener('click', () => {
      if (p.classList.contains('fullscreen')) setFullscreen(p, false);
      else p.classList.toggle('full');
    });
    p.querySelector('[data-h="fullscreen"]').addEventListener('click', () => {
      playSound(true, true);
      setFullscreen(p, !p.classList.contains('fullscreen'));
    });
    const tabBtn = p.querySelector('[data-h="tab"]');
    if (tabBtn && rawSrc) tabBtn.addEventListener('click', () => window.open(rawSrc, '_blank', 'noopener'));
    p.querySelector('.cc-hx').addEventListener('click', () => dismiss(p));
  }

  // --- Interactive Diagram / Chart / Globe Mounting inside Hologram -------------------------
  function mountInteractiveDiagram(wrap, initialBody, layoutInit) {
    let layout = layoutInit || 'LR';
    let scale = 1;
    let panX = 0;
    let panY = 0;
    wrap.innerHTML = `<div class="cc-stage-shell">
      <div class="cc-stage-bar">
        <div class="cc-seg" data-grp="view">
          <button type="button" data-v="stage" class="active">Stage</button>
          <button type="button" data-v="split">Split</button>
          <button type="button" data-v="code">Code</button>
        </div>
        <div class="cc-seg" data-grp="dir">
          <button type="button" data-d="LR" class="${layout === 'LR' ? 'active' : ''}">LR</button>
          <button type="button" data-d="TD" class="${layout === 'TD' ? 'active' : ''}">TD</button>
        </div>
        <div class="cc-seg">
          <button type="button" data-z="out">−</button>
          <button type="button" data-z="reset">100%</button>
          <button type="button" data-z="in">+</button>
        </div>
        <button type="button" class="cc-act-btn" style="padding:3px 9px;margin-left:auto" data-exp="svg">Export SVG</button>
      </div>
      <div class="cc-stage-work" data-view="stage">
        <div class="cc-stage-view"><div class="cc-diag-svg-wrap"></div></div>
        <div class="cc-stage-code"><textarea spellcheck="false" aria-label="Diagram Mermaid or JSON code">${esc(initialBody)}</textarea></div>
      </div>
    </div>`;

    const work = wrap.querySelector('.cc-stage-work');
    const svgWrap = wrap.querySelector('.cc-diag-svg-wrap');
    const ta = wrap.querySelector('textarea');

    const applyTransform = () => {
      const svg = svgWrap.querySelector('svg');
      if (svg) svg.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`;
    };
    const render = () => {
      svgWrap.innerHTML = buildDiagramSvg(ta.value, layout);
      applyTransform();
    };
    render();

    ta.addEventListener('input', render);
    wrap.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => {
      work.dataset.view = b.dataset.v;
      wrap.querySelectorAll('[data-v]').forEach((x) => x.classList.toggle('active', x === b));
    }));
    wrap.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => {
      layout = b.dataset.d;
      wrap.querySelectorAll('[data-d]').forEach((x) => x.classList.toggle('active', x === b));
      render();
    }));
    wrap.querySelectorAll('[data-z]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.z === 'in') scale = Math.min(2.6, scale * 1.18);
      else if (b.dataset.z === 'out') scale = Math.max(0.45, scale / 1.18);
      else { scale = 1; panX = 0; panY = 0; }
      applyTransform();
    }));
    svgWrap.addEventListener('wheel', (e) => {
      e.preventDefault();
      scale = Math.max(0.45, Math.min(2.6, scale * (e.deltaY > 0 ? 0.92 : 1.08)));
      applyTransform();
    }, { passive: false });

    let drag = false;
    let sx = 0;
    let sy = 0;
    svgWrap.addEventListener('pointerdown', (e) => { drag = true; sx = e.clientX - panX; sy = e.clientY - panY; svgWrap.setPointerCapture(e.pointerId); });
    svgWrap.addEventListener('pointermove', (e) => { if (!drag) return; panX = e.clientX - sx; panY = e.clientY - sy; applyTransform(); });
    svgWrap.addEventListener('pointerup', () => { drag = false; });

    wrap.querySelector('[data-exp="svg"]').addEventListener('click', () => {
      const svg = svgWrap.querySelector('svg');
      if (!svg) return;
      const blob = new Blob([svg.outerHTML], { type: 'image/svg+xml;charset=utf-8' });
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = u;
      a.download = 'chappa-diagram.svg';
      a.click();
      setTimeout(() => URL.revokeObjectURL(u), 2000);
    });
  }

  function mountInteractiveChart(wrap, initialJson) {
    const jsonStr = typeof initialJson === 'string' ? initialJson : JSON.stringify(initialJson || {}, null, 2);
    wrap.innerHTML = `<div class="cc-stage-shell">
      <div class="cc-stage-bar">
        <div class="cc-seg">
          <button type="button" data-v="stage" class="active">Stage</button>
          <button type="button" data-v="split">Split</button>
          <button type="button" data-v="code">JSON</button>
        </div>
        <span style="margin-left:auto;color:var(--cc-holo-2);font-size:10px;letter-spacing:0.12em">HOLOGRAPHIC TELEMETRY</span>
      </div>
      <div class="cc-stage-work" data-view="stage">
        <div class="cc-stage-view" style="padding:12px"></div>
        <div class="cc-stage-code"><textarea spellcheck="false" aria-label="Chart JSON">${esc(jsonStr)}</textarea></div>
      </div>
    </div>`;
    const work = wrap.querySelector('.cc-stage-work');
    const view = wrap.querySelector('.cc-stage-view');
    const ta = wrap.querySelector('textarea');
    const render = () => { view.innerHTML = buildChartSvg(ta.value); };
    render();
    ta.addEventListener('input', render);
    wrap.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => {
      work.dataset.view = b.dataset.v;
      wrap.querySelectorAll('[data-v]').forEach((x) => x.classList.toggle('active', x === b));
    }));
  }

  function mountGodsEyeHologram(panel, wrap, opts) {
    const data = opts.data || {};
    const base = (window.ChappaCore && window.ChappaCore.base) || '/chappa-core';
    const focus = data.focus || (window.ChappaCore && window.ChappaCore.godsEyeState ? window.ChappaCore.godsEyeState().focus : null);
    const hash = (focus && typeof focus.lat === 'number' && typeof focus.lon === 'number')
      ? `#v=2&lat=${focus.lat.toFixed(5)}&lon=${focus.lon.toFixed(5)}&alt=${Math.round(focus.alt || 850000)}`
      : '';
    const realUrl = `${base}/godseye/?welcome=0${hash}`;

    wrap.innerHTML = `<div class="cc-stage-shell">
      <div class="cc-stage-bar">
        <span style="color:var(--cc-holo-2);font-weight:700;letter-spacing:0.12em">◎ FULL GOD'S EYE VIEW · 3D CESIUM</span>
        <button type="button" class="cc-act-btn" style="padding:3px 9px;margin-left:auto" data-go="mode">Tactical Overlay</button>
        <button type="button" class="cc-act-btn primary" style="padding:3px 10px" data-go="full">⤢ Full Workspace</button>
      </div>
      <div class="cc-stage-work" data-view="stage"><div class="cc-stage-view" style="padding:0">
        <iframe class="cc-holo-iframe" src="${esc(realUrl)}" allow="geolocation; fullscreen; clipboard-read; clipboard-write" title="Full God's Eye View"></iframe>
        <div class="cc-globe-host" hidden></div>
      </div></div>
    </div>`;

    const iframe = wrap.querySelector('.cc-holo-iframe');
    const host = wrap.querySelector('.cc-globe-host');
    const modeBtn = wrap.querySelector('[data-go="mode"]');
    let globe = null;
    let showingOverlay = false;

    modeBtn.addEventListener('click', () => {
      showingOverlay = !showingOverlay;
      iframe.hidden = showingOverlay;
      host.hidden = !showingOverlay;
      modeBtn.textContent = showingOverlay ? 'Full Cesium 3D' : 'Tactical Overlay';
      if (showingOverlay && !globe && window.ChappaGlobe) {
        const core = window.ChappaCore;
        const state = (core && core.godsEyeState) ? core.godsEyeState() : { pins: [], arcs: [], focus: null };
        globe = window.ChappaGlobe.mount(host, {
          pins: Array.isArray(data.pins) && data.pins.length ? data.pins : state.pins,
          arcs: Array.isArray(data.arcs) && data.arcs.length ? data.arcs : state.arcs,
          focus: focus || state.focus,
        });
        panel._chappaGlobe = globe;
      }
      if (globe) globe.setPaused(!showingOverlay);
    });

    panel._chappaCleanup = () => { if (globe) globe.destroy(); };
    wrap.querySelector('[data-go="full"]').addEventListener('click', () => {
      dismiss(panel);
      if (window.ChappaCore && window.ChappaCore.openView) window.ChappaCore.openView('godseye');
    });
  }

  function mountTerminalHologram(panel, wrap, opts) {
    const data = opts.data || {};
    if (window.ChappaTerminal) {
      const term = window.ChappaTerminal.mount(wrap, {
        shell: data.shell || 'auto',
        command: data.command || '',
        hidePop: true,
      });
      panel._chappaCleanup = () => term.destroy();
      panel._chappaTerm = term;
    } else {
      wrap.innerHTML = '<div class="cc-holo-text">Streaming terminal module is loading...</div>';
    }
  }

  function wireDossierActions(wrap, dossier) {
    if (!dossier) return;
    const gBtn = wrap.querySelector('[data-dact="godseye"]');
    if (gBtn && dossier.pin) {
      gBtn.addEventListener('click', () => {
        if (window.ChappaCore && window.ChappaCore.plotOnGodsEye) {
          window.ChappaCore.plotOnGodsEye({
            pins: [dossier.pin],
            focus: { lat: dossier.pin.lat, lon: dossier.pin.lon, alt: 850000, label: dossier.pin.label },
            switchView: true,
          });
        }
      });
    }
    const dBtn = wrap.querySelector('[data-dact="diagram"]');
    if (dBtn && dossier.diagram) {
      dBtn.addEventListener('click', () => {
        summon({
          media: 'diagram',
          title: `RELATIONSHIP DIAGRAM · ${dossier.target || 'TARGET'}`,
          position: 'right',
          body: dossier.diagram,
          data: { layout: 'LR' },
        });
      });
    }
    const sBtn = wrap.querySelector('[data-dact="speak"]');
    if (sBtn) {
      sBtn.addEventListener('click', () => {
        if (window.ChappaCore && window.ChappaCore.speak) {
          window.ChappaCore.speak(dossier.summary || `Dossier ready for ${dossier.target}`);
        }
      });
    }
    const vBtn = wrap.querySelector('[data-dact="vigil"]');
    if (vBtn) {
      vBtn.addEventListener('click', () => {
        if (window.ChappaCore && window.ChappaCore.openView) window.ChappaCore.openView('vigil');
      });
    }
  }

  // --- Summon & Dismiss ---------------------------------------------------------------------
  function summon(opts) {
    const o = opts || {};
    const media = String(o.media || o.type || 'markdown').toLowerCase();
    const title = String(o.title || 'Chappa Hologram').slice(0, 110);
    const dedupeKey = `${media}|${title}|${String(o.src || '')}|${String(o.body || '').slice(0, 140)}|${o.data && o.data.target ? o.data.target : ''}`;
    if (!o.force && dedupeKey === lastSummon.key && Date.now() - lastSummon.t < 2200) return null;
    lastSummon = { key: dedupeKey, t: Date.now() };

    const position = ['left', 'right', 'center'].includes(o.position) ? o.position : 'center';
    const rawSrc = safeSrc(o.src);
    const p = document.createElement('div');
    p.className = `cc-holo pos-${position}`;
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-label', title);
    p.dataset.media = media;
    bringToFront(p);

    // Slight cascade offset if multiple center holograms are open
    const count = activePanels.size;
    if (count > 0 && position === 'center') {
      const off = ((count % 4) - 1) * 24;
      p.style.left = `calc(50% + ${off}px)`;
      p.style.top = `calc(48% + ${off}px)`;
    }

    const tabBtnHtml = rawSrc ? '<button type="button" data-h="tab" title="Open in new tab">↗</button>' : '';
    p.innerHTML = `
      <svg class="cc-holo-frame" preserveAspectRatio="none" viewBox="0 0 100 100" aria-hidden="true">
        <rect x="0.5" y="0.5" width="99" height="99" pathLength="100" vector-effect="non-scaling-stroke"/>
        <path d="M0.5 8 V0.5 H8" vector-effect="non-scaling-stroke"/>
        <path d="M92 0.5 H99.5 V8" vector-effect="non-scaling-stroke"/>
        <path d="M99.5 92 V99.5 H92" vector-effect="non-scaling-stroke"/>
        <path d="M8 99.5 H0.5 V92" vector-effect="non-scaling-stroke"/>
      </svg>
      <div class="cc-holo-bar" title="Drag to move · double-click to expand">
        <span class="cc-holo-title">◈ ${esc(title)}</span>
        <span class="cc-holo-ctl">
          ${tabBtnHtml}
          <button type="button" data-h="shape" title="Cycle hologram shape">◇</button>
          <button type="button" data-h="full" title="Expand">⤢</button>
          <button type="button" data-h="fullscreen" title="Fullscreen">⛶</button>
          <button type="button" class="cc-hx" title="Dismiss">✕</button>
        </span>
      </div>
      <div class="cc-holo-wrap"></div>
      <div class="cc-holo-hex"></div>
      <div class="cc-holo-scan"></div>
      <div class="cc-holo-chroma c1"></div>
      <div class="cc-holo-chroma c2"></div>
      <div class="cc-holo-boot"></div>
      <span class="cc-holo-resize" title="Resize"></span>`;

    const wrap = p.querySelector('.cc-holo-wrap');
    if (media === 'dossier') {
      const dossier = o.data || (typeof o.body === 'string' && o.body.trim().startsWith('{') ? (() => { try { return JSON.parse(o.body); } catch { return { summary: o.body }; } })() : { summary: o.body });
      wrap.innerHTML = buildDossierHtml(dossier);
      wireDossierActions(wrap, dossier);
    } else if (media === 'diagram' || media === 'svg') {
      const diagramSrc = typeof o.body === 'string' && o.body.trim()
        ? o.body
        : (o.data ? JSON.stringify(o.data, null, 2) : '');
      mountInteractiveDiagram(wrap, diagramSrc, o.data && o.data.layout);
    } else if (media === 'chart') {
      mountInteractiveChart(wrap, o.data || o.body);
    } else if (media === 'godseye') {
      mountGodsEyeHologram(p, wrap, o);
    } else if (media === 'terminal') {
      mountTerminalHologram(p, wrap, o);
    } else if (media === 'table') {
      const tdata = o.data || (typeof o.body === 'string' ? (() => { try { return JSON.parse(o.body); } catch { return {}; } })() : {});
      wrap.innerHTML = buildTableHtml(tdata);
    } else if (media === 'html' || media === '3d') {
      wrap.innerHTML = `<iframe class="cc-holo-iframe" sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="${esc(buildSandboxDoc(o.body))}"></iframe>`;
    } else if (media === 'code') {
      wrap.innerHTML = `<pre class="cc-holo-code">${esc(o.body || '')}</pre>`;
    } else if (media === 'image' && rawSrc) {
      wrap.innerHTML = `<img src="${esc(rawSrc)}" alt="${esc(title)}" style="width:100%;height:100%;object-fit:contain;display:block">`;
    } else if ((media === 'iframe' || media === 'video' || media === 'vigil') && rawSrc) {
      wrap.innerHTML = `<iframe class="cc-holo-iframe" src="${esc(rawSrc)}" allow="clipboard-read; clipboard-write; fullscreen"></iframe>`;
    } else {
      wrap.innerHTML = `<div class="cc-holo-text">${renderMarkdown(o.body || '')}</div>`;
    }

    ensureStage().appendChild(p);
    activePanels.add(p);
    notifyCount();
    playSound(true, false);
    startBootTicker(p.querySelector('.cc-holo-boot'));
    wireWindow(p, rawSrc);

    p.addEventListener('animationend', (e) => {
      if (e.animationName === 'ccHoloApproach' && !reduced() && !p.classList.contains('fullscreen')) p.classList.add('idle');
      if (e.animationName === 'ccHoloDismiss') finalizeRemove(p);
    });
    return p;
  }

  function finalizeRemove(p) {
    if (!p) return;
    if (typeof p._chappaCleanup === 'function') {
      try { p._chappaCleanup(); } catch { /* ignore cleanup error */ }
      p._chappaCleanup = null;
    }
    activePanels.delete(p);
    p.remove();
    const st = document.getElementById('cc-holo-stage');
    if (st) st.classList.toggle('has-fullscreen', !!st.querySelector('.cc-holo.fullscreen'));
    notifyCount();
  }

  function dismiss(p) {
    if (!p || p.classList.contains('dismiss')) return;
    if (p.classList.contains('fullscreen')) setFullscreen(p, false);
    p.classList.remove('idle');
    playSound(false, false);
    p.classList.add('dismiss');
    setTimeout(() => finalizeRemove(p), 580);
  }

  function dismissAll() {
    Array.from(activePanels).forEach(dismiss);
  }

  function refreshTheme() {
    for (const p of activePanels) {
      if (p._chappaGlobe && p._chappaGlobe.refreshTheme) p._chappaGlobe.refreshTheme();
    }
  }

  // --- Intelligent Extraction from DeepSeek Harness Assistant Replies -----------------------
  function extractProjections(rawText) {
    const text = String(rawText || '');
    const results = [];
    const fenceRe = /```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/gu;
    let m;
    while ((m = fenceRe.exec(text)) !== null) {
      const lang = m[1].toLowerCase();
      const body = m[2].trim();
      if (!body) continue;
      if (lang === 'chappa-holo' || lang === 'holo') {
        try {
          const parsed = JSON.parse(body);
          if (parsed && typeof parsed === 'object') results.push(parsed);
        } catch { /* ignore malformed directive */ }
      } else if (lang === 'mermaid' || lang === 'diagram' || lang === 'svg') {
        results.push({ media: 'diagram', title: lang === 'svg' ? 'Holographic Vector Diagram' : 'Interactive Flow Diagram', body });
      } else if (lang === 'chart' || lang === 'chappa-chart') {
        results.push({ media: 'chart', title: 'Holographic Telemetry Chart', body });
      }
    }

    // Extract coordinates (e.g. "lat: 37.77, lon: -122.41" or "(37.7749, -122.4194)")
    const coordRe = /(?:lat(?:itude)?[:=\s]+(-?\d{1,2}\.\d{2,6})[,;\s]+lon(?:gitude)?[:=\s]+(-?\d{1,3}\.\d{2,6}))/gi;
    const geoPins = [];
    let cm;
    while ((cm = coordRe.exec(text)) !== null) {
      const lat = Number(cm[1]);
      const lon = Number(cm[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        geoPins.push({ label: `GEO ${lat.toFixed(2)}, ${lon.toFixed(2)}`, lat, lon, severity: 'medium', notes: 'Extracted from DeepSeek analysis' });
      }
    }

    // Extract email addresses / IPs / CVEs for instant OSINT dossier projection
    const emails = Array.from(new Set((text.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi) || []).slice(0, 3)));
    const ips = Array.from(new Set((text.match(/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g) || []).filter((ip) => !ip.startsWith('127.') && !ip.startsWith('0.'))));
    const cves = Array.from(new Set((text.match(/\bCVE-\d{4}-\d{4,7}\b/gi) || []).slice(0, 4)));

    if (!results.length && (emails.length || ips.length || cves.length)) {
      const primary = emails[0] || ips[0] || cves[0];
      const isEmail = Boolean(emails[0]);
      results.push({
        media: 'dossier',
        title: isEmail ? `OSINT DOSSIER · ${emails[0]}` : `THREAT INTEL · ${primary}`,
        data: {
          entityType: isEmail ? 'EMAIL / IDENTITY INTEL' : cves.length ? 'VULNERABILITY ADVISORY' : 'NETWORK IOC INTEL',
          target: primary,
          verdict: cves.length || /brute|tor|malicious|critical|breach/i.test(text) ? 'ELEVATED ALERT' : 'INTEL EXTRACTED',
          severity: /critical|malicious|breach/i.test(text) ? 'high' : /brute|tor|suspicious|medium/i.test(text) ? 'medium' : 'ok',
          riskScore: /critical|malicious|breach/i.test(text) ? 82 : /brute|tor|suspicious/i.test(text) ? 58 : 26,
          summary: text.replace(/```[\s\S]*?```/g, '').trim().slice(0, 340),
          metrics: [
            ...(emails.length ? [{ label: 'Emails', value: emails.join(', ') }] : []),
            ...(ips.length ? [{ label: 'IP Indicators', value: ips.slice(0, 4).join(', ') }] : []),
            ...(cves.length ? [{ label: 'CVEs', value: cves.join(', ') }] : []),
            ...(geoPins.length ? [{ label: 'Coordinates', value: `${geoPins[0].lat}, ${geoPins[0].lon}` }] : []),
          ],
          tags: [...emails.map(() => 'EMAIL'), ...ips.slice(0, 2), ...cves.slice(0, 2)],
          pin: geoPins[0] || (ips.length ? { id: `ip:${ips[0]}`, label: ips[0], lat: 50.1109, lon: 8.6821, severity: 'high', ip: ips[0], notes: text.slice(0, 140) } : null),
        },
        emailToEnrich: emails[0] || '',
      });
    }

    return { projections: results, geoPins, emails, ips, cves };
  }

  window.ChappaHolo = {
    summon,
    dismiss,
    dismissAll,
    buildDiagramSvg,
    buildChartSvg,
    extractProjections,
    playSound,
    refreshTheme,
    get count() { return activePanels.size; },
    onCountChange(fn) { countListeners.add(fn); return () => countListeners.delete(fn); },
  };
})();
