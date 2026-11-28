/* ==========================================================================================
 * Chappa V3 — Interactive 3D Holographic Tactical Globe (God's Eye View Engine)
 *
 * Zero-dependency Canvas 2D spherical 3D globe used both:
 *   1. Inside floating Assimilis-style God's Eye View Hologram popups, and
 *   2. Inside the seamless Full-Bleed God's Eye View workspace whenever live Cesium isn't
 *      running or when the operator toggles Holographic Tactical mode.
 *
 * Features real spherical continent outlines, rotating orbital satellite tracks, animated
 * great-circle threat/OSINT arcs, pulsing severity pins with HUD leader callouts, smooth
 * flyTo() camera locking, drag-to-orbit, scroll-to-zoom, and click-to-inspect pins.
 *
 * Respects prefers-reduced-motion and pauses when hidden or paused.
 * ======================================================================================== */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.ChappaGlobe) return;

  const DEG = Math.PI / 180;
  const TAU = Math.PI * 2;

  // Compact simplified continent & strategic island outlines: arrays of [lat, lon] pairs.
  const LANDMASSES = [
    // North America
    [[70, -162], [66, -140], [60, -135], [54, -130], [49, -124], [40, -124], [32, -117], [23, -110], [18, -103], [14, -92], [9, -82], [11, -78], [16, -86], [21, -87], [22, -97], [29, -95], [30, -85], [25, -81], [31, -81], [36, -75], [41, -70], [45, -66], [47, -60], [52, -56], [58, -63], [62, -74], [58, -80], [52, -79], [58, -94], [64, -90], [69, -96], [70, -128], [71, -156], [70, -162]],
    // Greenland
    [[60, -44], [65, -53], [73, -56], [81, -50], [82, -26], [76, -19], [68, -28], [60, -44]],
    // Caribbean / Jamaica / Cuba
    [[22, -84], [23, -80], [20, -75], [21, -80], [22, -84]],
    [[18.4, -78.3], [18.5, -76.2], [17.7, -76.3], [17.8, -78.2], [18.4, -78.3]],
    // South America
    [[11, -75], [10, -67], [7, -60], [2, -50], [-5, -35], [-15, -39], [-23, -43], [-34, -53], [-42, -64], [-53, -68], [-55, -72], [-46, -75], [-34, -72], [-18, -71], [-6, -81], [2, -79], [8, -77], [11, -75]],
    // Europe
    [[36, -9], [43, -9], [44, -2], [48, -5], [51, 2], [54, 8], [58, 10], [63, 6], [70, 20], [70, 31], [66, 40], [60, 30], [54, 21], [54, 14], [46, 13], [44, 9], [40, 18], [38, 15], [40, 23], [42, 28], [45, 30], [47, 39], [43, 40], [41, 29], [37, 23], [36, -5], [36, -9]],
    // UK & Ireland
    [[50, -5], [54, -4], [58, -5], [58, -2], [53, 1], [50, 1], [50, -5]],
    // Africa
    [[36, -6], [37, 10], [32, 15], [31, 32], [22, 37], [12, 44], [11, 51], [2, 45], [-10, 40], [-25, 34], [-34, 26], [-34, 18], [-22, 14], [-8, 13], [4, 9], [5, -4], [8, -13], [15, -17], [27, -13], [36, -6]],
    // Madagascar
    [[-12, 49], [-18, 49], [-25, 47], [-25, 44], [-16, 44], [-12, 49]],
    // Asia & Middle East
    [[41, 29], [42, 41], [47, 48], [55, 60], [66, 65], [72, 82], [75, 105], [72, 136], [67, 170], [60, 165], [54, 158], [50, 141], [43, 134], [38, 128], [35, 126], [39, 121], [32, 121], [22, 114], [20, 106], [10, 105], [13, 100], [6, 101], [2, 103], [8, 98], [16, 97], [22, 91], [20, 86], [8, 77], [19, 72], [24, 67], [25, 57], [29, 49], [24, 55], [14, 48], [13, 44], [28, 35], [36, 36], [41, 29]],
    // Japan
    [[31, 130], [35, 136], [39, 141], [44, 145], [43, 140], [36, 136], [33, 130], [31, 130]],
    // Indonesia / Philippines
    [[5, 96], [0, 103], [-6, 106], [-8, 115], [-6, 104], [5, 96]],
    [[18, 121], [14, 122], [8, 126], [10, 122], [18, 121]],
    // Australia
    [[-12, 131], [-12, 136], [-16, 137], [-11, 142], [-19, 147], [-28, 153], [-37, 150], [-38, 141], [-33, 134], [-34, 115], [-22, 114], [-15, 124], [-12, 131]],
    // New Zealand
    [[-35, 173], [-41, 176], [-46, 168], [-42, 171], [-35, 173]],
  ];

  const SATELLITES = [
    { name: 'SIGINT-01', inc: 52, raan: 24, speed: 0.32, alt: 1.15 },
    { name: 'LEO-SCAN-04', inc: -64, raan: 148, speed: 0.44, alt: 1.11 },
    { name: 'GEO-EYE-09', inc: 18, raan: 265, speed: 0.21, alt: 1.21 },
  ];

  function readAccent() {
    const cs = getComputedStyle(document.documentElement);
    return {
      rgb: (cs.getPropertyValue('--chappa-accent-rgb') || '255, 35, 64').trim() || '255, 35, 64',
      hex: (cs.getPropertyValue('--chappa-accent') || '#ff2340').trim() || '#ff2340',
      hot: (cs.getPropertyValue('--chappa-accent-2') || '#ff6b7d').trim() || '#ff6b7d',
      glow: Number(cs.getPropertyValue('--chappa-glow').trim() || '1'),
    };
  }

  function sevColor(sev, accent) {
    const s = String(sev || 'info').toLowerCase();
    if (s === 'critical' || s === 'high') return { rgb: '255, 52, 86', hex: '#ff3456' };
    if (s === 'medium') return { rgb: '255, 184, 77', hex: '#ffb84d' };
    if (s === 'ok' || s === 'low') return { rgb: '46, 229, 157', hex: '#2ee59d' };
    return { rgb: accent.rgb, hex: accent.hot };
  }

  function reducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function llToVec(lat, lon) {
    const phi = lat * DEG;
    const lam = lon * DEG;
    const cp = Math.cos(phi);
    return [cp * Math.sin(lam), Math.sin(phi), cp * Math.cos(lam)];
  }

  function slerp(v1, v2, t) {
    const dot = Math.max(-1, Math.min(1, v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]));
    const omega = Math.acos(dot);
    if (omega < 0.001) return v1;
    const so = Math.sin(omega);
    const a = Math.sin((1 - t) * omega) / so;
    const b = Math.sin(t * omega) / so;
    return [v1[0] * a + v2[0] * b, v1[1] * a + v2[1] * b, v1[2] * a + v2[2] * b];
  }

  /**
   * Mount an interactive 3D Holographic Tactical Globe into `host`.
   * @param {HTMLElement} host - Container element.
   * @param {{ pins?: object[], arcs?: object[], focus?: object | null, onPinClick?: (pin: object) => void }} [opts]
   */
  function mount(host, opts) {
    const o = opts || {};
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;height:100%;cursor:grab;';
    host.innerHTML = '';
    host.appendChild(canvas);
    const ctx = canvas.getContext('2d');

    let accent = readAccent();
    let pins = Array.isArray(o.pins) ? o.pins.slice() : [];
    let arcs = Array.isArray(o.arcs) ? o.arcs.slice() : [];
    let rotLon = o.focus && Number.isFinite(o.focus.lon) ? -o.focus.lon * DEG : -(-28) * DEG;
    let rotLat = o.focus && Number.isFinite(o.focus.lat) ? o.focus.lat * DEG : 22 * DEG;
    let targetLon = null;
    let targetLat = null;
    let lockLabel = (o.focus && o.focus.label) || 'GLOBAL ORBITAL WATCH';
    let lockPulse = 0;
    let zoom = 1.0;
    let dragging = false;
    let lx = 0;
    let ly = 0;
    let movedDist = 0;
    let hoveredPin = null;
    let screenPins = [];
    let paused = false;
    let alive = true;
    let raf = 0;
    let W = 600;
    let H = 400;
    let dpr = 1;
    let t = 0;
    let lastTs = 0;

    function resize() {
      const r = host.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = Math.max(180, r.width);
      H = Math.max(160, r.height);
      const cw = Math.round(W * dpr);
      const ch = Math.round(H * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function project(v, cx, cy, R, scale) {
      const s = scale || 1;
      const x = v[0] * s;
      const y = v[1] * s;
      const z = v[2] * s;
      const cyw = Math.cos(rotLon);
      const syw = Math.sin(rotLon);
      const x1 = x * cyw + z * syw;
      const z1 = -x * syw + z * cyw;
      const cp = Math.cos(rotLat);
      const sp = Math.sin(rotLat);
      const y2 = y * cp - z1 * sp;
      const z2 = y * sp + z1 * cp;
      return { x: cx + x1 * R, y: cy - y2 * R, z: z2 };
    }

    function drawSphereGrid(cx, cy, R) {
      // Atmospheric Fresnel halo
      const halo = ctx.createRadialGradient(cx, cy, R * 0.72, cx, cy, R * 1.24);
      halo.addColorStop(0, `rgba(${accent.rgb}, 0.03)`);
      halo.addColorStop(0.68, `rgba(${accent.rgb}, ${0.14 * (accent.glow || 0.35)})`);
      halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.24, 0, TAU);
      ctx.fill();

      // Core dark glass sphere
      const body = ctx.createRadialGradient(cx - R * 0.25, cy - R * 0.25, R * 0.1, cx, cy, R);
      body.addColorStop(0, `rgba(${accent.rgb}, 0.11)`);
      body.addColorStop(0.7, 'rgba(6, 8, 16, 0.88)');
      body.addColorStop(1, 'rgba(3, 4, 9, 0.96)');
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, TAU);
      ctx.fill();

      // Outer telemetry compass ring
      ctx.save();
      ctx.strokeStyle = `rgba(${accent.rgb}, 0.32)`;
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 8]);
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.11, t * 0.12, t * 0.12 + TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = `rgba(${accent.rgb}, 0.55)`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, TAU);
      ctx.stroke();

      // Degree tick marks
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * TAU + t * 0.03;
        const inner = i % 3 === 0 ? R * 1.04 : R * 1.07;
        ctx.strokeStyle = `rgba(${accent.rgb}, ${i % 3 === 0 ? 0.45 : 0.22})`;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        ctx.lineTo(cx + Math.cos(a) * (R * 1.11), cy + Math.sin(a) * (R * 1.11));
        ctx.stroke();
      }
      ctx.restore();

      // Latitude lines
      ctx.lineWidth = 0.75;
      for (let lat = -60; lat <= 60; lat += 30) {
        ctx.strokeStyle = lat === 0 ? `rgba(${accent.rgb}, 0.28)` : `rgba(${accent.rgb}, 0.13)`;
        ctx.beginPath();
        let pen = false;
        for (let lon = -180; lon <= 180; lon += 6) {
          const p = project(llToVec(lat, lon), cx, cy, R);
          if (p.z > -0.02) {
            if (!pen) { ctx.moveTo(p.x, p.y); pen = true; }
            else ctx.lineTo(p.x, p.y);
          } else {
            pen = false;
          }
        }
        ctx.stroke();
      }

      // Longitude meridians
      for (let lon = -180; lon < 180; lon += 30) {
        ctx.strokeStyle = `rgba(${accent.rgb}, 0.13)`;
        ctx.beginPath();
        let pen = false;
        for (let lat = -84; lat <= 84; lat += 6) {
          const p = project(llToVec(lat, lon), cx, cy, R);
          if (p.z > -0.02) {
            if (!pen) { ctx.moveTo(p.x, p.y); pen = true; }
            else ctx.lineTo(p.x, p.y);
          } else {
            pen = false;
          }
        }
        ctx.stroke();
      }
    }

    function drawLandmasses(cx, cy, R) {
      ctx.save();
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = `rgba(${accent.rgb}, 0.62)`;
      ctx.fillStyle = `rgba(${accent.rgb}, 0.11)`;
      for (const poly of LANDMASSES) {
        ctx.beginPath();
        let started = false;
        let visiblePts = 0;
        for (let i = 0; i < poly.length; i++) {
          const p = project(llToVec(poly[i][0], poly[i][1]), cx, cy, R);
          if (p.z > -0.04) {
            visiblePts++;
            if (!started) { ctx.moveTo(p.x, p.y); started = true; }
            else ctx.lineTo(p.x, p.y);
          } else {
            started = false;
          }
        }
        if (visiblePts > 2) {
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    function drawSatellites(cx, cy, R) {
      ctx.save();
      for (const sat of SATELLITES) {
        const inc = sat.inc * DEG;
        const raan = sat.raan * DEG;
        ctx.strokeStyle = `rgba(${accent.rgb}, 0.16)`;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        let pen = false;
        for (let i = 0; i <= 72; i++) {
          const a = (i / 72) * TAU;
          const vx = Math.cos(a);
          const vy = Math.sin(a) * Math.sin(inc);
          const vz = Math.sin(a) * Math.cos(inc);
          const rx = vx * Math.cos(raan) - vz * Math.sin(raan);
          const rz = vx * Math.sin(raan) + vz * Math.cos(raan);
          const p = project([rx, vy, rz], cx, cy, R, sat.alt);
          if (p.z > -0.15) {
            if (!pen) { ctx.moveTo(p.x, p.y); pen = true; }
            else ctx.lineTo(p.x, p.y);
          } else pen = false;
        }
        ctx.stroke();

        const a = t * sat.speed + raan;
        const vx = Math.cos(a);
        const vy = Math.sin(a) * Math.sin(inc);
        const vz = Math.sin(a) * Math.cos(inc);
        const rx = vx * Math.cos(raan) - vz * Math.sin(raan);
        const rz = vx * Math.sin(raan) + vz * Math.cos(raan);
        const sp = project([rx, vy, rz], cx, cy, R, sat.alt);
        if (sp.z > 0) {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 2.3, 0, TAU);
          ctx.fill();
          ctx.fillStyle = `rgba(${accent.rgb}, 0.72)`;
          ctx.font = '700 8.5px ui-monospace, Menlo, monospace';
          ctx.fillText(sat.name, sp.x + 6, sp.y + 3);
        }
      }
      ctx.restore();
    }

    function drawArcs(cx, cy, R) {
      ctx.save();
      for (let ai = 0; ai < arcs.length; ai++) {
        const arc = arcs[ai];
        const v1 = llToVec(arc.fromLat, arc.fromLon);
        const v2 = llToVec(arc.toLat, arc.toLon);
        const col = sevColor(arc.severity, accent);
        ctx.strokeStyle = `rgba(${col.rgb}, 0.72)`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        let pen = false;
        const steps = 36;
        for (let i = 0; i <= steps; i++) {
          const f = i / steps;
          const v = slerp(v1, v2, f);
          const lift = 1 + Math.sin(f * Math.PI) * 0.22;
          const p = project(v, cx, cy, R, lift);
          if (p.z > -0.05) {
            if (!pen) { ctx.moveTo(p.x, p.y); pen = true; }
            else ctx.lineTo(p.x, p.y);
          } else pen = false;
        }
        ctx.stroke();

        // Moving signal packet along arc
        const pulseF = (t * 0.42 + ai * 0.29) % 1;
        const pv = slerp(v1, v2, pulseF);
        const pp = project(pv, cx, cy, R, 1 + Math.sin(pulseF * Math.PI) * 0.22);
        if (pp.z > 0) {
          ctx.fillStyle = '#ffffff';
          ctx.shadowColor = col.hex;
          ctx.shadowBlur = 10 * (accent.glow || 0.2);
          ctx.beginPath();
          ctx.arc(pp.x, pp.y, 3, 0, TAU);
          ctx.fill();
          ctx.shadowBlur = 0;
        }
      }
      ctx.restore();
    }

    function drawPins(cx, cy, R) {
      screenPins = [];
      ctx.save();
      for (let i = 0; i < pins.length; i++) {
        const pin = pins[i];
        const v = llToVec(pin.lat, pin.lon);
        const p = project(v, cx, cy, R, 1.005);
        if (p.z <= -0.04) continue;
        const col = sevColor(pin.severity, accent);
        const isHover = hoveredPin && hoveredPin.id === pin.id;
        screenPins.push({ pin, x: p.x, y: p.y });

        // Radar pulse ring
        const pulse = ((t * 1.4 + i * 0.37) % 1);
        ctx.strokeStyle = `rgba(${col.rgb}, ${(1 - pulse) * 0.8})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4 + pulse * 16, 0, TAU);
        ctx.stroke();

        // Core dot
        ctx.fillStyle = isHover ? '#ffffff' : col.hex;
        ctx.shadowColor = col.hex;
        ctx.shadowBlur = 12 * (accent.glow || 0.25);
        ctx.beginPath();
        ctx.arc(p.x, p.y, isHover ? 5.2 : 4, 0, TAU);
        ctx.fill();
        ctx.shadowBlur = 0;

        // Leader callout
        const dirX = p.x >= cx ? 1 : -1;
        const lx1 = p.x + dirX * 14;
        const ly1 = p.y - 12;
        const lx2 = lx1 + dirX * 18;
        ctx.strokeStyle = `rgba(${col.rgb}, 0.7)`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(lx1, ly1);
        ctx.lineTo(lx2, ly1);
        ctx.stroke();

        ctx.font = '700 10px ui-monospace, Menlo, monospace';
        const label = String(pin.label || 'TARGET').slice(0, 28);
        const tw = ctx.measureText(label).width;
        const bx = dirX > 0 ? lx2 + 4 : lx2 - tw - 12;
        ctx.fillStyle = 'rgba(7, 6, 14, 0.85)';
        ctx.strokeStyle = `rgba(${col.rgb}, ${isHover ? 0.95 : 0.45})`;
        ctx.lineWidth = 1;
        ctx.fillRect(bx, ly1 - 9, tw + 10, 17);
        ctx.strokeRect(bx, ly1 - 9, tw + 10, 17);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(label, bx + 5, ly1 + 3);
      }
      ctx.restore();
    }

    function drawHudOverlay(cx, cy, R) {
      // Target lock crosshair pulse
      if (lockPulse > 0.02) {
        ctx.save();
        ctx.strokeStyle = `rgba(${accent.rgb}, ${lockPulse * 0.85})`;
        ctx.lineWidth = 1.5;
        const rad = 20 + (1 - lockPulse) * 44;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
      // Corner telemetry text
      const centerLat = (rotLat / DEG).toFixed(2);
      const centerLon = (((-rotLon / DEG + 540) % 360) - 180).toFixed(2);
      ctx.save();
      ctx.fillStyle = `rgba(${accent.rgb}, 0.88)`;
      ctx.font = '700 10px ui-monospace, Menlo, monospace';
      ctx.fillText(`GOD'S EYE 3D // ${lockLabel}`, 14, 22);
      ctx.fillStyle = 'rgba(220, 228, 240, 0.78)';
      ctx.font = '600 10px ui-monospace, Menlo, monospace';
      ctx.fillText(`CENTER ${centerLat}°, ${centerLon}° · PINS ${pins.length} · ARCS ${arcs.length} · DRAG TO ORBIT · CLICK PIN FOR DOSSIER`, 14, H - 14);
      ctx.restore();
    }

    function render(now) {
      if (!alive) return;
      raf = requestAnimationFrame(render);
      if (paused || document.hidden) return;
      const dt = lastTs ? Math.min(0.05, (now - lastTs) / 1000) : 0.016;
      lastTs = now;
      resize();

      if (!reducedMotion()) {
        t += dt;
        if (targetLon !== null && targetLat !== null) {
          let dl = targetLon - rotLon;
          while (dl > Math.PI) dl -= TAU;
          while (dl < -Math.PI) dl += TAU;
          rotLon += dl * Math.min(1, dt * 5.2);
          rotLat += (targetLat - rotLat) * Math.min(1, dt * 5.2);
          if (Math.abs(dl) < 0.004 && Math.abs(targetLat - rotLat) < 0.004) {
            targetLon = null;
            targetLat = null;
          }
        } else if (!dragging) {
          rotLon += dt * 0.085;
        }
        if (lockPulse > 0) lockPulse = Math.max(0, lockPulse - dt * 1.1);
      }

      ctx.clearRect(0, 0, W, H);
      const cx = W * 0.5;
      const cy = H * 0.5;
      const R = Math.min(W, H) * 0.37 * zoom;

      drawSphereGrid(cx, cy, R);
      drawLandmasses(cx, cy, R);
      drawSatellites(cx, cy, R);
      drawArcs(cx, cy, R);
      drawPins(cx, cy, R);
      drawHudOverlay(cx, cy, R);
    }

    function hitPin(clientX, clientY) {
      const r = canvas.getBoundingClientRect();
      const x = clientX - r.left;
      const y = clientY - r.top;
      let best = null;
      let bestD = 18;
      for (const sp of screenPins) {
        const d = Math.hypot(sp.x - x, sp.y - y);
        if (d < bestD) { bestD = d; best = sp.pin; }
      }
      return best;
    }

    canvas.addEventListener('pointerdown', (e) => {
      dragging = true;
      targetLon = null;
      targetLat = null;
      lx = e.clientX;
      ly = e.clientY;
      movedDist = 0;
      canvas.style.cursor = 'grabbing';
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (dragging) {
        const dx = e.clientX - lx;
        const dy = e.clientY - ly;
        movedDist += Math.hypot(dx, dy);
        rotLon += dx * 0.007;
        rotLat = Math.max(-1.25, Math.min(1.25, rotLat + dy * 0.007));
        lx = e.clientX;
        ly = e.clientY;
      } else {
        hoveredPin = hitPin(e.clientX, e.clientY);
        canvas.style.cursor = hoveredPin ? 'pointer' : 'grab';
      }
    });
    canvas.addEventListener('pointerup', (e) => {
      dragging = false;
      canvas.style.cursor = 'grab';
      if (movedDist < 6) {
        const hit = hitPin(e.clientX, e.clientY);
        if (hit && typeof o.onPinClick === 'function') o.onPinClick(hit);
      }
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      zoom = Math.max(0.75, Math.min(2.4, zoom * (e.deltaY > 0 ? 0.92 : 1.08)));
    }, { passive: false });

    raf = requestAnimationFrame(render);

    return {
      setData(nextPins, nextArcs) {
        if (Array.isArray(nextPins)) pins = nextPins.slice();
        if (Array.isArray(nextArcs)) arcs = nextArcs.slice();
      },
      flyTo(lat, lon, label) {
        if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon))) return;
        targetLon = -Number(lon) * DEG;
        targetLat = Math.max(-1.25, Math.min(1.25, Number(lat) * DEG));
        if (label) lockLabel = String(label).toUpperCase();
        lockPulse = 1;
      },
      refreshTheme() { accent = readAccent(); },
      setPaused(flag) { paused = !!flag; },
      destroy() { alive = false; if (raf) cancelAnimationFrame(raf); },
    };
  }

  window.ChappaGlobe = { mount };
})();
