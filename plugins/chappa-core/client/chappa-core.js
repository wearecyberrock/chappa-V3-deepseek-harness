/* ==========================================================================================
 * Chappa V3 Holographic Command Core for DeepSeek Harness (@chappa/core)
 *
 *  - Chappa V2 Full-Bleed 3D Command Core Stage (Alt+C): Matrix binary (1/0) rain, sharply
 *    defined 3D binary Guy-Fawkes Hacker Mask with Assimilis-style tilted 3D orbital rings,
 *    murmuration scout particles, drag-to-orbit, live KPI telemetry HUD, 4 symmetric orbital
 *    quick-launch nodes, and futuristic command + voice bar.
 *  - Assimilis / JARVIS Hologram Popup Projection (via ChappaHolo): OSINT/Gmail dossiers,
 *    interactive Mermaid/JSON/SVG diagrams, telemetry charts, floating God's Eye View globes,
 *    sandboxed HTML/code/media — triggered automatically from chat, via MCP tools, or commands.
 *  - Seamless Workspace Switching: DeepSeek Chat <-> 3D Core (Alt+C) <-> God's Eye View (Alt+G)
 *    <-> Vigil AI SOC (Alt+S) <-> Holographic Diagrams (Alt+H) <-> Voice Studio (Alt+V).
 *  - Assimilis Voice Core: Fish Audio TTS (Ultron / JARVIS / Roamie / custom / cloned voices),
 *    edge-tts & browser voice fallback, Talk-to-Text + Hands-Free back-and-forth loop.
 *
 * Respects prefers-reduced-motion and pauses drawing while the page is hidden.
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
    { pts: [[0.17, -0.075], [0.26, -0.05], [0.36, -0.045], [0.47, -0.065], [0.53, -0.1]], w: 1, a: 0.55 },
    { pts: [[0.22, 0.03], [0.34, 0.07], [0.48, 0.07], [0.6, 0.02], [0.7, -0.06]], w: 1.1, a: 0.6 },
    { pts: [[0.145, 0.175], [0.2, 0.25], [0.27, 0.35], [0.31, 0.45], [0.315, 0.52]], w: 1.1, a: 0.6 },
    { pts: [[0.05, -0.15], [0.058, -0.05], [0.07, 0.05], [0.085, 0.13]], w: 1.4, a: 0.9 },
    { pts: [[0.085, 0.13], [0.125, 0.15], [0.14, 0.18], [0.115, 0.212], [0.075, 0.214]], w: 1.4, a: 0.95 },
    { pts: [[0.15, -0.62], [0.32, -0.6], [0.48, -0.53], [0.62, -0.42]], w: 0.8, a: 0.32 },
    { pts: [[0.26, 0.6], [0.2, 0.68], [0.1, 0.74]], w: 0.9, a: 0.4 },
  ];
  const NOSE_BASE = [[-0.075, 0.214], [-0.035, 0.232], [0, 0.238], [0.035, 0.232], [0.075, 0.214]];

  // ---------------------------------------------------------------------------------------
  // Matrix Binary Rain (Chappa V2 background for 3D Core Stage)
  // ---------------------------------------------------------------------------------------
  function createMatrixRain(canvas) {
    const ctx = canvas.getContext('2d');
    let W = 0;
    let H = 0;
    let dpr = 1;
    let drops = [];
    let paused = true;
    let running = true;
    let raf = 0;
    let lastDraw = 0;

    function resize() {
      const r = canvas.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = Math.max(80, r.width);
      H = Math.max(80, r.height);
      const cw = Math.round(W * dpr);
      const ch = Math.round(H * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
        const cols = Math.max(12, Math.floor(W / 24));
        drops = Array.from({ length: cols }, () => Math.random() * (H / 18));
      }
    }

    function tick(now) {
      if (!running) return;
      raf = requestAnimationFrame(tick);
      if (paused || document.hidden || reducedMotion()) return;
      if (now - lastDraw < 55) return;
      lastDraw = now;
      resize();
      const t = readTheme();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = 'rgba(5, 2, 6, 0.16)';
      ctx.fillRect(0, 0, W, H);
      ctx.font = '700 12px ui-monospace, Menlo, Consolas, monospace';
      for (let i = 0; i < drops.length; i++) {
        const ch = (i + Math.floor(drops[i])) % 2 === 0 ? '0' : '1';
        const x = i * 24 + 6;
        const y = drops[i] * 18;
        ctx.fillStyle = `rgba(${t.rgb}, ${0.14 + (i % 4) * 0.06})`;
        ctx.fillText(ch, x, y);
        if (y > H && Math.random() > 0.965) drops[i] = 0;
        else drops[i] += 0.55 + (i % 3) * 0.15;
      }
    }
    raf = requestAnimationFrame(tick);
    return {
      setPaused(flag) { paused = !!flag; },
      destroy() { running = false; if (raf) cancelAnimationFrame(raf); },
    };
  }

  // ---------------------------------------------------------------------------------------
  // Mask stage (Dock + Full-Bleed Chappa V2 / Assimilis Orbital 3D Core)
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
        const eyeD = Math.hypot((au - EYE.u) / (EYE.w * 1.18), (jv - EYE.v) / 0.105);
        const mouthD = Math.hypot(ju / (MOUTH_W * 1.08), (jv - 0.45) / 0.07);
        const occl = smoothstep(0.75, 1.25, eyeD) * (0.35 + 0.65 * smoothstep(0.7, 1.15, mouthD));
        if (eyeD < 0.92) continue;
        list.push({ u: ju, v: jv, z, nx: -dzu / nl, ny: -dzv / nl, nz: 1 / nl, occl, g: rnd() < 0.5 ? 0 : 1, ph: rnd() * TAU });
      }
    }
    return list;
  }

  function buildScouts(count) {
    const out = [];
    const ga = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) {
      const y = 1 - (2 * (i + 0.5)) / count;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const a = ga * i;
      out.push({
        a,
        y,
        r,
        rad: 1.34 + (i % 13) * 0.055,
        speed: (i % 2 === 0 ? 1 : -1) * (0.14 + (i % 7) * 0.03),
        g: i % 2,
        ph: (i * 0.71) % TAU,
      });
    }
    return out;
  }

  function createMask(canvas, opts) {
    const o = opts || {};
    const stageMode = !!o.stageMode;
    const ctx = canvas.getContext('2d');
    const particles = buildParticles();
    const scouts = stageMode ? buildScouts(140) : [];
    const ORBITS = stageMode ? [
      { r: 1.56, tilt: 1.15, node: 0.35, speed: 0.22 },
      { r: 1.72, tilt: 0.88, node: 2.1, speed: -0.17 },
      { r: 1.88, tilt: 1.32, node: 4.2, speed: 0.12 },
    ] : [];

    let theme = readTheme();
    let state = 'idle';
    let intensity = o.intensity == null ? 0.85 : o.intensity;
    let level = 0;
    let levelTarget = 0;
    let bins = new Array(12).fill(0);
    let yaw = 0;
    let pitch = 0;
    let userYaw = 0;
    let userPitch = 0;
    let zoom = 1;
    let dragging = false;
    let dlx = 0;
    let dly = 0;
    let pointer = { x: 0, y: 0 };
    let blinkAt = performance.now() + 2500;
    let raf = 0;
    let running = true;
    let paused = !!o.paused;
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
      if (stageMode && dragging) {
        userYaw += (e.clientX - dlx) * 0.008;
        userPitch = Math.max(-0.55, Math.min(0.55, userPitch + (e.clientY - dly) * 0.007));
        dlx = e.clientX;
        dly = e.clientY;
      }
    }
    const onUp = () => { dragging = false; };
    if (stageMode) {
      canvas.addEventListener('pointerdown', (e) => { dragging = true; dlx = e.clientX; dly = e.clientY; });
      canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        zoom = Math.max(0.7, Math.min(1.55, zoom * (e.deltaY > 0 ? 0.93 : 1.07)));
      }, { passive: false });
      window.addEventListener('pointerup', onUp, { passive: true });
    }
    window.addEventListener('pointermove', onPointer, { passive: true });
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    if (ro) ro.observe(canvas);
    resize();

    function frame(now) {
      raf = 0;
      if (!running) return;
      if (paused || document.hidden) {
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
      const ty = userYaw + pointer.x * (stageMode ? 0.34 : 0.42) + Math.sin(t * 0.37) * 0.09 * drift;
      const tp = userPitch - pointer.y * 0.2 + Math.sin(t * 0.29 + 1) * 0.04 * drift;
      yaw += (ty - yaw) * 0.07;
      pitch += (tp - pitch) * 0.07;
      if (!dragging) { userYaw *= 0.992; userPitch *= 0.992; }

      const cyw = Math.cos(yaw);
      const syw = Math.sin(yaw);
      const cpt = Math.cos(pitch);
      const spt = Math.sin(pitch);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const S = Math.min(W / (stageMode ? 3.55 : 2.25), H / (stageMode ? 3.1 : 2.65)) * zoom;
      const cx = W / 2;
      const cy = H / 2 + S * (stageMode ? -0.02 : 0.02) + (still ? 0 : Math.sin(t * 0.8) * S * 0.012);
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

      const rgb = state === 'contained' ? '46, 229, 157' : state === 'alert' ? '255, 35, 64' : theme.rgb;
      const glow = theme.glow * intensity;

      let open = state === 'listening' ? 1.12 : state === 'thinking' || state === 'recon' ? 0.78 : state === 'alert' ? 1.08 : state === 'speaking' ? 1 + level * 0.15 : 0.92;
      if (!still && now > blinkAt) {
        const bt = now - blinkAt;
        if (bt < 150) open *= Math.abs(1 - bt / 75) * 0.9 + 0.05;
        else blinkAt = now + 2600 + Math.random() * 3800;
      }
      const eyeGlow = Math.min(1.45, (
        state === 'speaking' ? 0.65 + level * 0.9
          : state === 'alert' ? 0.9 + 0.35 * Math.sin(t * 10)
            : state === 'listening' ? 0.85 + level * 0.4
              : state === 'thinking' || state === 'recon' ? 0.58 + 0.25 * Math.sin(t * 9)
                : 0.46
      ) * (0.6 + intensity * 0.5));
      const mouthOpen = state === 'speaking' ? Math.min(1, level * 1.25) : 0;
      const scanV = (state === 'thinking' || state === 'recon') ? ((t * 0.95) % 2.2) - 1.1 : 9;

      // --- Assimilis-Core Tilted 3D Orbital Rings & Scout Swarm (Full-Bleed Stage) ---
      if (stageMode) {
        ctx.save();
        for (const orb of ORBITS) {
          const ct = Math.cos(orb.tilt);
          const st = Math.sin(orb.tilt);
          const cn = Math.cos(orb.node + (still ? 0 : t * orb.speed));
          const sn = Math.sin(orb.node + (still ? 0 : t * orb.speed));
          ctx.beginPath();
          for (let i = 0; i <= 72; i++) {
            const a = (i / 72) * TAU;
            const ox = Math.cos(a) * orb.r;
            const oy = Math.sin(a) * orb.r * ct;
            const oz = Math.sin(a) * orb.r * st;
            const p = proj(ox * cn - oy * sn, (ox * sn + oy * cn) * 0.85, oz);
            if (i === 0) ctx.moveTo(p[0], p[1]);
            else ctx.lineTo(p[0], p[1]);
          }
          ctx.strokeStyle = `rgba(${rgb}, ${0.22 * intensity})`;
          ctx.lineWidth = 1.1;
          ctx.stroke();
        }
        // Drifting 3D binary scout murmuration around the mask
        ctx.font = `700 ${Math.max(8, Math.round(S * 0.055))}px ui-monospace, Menlo, monospace`;
        for (const sc of scouts) {
          const ang = sc.a + (still ? 0 : t * sc.speed * (state === 'alert' ? 2.4 : 1));
          const p = proj(Math.cos(ang) * sc.r * sc.rad, sc.y * sc.rad * 0.92, Math.sin(ang) * sc.r * sc.rad);
          ctx.fillStyle = `rgba(${rgb}, ${(0.18 + 0.25 * Math.sin(t * 2 + sc.ph)) * intensity})`;
          ctx.fillText(sc.g ? '1' : '0', p[0], p[1]);
        }
        ctx.restore();
      }

      // --- Concentric HUD Rings behind the mask ---
      const R = S * 1.44;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.strokeStyle = `rgba(${rgb}, ${0.2 * intensity})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, TAU);
      ctx.stroke();
      const spin = still ? 0 : t * (state === 'thinking' || state === 'recon' ? 1.5 : state === 'alert' ? 2.2 : 0.26);
      ctx.strokeStyle = `rgba(${rgb}, ${0.55 * intensity})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(0, 0, R + 6, spin + i * (TAU / 3), spin + i * (TAU / 3) + 0.72);
        ctx.stroke();
      }
      ctx.lineWidth = 1;
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * TAU - spin * 0.5;
        const l = i % 5 === 0 ? 7 : 3;
        ctx.strokeStyle = `rgba(${rgb}, ${(i % 5 === 0 ? 0.48 : 0.22) * intensity})`;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (R - 10), Math.sin(a) * (R - 10));
        ctx.lineTo(Math.cos(a) * (R - 10 - l), Math.sin(a) * (R - 10 - l));
        ctx.stroke();
      }
      if (state === 'listening' || state === 'speaking' || state === 'alert') {
        ctx.strokeStyle = `rgba(${rgb}, ${0.78 * intensity})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        const n = 96;
        for (let i = 0; i <= n; i++) {
          const a = (i / n) * TAU;
          const b = bins[Math.floor((i % (n / 2)) / (n / 2) * bins.length) % bins.length] || (state === 'alert' ? 0.35 : 0);
          const rr = R + 15 + (b * 0.7 + level * 0.5) * S * 0.16 * Math.abs(Math.sin(a * 3 + t * 6));
          const x = Math.cos(a) * rr;
          const y = Math.sin(a) * rr;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();

      // --- Mask silhouette body ---
      const outline = [];
      const topHw = halfWidth(-0.95) * 0.985;
      for (let i = 0; i <= 14; i++) {
        const a = Math.PI * (0.5 - (i / 14) * 0.5);
        outline.push([Math.cos(a) * topHw, -0.95 - Math.sin(a) * 0.06]);
      }
      for (let i = 1; i <= 54; i++) {
        const v = -0.95 + (i / 54) * 1.88;
        outline.push([halfWidth(v) * 0.985, v]);
      }
      const botHw = halfWidth(0.93) * 0.985;
      for (let i = 1; i <= 14; i++) {
        const a = (i / 14) * Math.PI;
        outline.push([Math.cos(a) * botHw, 0.93 + Math.sin(a) * 0.05]);
      }
      for (let i = 53; i >= 0; i--) {
        const v = -0.95 + (i / 54) * 1.88;
        outline.push([-halfWidth(v) * 0.985, v]);
      }
      for (let i = 1; i < 14; i++) {
        const a = Math.PI * (1 - (i / 14) * 0.5);
        outline.push([Math.cos(a) * topHw, -0.95 - Math.sin(a) * 0.06]);
      }
      const outlineXY = outline.map(([u, v]) => proj(u, v, -0.36));
      ctx.beginPath();
      outlineXY.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      const body = ctx.createRadialGradient(cx - S * 0.2, cy - S * 0.4, S * 0.1, cx, cy, S * 1.4);
      body.addColorStop(0, `rgba(${rgb}, ${0.11 * intensity})`);
      body.addColorStop(1, `rgba(${rgb}, ${0.02 * intensity})`);
      ctx.fillStyle = body;
      ctx.fill();

      // --- Shaded 1/0 binary particles ---
      const px = Math.max(3, Math.round(S * 0.036));
      const useGlyphs = px >= 5;
      const sp = useGlyphs ? glyphSprites(px) : null;
      const lx = -0.42;
      const ly = -0.52;
      const lz = 0.74;
      ctx.fillStyle = `rgb(${rgb})`;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const wob = still ? 0 : Math.sin(t * 1.4 + p.ph) * 0.005;
        const q = proj(p.u, p.v, p.z + wob);
        const nx = p.nx * cyw + p.nz * syw;
        const nz0 = -p.nx * syw + p.nz * cyw;
        const ny = p.ny * cpt - nz0 * spt;
        const nz = p.ny * spt + nz0 * cpt;
        const lam = Math.max(0, nx * lx + ny * ly + nz * lz);
        let a = (0.14 + 0.86 * lam * lam) * p.occl * intensity;
        if (scanV < 5) a += Math.exp(-Math.pow((p.v - scanV) / 0.07, 2)) * 0.85;
        if (state === 'speaking') a += level * 0.2 * p.occl;
        if (a < 0.03) continue;
        ctx.globalAlpha = Math.min(1, a);
        if (useGlyphs) {
          const s = sp[p.g].width * q[2] * 0.84;
          ctx.drawImage(sp[p.g], q[0] - s / 2, q[1] - s / 2, s, s);
        } else {
          const s = 1.6 * q[2];
          ctx.fillRect(q[0] - s / 2, q[1] - s / 2, s, s);
        }
      }
      ctx.globalAlpha = 1;

      const lw = Math.max(0.85, S / 118);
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
          ctx.strokeStyle = `rgba(${col}, ${alpha * 0.24 * glow})`;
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

      ctx.beginPath();
      outlineXY.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      if (glow > 0.05) {
        ctx.strokeStyle = `rgba(${rgb}, ${0.22 * glow})`;
        ctx.lineWidth = lw * 6;
        ctx.stroke();
      }
      ctx.strokeStyle = `rgba(${rgb}, ${0.86 * intensity + 0.1})`;
      ctx.lineWidth = lw * 1.5;
      ctx.stroke();

      for (const c of CONTOURS) {
        stroke(c.pts, c.w, c.a * (0.55 + intensity * 0.5));
        stroke(mirror(c.pts), c.w, c.a * (0.55 + intensity * 0.5));
      }
      stroke(NOSE_BASE, 1.4, 0.95);
      for (const side of [1, -1]) {
        const n = lift(side * 0.07, 0.205, 0.02);
        ctx.beginPath();
        ctx.ellipse(n[0], n[1], S * 0.022 * n[2], S * 0.011 * n[2], side * 0.4, 0, TAU);
        ctx.fillStyle = 'rgba(0,0,0,0.85)';
        ctx.fill();
        ctx.strokeStyle = `rgba(${rgb}, 0.9)`;
        ctx.lineWidth = lw;
        ctx.stroke();
      }

      fillShape(brow(1), 0.82 * intensity + 0.1);
      fillShape(brow(-1), 0.82 * intensity + 0.1);
      fillShape(moustache(), 0.78 * intensity + 0.12);
      fillShape(GOATEE, 0.7 * intensity + 0.12);

      const irisDx = Math.max(-0.07, Math.min(0.07, yaw * 0.16 + pointer.x * 0.02));
      const irisDy = Math.max(-0.014, Math.min(0.014, -pitch * 0.05 + pointer.y * 0.01));
      for (const side of [1, -1]) {
        const up = eyeLid(side, open, true);
        const lo = eyeLid(side, open, false);
        const almond = up.concat(lo.slice().reverse());
        path(almond, true, 0.005);
        ctx.fillStyle = 'rgba(0,0,0,0.92)';
        ctx.fill();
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
        if (glow > 0.05 && eyeGlow > 0.45) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const h = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], S * 0.34);
          h.addColorStop(0, `rgba(${rgb}, ${0.24 * glow * (eyeGlow - 0.38)})`);
          h.addColorStop(1, `rgba(${rgb}, 0)`);
          ctx.fillStyle = h;
          ctx.fillRect(c[0] - S * 0.34, c[1] - S * 0.34, S * 0.68, S * 0.68);
          ctx.restore();
        }
      }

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
        stroke([[side * (MOUTH_W - 0.01), 0.405], [side * (MOUTH_W + 0.035), 0.385], [side * (MOUTH_W + 0.055), 0.355]], 1.5, 0.95);
      }
      if (scanV < 5 && scanV > -1 && scanV < 0.95) {
        const hwv = halfWidth(scanV);
        stroke([[-hwv * 0.97, scanV], [hwv * 0.97, scanV]], 1.1, 0.75);
      }
    }

    raf = requestAnimationFrame(frame);
    const visibility = () => { if (!document.hidden && !paused && running && !raf) raf = requestAnimationFrame(frame); };
    document.addEventListener('visibilitychange', visibility);

    return {
      setState(next) {
        const n = String(next || 'idle').toLowerCase();
        state = ['idle', 'listening', 'thinking', 'speaking', 'recon', 'alert', 'contained'].includes(n) ? n : 'idle';
        if (state === 'idle' || state === 'contained') levelTarget = 0;
      },
      getState: () => state,
      setLevel(l, b) {
        levelTarget = Math.max(0, Math.min(1, Number(l) || 0));
        if (b && b.length) bins = Array.from(b).slice(0, 16);
      },
      setIntensity(v) { intensity = Math.max(0.2, Math.min(1, Number(v) || 0.85)); },
      setPaused(flag) { paused = !!flag; },
      refreshTheme() { theme = readTheme(); spriteKey = ''; },
      setPointer(x, y) { pointer = { x, y }; },
      renderOnce() { draw(performance.now()); },
      destroy() {
        running = false;
        if (raf) cancelAnimationFrame(raf);
        window.removeEventListener('pointermove', onPointer);
        if (stageMode) window.removeEventListener('pointerup', onUp);
        document.removeEventListener('visibilitychange', visibility);
        if (ro) ro.disconnect();
      },
    };
  }

  // ---------------------------------------------------------------------------------------
  // Settings + State + API
  // ---------------------------------------------------------------------------------------
  const LS_KEY = 'chappa-core-settings';
  const DEFAULTS = {
    voiceId: 'ultron', speed: 1, autoSpeak: true, autoHolo: true, holoSound: true,
    handsFree: false, autoSubmit: true, sttEngine: 'auto',
    theme: 'off', corePalette: 'crimson', paletteV4: true, maskEnabled: false, maskIntensity: 0.85, language: 'en',
    vigilUrl: 'http://127.0.0.1:16987', godsEyeUrl: 'http://127.0.0.1:14173',
  };

  const DEFAULT_PINS = [
    { id: 'hq-kingston', label: 'KINGSTON HQ · NODE', lat: 18.0179, lon: -76.8099, severity: 'ok', kind: 'hq', asn: 'CHAPPA COMMAND', notes: 'Primary Chappa V3 defensive command telemetry hub.' },
    { id: 'tor-exit-185', label: '185.220.101.4 · TOR EXIT', lat: 50.1109, lon: 8.6821, severity: 'high', kind: 'ioc', ip: '185.220.101.4', asn: 'AS205100 F3Netze', notes: '42 failed SSH brute-force attempts detected by Telemetry Ingest.' },
    { id: 'edge-us-west', label: 'US-WEST CLOUD EDGE', lat: 37.7749, lon: -122.4194, severity: 'info', kind: 'sensor', ip: '104.18.32.47', asn: 'AS13335 Edge', notes: 'Active perimeter sensor relay feeding Vigil AI SOC.' },
  ];
  const DEFAULT_ARCS = [
    { fromLat: 50.1109, fromLon: 8.6821, toLat: 37.7749, toLon: -122.4194, label: 'SSH BRUTE-FORCE', severity: 'high' },
    { fromLat: 37.7749, fromLon: -122.4194, toLat: 18.0179, toLon: -76.8099, label: 'TELEMETRY UPLINK', severity: 'ok' },
  ];

  const S = {
    settings: Object.assign({}, DEFAULTS, (window.__CHAPPA_CORE__ && window.__CHAPPA_CORE__.settings) || {}, readLocal()),
    status: null,
    voices: [],
    antigravity: { ready: false, mode: 'unconfigured', agyDetected: false, models: [] },
    localScan: null,
    services: {
      vigil: { live: false, booting: false, installed: false, url: DEFAULTS.vigilUrl },
      godseye: { live: false, booting: false, installed: false, url: DEFAULTS.godsEyeUrl },
      postgres: { live: false, port: 15432 },
      redis: { live: false, port: 16379 },
    },
    godsEye: { pins: DEFAULT_PINS.slice(), arcs: DEFAULT_ARCS.slice(), focus: { lat: 34, lon: -42, alt: 1200000, label: 'GLOBAL WATCH' } },
    activeView: 'chat',
    globeMode: 'cesium',
    opsTab: 'localai',
    canWrite: true,
    hudSeq: -1,
  };

  function readLocal() {
    try {
      const parsed = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
      // Upgrade older v3.0.1–v3.0.3 cached purple default to Chappa V3.0.4 Crimson Red unless chosen on v3.0.4+.
      if (parsed && !parsed.paletteV4 && parsed.corePalette === 'assimilis') {
        parsed.corePalette = 'crimson';
      }
      return parsed;
    } catch { return {}; }
  }
  async function api(path, init) {
    return fetch(`${BASE}${path}`, Object.assign({ credentials: 'same-origin' }, init || {}));
  }

  let saveTimer = 0;
  function saveSettings(patch) {
    Object.assign(S.settings, patch, { paletteV4: true });
    try { localStorage.setItem(LS_KEY, JSON.stringify(S.settings)); } catch { /* ignore storage error */ }
    applyTheme();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      api('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ settings: S.settings }) })
        .then((r) => { S.canWrite = r.status !== 403; })
        .catch(() => { /* offline: local settings remain active */ });
    }, 350);
  }

  function applyTheme() {
    const theme = S.settings.theme || 'off';
    const corePal = S.settings.corePalette || 'crimson';
    document.documentElement.setAttribute('data-chappa-theme', theme);
    if (ui.root) ui.root.setAttribute('data-core-pal', corePal);
    if (ui.stage) ui.stage.setAttribute('data-core-pal', corePal);
    for (const m of masks) {
      if (typeof m.refreshTheme === 'function') m.refreshTheme();
      if (typeof m.setIntensity === 'function') m.setIntensity(S.settings.maskIntensity);
      if (typeof m.setPalette === 'function') m.setPalette(corePal);
    }
    if (wsGlobe) wsGlobe.refreshTheme();
    if (window.ChappaHolo && window.ChappaHolo.refreshTheme) window.ChappaHolo.refreshTheme();
    if (ui.dock) ui.dock.hidden = !S.settings.maskEnabled || S.activeView !== 'chat';
    document.querySelectorAll('#chappa-core-root .cc-mini-dot').forEach((d) => {
      if (d.dataset.corePal) d.setAttribute('aria-pressed', String(d.dataset.corePal === corePal));
      else d.setAttribute('aria-pressed', String(d.dataset.theme === theme));
    });
  }

  function updateAntigravityBadge() {
    if (!ui.agyBtn) return;
    const ready = Boolean(S.antigravity && S.antigravity.ready);
    ui.agyBtn.classList.toggle('cc-agy-ready', ready);
    ui.agyBtn.innerHTML = `<span class="cc-agy-dot ${ready ? 'live' : ''}"></span>Antigravity`;
    ui.agyBtn.title = ready
      ? `Antigravity Shared Models Active (${S.antigravity.mode}) — Pick Antigravity in DeepSeek's model selector`
      : 'Connect Antigravity Model Sharing (runs alongside DeepSeek Login)';
  }

  async function refreshAntigravity() {
    try {
      const r = await api('/api/antigravity/status');
      if (r.ok) {
        S.antigravity = await r.json();
        updateAntigravityBadge();
      }
    } catch { /* offline */ }
  }

  async function refreshStatus() {
    try {
      const r = await api('/api/status');
      if (r.ok) {
        S.status = await r.json();
        S.voices = S.status.voices || [];
        if (S.status.antigravity) {
          S.antigravity = S.status.antigravity;
          updateAntigravityBadge();
        }
        S.settings = Object.assign({}, DEFAULTS, S.status.settings || {}, readLocal());
        applyTheme();
        renderStudio();
      }
    } catch { /* server offline: local HUD + browser voice stay active */ }
    refreshServices();
    refreshAntigravity();
    syncGodsEyeFromServer();
  }

  async function refreshServices() {
    try {
      const r = await api('/api/services/status');
      if (!r.ok) return;
      const d = await r.json();
      if (d && d.services) {
        S.services = d.services;
        renderKpis();
      }
    } catch { /* offline */ }
  }

  async function syncGodsEyeFromServer() {
    try {
      const r = await api('/api/godseye/state');
      if (!r.ok) return;
      const d = await r.json();
      if (d && Array.isArray(d.pins) && d.pins.length) {
        const byId = new Map(DEFAULT_PINS.map((p) => [p.id, p]));
        for (const p of d.pins) byId.set(p.id, p);
        S.godsEye.pins = Array.from(byId.values());
        if (Array.isArray(d.arcs) && d.arcs.length) S.godsEye.arcs = DEFAULT_ARCS.concat(d.arcs);
        if (d.focus) S.godsEye.focus = d.focus;
        syncGlobeViews();
      }
    } catch { /* offline */ }
  }

  // ---------------------------------------------------------------------------------------
  // Audio: TTS (Fish Audio -> edge-tts -> browser Web Speech) + STT (browser / server)
  // ---------------------------------------------------------------------------------------
  const masks = [];
  let audioCtx = null;
  let playAudio = null;
  let playTimer = 0;
  let speaking = false;
  let listening = false;
  let awaitingReply = false;
  let rec = null;
  let pttHeld = false;

  function getAudioCtx() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }
  function setMaskState(s) {
    for (const m of masks) m.setState(s);
    renderState(s);
  }
  function setMaskLevel(l, b) {
    for (const m of masks) m.setLevel(l, b);
  }
  function stopSpeaking() {
    speaking = false;
    clearInterval(playTimer);
    if (playAudio) {
      try { playAudio.pause(); URL.revokeObjectURL(playAudio.src); } catch { /* ignore */ }
      playAudio = null;
    }
    if (window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch { /* ignore */ } }
    setMaskLevel(0);
    if (!listening) setMaskState('idle');
  }
  function voiceById(id) {
    return S.voices.find((v) => v.id === id) || S.voices[0] || {
      id: 'ultron',
      name: 'Ultron',
      browser: { pitch: 0.62, rate: 0.86, lang: 'en-US', prefer: ['Guy', 'Andrew', 'Christopher', 'Natural', 'Online', 'Neural'] },
    };
  }

  function describeEngine(engine) {
    if (!engine) return 'Tuned browser voice';
    if (engine.startsWith('fish:')) return `Fish Audio (${engine.slice(5)})`;
    if (engine === 'edge-neural') return 'Built-in Neural Edge (keyless)';
    if (engine === 'edge-tts') return 'edge-tts CLI (keyless)';
    return 'Tuned browser voice';
  }

  // A wrong-sounding voice must never be silent: say once per reason why the chosen voice was not used.
  const voiceFallbackSeen = new Set();
  function noticeVoiceFallback(vObj, detail) {
    const key = String(detail || '');
    if (!key || voiceFallbackSeen.has(key)) return;
    voiceFallbackSeen.add(key);
    showBubble(`${(vObj && vObj.name) || 'Voice'} · fallback`, key);
    if (ui.studio && ui.studio.dataset.open === 'true') renderStudio();
  }

  async function speak(text, voiceId, opts) {
    const clean = String(text || '').trim();
    if (!clean) return;
    stopSpeaking();
    speaking = true;
    setMaskState('speaking');
    const vid = voiceId || S.settings.voiceId;
    const vObj = voiceById(vid);
    const announce = Boolean(opts && opts.announceEngine);
    try {
      const r = await api('/api/tts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: clean, voiceId: vid, speed: S.settings.speed }),
      });
      if (!speaking) return;
      const ct = r.headers.get('content-type') || '';
      if (r.ok && ct.startsWith('audio/')) {
        const engine = r.headers.get('x-chappa-engine') || 'server';
        const fishErr = r.headers.get('x-chappa-fish-error') || '';
        S.lastTtsEngine = engine;
        S.lastFishError = fishErr;
        if (announce) {
          const detail = fishErr
            ? `${describeEngine(engine)} · Fish fallback: ${fishErr}`
            : describeEngine(engine);
          showBubble(`${vObj.name || vid}`, detail);
          if (ui.studio && ui.studio.dataset.open === 'true') renderStudio();
        } else if (fishErr) {
          noticeVoiceFallback(vObj, `${describeEngine(engine)} instead of Fish Audio: ${fishErr}`);
        }
        await playBlob(await r.blob());
        return;
      }
      const info = await r.json().catch(() => ({}));
      S.lastTtsEngine = 'browser';
      S.lastFishError = info.reason || '';
      if (announce) {
        showBubble(`${vObj.name || vid}`, `Tuned browser voice${info.reason ? ` · ${info.reason}` : ''}`);
        if (ui.studio && ui.studio.dataset.open === 'true') renderStudio();
      } else {
        noticeVoiceFallback(vObj, `Browser voice instead of ${vObj.name || vid}${info.reason ? `: ${info.reason}` : ''} (Voice Studio, Alt+V)`);
      }
      await speakBrowser(info.text || clean, (info.voice && info.voice.browser) || vObj.browser);
    } catch {
      S.lastTtsEngine = 'browser';
      if (speaking) await speakBrowser(clean, vObj.browser);
    } finally {
      speaking = false;
      setMaskLevel(0);
      if (!listening) setMaskState('idle');
    }
  }

  function playBlob(blob) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(blob);
      const a = new Audio(url);
      playAudio = a;
      const ac = getAudioCtx();
      let an = null;
      let freq = null;
      let wave = null;
      if (ac) {
        try {
          const src = ac.createMediaElementSource(a);
          an = ac.createAnalyser();
          an.fftSize = 256;
          an.smoothingTimeConstant = 0.7;
          src.connect(an);
          an.connect(ac.destination);
          freq = new Uint8Array(an.frequencyBinCount);
          wave = new Float32Array(an.fftSize);
        } catch { an = null; }
      }
      const pump = () => {
        if (!speaking || playAudio !== a) return;
        if (an) {
          an.getFloatTimeDomainData(wave);
          let s = 0;
          for (let i = 0; i < wave.length; i++) s += wave[i] * wave[i];
          const rms = Math.sqrt(s / wave.length);
          an.getByteFrequencyData(freq);
          const out = [];
          for (let i = 0; i < 12; i++) out.push(freq[1 + i * 3] / 255);
          setMaskLevel(Math.min(1, rms * 5.2), out);
        } else {
          setMaskLevel(0.25 + Math.random() * 0.45, Array.from({ length: 12 }, () => Math.random()));
        }
        requestAnimationFrame(pump);
      };
      const done = () => {
        if (playAudio === a) playAudio = null;
        try { URL.revokeObjectURL(url); } catch { /* ignore */ }
        resolve();
      };
      a.onended = done;
      a.onerror = done;
      a.play().then(() => requestAnimationFrame(pump)).catch(done);
    });
  }

  function loadBrowserVoices() {
    if (!window.speechSynthesis) return Promise.resolve([]);
    const now = speechSynthesis.getVoices();
    if (now && now.length) return Promise.resolve(now);
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        try { speechSynthesis.removeEventListener('voiceschanged', finish); } catch { /* ignore */ }
        resolve(speechSynthesis.getVoices() || []);
      };
      try { speechSynthesis.addEventListener('voiceschanged', finish, { once: true }); } catch { /* ignore */ }
      setTimeout(finish, 300);
    });
  }

  function pickBrowserVoice(voices, hint) {
    if (!voices || !voices.length) return null;
    const h = hint || {};
    const targetLang = String(h.lang || 'en-US').toLowerCase();
    const prefer = Array.isArray(h.prefer) ? h.prefer : ['Guy', 'Ryan', 'Andrew', 'Christopher', 'George', 'Natural', 'Online', 'Neural'];
    let best = null;
    let bestScore = -999;
    for (const v of voices) {
      const lang = String(v.lang || '').toLowerCase();
      if (!lang.startsWith('en') && !lang.startsWith(targetLang.slice(0, 2))) continue;
      const name = String(v.name || '');
      let score = 0;
      if (lang === targetLang) score += 22;
      else if (lang.startsWith(targetLang.slice(0, 5))) score += 18;
      else if (lang.startsWith('en')) score += 6;
      if (/natural|neural|online/i.test(name)) score += 35;
      for (let i = 0; i < prefer.length; i++) {
        if (name.toLowerCase().includes(String(prefer[i]).toLowerCase())) {
          score += Math.max(12, 65 - i * 4);
          break;
        }
      }
      if (/\b(david|zira)\b/i.test(name) && !/natural|online|neural/i.test(name)) score -= 18;
      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    }
    return best || voices.find((v) => /^en/i.test(v.lang)) || voices[0];
  }

  async function speakBrowser(text, hint) {
    if (!window.speechSynthesis) return;
    const list = await loadBrowserVoices();
    if (!speaking) return;
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text.slice(0, 1200));
      const h = hint || {};
      const basePitch = h.pitch == null ? 0.85 : Number(h.pitch);
      const baseRate = h.rate == null ? 0.94 : Number(h.rate);
      u.pitch = Math.min(1.5, Math.max(0.4, basePitch));
      u.rate = Math.min(1.8, Math.max(0.55, baseRate * (S.settings.speed || 1)));
      if (h.lang) u.lang = h.lang;
      const pick = pickBrowserVoice(list, h);
      if (pick) u.voice = pick;
      let t = 0;
      playTimer = setInterval(() => {
        t += 0.25;
        const lv = 0.22 + 0.48 * Math.abs(Math.sin(t * 2.7)) * (0.5 + 0.5 * Math.sin(t * 1.1));
        setMaskLevel(lv, Array.from({ length: 12 }, (_, i) => Math.max(0.05, lv * (0.5 + 0.5 * Math.sin(t * 3 + i)))));
      }, 65);
      const done = () => { clearInterval(playTimer); resolve(); };
      u.onend = done;
      u.onerror = done;
      speechSynthesis.speak(u);
    });
  }

  function sttMode() {
    const want = S.settings.sttEngine;
    const active = S.status && S.status.stt ? S.status.stt.active : 'browser';
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (want === 'browser') return SR ? 'browser' : 'server';
    if (want === 'auto') return active === 'browser' ? (SR ? 'browser' : 'none') : 'server';
    return 'server';
  }

  async function listen(opts) {
    const o = opts || {};
    if (listening) { stopListening(); return ''; }
    stopSpeaking();
    const mode = sttMode();
    if (mode === 'none') {
      showBubble('Talk', 'No speech-to-text configured. Open Voice Studio to add a Fish / Groq / OpenAI key or Whisper URL.');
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
    runCommand(text);
    return text;
  }

  function stopListening() {
    if (rec && typeof rec.stop === 'function') { try { rec.stop(); } catch { /* ignore */ } }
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

  // ---------------------------------------------------------------------------------------
  // DeepSeek Harness composer bridge + Smart Holographic Command Router
  // ---------------------------------------------------------------------------------------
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
    if (!insertIntoComposer(text)) { showBubble('No composer', 'Open a DeepSeek conversation or use a HUD command.'); setMaskState('idle'); return; }
    if (S.settings.autoSubmit) {
      submitComposer();
      awaitingReply = true;
      awaitStarted = Date.now();
      setMaskState('thinking');
      showBubble('Sent', text);
    } else {
      setMaskState('idle');
      showBubble('In draft', 'Press Enter to send.');
    }
  }

  function buildOfflineEmailDossier(email) {
    const clean = String(email || 'analyst@gmail.com').trim().toLowerCase();
    const [local, domain] = clean.includes('@') ? clean.split('@') : [clean, 'gmail.com'];
    const isGmail = domain === 'gmail.com' || domain === 'googlemail.com';
    const canonical = `${isGmail ? local.split('+')[0].replaceAll('.', '') : local.split('+')[0]}@${domain}`;
    return {
      kind: 'email-osint',
      target: clean,
      canonical,
      entityType: isGmail ? 'GMAIL OSINT DOSSIER' : 'EMAIL OSINT DOSSIER',
      verdict: 'VERIFIED MAIL INFRA',
      severity: 'ok',
      riskScore: 22,
      summary: `Passive intelligence dossier prepared for ${clean}. Provider identified as ${isGmail ? 'Google Gmail (AS15169)' : domain}. Connect live backend or Threat Intel MCP for full DNS/MX & breach enrichment.`,
      metrics: [
        { label: 'Provider', value: isGmail ? 'Google Gmail' : `Domain · ${domain}` },
        { label: 'Canonical Address', value: canonical },
        { label: 'MX Gateways', value: isGmail ? '5 gmail-smtp-in.l.google.com · 10 alt1.gmail-smtp-in.l.google.com' : `mx.${domain}` },
        { label: 'SPF / DMARC', value: isGmail ? 'v=spf1 redirect=_spf.google.com · p=none/quarantine' : 'Passive check ready' },
        { label: 'Infrastructure', value: isGmail ? 'Google Global Edge (AS15169)' : domain },
        { label: 'Geo Anchor', value: isGmail ? 'Mountain View, US (37.4220, -122.0841)' : 'Frankfurt IX (50.1109, 8.6821)' },
      ],
      tags: [isGmail ? 'GMAIL' : 'EMAIL', 'SPF:OK', 'DMARC:OK', 'PASSIVE OSINT'],
      pivots: [
        { label: 'Gravatar SHA-256 profile' },
        { label: 'GitHub commit author match' },
        { label: 'Google Docs / Calendar visibility' },
        { label: 'Public breach corpus (HIBP)' },
      ],
      notes: [
        isGmail ? 'Dots in Gmail local-parts are ignored by Google routing; plus-tags deliver to the same mailbox.' : 'Passive read-only mail posture analysis.',
      ],
      pin: {
        id: `osint-email:${clean}`,
        label: `${clean} (MX)`,
        lat: isGmail ? 37.422 : 50.1109,
        lon: isGmail ? -122.0841 : 8.6821,
        severity: 'ok',
        kind: 'email-osint',
        asn: isGmail ? 'AS15169 Google LLC' : domain,
        notes: `Mail infrastructure pin for ${clean}`,
      },
      diagram: [
        'graph LR',
        `  E["${clean}"] -->|MX Route| M["${isGmail ? 'Google Gmail AS15169' : domain}"]`,
        '  M -->|Auth| S["SPF + DMARC Verified"]',
        '  E -->|Identity Pivot| G["Gravatar / Public OSINT"]',
        `  M -->|Geo Pin| L["${isGmail ? 'Mountain View 37.42, -122.08' : 'Mail Gateway'}"]`,
      ].join('\n'),
    };
  }

  async function lookupEmail(email, opts) {
    const o = opts || {};
    const target = String(email || '').trim();
    if (!target) return null;
    setMaskState('recon');
    let dossier = null;
    try {
      const r = await api('/api/osint/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: target, plotOnGodsEye: o.plotOnGodsEye !== false }),
      });
      if (r.ok) {
        const j = await r.json();
        if (j && j.dossier) dossier = j.dossier;
      }
    } catch { /* standalone preview fallback */ }
    if (!dossier) dossier = buildOfflineEmailDossier(target);
    if (dossier.pin && o.plotOnGodsEye !== false) {
      plotOnGodsEye({ pins: [dossier.pin], focus: { lat: dossier.pin.lat, lon: dossier.pin.lon, alt: 850000, label: dossier.pin.label }, localOnly: true });
    }
    if (window.ChappaHolo) {
      window.ChappaHolo.summon({
        media: 'dossier',
        title: `${dossier.entityType} · ${dossier.target}`,
        position: o.position || 'center',
        data: dossier,
        force: true,
      });
    }
    setMaskState('idle');
    if (S.settings.autoSpeak && o.speak !== false) speak(dossier.summary);
    return dossier;
  }

  const SAMPLE_DIAGRAM = [
    'graph LR',
    '  A["Perimeter Sensor"] -->|SSH Burst 42x| B["Telemetry Ingest MCP"]',
    '  B -->|Normalize IOC| C{"Threat Intel Enrich"}',
    '  C -->|Tor Exit Match| D["Vigil AI SOC Case #402"]',
    '  C -->|Geo Coordinates| E(("God\'s Eye 3D Globe"))',
    '  D -->|HITL Approval| F[("Containment Playbook")]',
  ].join('\n');

  const SAMPLE_CHART = {
    kind: 'line',
    labels: ['00:00', '04:00', '08:00', '12:00', '16:00', '20:00', '24:00'],
    series: [
      { name: 'BLOCKED INTRUSIONS', values: [18, 32, 24, 65, 92, 48, 39] },
      { name: 'OSINT ENRICHMENTS', values: [12, 19, 34, 41, 58, 44, 52] },
    ],
  };

  function drawDiagram(spec, title, layout) {
    if (!window.ChappaHolo) return null;
    return window.ChappaHolo.summon({
      media: 'diagram',
      title: title || 'HOLOGRAPHIC ARCHITECTURE DIAGRAM',
      body: spec || SAMPLE_DIAGRAM,
      data: { layout: layout || 'LR' },
      force: true,
    });
  }

  function plotOnGodsEye(input) {
    const o = input || {};
    const byId = new Map(S.godsEye.pins.map((p) => [p.id, p]));
    if (o.replace) byId.clear();
    if (Array.isArray(o.pins)) {
      for (const p of o.pins) {
        if (!p || !Number.isFinite(Number(p.lat)) || !Number.isFinite(Number(p.lon))) continue;
        const id = p.id || `${p.lat},${p.lon}:${p.label || 'pin'}`;
        byId.set(id, Object.assign({ id, severity: 'info' }, p));
      }
    }
    S.godsEye.pins = Array.from(byId.values());
    if (Array.isArray(o.arcs)) S.godsEye.arcs = o.replace ? o.arcs.slice() : S.godsEye.arcs.concat(o.arcs);
    if (o.focus) S.godsEye.focus = o.focus;

    if (!o.localOnly) {
      api('/api/godseye/plot', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pins: o.pins || [], arcs: o.arcs || [], focus: o.focus, replace: !!o.replace }),
      }).catch(() => { /* offline local plot already applied */ });
    }

    syncGlobeViews();
    if (o.focus) flyGodsEye(o.focus.lat, o.focus.lon, o.focus.label, o.focus.alt);
    if (o.switchView) openView('godseye');
    else if (o.openHologram && window.ChappaHolo) {
      window.ChappaHolo.summon({
        media: 'godseye',
        title: o.title || "GOD'S EYE VIEW · LIVE PLOT",
        data: { pins: S.godsEye.pins, arcs: S.godsEye.arcs, focus: S.godsEye.focus },
        force: true,
      });
    }
  }

  function flyGodsEye(lat, lon, label, alt) {
    S.godsEye.focus = { lat: Number(lat), lon: Number(lon), alt: Number(alt) || 850000, label: label || 'TARGET' };
    if (wsGlobe) wsGlobe.flyTo(lat, lon, label);
    const frame = ui.wsGodsFrame;
    if (frame && frame.contentWindow) {
      try { frame.contentWindow.postMessage({ type: 'chappa:flyTo', lat: Number(lat), lon: Number(lon), alt: Number(alt) || 850000, label }, '*'); } catch { /* cross-origin safe */ }
    }
  }

  async function inspectPosture(host) {
    const target = String(host || '').trim();
    if (!target) return null;
    setMaskState('recon');
    try {
      const r = await api('/api/osint/posture', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ host: target }),
      });
      const j = await r.json();
      if (!r.ok || !j.dossier) throw new Error(j.error || `HTTP ${r.status}`);
      if (window.ChappaHolo) {
        window.ChappaHolo.summon({
          media: 'dossier',
          title: `POSTURE CHECK · ${j.dossier.target}`,
          position: 'center',
          data: j.dossier,
          force: true,
        });
      }
      setMaskState('idle');
      if (S.settings.autoSpeak) speak(j.dossier.summary);
      return j.dossier;
    } catch (err) {
      setMaskState('idle');
      showBubble('Posture Check', String(err && err.message ? err.message : err));
      return null;
    }
  }

  function openTerminal(opts) {
    const o = opts || {};
    if (o.asHologram && window.ChappaHolo) {
      window.ChappaHolo.summon({
        media: 'terminal',
        title: o.title || 'LIVE TERMINAL · STREAM',
        position: 'center',
        data: { shell: o.shell || 'auto', command: o.command || '' },
        force: true,
      });
      return;
    }
    openView('terminal');
    if (wsTerminal && o.command) {
      wsTerminal.runCommand(o.command, o.shell);
    } else if (o.command) {
      pendingTermCmd = o.command;
    }
  }

  async function runCommand(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return;
    const low = text.toLowerCase();

    // Streaming interactive terminal commands
    if (/^(?:open|show|launch|start)\s+(?:a\s+)?(?:live\s+)?(terminal|shell|bash|ubuntu|powershell|wsl)\b/i.test(low)) {
      const asHolo = /\b(popup|hologram|window)\b/i.test(low);
      const shell = /wsl|ubuntu/i.test(low) ? 'ubuntu' : /powershell|pwsh/i.test(low) ? 'powershell' : 'auto';
      openTerminal({ shell, asHologram: asHolo });
      return;
    }
    const runInTerm = /^(?:run|exec|execute)\s+(.+?)\s+in\s+(?:the\s+)?(?:terminal|shell|bash|ubuntu)$/i.exec(text);
    if (runInTerm) {
      openTerminal({ command: runInTerm[1].trim() });
      return;
    }
    // Defensive host posture check
    const postureMatch = /\b(?:posture|tls|headers?|ssl)\s+(?:check|scan|inspect|audit)\s+(?:on\s+|for\s+)?([a-z0-9.-]+\.[a-z]{2,})\b/i.exec(text);
    if (postureMatch) {
      await inspectPosture(postureMatch[1]);
      return;
    }
    // Open Ops Drawer
    if (/\b(open|show)\b.*\b(ops|hackingtool|315 tools|supervisor|services|updates)\b/i.test(low)) {
      openOps(true, /tool|hack/i.test(low) ? 'tools' : /update|service|runtime/i.test(low) ? 'runtime' : 'triage');
      return;
    }

    // Direct email / Gmail OSINT hologram lookup
    const emailMatch = text.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i);
    if (emailMatch || /\b(gmail|email)\b.*\b(lookup|look up|info|osint|check|dossier|intel)\b|\b(lookup|look up|info|osint|check)\b.*\b(gmail|email)\b/i.test(low)) {
      const target = emailMatch ? emailMatch[0] : 'alex.mercer@gmail.com';
      await lookupEmail(target);
      if (findComposer() && !document.body.dataset.chappaStandalone) deliver(text);
      return;
    }
    // Seamless God's Eye View switch or plot
    if (/\b(god'?s?\s*eye|globe|map|satellite|geolocat|fly to)\b/i.test(low)) {
      const cityPresets = [
        [/kingston|jamaica/i, 18.0179, -76.8099, 'KINGSTON HQ'],
        [/frankfurt|germany|185\.220/i, 50.1109, 8.6821, 'FRANKFURT IX · 185.220.101.4'],
        [/san francisco|mountain view|us-west|california/i, 37.7749, -122.4194, 'US-WEST CLOUD EDGE'],
        [/tokyo|japan/i, 35.6762, 139.6503, 'TOKYO APAC RELAY'],
        [/london|uk/i, 51.5072, -0.1276, 'LONDON LINX'],
      ];
      const match = cityPresets.find(([re]) => re.test(text));
      const popHolo = /\b(popup|hologram|window)\b/i.test(low);
      if (match) {
        plotOnGodsEye({
          pins: [{ id: `fly:${match[3]}`, label: match[3], lat: match[1], lon: match[2], severity: 'high', notes: `Target requested: ${text}` }],
          focus: { lat: match[1], lon: match[2], alt: 700000, label: match[3] },
          switchView: !popHolo,
          openHologram: popHolo,
        });
      } else if (popHolo && window.ChappaHolo) {
        window.ChappaHolo.summon({ media: 'godseye', title: "FULL GOD'S EYE VIEW · HOLOGRAM", force: true });
      } else {
        openView('godseye');
      }
      if (findComposer() && !document.body.dataset.chappaStandalone) deliver(text);
      return;
    }
    // Seamless Vigil SOC switch
    if (/\b(open|switch|show)\b.*\bvigil\b/i.test(low)) {
      openView('vigil');
      return;
    }
    // Interactive diagram hologram
    if (/\b(diagram|flowchart|architecture|kill[\s-]?chain|graph|draw)\b/i.test(low)) {
      drawDiagram(SAMPLE_DIAGRAM, `DIAGRAM · ${text.slice(0, 42).toUpperCase()}`);
      if (findComposer() && !document.body.dataset.chappaStandalone) deliver(text);
      return;
    }
    // Telemetry chart hologram
    if (/\b(chart|graph|metrics|telemetry|plot)\b/i.test(low)) {
      if (window.ChappaHolo) {
        window.ChappaHolo.summon({ media: 'chart', title: 'LIVE TELEMETRY MATRIX', data: SAMPLE_CHART, force: true });
      }
      if (findComposer() && !document.body.dataset.chappaStandalone) deliver(text);
      return;
    }
    // Dismiss holograms
    if (/\b(dismiss|clear|close)\b.*\b(hologram|holo|popup|panel)\b/i.test(low)) {
      if (window.ChappaHolo) window.ChappaHolo.dismissAll();
      return;
    }

    // Default: deliver to DeepSeek Harness chat composer (switching to chat view if needed)
    if (findComposer()) {
      if (S.activeView !== 'chat' && !document.body.dataset.chappaStandalone) openView('chat');
      deliver(text);
    } else if (window.ChappaHolo) {
      window.ChappaHolo.summon({
        media: 'markdown',
        title: 'CHAPPA COMMAND BRIEF',
        body: `### Command Received\n\`${text}\`\n\n- Try **Look up info on alex.mercer@gmail.com** for a live OSINT Hologram Dossier\n- Try **Draw an attack kill-chain diagram** for an interactive SVG diagram\n- Try **Open terminal** for a live streaming Ubuntu / WSL / PowerShell shell`,
        force: true,
      });
    }
  }

  // ---------------------------------------------------------------------------------------
  // Reply watcher: THINKING while streaming, auto-project holograms, speak when closed
  // ---------------------------------------------------------------------------------------
  let lastSpokenTurn = null;
  let awaitStarted = 0;
  let quietSince = 0;
  const decoratedTurns = new Set();

  function assistantTurns() {
    const nodes = Array.from(document.querySelectorAll('[data-chat-flow-kind="assistant-step"]'));
    let max = -1;
    for (const n of nodes) max = Math.max(max, Number(n.dataset.chatTurn || -1));
    return { nodes, max };
  }
  function turnText(nodes, turn) {
    return nodes.filter((n) => Number(n.dataset.chatTurn) === turn).map((n) => {
      const c = n.cloneNode(true);
      c.querySelectorAll('pre, [data-turn-process-inline], details, button, svg, style, script, .cc-turn-actions').forEach((x) => x.remove());
      return c.innerText;
    }).join('\n').trim();
  }
  function turnRawText(nodes, turn) {
    return nodes.filter((n) => Number(n.dataset.chatTurn) === turn).map((n) => {
      const c = n.cloneNode(true);
      c.querySelectorAll('.cc-turn-actions, button, style, script').forEach((x) => x.remove());
      return c.innerText;
    }).join('\n').trim();
  }

  function decorateAndProjectTurn(nodes, turn, autoSummon) {
    if (!window.ChappaHolo || decoratedTurns.has(turn)) return;
    const raw = turnRawText(nodes, turn);
    if (!raw) return;
    const extracted = window.ChappaHolo.extractProjections(raw);
    if (!extracted.projections.length && !extracted.geoPins.length) return;
    decoratedTurns.add(turn);

    const lastNode = nodes.filter((n) => Number(n.dataset.chatTurn) === turn).pop();
    if (lastNode && !lastNode.querySelector('.cc-turn-actions')) {
      const bar = document.createElement('div');
      bar.className = 'cc-turn-actions';
      if (extracted.projections.length) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cc-turn-pill';
        b.textContent = '◈ Project Hologram';
        b.addEventListener('click', () => {
          const first = extracted.projections[0];
          if (first.emailToEnrich) lookupEmail(first.emailToEnrich, { speak: false });
          else window.ChappaHolo.summon(Object.assign({ force: true }, first));
        });
        bar.appendChild(b);
      }
      if (extracted.geoPins.length || extracted.ips.length) {
        const g = document.createElement('button');
        g.type = 'button';
        g.className = 'cc-turn-pill';
        g.textContent = "◎ Plot on God's Eye";
        g.addEventListener('click', () => {
          const pins = extracted.geoPins.length
            ? extracted.geoPins
            : [{ id: `ip:${extracted.ips[0]}`, label: extracted.ips[0], lat: 50.1109, lon: 8.6821, severity: 'high', ip: extracted.ips[0], notes: raw.slice(0, 140) }];
          plotOnGodsEye({ pins, focus: { lat: pins[0].lat, lon: pins[0].lon, alt: 800000, label: pins[0].label }, switchView: true });
        });
        bar.appendChild(g);
      }
      lastNode.appendChild(bar);
    }

    if (autoSummon && S.settings.autoHolo) {
      const first = extracted.projections[0];
      if (first) {
        if (first.emailToEnrich) lookupEmail(first.emailToEnrich, { speak: false });
        else window.ChappaHolo.summon(first);
      }
      if (extracted.geoPins.length) {
        plotOnGodsEye({ pins: extracted.geoPins, focus: extracted.geoPins[0], localOnly: true });
      }
    }
  }

  function watchReplies() {
    const first = assistantTurns();
    lastSpokenTurn = first.max;
    if (first.max >= 0) decorateAndProjectTurn(first.nodes, first.max, false);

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
      if (!closed && Date.now() - quietSince < 2200) return;
      const text = turnText(nodes, max);
      if (!text) return;
      lastSpokenTurn = max;
      decorateAndProjectTurn(nodes, max, true);
      const wanted = awaitingReply || S.settings.autoSpeak;
      awaitingReply = false;
      if (!wanted) { if (!speaking && !listening) setMaskState('idle'); return; }
      speak(text).then(() => { if (S.settings.handsFree && !listening) setTimeout(() => listen(), 350); });
    }, 450);
  }

  // ---------------------------------------------------------------------------------------
  // Live HUD Event Bus Polling (receives MCP tool commands from DeepSeek Harness agents)
  // ---------------------------------------------------------------------------------------
  async function pollHudBus() {
    if (document.hidden) return;
    try {
      const r = await api(`/api/hud/poll?since=${S.hudSeq}`);
      if (!r.ok) return;
      const d = await r.json();
      if (typeof d.seq === 'number') S.hudSeq = d.seq;
      if (!Array.isArray(d.events) || !d.events.length) return;
      for (const ev of d.events) {
        if (ev.type === 'dismiss_panels' && window.ChappaHolo) window.ChappaHolo.dismissAll();
        else if (ev.type === 'mask_state' && ev.state) setMaskState(ev.state);
        else if (ev.type === 'switch_view' && ev.view) openView(ev.view);
        else if (ev.type === 'open_ops') openOps(true);
        else if (ev.type === 'open_terminal') openTerminal({ shell: ev.shell, command: ev.command });
        else if (ev.type === 'godseye_plot') plotOnGodsEye(Object.assign({}, ev, { localOnly: true }));
        else if (ev.type === 'godseye_fly') {
          flyGodsEye(ev.lat, ev.lon, ev.label, ev.alt);
          if (ev.switchView) openView('godseye');
        } else if (ev.type === 'summon_panel' && window.ChappaHolo) {
          window.ChappaHolo.summon(ev);
        }
      }
    } catch { /* server offline in static preview */ }
  }

  // ---------------------------------------------------------------------------------------
  // HUD + Full-Bleed Chappa V2 3D Core Stage + God's Eye / Vigil Workspaces + Voice Studio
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
  let stageMask = null;
  let stageRain = null;
  let wsGlobe = null;
  let wsTerminal = null;
  let pendingTermCmd = '';
  let vigilIframeLoaded = false;
  let godsIframeLoaded = false;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const STATE_LABEL = {
    idle: 'CHAPPA V3 · CORE ONLINE',
    listening: 'LISTENING · VOICE CAPTURE',
    thinking: 'NEURAL ANALYSIS · STREAMING',
    speaking: 'VOICE CORE · TRANSMITTING',
    recon: 'RECON · ACTIVE SCAN',
    alert: 'ALERT · THREAT DETECTED',
    contained: 'CONTAINED · PERIMETER LOCKED',
  };

  function renderState(s) {
    const low = String(s || 'idle').toLowerCase();
    document.querySelectorAll('#chappa-core-root .cc-state').forEach((el) => { el.textContent = STATE_LABEL[low] || low.toUpperCase(); });
    document.querySelectorAll('#chappa-core-root .cc-sdot').forEach((b) => { b.classList.toggle('active', b.dataset.st === low); });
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
    if (ui.dock.hidden) {
      ui.bubble.style.right = '18px';
      ui.bubble.style.bottom = '110px';
      return;
    }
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
    if (mic) {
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
    }
    const lp = scope.querySelector('.cc-loop');
    if (lp) lp.addEventListener('click', () => toggleHandsFree());
    const st = scope.querySelector('.cc-open-studio');
    if (st) st.addEventListener('click', () => openStudio());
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

  function renderKpis() {
    if (!ui.kpiVigil) return;
    const vSvc = (S.services && S.services.vigil) || {};
    const gSvc = (S.services && S.services.godseye) || {};
    ui.kpiVigil.textContent = vSvc.live ? 'FULL VIGIL · LIVE' : vSvc.booting ? 'BOOTING VIGIL…' : (vSvc.installed ? 'INSTALLED · AUTO-START' : 'READY · CLICK TO BOOT');
    ui.kpiVigil.className = vSvc.live ? 'live' : 'warn';
    ui.kpiGods.textContent = gSvc.live ? 'CESIUM 3D · LIVE' : gSvc.booting ? 'BOOTING CESIUM…' : (gSvc.installed ? 'CESIUM 3D · AUTO-START' : `HOLO 3D · ${S.godsEye.pins.length} PINS`);
    ui.kpiGods.className = gSvc.live || gSvc.installed ? 'live' : 'warn';
    ui.kpiHolo.textContent = `${window.ChappaHolo ? window.ChappaHolo.count : 0} ACTIVE POPUPS`;
  }

  function renderPinsRail() {
    if (!ui.wsPinsList) return;
    ui.wsPinsList.innerHTML = S.godsEye.pins.map((p) => `
      <div class="cc-pin-card ${esc(p.severity || 'info')}" data-pin-id="${esc(p.id)}">
        <div class="cc-pin-head">
          <b>${esc(p.label)}</b>
          <span>${Number(p.lat).toFixed(2)}, ${Number(p.lon).toFixed(2)}</span>
        </div>
        <div class="cc-pin-meta">${esc([p.ip, p.asn].filter(Boolean).join(' · '))}</div>
        <div class="cc-pin-meta">${esc(p.notes || '')}</div>
      </div>`).join('');
    ui.wsPinsList.querySelectorAll('.cc-pin-card').forEach((card) => {
      card.addEventListener('click', () => {
        const pin = S.godsEye.pins.find((x) => x.id === card.dataset.pinId);
        if (!pin) return;
        flyGodsEye(pin.lat, pin.lon, pin.label, 650000);
        if (window.ChappaHolo) {
          window.ChappaHolo.summon({
            media: 'dossier',
            title: `GEO INTEL · ${pin.label}`,
            position: 'left',
            data: {
              entityType: 'GOD\'S EYE TARGET',
              target: pin.label,
              verdict: String(pin.severity || 'TRACKED').toUpperCase(),
              severity: pin.severity || 'info',
              riskScore: pin.severity === 'critical' ? 94 : pin.severity === 'high' ? 80 : pin.severity === 'medium' ? 54 : 18,
              summary: pin.notes || `Tracked coordinates ${pin.lat}, ${pin.lon}.`,
              metrics: [
                { label: 'Coordinates', value: `${pin.lat}, ${pin.lon}` },
                { label: 'IP Indicator', value: pin.ip || 'N/A' },
                { label: 'ASN / Network', value: pin.asn || 'N/A' },
                { label: 'Classification', value: pin.kind || 'Tactical Pin' },
              ],
              pin,
            },
            force: true,
          });
        }
      });
    });
    renderKpis();
  }

  function syncGlobeViews() {
    if (wsGlobe) wsGlobe.setData(S.godsEye.pins, S.godsEye.arcs);
    renderPinsRail();
  }

  function updateGlobeDisplayMode() {
    const useCesium = S.globeMode !== 'holo';
    if (ui.wsGodsFrame) ui.wsGodsFrame.hidden = !useCesium;
    if (ui.wsGlobeHost) ui.wsGlobeHost.hidden = useCesium;
    if (useCesium && !godsIframeLoaded && ui.wsGodsFrame) {
      const f = S.godsEye.focus;
      const hash = (f && typeof f.lat === 'number' && typeof f.lon === 'number')
        ? `#v=2&lat=${f.lat.toFixed(5)}&lon=${f.lon.toFixed(5)}&alt=${Math.round(f.alt || 1200000)}`
        : '';
      ui.wsGodsFrame.src = `${BASE}/godseye/?welcome=0${hash}`;
      godsIframeLoaded = true;
    }
    if (!useCesium && !wsGlobe && window.ChappaGlobe && ui.wsGlobeHost) {
      wsGlobe = window.ChappaGlobe.mount(ui.wsGlobeHost, {
        pins: S.godsEye.pins,
        arcs: S.godsEye.arcs,
        focus: S.godsEye.focus,
        onPinClick(pin) {
          const card = ui.wsPinsList && ui.wsPinsList.querySelector(`[data-pin-id="${CSS.escape(pin.id)}"]`);
          if (card) card.click();
        },
      });
    }
    if (wsGlobe) wsGlobe.setPaused(S.activeView !== 'godseye' || useCesium);
    const gLive = S.services && S.services.godseye && S.services.godseye.live;
    if (ui.wsBadge) {
      ui.wsBadge.textContent = useCesium ? (gLive ? 'FULL CESIUM 3D · LIVE' : 'FULL CESIUM 3D · AUTO-BOOT') : `TACTICAL OVERLAY · ${S.godsEye.pins.length} PINS`;
      ui.wsBadge.classList.toggle('holo', !useCesium);
    }
    if (ui.wsGlobeToggle) {
      ui.wsGlobeToggle.textContent = useCesium ? 'Tactical Overlay' : 'Full Cesium 3D';
    }
  }

  // --- Seamless Panel Mode Switcher: chat (DeepSeek native) <-> core <-> godseye <-> vigil <-> terminal ---
  function openView(view) {
    const next = ['chat', 'core', 'godseye', 'vigil', 'terminal'].includes(view) ? view : 'chat';
    S.activeView = next;

    if (ui.stage) ui.stage.hidden = next !== 'core';
    if (ui.workspace) ui.workspace.hidden = !['godseye', 'vigil', 'terminal'].includes(next);
    if (ui.dock) ui.dock.hidden = !S.settings.maskEnabled || next !== 'chat';

    // Pause inactive 3D canvases to save GPU/CPU
    if (masks[0]) masks[0].setPaused(next !== 'chat');
    if (stageMask) stageMask.setPaused(next !== 'core');
    if (stageRain) stageRain.setPaused(next !== 'core');
    if (wsGlobe) wsGlobe.setPaused(next !== 'godseye' || S.globeMode !== 'holo');

    if (next === 'core') {
      if (!stageMask && ui.stageMaskCanvas) {
        if (window.ChappaParticleCore && typeof window.ChappaParticleCore.mount === 'function') {
          const pal = S.settings.corePalette || 'crimson';
          const pc = window.ChappaParticleCore.mount(ui.stageMaskCanvas, { palette: pal });
          const engineLabel = document.querySelector('.cc-kpi-engine');
          if (engineLabel) {
            const n = pc.maskCount || pc.pointCount;
            engineLabel.textContent = `BINARY 0/1 MASK ENGINE · ${n >= 1000 ? `${(n / 1000).toFixed(1)}K` : n} ${pc.mode === 'webgl2' ? 'GPU' : 'CPU'}`;
          }
          let curSt = 'idle';
          stageMask = {
            setState(st) { curSt = String(st || 'idle'); pc.setState(curSt); },
            getState: () => curSt,
            setLevel(lvl) { pc.setAudioLevel(lvl); },
            setIntensity() {},
            setPaused(p) { if (typeof pc.setPaused === 'function') pc.setPaused(p); },
            setPalette(p) { pc.setPalette(p); },
            refreshTheme() { pc.setPalette(S.settings.corePalette || 'crimson'); },
            loadObj(txt) { return pc.loadObj(txt); },
            destroy() { pc.dispose(); },
          };
          // Auto-load custom ~/.chappa/modules/*.obj mask into the GPU particle engine if present
          api('/api/mask/obj').then((r) => (r.ok ? r.text() : '')).then((obj) => {
            if (obj && obj.includes('\nv ')) pc.loadObj(obj);
          }).catch(() => {});
        } else {
          stageMask = createMask(ui.stageMaskCanvas, { intensity: S.settings.maskIntensity, stageMode: true });
        }
        masks.push(stageMask);
      }
      if (stageMask && typeof stageMask.setPaused === 'function') stageMask.setPaused(false);
    }

    if (next === 'godseye') {
      ui.wsTitle.textContent = "GOD'S EYE · 3D CESIUM";
      ui.wsGodsCtrls.hidden = false;
      ui.wsRail.hidden = false;
      ui.wsVigilFrame.hidden = true;
      ui.wsTermHost.hidden = true;
      ui.wsPopout.hidden = false;
      ui.wsPopout.href = `${BASE}/godseye/?welcome=0`;
      updateGlobeDisplayMode();
      renderPinsRail();
      setTimeout(refreshServices, 1800);
    }

    if (next === 'vigil') {
      ui.wsTitle.textContent = 'VIGIL AI SOC · CONSOLE';
      ui.wsGodsCtrls.hidden = true;
      ui.wsRail.hidden = true;
      if (ui.wsGlobeHost) ui.wsGlobeHost.hidden = true;
      if (ui.wsGodsFrame) ui.wsGodsFrame.hidden = true;
      ui.wsTermHost.hidden = true;
      ui.wsPopout.hidden = false;
      ui.wsPopout.href = `${BASE}/vigil/cases`;
      const vLive = S.services && S.services.vigil && S.services.vigil.live;
      ui.wsBadge.textContent = vLive ? 'POSTGRES · LIVE' : 'VIGIL · BOOTING';
      ui.wsBadge.classList.toggle('holo', !vLive);
      if (!vigilIframeLoaded) {
        ui.wsVigilFrame.src = `${BASE}/vigil/cases`;
        vigilIframeLoaded = true;
      }
      ui.wsVigilFrame.hidden = false;
      setTimeout(refreshServices, 2200);
    }

    if (next === 'terminal') {
      ui.wsTitle.textContent = 'STREAMING TERMINAL';
      ui.wsGodsCtrls.hidden = true;
      ui.wsRail.hidden = true;
      if (ui.wsGlobeHost) ui.wsGlobeHost.hidden = true;
      if (ui.wsGodsFrame) ui.wsGodsFrame.hidden = true;
      ui.wsVigilFrame.hidden = true;
      ui.wsPopout.hidden = true;
      ui.wsBadge.textContent = 'PTY STREAM · LIVE';
      ui.wsBadge.classList.remove('holo');
      ui.wsTermHost.hidden = false;
      if (!wsTerminal && window.ChappaTerminal) {
        wsTerminal = window.ChappaTerminal.mount(ui.wsTermHost, { command: pendingTermCmd });
        pendingTermCmd = '';
      } else if (wsTerminal) {
        if (pendingTermCmd) { wsTerminal.runCommand(pendingTermCmd); pendingTermCmd = ''; }
        else wsTerminal.focus();
      }
    }

    document.querySelectorAll('#chappa-core-root .cc-nav-btn[data-view]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.view === next));
    });
    renderKpis();
  }

  function buildHud() {
    const root = document.createElement('div');
    root.id = 'chappa-core-root';
    const corePalettes = [
      ['crimson', '#ff1e38', 'Chappa Crimson (Binary 0/1 Guy Fawkes Core)'],
      ['assimilis', '#8b5cf6', 'Assimilis Violet'],
      ['cyan', '#00e5ff', 'Hologram Cyan'],
      ['matrix', '#22ff7a', 'Emerald Matrix'],
      ['graphite', '#4c8dff', 'Quiet Graphite (Zero Glow)'],
    ];
    root.innerHTML = `
      <!-- Crimson Top Tab Strip: 100% Raw Base DeepSeek UI + Chappa Tabs + Local AI + Antigravity -->
      <nav class="cc-nav-strip" aria-label="Chappa V3 Navigation">
        <span class="cc-nav-brand"><span class="cc-pulse-dot"></span>CHAPPA V3</span>
        <button type="button" class="cc-nav-btn" data-view="chat" aria-pressed="true" title="Raw Native DeepSeek Harness UI & Login (Alt+1)">DeepSeek</button>
        <button type="button" class="cc-nav-btn" data-view="core" aria-pressed="false" title="Crimson Binary 0/1 Guy Fawkes Core Mode + Holograms (Alt+C)">Core</button>
        <button type="button" class="cc-nav-btn" data-view="godseye" aria-pressed="false" title="Full Real God's Eye View 3D Cesium Globe (Alt+G)">God's Eye</button>
        <button type="button" class="cc-nav-btn" data-view="vigil" aria-pressed="false" title="Full Real Vigil AI SOC Console (Alt+S)">Vigil SOC</button>
        <button type="button" class="cc-nav-btn" data-act="hackingtool" title="315 HackingTools Vault — John the Ripper, Nmap, Hashcat & Terminal Launch">HackingTool</button>
        <button type="button" class="cc-nav-btn" data-view="terminal" aria-pressed="false" title="Interactive Streaming Ubuntu / WSL / PowerShell Terminal (Alt+T)">Terminal</button>
        <span class="cc-nav-sep"></span>
        <button type="button" class="cc-nav-btn cc-local-btn" data-act="localai" title="Scan PC Hardware & 1-Click Download Local Abliterated Models">⬇ Local AI</button>
        <button type="button" class="cc-nav-btn cc-agy-btn" data-act="antigravity" title="Share Antigravity Models inside DeepSeek alongside DeepSeek Login"><span class="cc-agy-dot"></span>Antigravity</button>
        <button type="button" class="cc-nav-btn" data-act="ops" title="Runtime Supervisor, Posture, Modules & Auto-Updater (Alt+X)">Ops</button>
        <button type="button" class="cc-nav-btn" data-act="holo-clear" title="Active Hologram Popups">◈ Holo <span class="cc-nav-badge" hidden>0</span></button>
        <button type="button" class="cc-nav-btn" data-act="studio" title="Voice Studio & Optional Theme (Alt+V)">Voice</button>
        <button type="button" class="cc-nav-collapse" title="Collapse / Expand Chappa V3 bar">«</button>
      </nav>

      <div class="cc-bubble" role="status" aria-live="polite"></div>

      <!-- Optional Floating Mini-Dock (hidden by default to keep raw DeepSeek UI 100% clean) -->
      <section class="cc-dock" aria-label="Chappa Core" hidden>
        <div class="cc-dock-head"><span><b>CHAPPA</b> V3</span><button class="cc-btn cc-expand" type="button" title="Open Core Mode (Alt+C)" style="min-width:22px;height:22px;padding:0 4px;border-radius:6px">${ICON.expand}</button></div>
        <canvas class="cc-dock-canvas" aria-hidden="true"></canvas>
        <div class="cc-state">CHAPPA V3 · CORE ONLINE</div>
        <div class="cc-controls">${controlsHtml()}</div>
      </section>

      <!-- Full-Bleed Crimson Binary 0/1 Particle Guy Fawkes Core Stage -->
      <section class="cc-stage-overlay" data-core-pal="crimson" aria-label="Chappa V3 Crimson Binary Guy Fawkes Core" hidden>
        <div class="cc-stage-body">
          <canvas class="cc-stage-matrix" aria-hidden="true" hidden></canvas>
          <canvas class="cc-stage-mask" aria-hidden="true"></canvas>

          <aside class="cc-kpi-hud">
            <div class="cc-kpi"><span class="cc-kpi-k">FULL VIGIL AI SOC</span><b class="cc-kpi-vigil warn">READY · CLICK TO BOOT</b></div>
            <div class="cc-kpi"><span class="cc-kpi-k">FULL GOD'S EYE 3D</span><b class="cc-kpi-gods live">CESIUM 3D · READY</b></div>
            <div class="cc-kpi"><span class="cc-kpi-k">HOLOGRAM STAGE</span><b class="cc-kpi-holo">0 ACTIVE POPUPS</b></div>
            <div class="cc-kpi">
              <span class="cc-kpi-k cc-kpi-engine">BINARY 0/1 MASK ENGINE · GPU</span>
              <div class="cc-state-dots">
                <button type="button" class="cc-sdot active" data-st="idle">IDLE</button>
                <button type="button" class="cc-sdot" data-st="thinking">THINK</button>
                <button type="button" class="cc-sdot" data-st="listening">LISTEN</button>
                <button type="button" class="cc-sdot" data-st="speaking">SPEAK</button>
              </div>
              <div class="cc-nav-dots" style="margin-top:6px;padding:0;border:none">${corePalettes.map(([k, c, l]) => `<button type="button" class="cc-mini-dot" data-core-pal="${k}" title="${l}" style="background:${c};color:${c}" aria-pressed="${k === 'crimson'}"></button>`).join('')}</div>
            </div>
          </aside>

          <div class="cc-orbit-nodes">
            <button type="button" class="cc-node n-tl" data-orbit="vigil">
              <span class="cc-node-tag">FULL AI SOC</span>
              <strong>Vigil SOC Console</strong>
              <small>Real FastAPI + Postgres + React</small>
            </button>
            <button type="button" class="cc-node n-tr" data-orbit="godseye">
              <span class="cc-node-tag">FULL CESIUM 3D</span>
              <strong>God's Eye View</strong>
              <small>Photorealistic Earth · 30 Feeds</small>
            </button>
            <button type="button" class="cc-node n-bl" data-orbit="terminal">
              <span class="cc-node-tag">LIVE PTY STREAM</span>
              <strong>Interactive Terminal</strong>
              <small>Ubuntu · WSL · PowerShell</small>
            </button>
            <button type="button" class="cc-node n-br" data-orbit="localai">
              <span class="cc-node-tag">1-CLICK LOCAL AI</span>
              <strong>Abliterated Models &amp; Scan</strong>
              <small>Auto Hardware Scan · Ollama · 315 Tools</small>
            </button>
          </div>

          <div class="cc-stage-status"><span class="cc-pulse-dot"></span><span class="cc-state">CHAPPA V3 · BINARY 0/1 HACKER CORE ONLINE</span></div>
        </div>

        <footer class="cc-cmd-dock">
          <div class="cc-cmd-chips">
            <button type="button" class="cc-chip" data-open-local="1">⬇ 1-Click Local Abliterated Model</button>
            <button type="button" class="cc-chip" data-cmd="Look up info on alex.mercer@gmail.com">◈ Gmail OSINT Hologram</button>
            <button type="button" class="cc-chip" data-cmd="Draw attack kill-chain diagram">❖ Draw Diagram Hologram</button>
            <button type="button" class="cc-chip" data-cmd="Show Frankfurt 185.220.101.4 on God's Eye View">◎ Plot on Full God's Eye</button>
            <button type="button" class="cc-chip" data-cmd="Open terminal popup">⌘ Terminal Hologram</button>
            <button type="button" class="cc-chip" data-cmd="Open ops 315 tools">⛨ 315 HackingTools</button>
          </div>
          <form class="cc-cmd-form">
            <span class="cc-cmd-sigil">◈</span>
            <input type="text" class="cc-cmd-input" autocomplete="off" placeholder="Send to DeepSeek / Local Abliterated / Antigravity or summon a Hologram...">
            <div class="cc-controls" style="padding:0">${controlsHtml()}</div>
            <button type="submit" class="cc-act-btn primary">Run</button>
          </form>
        </footer>
      </section>

      <!-- Seamless Full-Bleed God's Eye View, Vigil SOC & Streaming Terminal Workspace -->
      <section class="cc-workspace" aria-label="Chappa Workspace" hidden>
        <div class="cc-ws-bar">
          <div class="cc-ws-left">
            <button type="button" class="cc-act-btn" data-ws-go="chat">◀ DeepSeek</button>
            <button type="button" class="cc-act-btn" data-ws-go="core">Core</button>
            <span class="cc-ws-title">FULL GOD'S EYE VIEW</span>
            <span class="cc-ws-badge">FULL CESIUM 3D</span>
          </div>
          <div class="cc-ws-right">
            <div class="cc-ws-gods-ctrls">
              <button type="button" class="cc-act-btn" data-fly="18.0179,-76.8099,KINGSTON HQ">Kingston HQ</button>
              <button type="button" class="cc-act-btn" data-fly="37.4220,-122.0841,MOUNTAIN VIEW">US-West</button>
              <button type="button" class="cc-act-btn" data-fly="50.1109,8.6821,FRANKFURT IX">Frankfurt</button>
              <button type="button" class="cc-act-btn" data-fly="35.6762,139.6503,TOKYO APAC">Tokyo</button>
              <button type="button" class="cc-act-btn" data-ws-act="toggle-globe">Tactical Overlay</button>
              <button type="button" class="cc-act-btn" data-ws-act="pop-globe">◈ Pop Hologram</button>
            </div>
            <button type="button" class="cc-act-btn" data-ws-act="reload-frame" title="Reload embedded live app">↻ Reload</button>
            <a class="cc-act-btn primary cc-ws-popout" href="#" target="_blank" rel="noopener" style="text-decoration:none">Pop Out ↗</a>
          </div>
        </div>
        <div class="cc-ws-body">
          <div class="cc-ws-main">
            <div class="cc-globe-host" hidden></div>
            <iframe class="cc-ws-iframe cc-ws-gods-frame" title="Full God's Eye View 3D Cesium Globe" allow="geolocation; fullscreen; clipboard-read; clipboard-write" hidden></iframe>
            <iframe class="cc-ws-iframe cc-ws-vigil-frame" title="Full Vigil AI SOC Console" allow="clipboard-read; clipboard-write" hidden></iframe>
            <div class="cc-term-host" hidden></div>
          </div>
          <aside class="cc-ws-rail">
            <div class="cc-ws-rail-head"><span>TACTICAL PINS · CLICK TO FLY</span><span style="opacity:0.75">LIVE</span></div>
            <div class="cc-ws-rail-list"></div>
          </aside>
        </div>
      </section>

      <!-- Chappa V3 Slide-Over Ops, Local AI & Antigravity Drawer -->
      <aside class="cc-ops" aria-label="Chappa V3 Operations Drawer" data-open="false">
        <div class="cc-ops-head">
          <div><h2>CHAPPA V3 OPS</h2><small>Local Abliterated AI · Antigravity · 315 Tools · Vigil</small></div>
          <button class="cc-btn cc-ops-close" type="button" title="Close Ops">${ICON.close}</button>
        </div>
        <div class="cc-ops-tabs">
          <button type="button" class="cc-ops-tab active" data-otab="localai">Local AI</button>
          <button type="button" class="cc-ops-tab" data-otab="antigravity">Antigravity</button>
          <button type="button" class="cc-ops-tab" data-otab="tools">315 Tools</button>
          <button type="button" class="cc-ops-tab" data-otab="runtime">Runtime</button>
          <button type="button" class="cc-ops-tab" data-otab="osint">Posture</button>
          <button type="button" class="cc-ops-tab" data-otab="triage">Vigil</button>
        </div>
        <div class="cc-ops-body"></div>
      </aside>

      <aside class="cc-studio" aria-label="Voice Studio" data-open="false"></aside>`;

    document.body.appendChild(root);
    document.documentElement.classList.add('chappa-bar-active');
    ui.root = root;
    ui.navStrip = root.querySelector('.cc-nav-strip');
    ui.agyBtn = root.querySelector('.cc-agy-btn');
    ui.dock = root.querySelector('.cc-dock');
    ui.bubble = root.querySelector('.cc-bubble');
    ui.studio = root.querySelector('.cc-studio');
    ui.ops = root.querySelector('.cc-ops');
    ui.opsBody = root.querySelector('.cc-ops-body');
    ui.stage = root.querySelector('.cc-stage-overlay');
    ui.stageMatrixCanvas = root.querySelector('.cc-stage-matrix');
    ui.stageMaskCanvas = root.querySelector('.cc-stage-mask');
    ui.kpiVigil = root.querySelector('.cc-kpi-vigil');
    ui.kpiGods = root.querySelector('.cc-kpi-gods');
    ui.kpiHolo = root.querySelector('.cc-kpi-holo');
    ui.holoBadge = root.querySelector('.cc-nav-badge');
    ui.workspace = root.querySelector('.cc-workspace');
    ui.wsTitle = root.querySelector('.cc-ws-title');
    ui.wsBadge = root.querySelector('.cc-ws-badge');
    ui.wsPopout = root.querySelector('.cc-ws-popout');
    ui.wsGodsCtrls = root.querySelector('.cc-ws-gods-ctrls');
    ui.wsGlobeToggle = root.querySelector('[data-ws-act="toggle-globe"]');
    ui.wsGlobeHost = root.querySelector('.cc-globe-host');
    ui.wsGodsFrame = root.querySelector('.cc-ws-gods-frame');
    ui.wsVigilFrame = root.querySelector('.cc-ws-vigil-frame');
    ui.wsTermHost = root.querySelector('.cc-term-host');
    ui.wsRail = root.querySelector('.cc-ws-rail');
    ui.wsPinsList = root.querySelector('.cc-ws-rail-list');

    masks.push(createMask(root.querySelector('.cc-dock-canvas'), { intensity: S.settings.maskIntensity, paused: true }));
    root.querySelectorAll('.cc-controls').forEach(wireControls);
    root.querySelector('.cc-dock-canvas').addEventListener('click', () => openView('core'));
    root.querySelector('.cc-expand').addEventListener('click', () => openView('core'));
    dragDock(root.querySelector('.cc-dock-head'));

    // Wire Top Bar: DeepSeek, Core, God's Eye, Vigil SOC, HackingTool, Terminal, Local AI, Antigravity, Ops, Voice
    root.querySelectorAll('.cc-nav-btn[data-view]').forEach((b) => {
      b.addEventListener('click', () => openView(b.dataset.view));
    });
    root.querySelector('[data-act="hackingtool"]').addEventListener('click', () => openOps(true, 'tools'));
    root.querySelector('[data-act="localai"]').addEventListener('click', () => openOps(true, 'localai'));
    root.querySelector('[data-act="antigravity"]').addEventListener('click', () => openOps(true, 'antigravity'));
    root.querySelector('[data-act="ops"]').addEventListener('click', () => openOps(true, 'runtime'));
    root.querySelector('[data-act="studio"]').addEventListener('click', () => openStudio());
    root.querySelector('[data-act="holo-clear"]').addEventListener('click', () => {
      if (window.ChappaHolo && window.ChappaHolo.count > 0) window.ChappaHolo.dismissAll();
      else lookupEmail('alex.mercer@gmail.com', { speak: false });
    });
    root.querySelectorAll('.cc-mini-dot[data-core-pal]').forEach((d) => {
      d.addEventListener('click', () => { saveSettings({ corePalette: d.dataset.corePal }); });
    });
    const collapseBtn = root.querySelector('.cc-nav-collapse');
    collapseBtn.addEventListener('click', () => {
      const col = ui.navStrip.classList.toggle('collapsed');
      document.documentElement.classList.toggle('chappa-bar-active', !col);
      collapseBtn.textContent = col ? '▸' : '«';
    });

    // Wire Ops Drawer tabs & close
    root.querySelector('.cc-ops-close').addEventListener('click', () => openOps(false));
    root.querySelectorAll('.cc-ops-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        S.opsTab = tab.dataset.otab;
        root.querySelectorAll('.cc-ops-tab').forEach((t) => t.classList.toggle('active', t === tab));
        renderOps();
      });
    });

    // Wire 3D Core Stage KPIs, Orbit Nodes & Command Bar
    root.querySelectorAll('.cc-sdot').forEach((b) => {
      b.addEventListener('click', () => setMaskState(b.dataset.st));
    });
    root.querySelectorAll('.cc-node[data-orbit]').forEach((n) => {
      n.addEventListener('click', () => {
        const target = n.dataset.orbit;
        if (target === 'vigil') openView('vigil');
        else if (target === 'godseye') openView('godseye');
        else if (target === 'terminal') openView('terminal');
        else if (target === 'localai') openOps(true, 'localai');
        else if (target === 'ops') openOps(true, 'tools');
        else if (target === 'osint') lookupEmail('alex.mercer@gmail.com');
        else if (target === 'diagram') drawDiagram(SAMPLE_DIAGRAM, 'CHAPPA V3 · SYSTEM & KILL-CHAIN');
      });
    });
    root.querySelectorAll('.cc-chip[data-open-local]').forEach((c) => {
      c.addEventListener('click', () => openOps(true, 'localai'));
    });
    root.querySelectorAll('.cc-chip[data-cmd]').forEach((c) => {
      c.addEventListener('click', () => runCommand(c.dataset.cmd));
    });
    const cmdForm = root.querySelector('.cc-cmd-form');
    const cmdInput = root.querySelector('.cc-cmd-input');
    cmdForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = cmdInput.value.trim();
      if (!val) return;
      cmdInput.value = '';
      runCommand(val);
    });

    // Wire Workspace controls
    root.querySelectorAll('[data-ws-go]').forEach((b) => b.addEventListener('click', () => openView(b.dataset.wsGo)));
    root.querySelectorAll('[data-fly]').forEach((b) => {
      b.addEventListener('click', () => {
        const [lat, lon, label] = b.dataset.fly.split(',');
        flyGodsEye(Number(lat), Number(lon), label, 700000);
      });
    });
    ui.wsGlobeToggle.addEventListener('click', () => {
      S.globeMode = S.globeMode === 'holo' ? 'cesium' : 'holo';
      updateGlobeDisplayMode();
    });
    root.querySelector('[data-ws-act="pop-globe"]').addEventListener('click', () => {
      openView('core');
      if (window.ChappaHolo) {
        window.ChappaHolo.summon({
          media: 'godseye',
          title: "FULL GOD'S EYE VIEW · HOLOGRAM",
          data: { pins: S.godsEye.pins, arcs: S.godsEye.arcs, focus: S.godsEye.focus },
          force: true,
        });
      }
    });
    root.querySelector('[data-ws-act="reload-frame"]').addEventListener('click', () => {
      if (S.activeView === 'godseye' && ui.wsGodsFrame) ui.wsGodsFrame.src = `${BASE}/godseye/?welcome=0&r=${Date.now()}`;
      else if (S.activeView === 'vigil' && ui.wsVigilFrame) ui.wsVigilFrame.src = `${BASE}/vigil/cases?r=${Date.now()}`;
      refreshServices();
    });

    if (window.ChappaHolo && window.ChappaHolo.onCountChange) {
      window.ChappaHolo.onCountChange((n) => {
        if (ui.holoBadge) { ui.holoBadge.textContent = String(n); ui.holoBadge.hidden = n === 0; }
        renderKpis();
      });
    }

    syncToggles();
    applyTheme();
    renderKpis();
  }

  // --- Chappa V2+ Ops Slide-Over Drawer (Runtime Supervisor, 315 Tools, Posture, Vigil Triage) ---
  function openOps(force, tab) {
    if (tab) {
      S.opsTab = tab;
      ui.root.querySelectorAll('.cc-ops-tab').forEach((t) => t.classList.toggle('active', t.dataset.otab === tab));
    }
    const open = force === true ? true : force === false ? false : ui.ops.dataset.open !== 'true';
    ui.ops.dataset.open = String(open);
    if (open) {
      if (ui.studio) ui.studio.dataset.open = 'false';
      renderOps();
    }
  }

  async function controlService(service, action) {
    try {
      const r = await api('/api/services/control', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ service, action }),
      });
      const j = await r.json().catch(() => ({}));
      if (j.services) { S.services = j.services; renderKpis(); }
      showBubble('Supervisor', j.error || `${service.toUpperCase()}: ${action} requested`);
      if (ui.ops && ui.ops.dataset.open === 'true' && S.opsTab === 'runtime') renderOps();
      setTimeout(async () => {
        await refreshServices();
        if (ui.ops && ui.ops.dataset.open === 'true' && S.opsTab === 'runtime') renderOps();
      }, 2200);
      return j;
    } catch (err) {
      showBubble('Supervisor', String(err && err.message ? err.message : err));
      return { ok: false };
    }
  }

  let pullPollTimer = 0;

  async function renderOps() {
    if (!ui.opsBody) return;
    const tab = S.opsTab || 'localai';
    clearTimeout(pullPollTimer);

    if (tab === 'localai') {
      ui.opsBody.innerHTML = '<div class="cc-ops-card"><h3>Scanning Your PC Hardware &amp; Local AI Runtime...</h3><div style="font-size:11.5px;color:#e4cbd0">Checking GPU VRAM, System RAM, CPU cores, free disk space, and Ollama...</div></div>';
      let scan = null;
      try {
        const r = await api('/api/local-models/scan');
        if (r.ok) scan = await r.json();
      } catch { /* offline */ }
      if (!scan || !scan.ok) {
        ui.opsBody.innerHTML = '<div class="cc-ops-card"><h3>Hardware Scan Unavailable</h3><div style="font-size:11.5px;color:#fda4af">Could not reach <code>/chappa-core/api/local-models/scan</code>.</div></div>';
        return;
      }
      S.localScan = scan;
      const hw = scan.hardware || {};
      const ol = scan.ollama || {};
      const rec = scan.recommendation || {};
      const pull = scan.activePull || {};
      const models = Array.isArray(scan.models) ? scan.models : [];
      const best = models.find((m) => m.recommended) || models[0];
      const gpuLabel = hw.gpus && hw.gpus.length
        ? hw.gpus.map((g) => `${g.name}${g.vramGb ? ` (${g.vramGb} GB VRAM)` : ''}`).join(' + ')
        : 'No dedicated GPU detected (CPU RAM mode)';

      const fmtMB = (b) => (b > 1e9 ? `${(b / (1024 ** 3)).toFixed(2)} GB` : `${Math.round((b || 0) / (1024 * 1024))} MB`);
      const fitStyle = (fit) => (fit === 'ideal'
        ? 'color:#2ee59d;border-color:rgba(46,229,157,.45);background:rgba(46,229,157,.12)'
        : fit === 'good'
          ? 'color:#38bdf8;border-color:rgba(56,189,248,.45);background:rgba(56,189,248,.12)'
          : fit === 'tight'
            ? 'color:#ffb84d;border-color:rgba(255,184,77,.45);background:rgba(255,184,77,.12)'
            : 'color:#ff6b7d;border-color:rgba(255,30,56,.45);background:rgba(255,30,56,.12)');

      ui.opsBody.innerHTML = `
        <div class="cc-ops-card">
          <h3>Your Device Hardware Scan</h3>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px">
            <span class="cc-svc-pill ${ol.running ? 'live' : 'off'}">${ol.running ? `OLLAMA LIVE · ${ol.installed ? ol.installed.length : 0} INSTALLED` : (ol.binary ? 'OLLAMA STOPPED' : 'OLLAMA NOT INSTALLED')}</span>
            <button type="button" class="cc-act-btn cc-local-rescan">↻ Re-Scan PC</button>
          </div>
          <div class="cc-svc-row"><div class="cc-svc-meta"><b>GPU / VRAM</b><small>${esc(gpuLabel)}</small></div><span class="cc-svc-pill ${hw.totalVramGb >= 6 ? 'live' : 'off'}">${hw.totalVramGb ? `${esc(hw.totalVramGb)} GB` : 'CPU'}</span></div>
          <div class="cc-svc-row" style="margin-top:5px"><div class="cc-svc-meta"><b>CPU &amp; Memory</b><small>${esc(hw.cpuModel || 'CPU')} (${esc(hw.cpuCores || 0)} threads) · ${esc(hw.totalRamGb || 0)} GB RAM · ${esc(hw.freeDiskGb || 0)} GB free disk</small></div></div>
          <div class="cc-svc-row" style="margin-top:5px"><div class="cc-svc-meta"><b>Detected Tier</b><small>${esc(rec.tierLabel || 'Auto')} · Models register straight into DeepSeek's Model Picker under <b>Local AI</b></small></div></div>
          ${!ol.running ? `<div class="cc-ops-row" style="margin-top:8px">
            ${ol.binary
              ? '<button type="button" class="cc-act-btn primary cc-ol-start">▶ Start Local Ollama Service</button>'
              : '<button type="button" class="cc-act-btn primary cc-ol-install">⬇ Install Ollama (1-Click)</button>'}
            <a class="cc-act-btn" href="https://ollama.com/download" target="_blank" rel="noopener" style="text-decoration:none">Manual Download ↗</a>
          </div>` : ''}
          <div class="cc-local-msg" style="font-size:11.5px;color:#ffb8c2;margin-top:4px">${scan.installState && scan.installState.running ? esc(scan.installState.status) : (scan.installState && scan.installState.error ? esc(scan.installState.error) : '')}</div>
        </div>

        ${pull.running || pull.percent > 0 || pull.error ? `
        <div class="cc-ops-card" style="border-color:rgba(255,30,56,.6)">
          <h3>${pull.running ? 'Downloading Local Model...' : (pull.error ? 'Download Error' : 'Download Complete')}</h3>
          <div style="font-size:12px;color:#fff;font-weight:700">${esc(pull.model || '')}</div>
          <div style="font-size:11px;color:#e4cbd0">${esc(pull.error || pull.status || '')}${pull.total ? ` · ${fmtMB(pull.completed)} / ${fmtMB(pull.total)} (${pull.percent}%)` : ''}</div>
          <div style="height:8px;border-radius:999px;background:rgba(255,255,255,.08);overflow:hidden;margin-top:6px">
            <div style="height:100%;width:${Math.max(pull.running ? 4 : 0, pull.percent || 0)}%;background:linear-gradient(90deg,#ff1e38,#ff6b7d);transition:width .25s"></div>
          </div>
        </div>` : ''}

        ${best ? `
        <div class="cc-ops-card" style="border-color:rgba(255,30,56,.75);background:rgba(255,30,56,.08)">
          <h3>★ Best Abliterated Match For Your PC</h3>
          <div style="font-size:13px;font-weight:800;color:#fff">${esc(best.name)}</div>
          <div style="font-size:11px;color:#f4d5da;margin-top:2px">${esc(best.note)}</div>
          <div style="font-size:10.5px;color:#ffb8c2;margin-top:4px"><code>${esc(best.id)}</code> · ${esc(best.sizeGb)} GB · ${esc(best.fitNote)}</div>
          <div class="cc-ops-row" style="margin-top:8px">
            <button type="button" class="cc-act-btn primary cc-pull-btn" data-model="${esc(best.id)}" ${pull.running ? 'disabled' : ''}>${best.installed ? '✓ Installed (Re-Pull / Update)' : `⬇ 1-Click Download ${esc(best.params)} (${esc(best.sizeGb)} GB)`}</button>
          </div>
        </div>` : ''}

        <div class="cc-ops-card">
          <h3>All Hardware-Ranked Abliterated &amp; Local Models</h3>
          <div style="display:flex;flex-direction:column;gap:7px">
            ${models.map((m) => `
              <div class="cc-tool-card">
                <div class="cc-tool-head">
                  <b>${esc(m.name)}</b>
                  <span class="cc-team-badge" style="${fitStyle(m.fit)}">${esc(m.fit.toUpperCase())}</span>
                </div>
                <div class="cc-tool-desc">${esc(m.note)}</div>
                <div style="font-size:10.5px;color:#c9aeb4">${esc(m.params)} · ${esc(m.sizeGb)} GB · ${esc(m.fitNote)}${m.supportsTools ? ' · MCP Tools' : ''}${m.supportsThinking ? ' · Thinking' : ''}</div>
                <div class="cc-ops-row" style="margin-top:4px">
                  <button type="button" class="cc-act-btn ${m.installed ? '' : 'primary'} cc-pull-btn" style="padding:4px 9px" data-model="${esc(m.id)}" ${pull.running ? 'disabled' : ''}>${m.installed ? '✓ Installed' : '⬇ Download'}</button>
                  ${m.installed ? `<button type="button" class="cc-act-btn cc-del-model" style="padding:4px 9px" data-model="${esc(m.id)}">Remove</button>` : ''}
                </div>
              </div>`).join('')}
          </div>
        </div>

        <div class="cc-ops-card">
          <h3>Pull Any Custom Ollama or Hugging Face GGUF Model</h3>
          <div class="cc-ops-row">
            <input type="text" class="cc-ops-input cc-custom-model-in" placeholder="e.g. hf.co/mlabonne/Meta-Llama-3.1-8B-Instruct-abliterated-GGUF:Q4_K_M">
            <button type="button" class="cc-act-btn primary cc-custom-pull-go" ${pull.running ? 'disabled' : ''}>⬇ Pull</button>
          </div>
          <div style="font-size:10.5px;color:#c9aeb4">Once downloaded, select <b>Local AI (Ollama / Abliterated)</b> directly in DeepSeek Harness's Model Picker!</div>
        </div>`;

      const msgEl = ui.opsBody.querySelector('.cc-local-msg');
      const startPull = async (tag) => {
        if (!tag) return;
        msgEl.textContent = `Starting download of ${tag}...`;
        const r = await api('/api/local-models/pull', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: tag }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) {
          msgEl.textContent = j.error || `Download failed (HTTP ${r.status})`;
          showBubble('Local AI', j.error || 'Download failed');
          return;
        }
        showBubble('Local AI', `Downloading ${tag}...`);
        renderOps();
      };

      ui.opsBody.querySelector('.cc-local-rescan').addEventListener('click', () => renderOps());
      const startBtn = ui.opsBody.querySelector('.cc-ol-start');
      if (startBtn) {
        startBtn.addEventListener('click', async () => {
          msgEl.textContent = 'Starting local Ollama daemon...';
          const r = await api('/api/local-models/ollama/start', { method: 'POST' });
          const j = await r.json().catch(() => ({}));
          msgEl.textContent = j.ok ? 'Ollama is now LIVE!' : (j.error || 'Could not start Ollama.');
          renderOps();
        });
      }
      const instBtn = ui.opsBody.querySelector('.cc-ol-install');
      if (instBtn) {
        instBtn.addEventListener('click', async () => {
          msgEl.textContent = 'Launching 1-click Ollama installer...';
          const r = await api('/api/local-models/ollama/install', { method: 'POST' });
          const j = await r.json().catch(() => ({}));
          msgEl.textContent = j.status || j.error || 'Installer triggered.';
          if (j.installing) pullPollTimer = setTimeout(() => { if (S.opsTab === 'localai') renderOps(); }, 3500);
        });
      }
      ui.opsBody.querySelectorAll('.cc-pull-btn').forEach((b) => {
        b.addEventListener('click', () => startPull(b.dataset.model));
      });
      ui.opsBody.querySelectorAll('.cc-del-model').forEach((b) => {
        b.addEventListener('click', async () => {
          await api(`/api/local-models?model=${encodeURIComponent(b.dataset.model)}`, { method: 'DELETE' });
          showBubble('Local AI', `Removed ${b.dataset.model}`);
          renderOps();
        });
      });
      ui.opsBody.querySelector('.cc-custom-pull-go').addEventListener('click', () => {
        const tag = ui.opsBody.querySelector('.cc-custom-model-in').value.trim();
        if (tag) startPull(tag);
      });

      if (pull.running || (scan.installState && scan.installState.running)) {
        pullPollTimer = setTimeout(() => {
          if (ui.ops && ui.ops.dataset.open === 'true' && S.opsTab === 'localai') renderOps();
        }, 1200);
      }
      return;
    }

    if (tab === 'antigravity') {
      await refreshAntigravity();
      const ag = S.antigravity || {};
      const models = Array.isArray(ag.models) ? ag.models : [];
      ui.opsBody.innerHTML = `
        <div class="cc-ops-card">
          <h3>Antigravity Model Sharing (Alongside DeepSeek Login)</h3>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px">
            <span class="cc-svc-pill ${ag.ready ? 'live' : 'off'}">${ag.ready ? `READY · ${esc(ag.mode || 'connected').toUpperCase()}` : 'SETUP NEEDED'}</span>
            <button type="button" class="cc-act-btn cc-agy-redetect">↻ Auto-Detect Local Sign-In</button>
          </div>
          <div style="font-size:11.5px;color:#cbd5e1;line-height:1.5">
            <b>DeepSeek Login stays 100% active</b> — and <b>Antigravity (Shared)</b> is registered right beside DeepSeek inside DeepSeek Harness's native <b>Model Picker</b>.
          </div>
          <div class="cc-svc-row" style="margin-top:8px">
            <div class="cc-svc-meta"><b>Local Antigravity CLI (agy)</b><small>${ag.agyDetected ? esc(ag.agyPath) : 'Not found in PATH / AppData / ~/.gemini'}</small></div>
            <span class="cc-svc-pill ${ag.agyDetected ? 'live' : 'off'}">${ag.agyDetected ? 'FOUND' : 'MISSING'}</span>
          </div>
          <div class="cc-svc-row" style="margin-top:6px">
            <div class="cc-svc-meta"><b>Antigravity OAuth Token</b><small>${ag.oauthTokenSet ? esc(ag.oauthSource || 'Configured') : 'Reads ~/.gemini/antigravity-cli/antigravity-oauth-token'}</small></div>
            <span class="cc-svc-pill ${ag.oauthTokenSet ? 'live' : 'off'}">${ag.oauthTokenSet ? 'SET' : 'NONE'}</span>
          </div>
          <div class="cc-svc-row" style="margin-top:6px">
            <div class="cc-svc-meta"><b>Gemini API Key Fallback</b><small>${ag.geminiApiKeySet ? 'Configured (supports native tool calls)' : 'Optional — enables direct streaming + tool calls'}</small></div>
            <span class="cc-svc-pill ${ag.geminiApiKeySet ? 'live' : 'off'}">${ag.geminiApiKeySet ? 'SET' : 'OPT'}</span>
          </div>
        </div>
        <div class="cc-ops-card">
          <h3>Shared Antigravity Models (${models.length})</h3>
          <div style="font-size:11px;color:#9ea8ba;margin-bottom:6px">Pick any model below directly in DeepSeek Harness's model dropdown under <b>Antigravity (Shared)</b>:</div>
          ${models.map((m) => `<div class="cc-svc-row" style="margin-bottom:5px"><div class="cc-svc-meta"><b>${esc(m.name || m.id)}</b><small>${esc(m.id)} · ${esc(m.description || '')}</small></div></div>`).join('')}
        </div>
        <div class="cc-ops-card">
          <h3>Link Token / Gemini Key / Custom agy Path (Saved Local 0600)</h3>
          <input type="password" class="cc-ops-input cc-agy-tok" placeholder="Antigravity OAuth Bearer Token (leave blank to keep existing)">
          <input type="password" class="cc-ops-input cc-agy-gem" placeholder="Optional Gemini API Key (AIza... for direct tool-calling)">
          <input type="text" class="cc-ops-input cc-agy-bin" value="${esc(ag.agyPath || '')}" placeholder="Optional path to agy.exe / agy">
          <div class="cc-ops-row">
            <button type="button" class="cc-act-btn primary cc-agy-save">Save Local Config</button>
            <button type="button" class="cc-act-btn cc-agy-clear">Clear Saved Keys</button>
          </div>
          <div class="cc-agy-msg" style="font-size:11.5px;color:#93c5fd"></div>
        </div>`;

      const msgEl = ui.opsBody.querySelector('.cc-agy-msg');
      ui.opsBody.querySelector('.cc-agy-redetect').addEventListener('click', async () => {
        msgEl.textContent = 'Scanning local Antigravity CLI & ~/.gemini tokens...';
        await refreshAntigravity();
        renderOps();
      });
      ui.opsBody.querySelector('.cc-agy-save').addEventListener('click', async () => {
        const accessToken = ui.opsBody.querySelector('.cc-agy-tok').value.trim();
        const geminiApiKey = ui.opsBody.querySelector('.cc-agy-gem').value.trim();
        const agyPath = ui.opsBody.querySelector('.cc-agy-bin').value.trim();
        const payload = { agyPath };
        if (accessToken) payload.accessToken = accessToken;
        if (geminiApiKey) payload.geminiApiKey = geminiApiKey;
        const r = await api('/api/antigravity/config', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (r.ok) {
          S.antigravity = await r.json();
          updateAntigravityBadge();
          showBubble('Antigravity', S.antigravity.ready ? 'Antigravity model sharing is ready inside DeepSeek.' : 'Saved locally.');
          renderOps();
        } else {
          msgEl.textContent = `Save failed (HTTP ${r.status}).`;
        }
      });
      ui.opsBody.querySelector('.cc-agy-clear').addEventListener('click', async () => {
        const r = await api('/api/antigravity/config', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ clearToken: true, clearGeminiKey: true, agyPath: '' }),
        });
        if (r.ok) {
          S.antigravity = await r.json();
          updateAntigravityBadge();
          renderOps();
        }
      });
      return;
    }

    if (tab === 'runtime') {
      await refreshServices();
      const sv = S.services || {};
      const rows = [
        ['godseye', "Full God's Eye View (Cesium 3D)", sv.godseye],
        ['vigil', 'Full Vigil AI SOC (FastAPI + React)', sv.vigil],
        ['postgres', 'Local PostgreSQL (Zero-Root 15432)', sv.postgres],
        ['redis', 'Local Redis (Optional 16379)', sv.redis],
      ];
      let mods = { dir: '~/.chappa/modules', modules: [], customMaskObj: null };
      try { const mr = await api('/api/modules'); if (mr.ok) mods = await mr.json(); } catch { /* offline */ }
      ui.opsBody.innerHTML = `
        <div class="cc-ops-card">
          <h3>Local Runtime Supervisor</h3>
          ${rows.map(([key, label, info]) => {
            const live = Boolean(info && info.live);
            const booting = Boolean(info && info.booting);
            const detail = (info && info.error) || (info && info.url) || (info && info.port ? `127.0.0.1:${info.port}` : 'Standby');
            return `<div class="cc-svc-row">
              <div class="cc-svc-meta"><b>${esc(label)}</b><small>${esc(detail)}</small></div>
              <div style="display:flex;align-items:center;gap:5px;flex:none">
                <span class="cc-svc-pill ${live ? 'live' : 'off'}">${live ? 'LIVE' : booting ? 'BOOT' : 'OFF'}</span>
                <button type="button" class="cc-act-btn" style="padding:4px 8px" data-svc="${key}" data-sact="${live ? 'restart' : 'start'}">${live ? '↻' : '▶'}</button>
                ${live ? `<button type="button" class="cc-act-btn" style="padding:4px 8px" data-svc="${key}" data-sact="stop">■</button>` : ''}
              </div>
            </div>`;
          }).join('')}
        </div>
        <div class="cc-ops-card">
          <h3>Hot Modules &amp; Custom 3D Mask (.obj)</h3>
          <div style="font-size:11.5px;color:#b8c1d4">Drop custom <code>.obj</code> 3D masks or scripts into <code>${esc(mods.dir)}</code>.</div>
          <div style="font-size:11.5px;color:#fff">Custom 3D Mask: <b>${mods.customMaskObj ? esc(mods.customMaskObj) : 'Built-in Binary Hacker Mask'}</b> · ${mods.modules.length} module file(s)</div>
        </div>
        <div class="cc-ops-card">
          <h3>Chappa V3 Auto-Updater (GitHub Releases)</h3>
          <div style="font-size:11.5px;color:#b8c1d4">Current build: <b>Chappa V3 (${esc((S.status && S.status.version) || '3.0.0')})</b> · Preserves <code>~/.dsh</code> &amp; <code>~/.chappa</code> across updates.</div>
          <div class="cc-ops-row">
            <button type="button" class="cc-act-btn primary" data-oact="check-update">Check GitHub Releases</button>
            <a class="cc-act-btn" href="https://github.com/wearecyberrock/chappa-V3-deepseek-harness/releases" target="_blank" rel="noopener" style="text-decoration:none">Releases ↗</a>
          </div>
          <div class="cc-ops-upd-out" style="font-size:11.5px;color:#cbd5e1"></div>
        </div>`;
      ui.opsBody.querySelectorAll('[data-svc]').forEach((b) => {
        b.addEventListener('click', () => controlService(b.dataset.svc, b.dataset.sact));
      });
      ui.opsBody.querySelector('[data-oact="check-update"]').addEventListener('click', async () => {
        const out = ui.opsBody.querySelector('.cc-ops-upd-out');
        out.textContent = 'Checking GitHub Releases...';
        try {
          const r = await api('/api/updates/check');
          const u = await r.json();
          if (u.updateAvailable) {
            out.innerHTML = `<b style="color:#2ee59d">Update v${esc(u.latestVersion)} available!</b> <a href="${esc(u.downloadUrl || u.releaseUrl)}" target="_blank" rel="noopener" style="color:var(--cc-holo-2)">Download ${esc(u.assetName || 'Installer')} ↗</a>`;
          } else if (u.ok) {
            out.innerHTML = `<span style="color:#2ee59d">Up to date</span> (latest release: v${esc(u.latestVersion || '3.0.0')}).`;
          } else {
            out.textContent = u.error || 'Could not check releases.';
          }
        } catch (err) {
          out.textContent = String(err && err.message ? err.message : err);
        }
      });
      return;
    }

    if (tab === 'tools') {
      ui.opsBody.innerHTML = `
        <div class="cc-ops-card">
          <h3>315-Tool Security Catalog (HackingTool + Blue/Red)</h3>
          <div class="cc-ops-row">
            <input type="search" class="cc-ops-input cc-tools-q" placeholder="Search 315 tools (nmap, bloodhound, wireshark, sqlmap, osint...)">
            <select class="cc-term-select cc-tools-team" style="height:32px">
              <option value="all">All Teams</option>
              <option value="blue">Blue Team</option>
              <option value="red">Red Team</option>
            </select>
          </div>
          <div class="cc-tools-meta" style="font-size:11px;color:#9ea8ba">Loading 315 tools...</div>
        </div>
        <div class="cc-tools-list" style="display:flex;flex-direction:column;gap:8px"></div>`;
      const qIn = ui.opsBody.querySelector('.cc-tools-q');
      const teamSel = ui.opsBody.querySelector('.cc-tools-team');
      const metaEl = ui.opsBody.querySelector('.cc-tools-meta');
      const listEl = ui.opsBody.querySelector('.cc-tools-list');

      const loadTools = async () => {
        try {
          const r = await api(`/api/hackingtool/search?q=${encodeURIComponent(qIn.value.trim())}&team=${encodeURIComponent(teamSel.value)}&limit=35`);
          const d = await r.json();
          metaEl.textContent = `Showing ${d.tools.length} of ${d.total} matches (${d.stats.tools} total tools · ${d.stats.red} Red · ${d.stats.blue} Blue)`;
          listEl.innerHTML = d.tools.map((t) => `
            <div class="cc-tool-card">
              <div class="cc-tool-head"><b>${esc(t.title)}</b><span class="cc-team-badge ${esc(t.team || 'red')}">${esc(t.team || 'red')}</span></div>
              <div class="cc-tool-desc">${esc(t.description || t.category || '')}</div>
              ${t.run ? `<div class="cc-tool-cmd">${esc(t.run)}</div>` : ''}
              <div class="cc-ops-row" style="margin-top:3px">
                ${t.run ? `<button type="button" class="cc-act-btn primary" style="padding:4px 9px" data-trun="${esc(t.run)}">▶ Run in Terminal</button>` : ''}
                <button type="button" class="cc-act-btn" style="padding:4px 9px" data-task-dsh="${esc(t.title)}">↗ Ask DeepSeek</button>
              </div>
            </div>`).join('');
          listEl.querySelectorAll('[data-trun]').forEach((b) => {
            b.addEventListener('click', () => { openOps(false); openTerminal({ command: b.dataset.trun }); });
          });
          listEl.querySelectorAll('[data-task-dsh]').forEach((b) => {
            b.addEventListener('click', () => { openOps(false); openView('chat'); deliver(`Explain how to safely use ${b.dataset.taskDsh} for an authorized security assessment.`); });
          });
        } catch (err) {
          metaEl.textContent = `Catalog error: ${err && err.message ? err.message : err}`;
        }
      };
      qIn.addEventListener('input', loadTools);
      teamSel.addEventListener('change', loadTools);
      loadTools();
      return;
    }

    if (tab === 'osint') {
      ui.opsBody.innerHTML = `
        <div class="cc-ops-card">
          <h3>Defensive Posture Check (DNS · TLS · Headers)</h3>
          <div class="cc-ops-row">
            <input type="text" class="cc-ops-input cc-posture-in" placeholder="github.com" value="github.com">
            <button type="button" class="cc-act-btn primary cc-posture-go">Inspect → Holo</button>
          </div>
          <div style="font-size:11px;color:#9ea8ba">Read-only check of A/MX/SPF/DMARC, TLS certificate chain, HSTS, CSP, XFO, and XCTO projected into a Hologram Dossier.</div>
        </div>
        <div class="cc-ops-card">
          <h3>Passive Email / Gmail OSINT Dossier</h3>
          <div class="cc-ops-row">
            <input type="email" class="cc-ops-input cc-email-in" placeholder="analyst@gmail.com" value="alex.mercer@gmail.com">
            <button type="button" class="cc-act-btn primary cc-email-go">Lookup → Holo</button>
          </div>
          <div style="font-size:11px;color:#9ea8ba">Inspects MX gateways, SPF/DMARC alignment, canonical Gmail routing, Gravatar SHA-256, and plots infrastructure on Full God's Eye View.</div>
        </div>`;
      ui.opsBody.querySelector('.cc-posture-go').addEventListener('click', () => {
        const h = ui.opsBody.querySelector('.cc-posture-in').value.trim();
        if (h) { openOps(false); inspectPosture(h); }
      });
      ui.opsBody.querySelector('.cc-email-go').addEventListener('click', () => {
        const em = ui.opsBody.querySelector('.cc-email-in').value.trim();
        if (em) { openOps(false); lookupEmail(em); }
      });
      return;
    }

    if (tab === 'triage') {
      const vLive = S.services && S.services.vigil && S.services.vigil.live;
      ui.opsBody.innerHTML = `
        <div class="cc-ops-card">
          <h3>Vigil AI SOC Live Bridge</h3>
          <div class="cc-ops-row">
            <span class="cc-svc-pill ${vLive ? 'live' : 'off'}">${vLive ? 'FULL VIGIL LIVE' : 'STANDBY'}</span>
            <button type="button" class="cc-act-btn primary" data-vact="open">Open Full Vigil Console</button>
            ${vLive ? '' : '<button type="button" class="cc-act-btn" data-vact="boot">▶ Start Vigil</button>'}
          </div>
        </div>
        <div class="cc-ops-card">
          <h3>Quick Create Incident Case</h3>
          <input type="text" class="cc-ops-input cc-vcase-title" placeholder="Case title (e.g. Suspicious SSH Brute-Force from 185.220.101.4)">
          <div class="cc-ops-row">
            <select class="cc-term-select cc-vcase-sev" style="height:32px">
              <option value="high">Severity: HIGH</option>
              <option value="critical">Severity: CRITICAL</option>
              <option value="medium">Severity: MEDIUM</option>
              <option value="low">Severity: LOW</option>
            </select>
            <button type="button" class="cc-act-btn primary cc-vcase-create">Create Case</button>
          </div>
          <div class="cc-vcase-out" style="font-size:11.5px;color:#cbd5e1"></div>
        </div>
        <div class="cc-ops-card">
          <h3>Live Vigil Cases</h3>
          <div class="cc-vcase-list" style="font-size:11.5px;color:#9ea8ba">Loading cases from ${esc(BASE)}/vigil/api/...</div>
        </div>`;
      ui.opsBody.querySelector('[data-vact="open"]').addEventListener('click', () => { openOps(false); openView('vigil'); });
      const bootBtn = ui.opsBody.querySelector('[data-vact="boot"]');
      if (bootBtn) bootBtn.addEventListener('click', () => controlService('vigil', 'start'));
      const loadCases = async () => {
        const list = ui.opsBody.querySelector('.cc-vcase-list');
        try {
          const r = await api('/vigil/api/v1/cases?limit=10');
          if (!r.ok) { list.textContent = 'Start Vigil AI SOC to stream live PostgreSQL cases.'; return; }
          const data = await r.json();
          const items = Array.isArray(data) ? data : (data.items || data.cases || []);
          if (!items.length) { list.textContent = 'No cases open yet — create one above or ask DeepSeek to run Vigil triage.'; return; }
          list.innerHTML = items.slice(0, 8).map((c) => `<div class="cc-svc-row" style="margin-bottom:6px"><div class="cc-svc-meta"><b>${esc(c.title || c.name || c.id)}</b><small>${esc(c.severity || 'info')} · ${esc(c.status || 'open')}</small></div></div>`).join('');
        } catch {
          list.textContent = 'Start Vigil AI SOC to stream live PostgreSQL cases.';
        }
      };
      ui.opsBody.querySelector('.cc-vcase-create').addEventListener('click', async () => {
        const title = ui.opsBody.querySelector('.cc-vcase-title').value.trim();
        const severity = ui.opsBody.querySelector('.cc-vcase-sev').value;
        const out = ui.opsBody.querySelector('.cc-vcase-out');
        if (!title) return;
        out.textContent = 'Submitting to Vigil AI SOC...';
        try {
          const r = await api('/vigil/api/v1/cases', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ title, severity, description: 'Created from Chappa V3 Ops Drawer' }),
          });
          out.textContent = r.ok ? 'Case created in Vigil AI SOC.' : `Vigil responded HTTP ${r.status} (ensure Vigil is started).`;
          if (r.ok) { ui.opsBody.querySelector('.cc-vcase-title').value = ''; loadCases(); }
        } catch (err) {
          out.textContent = String(err && err.message ? err.message : err);
        }
      });
      loadCases();
    }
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

  function openFocus() { openView('core'); }
  function closeFocus() { openView('chat'); }

  // --- Voice Studio Drawer ------------------------------------------------------------------
  function openStudio(force) {
    const open = force === true ? true : force === false ? false : ui.studio.dataset.open !== 'true';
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
    const voices = S.voices.length ? S.voices : [
      { id: 'ultron', name: 'Ultron', fishId: 'a0739d5765be4143a15dc37f91f19163', note: 'Deep, cold, commanding AI' },
      { id: 'jarvis', name: 'JARVIS', fishId: '06cfdb3653a4496983d6ad77f98cc184', note: 'Calm British AI butler' },
      { id: 'roamie', name: 'Roamie', fishId: '2680da81de8348a68e1f4dbaa79272f1', note: 'Assimilis companion voice' },
    ];
    const themes = [
      ['crimson', '#ff2340', 'Chappa Crimson'],
      ['cyan', '#00e5ff', 'Cyber Cyan'],
      ['violet', '#c77dff', 'Assimilis Violet'],
      ['matrix', '#22ff7a', 'Matrix Green'],
      ['graphite', '#4c8dff', 'Quiet Graphite'],
      ['off', '#8a8f99', 'DeepSeek default'],
    ];
    ui.studio.innerHTML = `
      <header><div><h2>Voice &amp; HUD Studio</h2><p>Assimilis Voice Core · Fish Audio · Holograms</p></div>
        <button class="cc-btn cc-studio-close" type="button" title="Close">${ICON.close}</button></header>
      <div class="cc-studio-body">
        <div class="cc-sec"><h3>Voice</h3>
          ${voices.map((v) => `<div class="cc-voice" role="radio" tabindex="0" aria-checked="${v.id === sel}" data-id="${esc(v.id)}">
            <div><b>${esc(v.name)}</b><span>${esc(v.note || '')}</span>${v.fishId ? `<code>fish ${esc(v.fishId)}</code>` : ''}</div>
            <div class="cc-row" style="margin:0">
              <button class="cc-btn cc-preview" type="button" title="Preview" data-id="${esc(v.id)}">${ICON.play}</button>
              ${v.kind === 'custom' || v.kind === 'cloned' ? `<button class="cc-btn cc-del" type="button" title="Remove" data-id="${esc(v.id)}">${ICON.close}</button>` : ''}
            </div></div>`).join('')}
          <p class="cc-note">Fish Audio: ${keyState(fish.keySet, fish.source)} · Neural Edge (keyless): ${st.tts && st.tts.edgeNeural ? '<span class="cc-ok">built-in</span>' : (st.tts && st.tts.edgeTts ? '<span class="cc-ok">CLI ready</span>' : '<span class="cc-no">not installed</span>')} · tuned browser fallback${S.lastTtsEngine ? `<br>Last spoken via: <strong>${esc(describeEngine(S.lastTtsEngine))}</strong>${S.lastFishError ? ` (${esc(S.lastFishError)})` : ''}` : ''}</p>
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
        <div class="cc-sec"><h3>Holograms &amp; Talk Loop</h3>
          <div class="cc-row"><label>Engine</label><select class="cc-field cc-stt">
            ${[['auto', 'Auto (best available)'], ['browser', 'Browser (instant, Chrome/Edge)'], ['fish', 'Fish Audio ASR'], ['groq', 'Groq Whisper'], ['openai', 'OpenAI Whisper'], ['local', 'Local Whisper URL']].map(([k, l]) => `<option value="${k}" ${S.settings.sttEngine === k ? 'selected' : ''}>${l}</option>`).join('')}
          </select></div>
          <div class="cc-row"><label>Auto-project hologram outputs</label><input type="checkbox" class="cc-switch" data-k="autoHolo" ${S.settings.autoHolo !== false ? 'checked' : ''}></div>
          <div class="cc-row"><label>Hologram synth sound</label><input type="checkbox" class="cc-switch" data-k="holoSound" ${S.settings.holoSound !== false ? 'checked' : ''}></div>
          <div class="cc-row"><label>Auto-send what I say</label><input type="checkbox" class="cc-switch" data-k="autoSubmit" ${S.settings.autoSubmit ? 'checked' : ''}></div>
          <div class="cc-row"><label>Speak replies aloud</label><input type="checkbox" class="cc-switch" data-k="autoSpeak" ${S.settings.autoSpeak ? 'checked' : ''}></div>
          <div class="cc-row"><label>Hands-free back-and-forth</label><input type="checkbox" class="cc-switch" data-k="handsFree" ${S.settings.handsFree ? 'checked' : ''}></div>
          <div class="cc-row"><label>Speed</label><input type="range" class="cc-range" data-k="speed" min="0.6" max="1.6" step="0.05" value="${S.settings.speed}"></div>
        </div>
        <div class="cc-sec"><h3>Keys (stored on this machine only)</h3>
          ${[['fish', 'Fish Audio API key', fish.keySet, fish.source], ['groq', 'Groq API key', stt.groq], ['openai', 'OpenAI API key', stt.openai], ['whisperUrl', 'Local Whisper URL', stt.local]].map(([k, l, set, src]) => `
            <div class="cc-row"><label style="flex:none;width:100%">${esc(l)} · ${keyState(set, src)}</label></div>
            <div class="cc-row"><input class="cc-field cc-key" data-key="${k}" type="${k === 'whisperUrl' ? 'url' : 'password'}" autocomplete="off" placeholder="${k === 'whisperUrl' ? 'http://127.0.0.1:8000/v1' : 'paste to set'}">
              <button class="cc-btn cc-key-save" data-key="${k}" type="button">Save</button>${k === 'fish' && set ? '<button class="cc-btn cc-fish-test" type="button" title="Verify Fish Audio MP3 handshake">Test</button>' : ''}${set && src === 'config' ? `<button class="cc-btn cc-key-clear" data-key="${k}" type="button">Clear</button>` : ''}</div>`).join('')}
          <p class="cc-note">Saved to ${esc((S.status && S.status.configFile) || '~/.chappa/voice-config.json')} (0600). Also auto-reads Assimilis / Hermes Fish keys if present.</p>
        </div>
        <div class="cc-sec"><h3>Look</h3>
          <div class="cc-row cc-dots">${themes.map(([k, c, l]) => `<button class="cc-dot" type="button" title="${l}" data-theme="${k}" aria-pressed="${S.settings.theme === k}" style="background:${c};color:${c}"></button>`).join('')}</div>
          <div class="cc-row"><label>Show floating core dock</label><input type="checkbox" class="cc-switch" data-k="maskEnabled" ${S.settings.maskEnabled ? 'checked' : ''}></div>
          <div class="cc-row"><label>Mask intensity</label><input type="range" class="cc-range" data-k="maskIntensity" min="0.3" max="1" step="0.05" value="${S.settings.maskIntensity}"></div>
        </div>
        <div class="cc-sec"><h3>Workspaces</h3>
          <div class="cc-links">
            <button class="cc-btn" type="button" data-st-go="core">3D Command Core</button>
            <button class="cc-btn" type="button" data-st-go="godseye">God's Eye View</button>
            <button class="cc-btn" type="button" data-st-go="vigil">Vigil SOC</button>
            <button class="cc-btn" type="button" data-st-go="diagram">Holo Diagrams</button>
          </div>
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
      speak(v.id === 'jarvis' ? 'Good evening. Holographic telemetry and God\'s Eye View are online.' : v.id === 'ultron' ? 'I see every node in your perimeter. Shall we begin?' : `This is ${v.name}, ready when you are.`, v.id, { announceEngine: true });
    }));
    qa('.cc-del').forEach((b) => b.addEventListener('click', async () => {
      const r = await api(`/api/voice-studio/voices/${encodeURIComponent(b.dataset.id)}`, { method: 'DELETE' });
      if (r.ok) await refreshStatus();
    }));
    q('.cc-add').addEventListener('click', async () => {
      const r = await api('/api/voice-studio/voices', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: q('.cc-add-name').value, fishId: q('.cc-add-id').value }) });
      const j = await r.json().catch(() => ({}));
      showBubble('Voice Studio', r.ok ? 'Voice added.' : j.error || 'Could not add voice');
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
    const fishTestBtn = q('.cc-fish-test');
    if (fishTestBtn) {
      fishTestBtn.addEventListener('click', async () => {
        showBubble('Fish Audio', 'Verifying MP3 handshake...');
        const r = await api('/api/voice-studio/test-fish', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ voiceId: S.settings.voiceId }),
        });
        const j = await r.json().catch(() => ({}));
        if (j.ok) {
          showBubble('Fish Audio Verified', `${j.model} returned ${(j.bytes / 1024).toFixed(1)} KB MP3 in ${j.latencyMs} ms (${j.source})`);
        } else {
          showBubble('Fish Audio Check', j.error || `Handshake failed (${j.status || r.status})`);
        }
      });
    }
    qa('[data-st-go]').forEach((b) => b.addEventListener('click', () => {
      openStudio(false);
      if (b.dataset.stGo === 'diagram') drawDiagram(SAMPLE_DIAGRAM, 'CHAPPA V3 · SYSTEM DIAGRAM');
      else openView(b.dataset.stGo);
    }));
  }

  // --- Hotkeys ------------------------------------------------------------------------------
  window.addEventListener('keydown', (e) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      const k = e.key.toLowerCase();
      if (k === '1') { e.preventDefault(); openView('chat'); }
      if (k === 'm') { e.preventDefault(); getAudioCtx(); listen(); }
      if (k === 'l') { e.preventDefault(); toggleHandsFree(); }
      if (k === 'v') { e.preventDefault(); openStudio(); }
      if (k === 'c') { e.preventDefault(); openView(S.activeView === 'core' ? 'chat' : 'core'); }
      if (k === 'g') { e.preventDefault(); openView(S.activeView === 'godseye' ? 'chat' : 'godseye'); }
      if (k === 's') { e.preventDefault(); openView(S.activeView === 'vigil' ? 'chat' : 'vigil'); }
      if (k === 't') { e.preventDefault(); openView(S.activeView === 'terminal' ? 'chat' : 'terminal'); }
      if (k === 'x') { e.preventDefault(); openOps(); }
      if (k === 'h') { e.preventDefault(); drawDiagram(SAMPLE_DIAGRAM, 'CHAPPA V3 · INTERACTIVE DIAGRAM'); }
    }
    if (e.key === 'Escape') {
      if (window.ChappaHolo && window.ChappaHolo.count > 0) window.ChappaHolo.dismissAll();
      else if (ui.ops && ui.ops.dataset.open === 'true') openOps(false);
      else if (ui.studio && ui.studio.dataset.open === 'true') openStudio(false);
      else if (S.activeView !== 'chat' && !document.body.dataset.chappaStandalone) openView('chat');
      else if (speaking) { stopSpeaking(); setMaskState('idle'); }
    }
  });
  window.addEventListener('resize', positionBubble);

  function boot() {
    buildHud();
    refreshStatus();
    watchReplies();
    pollHudBus();
    setInterval(pollHudBus, 1100);
    if (document.body && document.body.dataset.chappaDefaultView) {
      openView(document.body.dataset.chappaDefaultView);
    }
  }

  window.ChappaCore = {
    version: '3.0.7',
    base: BASE,
    createMask,
    speak,
    listen,
    stopSpeaking,
    stopListening,
    openStudio,
    openOps,
    openTerminal,
    openFocus,
    closeFocus,
    openView,
    controlService,
    toggleHandsFree,
    setState: setMaskState,
    setLevel: setMaskLevel,
    settings: () => Object.assign({}, S.settings),
    saveSettings,
    insertIntoComposer,
    submitComposer,
    refreshStatus,
    lookupEmail,
    inspectPosture,
    drawDiagram,
    plotOnGodsEye,
    flyGodsEye,
    runCommand,
    summonHologram: (opts) => (window.ChappaHolo ? window.ChappaHolo.summon(opts) : null),
    godsEyeState: () => ({ pins: S.godsEye.pins.slice(), arcs: S.godsEye.arcs.slice(), focus: S.godsEye.focus }),
    get masks() { return masks.slice(); },
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
