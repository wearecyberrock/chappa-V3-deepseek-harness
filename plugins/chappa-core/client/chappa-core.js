/* ==========================================================================================
 * Chappa Core for DeepSeek Harness (@chappa/core)
 *
 *  - Sharply defined 3D binary (1/0) hacker mask: Guy-Fawkes shell built from shaded 1/0
 *    particles, with crisp glowing contours for brows, eyes + tracking irises, nose ridge and
 *    nostrils, cheekbones, smile lines, handlebar moustache, articulated mouth and goatee.
 *  - Functional like the Assimilis Core: IDLE (drift + pointer parallax + blinks), LISTENING
 *    (mic waveform ring, wide eyes), THINKING (neural scan while DeepSeek streams), SPEAKING
 *    (AnalyserNode drives eye glow, mouth opening and equaliser teeth).
 *  - Assimilis Voice Core: Fish Audio (Ultron / JARVIS / Roamie / custom / cloned voices) through
 *    /chappa-core/api/tts, browser voice fallback, talk-to-text (browser SpeechRecognition or
 *    MediaRecorder -> /chappa-core/api/stt), auto-submit into the DeepSeek composer, auto-speak
 *    replies, and a hands-free back-and-forth loop.
 *  - Voice Studio drawer: voices, preview, add Fish ids, clone, keys, STT engine, theme, mask.
 *
 * Respects prefers-reduced-motion and stops drawing while the page is hidden.
 * ======================================================================================== */
(function () {
  'use strict';
  if (window.ChappaCore) return;

  const script = document.currentScript;
  const ORIGIN = script && script.src ? new URL(script.src, location.href).origin : location.origin;
  const BASE = (window.__CHAPPA_CORE__ && window.__CHAPPA_CORE__.base) || `${ORIGIN}/chappa-core`;
  const TAU = Math.PI * 2;
  const reducedMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------------------------------------------------------------------------------------
  // Mask geometry. u is horizontal (-1..1), v is vertical (-1 top .. 1 chin), z is relief.
  // Shell shape and relief follow the Chappa V2 Guy-Fawkes mask (chappa-v2/static/chappa-mask.js).
  // ---------------------------------------------------------------------------------------
  function smoothstep(e0, e1, x) {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  }
  function gauss2(x, y, cx, cy, sx, sy) {
    const dx = (x - cx) / sx;
    const dy = (y - cy) / sy;
    return Math.exp(-(dx * dx + dy * dy));
  }
  function halfWidth(v) {
    if (v < -0.25) {
      const t = (-v - 0.25) / 0.75;
      return Math.max(0.06, 0.88 * Math.pow(Math.max(0, 1 - Math.pow(t, 4.4)), 0.34));
    }
    const t = (v + 0.25) / 1.25;
    const cheek = 0.045 * Math.sin(Math.min(1, t * 2.1) * Math.PI);
    const jaw = 0.88 * Math.pow(Math.max(0, 1 - Math.pow(t, 2.15) * 0.96), 0.56);
    return Math.max(0.06, jaw + cheek * (1 - smoothstep(0.65, 1, t)));
  }
  function relief(u, v) {
    const au = Math.abs(u);
    const rn = Math.min(1, au / Math.max(0.06, halfWidth(v)));
    const dome = Math.sqrt(Math.max(0.002, 1 - rn * rn * 0.86)) * 0.7 + Math.cos(v * 1.08) * 0.2;
    const forehead = gauss2(u, v, 0, -0.58, 0.62, 0.3) * 0.12;
    const temple = -gauss2(au, v, 0.68, -0.34, 0.22, 0.22) * 0.045;
    const browY = -0.35 + Math.pow((au - 0.34) * 1.3, 2) * 0.2;
    const brow = Math.exp(-Math.pow((v - browY) / 0.09, 2)) * smoothstep(0.04, 0.18, au) * (1 - smoothstep(0.58, 0.82, au)) * 0.08;
    const socket = -gauss2(au, v, 0.33, -0.17, 0.2, 0.11) * 0.11;
    const bridge = Math.exp(-Math.pow(u / (0.115 + Math.max(0, v + 0.2) * 0.11), 2))
      * smoothstep(-0.34, -0.12, v) * (1 - smoothstep(0.14, 0.25, v)) * (0.2 + smoothstep(-0.22, 0.12, v) * 0.16);
    const tip = gauss2(u, v, 0, 0.125, 0.13, 0.098) * 0.18;
    const wing = gauss2(au, v, 0.13, 0.155, 0.085, 0.068) * 0.09;
    const cheekbone = gauss2(au, v, 0.46, 0.06, 0.28, 0.22) * 0.16;
    const midCheek = gauss2(au, v, 0.4, 0.25, 0.26, 0.2) * 0.09;
    const lipU = gauss2(u, v, 0, 0.37, 0.29, 0.07) * 0.085;
    const lipL = gauss2(u, v, 0, 0.52, 0.25, 0.068) * 0.09;
    const crease = -gauss2(u, v, 0, 0.45, 0.24, 0.028) * 0.065;
    const chin = gauss2(u, v, 0, 0.78, 0.26, 0.17) * 0.135;
    const edge = -Math.pow(smoothstep(0.84, 1, rn), 1.8) * 0.16;
    return dome + forehead + temple + brow + socket + bridge + tip + wing + cheekbone + midCheek + lipU + lipL + crease + chin + edge - 0.36;
  }

  // Feature curves (right half, mirrored for the left). All return arrays of [u, v].
  const EYE = { u: 0.33, v: -0.165, w: 0.175 };
  function eyeLid(side, open, upper) {
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const ex = -1 + (i / 24) * 2;
      const arch = EYE.v + 0.035 * ex * ex - 0.024 * ex;
      const bulge = upper ? -0.064 * Math.pow(1 - ex * ex, 0.8) : 0.036 * Math.pow(1 - ex * ex, 0.9);
      pts.push([side * (EYE.u + ex * EYE.w), arch + bulge * open]);
    }
    return pts;
  }
  function brow(side) {
    const top = [];
    const bot = [];
    for (let i = 0; i <= 22; i++) {
      const t = i / 22;
      const u = 0.1 + t * 0.53;
      const v = -0.335 - 0.15 * Math.sin(Math.PI * Math.pow(t, 0.85));
      const th = 0.032 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.05 + 0.02)), 0.55) + 0.006;
      top.push([side * u, v - th * 0.5]);
      bot.push([side * u, v + th * 0.5]);
    }
    return top.concat(bot.reverse());
  }
  const MOUSTACHE_TOP = [[0, 0.268], [0.06, 0.262], [0.14, 0.272], [0.24, 0.29], [0.33, 0.282], [0.4, 0.248], [0.45, 0.196], [0.475, 0.158]];
  const MOUSTACHE_BOT = [[0.452, 0.205], [0.395, 0.268], [0.31, 0.318], [0.22, 0.334], [0.12, 0.328], [0.05, 0.316], [0, 0.312]];
  function moustache() {
    const right = MOUSTACHE_TOP.concat(MOUSTACHE_BOT);
    const left = right.map(([u, v]) => [-u, v]).reverse();
    return right.concat(left);
  }
  const MOUTH_W = 0.255;
  function lipLine(open, which) {
    const pts = [];
    for (let i = 0; i <= 26; i++) {
      const ex = -1 + (i / 26) * 2;
      const k = 1 - ex * ex;
      const upper = 0.405 + 0.036 * k;
      let v = upper;
      if (which === 'inner-lower') v = upper + 0.01 * k + open * 0.14 * Math.pow(k, 0.75);
      if (which === 'outer-upper') v = upper - 0.026 * Math.pow(k, 0.7);
      if (which === 'outer-lower') v = upper + 0.01 * k + open * 0.14 * Math.pow(k, 0.75) + 0.04 * Math.pow(k, 0.8);
      pts.push([ex * MOUTH_W, v]);
    }
    return pts;
  }
  const GOATEE = [[-0.062, 0.545], [0.062, 0.545], [0.036, 0.63], [0.013, 0.775], [-0.013, 0.775], [-0.036, 0.63]];
  const mirror = (pts) => pts.map(([u, v]) => [-u, v]);
  const CONTOURS = [
    { pts: [[0.17, -0.075], [0.26, -0.05], [0.36, -0.045], [0.47, -0.065], [0.53, -0.1]], w: 1, a: 0.55 }, // under-eye
    { pts: [[0.22, 0.03], [0.34, 0.07], [0.48, 0.07], [0.6, 0.02], [0.7, -0.06]], w: 1.1, a: 0.6 }, // cheekbone
    { pts: [[0.145, 0.175], [0.2, 0.25], [0.27, 0.35], [0.31, 0.45], [0.315, 0.52]], w: 1.1, a: 0.6 }, // smile line
    { pts: [[0.05, -0.15], [0.058, -0.05], [0.07, 0.05], [0.085, 0.13]], w: 1.4, a: 0.9 }, // nose ridge
    { pts: [[0.085, 0.13], [0.125, 0.15], [0.14, 0.18], [0.115, 0.212], [0.075, 0.214]], w: 1.4, a: 0.95 }, // nostril wing
    { pts: [[0.15, -0.62], [0.32, -0.6], [0.48, -0.53], [0.62, -0.42]], w: 0.8, a: 0.32 }, // temple circuit
    { pts: [[0.26, 0.6], [0.2, 0.68], [0.1, 0.74]], w: 0.9, a: 0.4 }, // jaw
  ];
  const NOSE_BASE = [[-0.075, 0.214], [-0.035, 0.232], [0, 0.238], [0.035, 0.232], [0.075, 0.214]];

  // ---------------------------------------------------------------------------------------
  // Mask stage
  // ---------------------------------------------------------------------------------------
  function readTheme() {
    const cs = getComputedStyle(document.documentElement);
    const rgb = (cs.getPropertyValue('--chappa-accent-rgb') || '255, 35, 64').trim() || '255, 35, 64';
    const glow = Number(cs.getPropertyValue('--chappa-glow').trim() || '1');
    return { rgb, glow: Number.isFinite(glow) ? glow : 1, hot: (cs.getPropertyValue('--chappa-accent-2') || '#ff6b7d').trim() || '#ff6b7d' };
  }

  function buildParticles() {
    const list = [];
    const step = 0.04;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let v = -0.94; v <= 0.92; v += step) {
      for (let u = -0.92; u <= 0.92; u += step) {
        const ju = u + (rnd() - 0.5) * step * 0.7;
        const jv = v + (rnd() - 0.5) * step * 0.7;
        if (jv < -0.95 || jv > 0.93) continue;
        const hw = halfWidth(jv);
        if (Math.abs(ju) > hw * 0.92) continue;
        const z = relief(ju, jv);
        const e = 0.01;
        const dzu = (relief(ju + e, jv) - relief(ju - e, jv)) / (2 * e);
        const dzv = (relief(ju, jv + e) - relief(ju, jv - e)) / (2 * e);
        const nl = Math.hypot(dzu, dzv, 1);
        const au = Math.abs(ju);
        // Hollow eye sockets and the mouth slot stay readable: particles there are dimmed hard.
        const eyeD = Math.hypot((au - EYE.u) / (EYE.w * 1.18), (jv - EYE.v) / 0.105);
        const mouthD = Math.hypot(ju / (MOUTH_W * 1.08), (jv - 0.45) / 0.07);
        const occl = smoothstep(0.75, 1.25, eyeD) * (0.35 + 0.65 * smoothstep(0.7, 1.15, mouthD));
        if (eyeD < 0.92) continue;
        list.push({ u: ju, v: jv, z, nx: -dzu / nl, ny: -dzv / nl, nz: 1 / nl, occl, g: rnd() < 0.5 ? 0 : 1, ph: rnd() * TAU });
      }
    }
    return list;
  }

  function createMask(canvas, opts) {
    const o = opts || {};
    const ctx = canvas.getContext('2d');
    const particles = buildParticles();
    let theme = readTheme();
    let state = 'idle';
    let intensity = o.intensity == null ? 0.85 : o.intensity;
    let level = 0;
    let levelTarget = 0;
    let bins = new Array(12).fill(0);
    let yaw = 0;
    let pitch = 0;
    let pointer = { x: 0, y: 0 };
    let blinkAt = performance.now() + 2500;
    let raf = 0;
    let running = true;
    let sprites = null;
    let spriteKey = '';
    let W = 0;
    let H = 0;
    let dpr = 1;

    function resize() {
      const r = canvas.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = Math.max(40, r.width);
      H = Math.max(40, r.height);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }

    function glyphSprites(px) {
      const key = `${px}|${theme.rgb}`;
      if (key === spriteKey) return sprites;
      spriteKey = key;
      sprites = ['0', '1'].map((g) => {
        const c = document.createElement('canvas');
        const s = Math.ceil(px * 1.4);
        c.width = s;
        c.height = s;
        const g2 = c.getContext('2d');
        g2.font = `700 ${px}px ui-monospace, Menlo, Consolas, monospace`;
        g2.textAlign = 'center';
        g2.textBaseline = 'middle';
        g2.fillStyle = `rgb(${theme.rgb})`;
        g2.fillText(g, s / 2, s / 2);
        g2.globalAlpha = 0.55;
        g2.fillStyle = '#ffffff';
        g2.fillText(g, s / 2, s / 2);
        return c;
      });
      return sprites;
    }

    function onPointer(e) {
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
    }
    window.addEventListener('pointermove', onPointer, { passive: true });
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    if (ro) ro.observe(canvas);
    resize();

    function frame(now) {
      raf = 0;
      if (!running) return;
      if (document.hidden) {
        raf = requestAnimationFrame(frame);
        return;
      }
      draw(now);
      if (reducedMotion() && state === 'idle') {
        setTimeout(() => { if (running && !raf) raf = requestAnimationFrame(frame); }, 500);
      } else {
        raf = requestAnimationFrame(frame);
      }
    }

    function draw(now) {
      const t = now / 1000;
      const still = reducedMotion();
      level += (levelTarget - level) * 0.3;
      if (state !== 'speaking' && state !== 'listening') levelTarget *= 0.9;

      const drift = still ? 0 : 1;
      const ty = pointer.x * 0.42 + Math.sin(t * 0.37) * 0.07 * drift;
      const tp = -pointer.y * 0.22 + Math.sin(t * 0.29 + 1) * 0.04 * drift;
      yaw += (ty - yaw) * 0.06;
      pitch += (tp - pitch) * 0.06;
      const cyw = Math.cos(yaw);
      const syw = Math.sin(yaw);
      const cpt = Math.cos(pitch);
      const spt = Math.sin(pitch);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const S = Math.min(W / 2.25, H / 2.65);
      const cx = W / 2;
      const cy = H / 2 + S * 0.02 + (still ? 0 : Math.sin(t * 0.8) * S * 0.01);
      const f = S * 4.2;
      const proj = (u, v, z) => {
        const x = u * S;
        const y = v * S * 1.18;
        const zz = z * S * 0.95;
        const x1 = x * cyw + zz * syw;
        const z1 = -x * syw + zz * cyw;
        const y1 = y * cpt - z1 * spt;
        const z2 = y * spt + z1 * cpt;
        const k = f / (f - z2);
        return [cx + x1 * k, cy + y1 * k, k];
      };
      const lift = (u, v, dz) => proj(u, v, relief(u, v) + (dz || 0.018));
      const rgb = theme.rgb;
      const glow = theme.glow * intensity;

      // Eye openness and blinking.
      let open = state === 'listening' ? 1.12 : state === 'thinking' ? 0.72 : state === 'speaking' ? 1 + level * 0.15 : 0.92;
      if (!still && now > blinkAt) {
        const bt = now - blinkAt;
        if (bt < 150) open *= Math.abs(1 - bt / 75) * 0.9 + 0.05;
        else blinkAt = now + 2600 + Math.random() * 3800;
      }
      const eyeGlow = Math.min(1.4, (state === 'speaking' ? 0.6 + level * 0.9 : state === 'listening' ? 0.85 + level * 0.4 : state === 'thinking' ? 0.55 + 0.25 * Math.sin(t * 9) : 0.42) * (0.6 + intensity * 0.5));
      const mouthOpen = state === 'speaking' ? Math.min(1, level * 1.25) : 0;
      const scanV = state === 'thinking' ? ((t * 0.9) % 2.2) - 1.1 : 9;

      // --- HUD rings behind the mask ---
      const R = S * 1.42;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.strokeStyle = `rgba(${rgb}, ${0.18 * intensity})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, TAU);
      ctx.stroke();
      const spin = still ? 0 : t * (state === 'thinking' ? 1.4 : 0.25);
      ctx.strokeStyle = `rgba(${rgb}, ${0.5 * intensity})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(0, 0, R + 5, spin + i * (TAU / 3), spin + i * (TAU / 3) + 0.7);
        ctx.stroke();
      }
      ctx.lineWidth = 1;
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * TAU - spin * 0.5;
        const l = i % 5 === 0 ? 6 : 3;
        ctx.strokeStyle = `rgba(${rgb}, ${(i % 5 === 0 ? 0.45 : 0.2) * intensity})`;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (R - 10), Math.sin(a) * (R - 10));
        ctx.lineTo(Math.cos(a) * (R - 10 - l), Math.sin(a) * (R - 10 - l));
        ctx.stroke();
      }
      if (state === 'listening' || state === 'speaking') {
        ctx.strokeStyle = `rgba(${rgb}, ${0.75 * intensity})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        const n = 96;
        for (let i = 0; i <= n; i++) {
          const a = (i / n) * TAU;
          const b = bins[Math.floor((i % (n / 2)) / (n / 2) * bins.length) % bins.length] || 0;
          const rr = R + 14 + (b * 0.7 + level * 0.5) * S * 0.16 * Math.abs(Math.sin(a * 3 + t * 6));
          const x = Math.cos(a) * rr;
          const y = Math.sin(a) * rr;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();

      // --- Faint shell body so the silhouette reads as a solid mask ---
      const outline = [];
      const topHw = halfWidth(-0.95) * 0.985;
      for (let i = 0; i <= 14; i++) {
        const a = Math.PI * (0.5 - (i / 14) * 0.5);
        outline.push([Math.cos(a) * topHw, -0.95 - Math.sin(a) * 0.06, -0.95]);
      }
      for (let i = 1; i <= 54; i++) {
        const v = -0.95 + (i / 54) * 1.88;
        outline.push([halfWidth(v) * 0.985, v, v]);
      }
      const botHw = halfWidth(0.93) * 0.985;
      for (let i = 1; i <= 14; i++) {
        const a = (i / 14) * Math.PI;
        outline.push([Math.cos(a) * botHw, 0.93 + Math.sin(a) * 0.05, 0.93]);
      }
      for (let i = 53; i >= 0; i--) {
        const v = -0.95 + (i / 54) * 1.88;
        outline.push([-halfWidth(v) * 0.985, v, v]);
      }
      for (let i = 1; i < 14; i++) {
        const a = Math.PI * (1 - (i / 14) * 0.5);
        outline.push([Math.cos(a) * topHw, -0.95 - Math.sin(a) * 0.06, -0.95]);
      }
      const outlineXY = outline.map(([u, v]) => proj(u, v, -0.36));
      ctx.beginPath();
      outlineXY.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      const body = ctx.createRadialGradient(cx - S * 0.2, cy - S * 0.4, S * 0.1, cx, cy, S * 1.4);
      body.addColorStop(0, `rgba(${rgb}, ${0.1 * intensity})`);
      body.addColorStop(1, `rgba(${rgb}, ${0.02 * intensity})`);
      ctx.fillStyle = body;
      ctx.fill();

      // --- Shaded 1/0 particles ---
      const px = Math.max(3, Math.round(S * 0.034));
      const useGlyphs = px >= 5;
      const sp = useGlyphs ? glyphSprites(px) : null;
      const lx = -0.42;
      const ly = -0.52;
      const lz = 0.74;
      ctx.fillStyle = `rgb(${rgb})`;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const wob = still ? 0 : Math.sin(t * 1.3 + p.ph) * 0.004;
        const q = proj(p.u, p.v, p.z + wob);
        const nx = p.nx * cyw + p.nz * syw;
        const nz0 = -p.nx * syw + p.nz * cyw;
        const ny = p.ny * cpt - nz0 * spt;
        const nz = p.ny * spt + nz0 * cpt;
        const lam = Math.max(0, nx * lx + ny * ly + nz * lz);
        let a = (0.12 + 0.88 * lam * lam) * p.occl * intensity;
        if (scanV < 5) a += Math.exp(-Math.pow((p.v - scanV) / 0.07, 2)) * 0.8;
        if (state === 'speaking') a += level * 0.18 * p.occl;
        if (a < 0.03) continue;
        ctx.globalAlpha = Math.min(1, a);
        if (useGlyphs) {
          const s = sp[p.g].width * q[2] * 0.82;
          ctx.drawImage(sp[p.g], q[0] - s / 2, q[1] - s / 2, s, s);
        } else {
          const s = 1.5 * q[2];
          ctx.fillRect(q[0] - s / 2, q[1] - s / 2, s, s);
        }
      }
      ctx.globalAlpha = 1;

      // --- Line helpers ---
      const lw = Math.max(0.8, S / 120);
      const path = (pts, closed, dz) => {
        ctx.beginPath();
        pts.forEach(([u, v], i) => {
          const q = lift(u, v, dz);
          if (i) ctx.lineTo(q[0], q[1]);
          else ctx.moveTo(q[0], q[1]);
        });
        if (closed) ctx.closePath();
      };
      const stroke = (pts, width, alpha, closed, color) => {
        const col = color || rgb;
        if (glow > 0.05) {
          path(pts, closed);
          ctx.strokeStyle = `rgba(${col}, ${alpha * 0.22 * glow})`;
          ctx.lineWidth = width * lw * 4.5;
          ctx.stroke();
        }
        path(pts, closed);
        ctx.strokeStyle = `rgba(${col}, ${Math.min(1, alpha)})`;
        ctx.lineWidth = width * lw;
        ctx.stroke();
      };
      const fillShape = (pts, alpha) => {
        path(pts, true, 0.022);
        const g = ctx.createLinearGradient(cx, cy - S, cx, cy + S);
        g.addColorStop(0, `rgba(${rgb}, ${alpha})`);
        g.addColorStop(1, `rgba(${rgb}, ${alpha * 0.8})`);
        ctx.fillStyle = g;
        ctx.fill();
        stroke(pts, 1.1, Math.min(1, alpha + 0.2), true);
      };
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Outer shell rim.
      ctx.beginPath();
      outlineXY.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      if (glow > 0.05) {
        ctx.strokeStyle = `rgba(${rgb}, ${0.2 * glow})`;
        ctx.lineWidth = lw * 6;
        ctx.stroke();
      }
      ctx.strokeStyle = `rgba(${rgb}, ${0.85 * intensity + 0.1})`;
      ctx.lineWidth = lw * 1.5;
      ctx.stroke();

      // Contours (both sides).
      for (const c of CONTOURS) {
        stroke(c.pts, c.w, c.a * (0.55 + intensity * 0.5));
        stroke(mirror(c.pts), c.w, c.a * (0.55 + intensity * 0.5));
      }
      stroke(NOSE_BASE, 1.4, 0.95);
      for (const side of [1, -1]) {
        // Nostril holes.
        const n = lift(side * 0.07, 0.205, 0.02);
        ctx.beginPath();
        ctx.ellipse(n[0], n[1], S * 0.022 * n[2], S * 0.011 * n[2], side * 0.4, 0, TAU);
        ctx.fillStyle = 'rgba(0,0,0,0.85)';
        ctx.fill();
        ctx.strokeStyle = `rgba(${rgb}, 0.9)`;
        ctx.lineWidth = lw;
        ctx.stroke();
      }

      // Brows, moustache, goatee: bold filled shapes.
      fillShape(brow(1), 0.82 * intensity + 0.1);
      fillShape(brow(-1), 0.82 * intensity + 0.1);
      fillShape(moustache(), 0.78 * intensity + 0.12);
      fillShape(GOATEE, 0.7 * intensity + 0.12);

      // Eyes: hollow black almond, glowing rim, iris that tracks the pointer, slit pupil.
      const irisDx = Math.max(-0.07, Math.min(0.07, yaw * 0.16 + pointer.x * 0.02));
      const irisDy = Math.max(-0.014, Math.min(0.014, -pitch * 0.05 + pointer.y * 0.01));
      for (const side of [1, -1]) {
        const up = eyeLid(side, open, true);
        const lo = eyeLid(side, open, false);
        const almond = up.concat(lo.slice().reverse());
        path(almond, true, 0.005);
        ctx.fillStyle = 'rgba(0,0,0,0.92)';
        ctx.fill();
        // Inner glow fill.
        const c = lift(side * EYE.u + irisDx, EYE.v + irisDy, 0.01);
        ctx.save();
        path(almond, true, 0.005);
        ctx.clip();
        const ir = S * 0.12 * c[2];
        const gr = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], ir * 1.6);
        gr.addColorStop(0, `rgba(255,255,255,${Math.min(1, eyeGlow)})`);
        gr.addColorStop(0.25, `rgba(${rgb}, ${Math.min(1, eyeGlow)})`);
        gr.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = gr;
        ctx.fillRect(c[0] - ir * 2, c[1] - ir * 2, ir * 4, ir * 4);
        // Iris ring + slit pupil.
        ctx.beginPath();
        ctx.arc(c[0], c[1], S * 0.038 * c[2], 0, TAU);
        ctx.strokeStyle = `rgba(255,255,255,${Math.min(1, 0.4 + eyeGlow * 0.6)})`;
        ctx.lineWidth = lw * 1.3;
        ctx.stroke();
        ctx.beginPath();
        const pw = S * (state === 'listening' ? 0.012 : 0.007) * c[2];
        ctx.ellipse(c[0], c[1], pw, S * 0.03 * c[2] * Math.min(1, open), 0, 0, TAU);
        ctx.fillStyle = 'rgba(0,0,0,0.95)';
        ctx.fill();
        ctx.restore();
        stroke(up, 1.9, 1);
        stroke(lo, 1.3, 0.9);
        if (glow > 0.05 && eyeGlow > 0.5) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const h = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], S * 0.32);
          h.addColorStop(0, `rgba(${rgb}, ${0.22 * glow * (eyeGlow - 0.4)})`);
          h.addColorStop(1, `rgba(${rgb}, 0)`);
          ctx.fillStyle = h;
          ctx.fillRect(c[0] - S * 0.32, c[1] - S * 0.32, S * 0.64, S * 0.64);
          ctx.restore();
        }
      }

      // Mouth: lips, dark aperture, equaliser teeth driven by the voice.
      const innerUp = lipLine(mouthOpen, 'inner-upper');
      const innerLo = lipLine(mouthOpen, 'inner-lower');
      const aperture = innerUp.concat(innerLo.slice().reverse());
      path(aperture, true, 0.01);
      ctx.fillStyle = 'rgba(0,0,0,0.92)';
      ctx.fill();
      if (mouthOpen > 0.04) {
        ctx.save();
        path(aperture, true, 0.01);
        ctx.clip();
        const nb = 11;
        for (let i = 0; i < nb; i++) {
          const ex = -0.8 + (i / (nb - 1)) * 1.6;
          const b = bins[i % bins.length] || 0;
          const k = 1 - ex * ex;
          const top = 0.405 + 0.036 * k;
          const gap = 0.01 * k + mouthOpen * 0.14 * Math.pow(k, 0.75);
          const hgt = gap * Math.min(1, 0.25 + b * 0.95);
          const a = lift(ex * MOUTH_W, top + (gap - hgt) / 2, 0.012);
          const z = lift(ex * MOUTH_W, top + (gap + hgt) / 2, 0.012);
          ctx.strokeStyle = `rgba(${rgb}, ${0.55 + b * 0.45})`;
          ctx.lineWidth = Math.max(1, S * 0.018);
          ctx.beginPath();
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(z[0], z[1]);
          ctx.stroke();
        }
        ctx.restore();
      }
      stroke(lipLine(mouthOpen, 'outer-upper'), 1.2, 0.8);
      stroke(innerUp, 1.8, 1);
      stroke(innerLo, 1.5, 0.95);
      stroke(lipLine(mouthOpen, 'outer-lower'), 1.2, 0.75);
      for (const side of [1, -1]) {
        // Upturned grin corners.
        stroke([[side * (MOUTH_W - 0.01), 0.405], [side * (MOUTH_W + 0.035), 0.385], [side * (MOUTH_W + 0.055), 0.355]], 1.5, 0.95);
      }

      // Thinking scan line across the face.
      if (scanV < 5 && scanV > -1 && scanV < 0.95) {
        const hwv = halfWidth(scanV);
        stroke([[-hwv * 0.97, scanV], [hwv * 0.97, scanV]], 1, 0.7);
      }
    }

    raf = requestAnimationFrame(frame);
    const visibility = () => { if (!document.hidden && running && !raf) raf = requestAnimationFrame(frame); };
    document.addEventListener('visibilitychange', visibility);

    return {
      setState(next) {
        const n = String(next || 'idle').toLowerCase();
        state = ['idle', 'listening', 'thinking', 'speaking'].includes(n) ? n : 'idle';
        if (state === 'idle') levelTarget = 0;
      },
      getState: () => state,
      setLevel(l, b) {
        levelTarget = Math.max(0, Math.min(1, Number(l) || 0));
        if (b && b.length) bins = Array.from(b).slice(0, 16);
      },
      setIntensity(v) { intensity = Math.max(0.2, Math.min(1, Number(v) || 0.85)); },
      refreshTheme() { theme = readTheme(); spriteKey = ''; },
      setPointer(x, y) { pointer = { x, y }; },
      renderOnce() { draw(performance.now()); },
      destroy() {
        running = false;
        if (raf) cancelAnimationFrame(raf);
        window.removeEventListener('pointermove', onPointer);
        document.removeEventListener('visibilitychange', visibility);
        if (ro) ro.disconnect();
      },
    };
  }

  // ---------------------------------------------------------------------------------------
  // Settings + API
  // ---------------------------------------------------------------------------------------
  const LS_KEY = 'chappa-core-settings';
  const DEFAULTS = {
    voiceId: 'ultron', speed: 1, autoSpeak: true, handsFree: false, autoSubmit: true, sttEngine: 'auto',
    theme: 'crimson', maskEnabled: true, maskIntensity: 0.85, language: 'en',
    vigilUrl: 'http://127.0.0.1:16987', godsEyeUrl: 'http://127.0.0.1:14173',
  };
  const S = {
    settings: Object.assign({}, DEFAULTS, (window.__CHAPPA_CORE__ && window.__CHAPPA_CORE__.settings) || {}, readLocal()),
    status: null,
    voices: [],
    canWrite: true,
  };
  function readLocal() {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { return {}; }
  }
  async function api(path, init) {
    const res = await fetch(`${BASE}${path}`, Object.assign({ credentials: 'same-origin' }, init || {}));
    return res;
  }
  let saveTimer = 0;
  function saveSettings(patch) {
    Object.assign(S.settings, patch);
    try { localStorage.setItem(LS_KEY, JSON.stringify(S.settings)); } catch { /* storage may be disabled */ }
    applyTheme();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      api('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ settings: S.settings }) })
        .then((r) => { S.canWrite = r.status !== 403; })
        .catch(() => { /* offline: local copy keeps working */ });
    }, 350);
  }
  function applyTheme() {
    document.documentElement.setAttribute('data-chappa-theme', S.settings.theme || 'crimson');
    for (const m of masks) { m.refreshTheme(); m.setIntensity(S.settings.maskIntensity); }
    if (ui.dock) ui.dock.hidden = !S.settings.maskEnabled;
  }
  async function refreshStatus() {
    try {
      const r = await api('/api/status');
      if (!r.ok) return;
      S.status = await r.json();
      S.voices = S.status.voices || [];
      const local = readLocal();
      S.settings = Object.assign({}, DEFAULTS, S.status.settings || {}, local);
      applyTheme();
      renderStudio();
    } catch { /* server unreachable: browser engines still work */ }
  }
  const voiceById = (id) => S.voices.find((v) => v.id === id) || S.voices[0] || { id: 'ultron', name: 'Ultron', browser: { pitch: 0.45, rate: 0.92, lang: 'en-US' } };

  // ---------------------------------------------------------------------------------------
  // Voice engine: speak, listen, conversation loop
  // ---------------------------------------------------------------------------------------
  const masks = [];
  const setMaskState = (s) => { masks.forEach((m) => m.setState(s)); renderState(s); };
  const setMaskLevel = (l, b) => masks.forEach((m) => m.setLevel(l, b));
  let audioCtx = null;
  let currentAudio = null;
  let speakToken = 0;
  let speaking = false;
  let listening = false;
  let awaitingReply = false;

  function getAudioCtx() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }
  function analyse(analyser, active) {
    const data = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      if (!active()) { setMaskLevel(0); return; }
      analyser.getByteFrequencyData(data);
      const nb = 12;
      const out = [];
      let sum = 0;
      const span = Math.floor(data.length * 0.6 / nb) || 1;
      for (let i = 0; i < nb; i++) {
        let s = 0;
        for (let j = 0; j < span; j++) s += data[i * span + j];
        const v = s / span / 255;
        out.push(v);
        sum += v;
      }
      setMaskLevel(Math.min(1, (sum / nb) * 2.2), out);
      requestAnimationFrame(tick);
    };
    tick();
  }
  function stopSpeaking() {
    speakToken++;
    speaking = false;
    if (currentAudio) { try { currentAudio.pause(); } catch { /* already stopped */ } currentAudio = null; }
    if (window.speechSynthesis) window.speechSynthesis.cancel();
  }

  /**
   * Speak text with the selected voice. Fish Audio / edge-tts via the server, else the browser.
   * @param {string} text - What to say.
   * @param {string} [voiceId] - Voice to use (defaults to the selected one).
   * @returns {Promise<string>} Engine that spoke.
   */
  async function speak(text, voiceId) {
    stopSpeaking();
    const token = ++speakToken;
    const clean = String(text || '').trim();
    if (!clean) return 'none';
    const vid = voiceId || S.settings.voiceId;
    setMaskState('thinking');
    let res = null;
    try {
      res = await api('/api/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: clean, voiceId: vid, speed: S.settings.speed }) });
    } catch { res = null; }
    if (token !== speakToken) return 'cancelled';
    const ctype = res ? res.headers.get('content-type') || '' : '';
    if (res && res.ok && ctype.startsWith('audio/')) {
      const engine = res.headers.get('x-chappa-engine') || 'server';
      const blob = await res.blob();
      if (token !== speakToken) return 'cancelled';
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      currentAudio = audio;
      const ac = getAudioCtx();
      if (ac) {
        try {
          const src = ac.createMediaElementSource(audio);
          const an = ac.createAnalyser();
          an.fftSize = 256;
          an.smoothingTimeConstant = 0.6;
          src.connect(an);
          an.connect(ac.destination);
          analyse(an, () => currentAudio === audio && speaking);
        } catch { /* analyser unavailable: mask still animates on state */ }
      }
      speaking = true;
      setMaskState('speaking');
      showBubble('Speaking', `${voiceById(vid).name} · ${engine}`);
      await new Promise((resolve) => {
        audio.onended = resolve;
        audio.onerror = resolve;
        audio.play().catch(resolve);
      });
      URL.revokeObjectURL(url);
      if (token === speakToken) { speaking = false; currentAudio = null; setMaskState('idle'); setMaskLevel(0); }
      return engine;
    }
    let info = null;
    try { info = res ? await res.json() : null; } catch { info = null; }
    return browserSpeak((info && info.text) || clean, (info && info.voice) || voiceById(vid), token, info && info.reason);
  }

  function browserSpeak(text, voice, token, reason) {
    return new Promise((resolve) => {
      const synth = window.speechSynthesis;
      if (!synth) { setMaskState('idle'); showBubble('No voice', reason || 'This browser has no speech synthesis'); resolve('none'); return; }
      const u = new SpeechSynthesisUtterance(text.slice(0, 3000));
      const b = (voice && voice.browser) || {};
      u.pitch = b.pitch == null ? 1 : b.pitch;
      u.rate = (b.rate == null ? 1 : b.rate) * (S.settings.speed || 1);
      u.lang = b.lang || 'en-US';
      const list = synth.getVoices();
      const pick = list.find((v) => v.lang === u.lang && /male|guy|ryan|daniel|george|david/i.test(v.name)) || list.find((v) => v.lang === u.lang) || list.find((v) => v.lang && v.lang.startsWith('en'));
      if (pick) u.voice = pick;
      speaking = true;
      setMaskState('speaking');
      showBubble('Speaking', `${(voice && voice.name) || 'Voice'} · browser voice${reason ? ` (${reason})` : ''}`);
      let pulse = 0;
      u.onboundary = () => { pulse = 1; };
      const env = setInterval(() => {
        if (token !== speakToken) return;
        pulse *= 0.82;
        const n = 0.35 + Math.random() * 0.45;
        setMaskLevel(Math.min(1, n * 0.7 + pulse * 0.5), Array.from({ length: 12 }, () => Math.random() * n + pulse * 0.3));
      }, 70);
      const done = () => {
        clearInterval(env);
        if (token === speakToken) { speaking = false; setMaskState('idle'); setMaskLevel(0); }
        resolve('browser');
      };
      u.onend = done;
      u.onerror = done;
      synth.speak(u);
    });
  }

  // --- Listening -------------------------------------------------------------------------
  let rec = null;
  let pttHeld = false;
  function sttMode() {
    const want = S.settings.sttEngine;
    const active = S.status && S.status.stt ? S.status.stt.active : 'browser';
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (want === 'browser') return SR ? 'browser' : 'server';
    if (want === 'auto') return active === 'browser' ? (SR ? 'browser' : 'none') : 'server';
    return 'server';
  }

  /** Start listening; resolves with the transcript ('' when nothing was heard). */
  async function listen(opts) {
    const o = opts || {};
    if (listening) { stopListening(); return ''; }
    stopSpeaking();
    const mode = sttMode();
    if (mode === 'none') {
      showBubble('Talk', 'No speech-to-text here yet. Open Voice Studio and add a Fish / Groq / OpenAI key or a local Whisper URL.');
      openStudio(true);
      return '';
    }
    listening = true;
    setMicLive(true);
    setMaskState('listening');
    showBubble('Listening', o.ptt ? 'Hold to talk... release to send' : 'Speak now... I stop when you pause');
    let text = '';
    try {
      text = mode === 'browser' ? await listenBrowser() : await listenRecorder(o);
    } catch (err) {
      showBubble('Mic error', String((err && err.message) || err));
    }
    listening = false;
    setMicLive(false);
    setMaskLevel(0);
    text = (text || '').trim();
    if (!text) { setMaskState('idle'); if (!S.settings.handsFree) hideBubbleSoon(); return ''; }
    showBubble('You said', text);
    if (o.noSubmit) { setMaskState('idle'); return text; }
    deliver(text);
    return text;
  }

  function stopListening() {
    if (rec && typeof rec.stop === 'function') { try { rec.stop(); } catch { /* already stopped */ } }
  }

  function listenBrowser() {
    return new Promise((resolve, reject) => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      const r = new SR();
      rec = r;
      r.lang = S.settings.language === 'en' ? 'en-US' : S.settings.language;
      r.interimResults = true;
      r.continuous = false;
      let finalText = '';
      let lastInterim = '';
      const fake = setInterval(() => setMaskLevel(0.15 + Math.random() * 0.35, Array.from({ length: 12 }, () => Math.random() * 0.6)), 90);
      r.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
          else interim += e.results[i][0].transcript;
        }
        lastInterim = interim;
        showBubble('Listening', (finalText + ' ' + interim).trim() || '...');
      };
      r.onerror = (e) => { clearInterval(fake); rec = null; if (e.error === 'no-speech' || e.error === 'aborted') resolve(''); else reject(new Error(e.error)); };
      r.onend = () => { clearInterval(fake); rec = null; resolve((finalText || lastInterim).trim()); };
      r.start();
    });
  }

  async function recordAudio(opts) {
    const o = opts || {};
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const ac = getAudioCtx();
    let an = null;
    if (ac) {
      const src = ac.createMediaStreamSource(stream);
      an = ac.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
    }
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
    const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    rec = mr;
    const chunks = [];
    mr.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const started = performance.now();
    let heard = false;
    let quietSince = 0;
    let active = true;
    const buf = an ? new Float32Array(an.fftSize) : null;
    const freq = an ? new Uint8Array(an.frequencyBinCount) : null;
    const vad = () => {
      if (!active) return;
      if (an) {
        an.getFloatTimeDomainData(buf);
        let s = 0;
        for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
        const rms = Math.sqrt(s / buf.length);
        an.getByteFrequencyData(freq);
        const out = [];
        for (let i = 0; i < 12; i++) out.push(freq[2 + i * 4] / 255);
        setMaskLevel(Math.min(1, rms * 9), out);
        const now = performance.now();
        if (rms > 0.03) { heard = true; quietSince = 0; } else if (heard && !quietSince) quietSince = now;
        const silenceStop = !o.manual && heard && quietSince && now - quietSince > 1300;
        const giveUp = !o.manual && !heard && now - started > 8000;
        if (silenceStop || giveUp || now - started > (o.maxMs || 45000) || (o.ptt && !pttHeld)) { mr.state !== 'inactive' && mr.stop(); return; }
      }
      requestAnimationFrame(vad);
    };
    const done = new Promise((resolve) => {
      mr.onstop = () => {
        active = false;
        stream.getTracks().forEach((tr) => tr.stop());
        rec = null;
        resolve(new Blob(chunks, { type: mr.mimeType || 'audio/webm' }));
      };
    });
    mr.start(250);
    requestAnimationFrame(vad);
    const blob = await done;
    return { blob, heard: heard || !!o.manual };
  }

  async function listenRecorder(o) {
    const { blob, heard } = await recordAudio(o);
    if (!heard || blob.size < 1200) return '';
    showBubble('Transcribing', `${Math.round(blob.size / 1024)} KB of audio...`);
    setMaskState('thinking');
    const r = await api('/api/stt', { method: 'POST', headers: { 'content-type': blob.type || 'audio/webm' }, body: blob });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.error || j.reason || `speech-to-text failed (${r.status})`);
    return j.text || '';
  }

  // --- DeepSeek Harness composer bridge ----------------------------------------------------
  function findComposer() {
    return document.querySelector('[data-lexical-editor="true"][contenteditable="true"]')
      || document.querySelector('[contenteditable="true"][role="textbox"]')
      || document.querySelector('textarea:not([data-chappa])');
  }
  function insertIntoComposer(text) {
    const el = findComposer();
    if (!el) return false;
    el.focus();
    if (el.tagName === 'TEXTAREA') {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(el, (el.value ? `${el.value} ` : '') + text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    const prefix = el.innerText.trim() ? ' ' : '';
    if (!document.execCommand('insertText', false, prefix + text)) {
      el.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: prefix + text, bubbles: true, cancelable: true }));
    }
    return true;
  }
  function composerText() {
    const el = findComposer();
    return el ? (el.tagName === 'TEXTAREA' ? el.value : el.innerText).trim() : '';
  }
  function findSendButton() {
    const buttons = Array.from(document.querySelectorAll('button')).filter((b) => !b.closest('#chappa-core-root'));
    return buttons.find((b) => /send|submit|发送/i.test(`${b.getAttribute('aria-label') || ''} ${b.title || ''} ${b.dataset.testid || ''}`) && !b.disabled);
  }
  function submitComposer() {
    const el = findComposer();
    if (!el) return;
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    setTimeout(() => { if (composerText()) { const b = findSendButton(); if (b) b.click(); } }, 300);
  }
  function deliver(text) {
    if (!insertIntoComposer(text)) { showBubble('No composer', 'Open a DeepSeek conversation first.'); setMaskState('idle'); return; }
    if (S.settings.autoSubmit) {
      submitComposer();
      awaitingReply = true;
      awaitStarted = Date.now();
      setMaskState('thinking');
      showBubble('Sent', text);
    } else {
      setMaskState('idle');
      showBubble('In the draft', 'Edit it, then press Enter.');
    }
  }

  // --- Reply watcher: THINKING while streaming, speak when the turn closes ---------------------
  let lastSpokenTurn = null;
  let awaitStarted = 0;
  let quietSince = 0;
  function assistantTurns() {
    const nodes = Array.from(document.querySelectorAll('[data-chat-flow-kind="assistant-step"]'));
    let max = -1;
    for (const n of nodes) max = Math.max(max, Number(n.dataset.chatTurn || -1));
    return { nodes, max };
  }
  function turnText(nodes, turn) {
    return nodes.filter((n) => Number(n.dataset.chatTurn) === turn).map((n) => {
      const c = n.cloneNode(true);
      c.querySelectorAll('pre, [data-turn-process-inline], details, button, svg, style, script').forEach((x) => x.remove());
      return c.innerText;
    }).join('\n').trim();
  }
  function watchReplies() {
    const first = assistantTurns();
    lastSpokenTurn = first.max;
    setInterval(() => {
      const streaming = !!document.querySelector('[data-streaming]');
      if (streaming) {
        quietSince = 0;
        if (!speaking && !listening && masks[0] && masks[0].getState() !== 'thinking') setMaskState('thinking');
        return;
      }
      if (!quietSince) quietSince = Date.now();
      const { nodes, max } = assistantTurns();
      if (max < 0 || max === lastSpokenTurn) {
        if (awaitingReply && Date.now() - awaitStarted > 180000) { awaitingReply = false; setMaskState('idle'); }
        return;
      }
      const closed = !!document.querySelector(`[data-turn-tail="${max}"][data-actions-reveal]`);
      if (!closed && Date.now() - quietSince < 2500) return;
      const text = turnText(nodes, max);
      if (!text) return;
      lastSpokenTurn = max;
      const wanted = awaitingReply || S.settings.autoSpeak;
      awaitingReply = false;
      if (!wanted) { if (!speaking && !listening) setMaskState('idle'); return; }
      speak(text).then(() => { if (S.settings.handsFree && !listening) setTimeout(() => listen(), 350); });
    }, 450);
  }

  // ---------------------------------------------------------------------------------------
  // HUD
  // ---------------------------------------------------------------------------------------
  const ICON = {
    mic: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
    loop: '<svg viewBox="0 0 24 24"><path d="M7 7h10l-3-3M17 17H7l3 3"/><path d="M4 12a5 5 0 0 1 3-5M20 12a5 5 0 0 1-3 5"/></svg>',
    studio: '<svg viewBox="0 0 24 24"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg>',
    expand: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>',
  };
  const ui = {};
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const STATE_LABEL = { idle: 'CHAPPA CORE · ONLINE', listening: 'LISTENING', thinking: 'THINKING', speaking: 'SPEAKING' };

  function renderState(s) {
    document.querySelectorAll('#chappa-core-root .cc-state').forEach((el) => { el.textContent = STATE_LABEL[s] || s; });
  }
  function setMicLive(on) {
    document.querySelectorAll('#chappa-core-root .cc-mic').forEach((b) => { b.dataset.live = String(on); b.setAttribute('aria-pressed', String(on)); });
  }
  let bubbleTimer = 0;
  function showBubble(title, text) {
    if (!ui.bubble) return;
    clearTimeout(bubbleTimer);
    ui.bubble.innerHTML = `<small>${esc(title)}</small>${esc(text)}`;
    ui.bubble.dataset.show = 'true';
    positionBubble();
    bubbleTimer = setTimeout(() => { if (!listening && !speaking) ui.bubble.dataset.show = 'false'; }, 9000);
  }
  function hideBubbleSoon() { clearTimeout(bubbleTimer); bubbleTimer = setTimeout(() => { if (ui.bubble) ui.bubble.dataset.show = 'false'; }, 2500); }
  function positionBubble() {
    if (!ui.dock || !ui.bubble) return;
    const r = ui.dock.getBoundingClientRect();
    ui.bubble.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
    ui.bubble.style.bottom = `${window.innerHeight - r.top + 10}px`;
  }

  function controlsHtml() {
    return `<button class="cc-btn cc-loop" type="button" title="Hands-free back-and-forth (Alt+L)" aria-pressed="false">${ICON.loop}</button>`
      + `<button class="cc-btn cc-mic" type="button" title="Talk (click), hold to push-to-talk (Alt+M)" aria-pressed="false">${ICON.mic}</button>`
      + `<button class="cc-btn cc-open-studio" type="button" title="Voice Studio (Alt+V)">${ICON.studio}</button>`;
  }

  function wireControls(scope) {
    const mic = scope.querySelector('.cc-mic');
    let downAt = 0;
    let pttTimer = 0;
    mic.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      getAudioCtx();
      downAt = Date.now();
      pttTimer = setTimeout(() => { pttHeld = true; if (!listening) listen({ ptt: true, manual: true }); }, 380);
    });
    const up = () => {
      clearTimeout(pttTimer);
      if (pttHeld) { pttHeld = false; stopListening(); return; }
      if (downAt && Date.now() - downAt < 380) {
        if (speaking) { stopSpeaking(); setMaskState('idle'); }
        listen();
      }
      downAt = 0;
    };
    mic.addEventListener('pointerup', up);
    mic.addEventListener('pointerleave', () => { if (pttHeld) up(); });
    mic.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); listen(); } });
    scope.querySelector('.cc-loop').addEventListener('click', () => toggleHandsFree());
    scope.querySelector('.cc-open-studio').addEventListener('click', () => openStudio());
  }
  function syncToggles() {
    document.querySelectorAll('#chappa-core-root .cc-loop').forEach((b) => b.setAttribute('aria-pressed', String(!!S.settings.handsFree)));
  }
  function toggleHandsFree(force) {
    const on = typeof force === 'boolean' ? force : !S.settings.handsFree;
    saveSettings({ handsFree: on });
    syncToggles();
    renderStudio();
    showBubble('Hands-free', on ? 'On: I listen again after every reply.' : 'Off');
    if (on && !listening && !speaking) listen();
  }

  function buildHud() {
    const root = document.createElement('div');
    root.id = 'chappa-core-root';
    root.innerHTML = `
      <div class="cc-bubble" role="status" aria-live="polite"></div>
      <section class="cc-dock" aria-label="Chappa Core">
        <div class="cc-dock-head"><span><b>CHAPPA</b> CORE</span><button class="cc-btn cc-expand" type="button" title="Focus mode" style="min-width:22px;height:22px;padding:0 4px;border-radius:6px">${ICON.expand}</button></div>
        <canvas class="cc-dock-canvas" aria-hidden="true"></canvas>
        <div class="cc-state">CHAPPA CORE · ONLINE</div>
        <div class="cc-controls">${controlsHtml()}</div>
      </section>
      <div class="cc-focus" hidden>
        <button class="cc-btn cc-close" type="button" title="Close (Esc)">${ICON.close}</button>
        <div class="cc-focus-inner">
          <canvas aria-hidden="true"></canvas>
          <div class="cc-state">CHAPPA CORE · ONLINE</div>
          <div class="cc-controls">${controlsHtml()}</div>
        </div>
      </div>
      <aside class="cc-studio" aria-label="Voice Studio" data-open="false"></aside>`;
    document.body.appendChild(root);
    ui.root = root;
    ui.dock = root.querySelector('.cc-dock');
    ui.bubble = root.querySelector('.cc-bubble');
    ui.focus = root.querySelector('.cc-focus');
    ui.studio = root.querySelector('.cc-studio');
    masks.push(createMask(root.querySelector('.cc-dock-canvas'), { intensity: S.settings.maskIntensity }));
    root.querySelectorAll('.cc-controls').forEach(wireControls);
    root.querySelector('.cc-dock-canvas').addEventListener('click', () => openFocus());
    root.querySelector('.cc-expand').addEventListener('click', () => openFocus());
    root.querySelector('.cc-close').addEventListener('click', () => closeFocus());
    dragDock(root.querySelector('.cc-dock-head'));
    syncToggles();
    applyTheme();
  }

  function dragDock(handle) {
    let sx = 0;
    let sy = 0;
    let r0 = null;
    handle.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      sx = e.clientX;
      sy = e.clientY;
      r0 = ui.dock.getBoundingClientRect();
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove', (e) => {
      if (!r0) return;
      const right = Math.max(4, Math.min(window.innerWidth - r0.width - 4, window.innerWidth - r0.right - (e.clientX - sx)));
      const bottom = Math.max(4, Math.min(window.innerHeight - r0.height - 4, window.innerHeight - r0.bottom - (e.clientY - sy)));
      ui.dock.style.right = `${right}px`;
      ui.dock.style.bottom = `${bottom}px`;
      positionBubble();
    });
    handle.addEventListener('pointerup', () => { r0 = null; });
  }

  let focusMask = null;
  function openFocus() {
    ui.focus.hidden = false;
    if (!focusMask) {
      focusMask = createMask(ui.focus.querySelector('canvas'), { intensity: S.settings.maskIntensity });
      masks.push(focusMask);
    }
    focusMask.setState(masks[0].getState());
  }
  function closeFocus() { ui.focus.hidden = true; }

  // --- Voice Studio -------------------------------------------------------------------------
  function openStudio(force) {
    const open = force === true ? true : ui.studio.dataset.open !== 'true';
    ui.studio.dataset.open = String(open);
    if (open) renderStudio();
  }
  function keyState(set, source) {
    return set ? `<span class="cc-ok">set${source ? ` (${esc(source)})` : ''}</span>` : '<span class="cc-no">not set</span>';
  }
  function renderStudio() {
    if (!ui.studio) return;
    const st = S.status || { tts: { fish: {} }, stt: {} };
    const fish = (st.tts && st.tts.fish) || {};
    const stt = st.stt || {};
    const sel = S.settings.voiceId;
    const voices = S.voices.length ? S.voices : [{ id: 'ultron', name: 'Ultron', fishId: 'a0739d5765be4143a15dc37f91f19163', note: 'Server offline: browser voice' }];
    const themes = [['crimson', '#ff2340', 'Chappa Crimson'], ['cyan', '#19d3ff', 'Cyber Cyan'], ['matrix', '#22ff7a', 'Matrix Green'], ['graphite', '#4c8dff', 'Graphite'], ['off', '#8a8f99', 'DeepSeek default']];
    ui.studio.innerHTML = `
      <header><div><h2>Voice Studio</h2><p>Assimilis Voice Core · Fish Audio</p></div>
        <button class="cc-btn cc-studio-close" type="button" title="Close">${ICON.close}</button></header>
      <div class="cc-studio-body">
        <div class="cc-sec"><h3>Voice</h3>
          ${voices.map((v) => `<div class="cc-voice" role="radio" tabindex="0" aria-checked="${v.id === sel}" data-id="${esc(v.id)}">
            <div><b>${esc(v.name)}</b><span>${esc(v.note || '')}</span>${v.fishId ? `<code>fish ${esc(v.fishId)}</code>` : ''}</div>
            <div class="cc-row" style="margin:0">
              <button class="cc-btn cc-preview" type="button" title="Preview" data-id="${esc(v.id)}">${ICON.play}</button>
              ${v.kind === 'custom' || v.kind === 'cloned' ? `<button class="cc-btn cc-del" type="button" title="Remove" data-id="${esc(v.id)}">${ICON.close}</button>` : ''}
            </div></div>`).join('')}
          <p class="cc-note">Fish Audio: ${keyState(fish.keySet, fish.source)} · edge-tts: ${st.tts && st.tts.edgeTts ? '<span class="cc-ok">found</span>' : '<span class="cc-no">not installed</span>'} · browser voice always available</p>
        </div>
        <div class="cc-sec"><h3>Add a Fish Audio voice</h3>
          <div class="cc-row"><input class="cc-field cc-add-name" placeholder="Name (e.g. Vision)" maxlength="40"></div>
          <div class="cc-row"><input class="cc-field cc-add-id" placeholder="fish.audio/m/&lt;id&gt; link or voice id"><button class="cc-btn cc-add" type="button">Add</button></div>
        </div>
        <div class="cc-sec"><h3>Clone your voice</h3>
          <div class="cc-row"><input class="cc-field cc-clone-name" placeholder="Clone name" maxlength="40"></div>
          <div class="cc-row"><button class="cc-btn cc-clone-rec" type="button">${ICON.mic} Record 15 s sample</button>
            <label class="cc-btn" style="flex:none">Upload<input class="cc-clone-file" type="file" accept="audio/*" hidden></label></div>
          <p class="cc-note">Needs a Fish Audio key. Read anything aloud in a quiet room.</p>
        </div>
        <div class="cc-sec"><h3>Talk / speech-to-text</h3>
          <div class="cc-row"><label>Engine</label><select class="cc-field cc-stt">
            ${[['auto', 'Auto (best available)'], ['browser', 'Browser (instant, Chrome/Edge)'], ['fish', 'Fish Audio ASR'], ['groq', 'Groq Whisper'], ['openai', 'OpenAI Whisper'], ['local', 'Local Whisper URL']].map(([k, l]) => `<option value="${k}" ${S.settings.sttEngine === k ? 'selected' : ''}>${l}</option>`).join('')}
          </select></div>
          <p class="cc-note">Active now: <b>${esc(stt.active || 'browser')}</b></p>
          <div class="cc-row"><label>Auto-send what I say</label><input type="checkbox" class="cc-switch" data-k="autoSubmit" ${S.settings.autoSubmit ? 'checked' : ''}></div>
          <div class="cc-row"><label>Speak replies aloud</label><input type="checkbox" class="cc-switch" data-k="autoSpeak" ${S.settings.autoSpeak ? 'checked' : ''}></div>
          <div class="cc-row"><label>Hands-free back-and-forth</label><input type="checkbox" class="cc-switch" data-k="handsFree" ${S.settings.handsFree ? 'checked' : ''}></div>
          <div class="cc-row"><label>Speed</label><input type="range" class="cc-range" data-k="speed" min="0.6" max="1.6" step="0.05" value="${S.settings.speed}"></div>
        </div>
        <div class="cc-sec"><h3>Keys (stored on this machine only)</h3>
          ${[['fish', 'Fish Audio API key', fish.keySet, fish.source], ['groq', 'Groq API key', stt.groq], ['openai', 'OpenAI API key', stt.openai], ['whisperUrl', 'Local Whisper URL (OpenAI-compatible)', stt.local]].map(([k, l, set, src]) => `
            <div class="cc-row"><label style="flex:none;width:100%">${esc(l)} · ${keyState(set, src)}</label></div>
            <div class="cc-row"><input class="cc-field cc-key" data-key="${k}" type="${k === 'whisperUrl' ? 'url' : 'password'}" autocomplete="off" placeholder="${k === 'whisperUrl' ? 'http://127.0.0.1:8000/v1' : 'paste to set'}">
              <button class="cc-btn cc-key-save" data-key="${k}" type="button">Save</button>${set && src !== 'env' ? `<button class="cc-btn cc-key-clear" data-key="${k}" type="button">Clear</button>` : ''}</div>`).join('')}
          <p class="cc-note">Saved to ${esc((S.status && S.status.configFile) || '~/.chappa/voice-config.json')} (owner-only). Env vars win.</p>
        </div>
        <div class="cc-sec"><h3>Look</h3>
          <div class="cc-row cc-dots">${themes.map(([k, c, l]) => `<button class="cc-dot" type="button" title="${l}" data-theme="${k}" aria-pressed="${S.settings.theme === k}" style="background:${c};color:${c}"></button>`).join('')}</div>
          <div class="cc-row"><label>Show the core</label><input type="checkbox" class="cc-switch" data-k="maskEnabled" ${S.settings.maskEnabled ? 'checked' : ''}></div>
          <div class="cc-row"><label>Mask intensity</label><input type="range" class="cc-range" data-k="maskIntensity" min="0.3" max="1" step="0.05" value="${S.settings.maskIntensity}"></div>
        </div>
        <div class="cc-sec"><h3>Quick launch</h3>
          <div class="cc-links"><a class="cc-btn" target="_blank" rel="noopener" href="${esc(S.settings.vigilUrl)}">Vigil SOC</a><a class="cc-btn" target="_blank" rel="noopener" href="${esc(S.settings.godsEyeUrl)}">God's Eye View</a></div>
        </div>
      </div>`;
    const q = (s) => ui.studio.querySelector(s);
    const qa = (s) => ui.studio.querySelectorAll(s);
    q('.cc-studio-close').addEventListener('click', () => openStudio(false));
    qa('.cc-voice').forEach((el) => el.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      saveSettings({ voiceId: el.dataset.id });
      renderStudio();
    }));
    qa('.cc-preview').forEach((b) => b.addEventListener('click', () => {
      getAudioCtx();
      const v = voiceById(b.dataset.id);
      speak(v.id === 'jarvis' ? 'Good evening. All systems are online, and the perimeter is quiet.' : v.id === 'ultron' ? 'I see the threats in your network. Every last one. Shall we begin?' : `This is ${v.name}, ready when you are.`, v.id);
    }));
    qa('.cc-del').forEach((b) => b.addEventListener('click', async () => {
      const r = await api(`/api/voice-studio/voices/${encodeURIComponent(b.dataset.id)}`, { method: 'DELETE' });
      if (r.ok) await refreshStatus();
    }));
    q('.cc-add').addEventListener('click', async () => {
      const r = await api('/api/voice-studio/voices', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: q('.cc-add-name').value, fishId: q('.cc-add-id').value }) });
      const j = await r.json().catch(() => ({}));
      showBubble('Voice Studio', r.ok ? 'Voice added.' : j.error || 'Could not add the voice');
      if (r.ok) { saveSettings({ voiceId: j.id }); await refreshStatus(); }
    });
    const cloneUpload = async (blob) => {
      showBubble('Voice Studio', 'Cloning on Fish Audio...');
      const name = q('.cc-clone-name') ? q('.cc-clone-name').value || 'My voice' : 'My voice';
      const r = await api(`/api/voice-studio/clone?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'content-type': blob.type || 'audio/webm' }, body: blob });
      const j = await r.json().catch(() => ({}));
      showBubble('Voice Studio', r.ok ? `Cloned: ${name}` : j.error || 'Clone failed');
      if (r.ok) { saveSettings({ voiceId: j.id }); await refreshStatus(); }
    };
    q('.cc-clone-rec').addEventListener('click', async () => {
      try {
        setMaskState('listening');
        showBubble('Recording sample', 'Read aloud for 15 seconds...');
        const { blob } = await recordAudio({ manual: true, maxMs: 15000 });
        setMaskState('idle');
        await cloneUpload(blob);
      } catch (err) { setMaskState('idle'); showBubble('Mic error', String(err.message || err)); }
    });
    q('.cc-clone-file').addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; if (f) cloneUpload(f); });
    q('.cc-stt').addEventListener('change', (e) => { saveSettings({ sttEngine: e.target.value }); setTimeout(refreshStatus, 500); });
    qa('.cc-switch').forEach((el) => el.addEventListener('change', () => {
      if (el.dataset.k === 'handsFree') toggleHandsFree(el.checked);
      else saveSettings({ [el.dataset.k]: el.checked });
    }));
    qa('.cc-range').forEach((el) => el.addEventListener('input', () => saveSettings({ [el.dataset.k]: Number(el.value) })));
    qa('.cc-dot').forEach((el) => el.addEventListener('click', () => { saveSettings({ theme: el.dataset.theme }); renderStudio(); }));
    const saveKey = async (k, value) => {
      const r = await api('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ keys: { [k]: value } }) });
      const j = await r.json().catch(() => ({}));
      showBubble('Keys', r.ok ? (value ? 'Saved on this machine.' : 'Cleared.') : j.error || 'Could not save');
      if (r.ok) await refreshStatus();
    };
    qa('.cc-key-save').forEach((b) => b.addEventListener('click', () => {
      const input = ui.studio.querySelector(`.cc-key[data-key="${b.dataset.key}"]`);
      if (input.value.trim()) saveKey(b.dataset.key, input.value.trim());
      input.value = '';
    }));
    qa('.cc-key-clear').forEach((b) => b.addEventListener('click', () => saveKey(b.dataset.key, '')));
  }

  // --- Hotkeys ------------------------------------------------------------------------------
  window.addEventListener('keydown', (e) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      const k = e.key.toLowerCase();
      if (k === 'm') { e.preventDefault(); getAudioCtx(); listen(); }
      if (k === 'l') { e.preventDefault(); toggleHandsFree(); }
      if (k === 'v') { e.preventDefault(); openStudio(); }
    }
    if (e.key === 'Escape') {
      if (ui.focus && !ui.focus.hidden) closeFocus();
      else if (ui.studio && ui.studio.dataset.open === 'true') openStudio(false);
      else if (speaking) { stopSpeaking(); setMaskState('idle'); }
    }
  });
  window.addEventListener('resize', positionBubble);

  function boot() {
    buildHud();
    refreshStatus();
    watchReplies();
  }

  window.ChappaCore = {
    version: '0.1.0',
    base: BASE,
    createMask,
    speak,
    listen,
    stopSpeaking,
    stopListening,
    openStudio,
    openFocus,
    closeFocus,
    toggleHandsFree,
    setState: setMaskState,
    setLevel: setMaskLevel,
    settings: () => Object.assign({}, S.settings),
    saveSettings,
    insertIntoComposer,
    submitComposer,
    refreshStatus,
    get masks() { return masks.slice(); },
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
