/* ==========================================================================
   Chappa V3 — Binary (1 & 0) Particle Hacker Mask Core

   Chappa V2's look on an accurately sculpted mask: the hacker mask formed by floating, readable crimson `1` and `0`
   particles (a few white-hot), on the Assimilis particle engine (assembly swirl, breathing, thinking scatter, voice).

     * The mask: a curved 3D shell (rounded forehead, high cheekbones, smiling apple cheeks, long nose, pointed chin)
       sampled evenly by area, lit from the front-top-left, with a crisp bright silhouette.
     * Its features as negative space and dim digits, as on Chappa V2: the big almond eyes, the arched brows, the
       curled moustache, the wide smile and the goatee. The eyes blaze while Chappa speaks.
     * Life: the particles swirl in from a sphere and assemble the mask; it breathes when idle, the particles
       scatter a little while thinking, the mouth and glow follow the voice while speaking, and the eye glints follow
       the pointer.
     * Around it: the Assimilis Core's tilted orbital particle rings, drifting sparks and hairline CAD tracks.

   Five palettes (crimson by default); Graphite is flat. WebGL2 (a sharp 1/0 glyph atlas), with a Canvas 2D fallback. Respects
   prefers-reduced-motion and stops drawing while paused or hidden.
   ========================================================================== */
(function (root) {
  'use strict';
  if (root && root.ChappaParticleCore) return;

  // kind: 0 face, 1 painted feature, 2 silhouette rim, 3 ring, 4 spark, 5 lower lip, 6 eye glint
  const PT_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aSize;
layout(location = 2) in vec4 aColor;
// x = kind, y = phase (orbit angle for rings), z = assembly delay (ring index for rings), w = twinkle rate (radius for rings)
layout(location = 3) in vec4 aMeta;
layout(location = 4) in vec3 aFrom;

uniform vec2 uRes;
uniform vec2 uCenter;
uniform float uScale;
uniform float uCamF;
uniform float uDpr;
uniform float uYaw;
uniform float uPitch;
uniform float uTime;
uniform float uAudio;
uniform float uPulse;
uniform float uThink;
uniform float uAssemble;
uniform vec2 uLook;

out vec4 vColor;
out float vBit;

vec3 wobble(vec3 p, float t) {
  return vec3(
    sin(p.y * 9.0 + t * 1.7) * cos(p.z * 7.0 - t * 1.3),
    sin(p.z * 8.0 - t * 1.5) * cos(p.x * 9.0 + t * 1.1),
    sin(p.x * 7.0 + t * 1.9) * cos(p.y * 8.0 - t * 1.6)
  );
}

void main() {
  float kind = aMeta.x;
  float phase = aMeta.y;
  vec3 p = aPos;
  float alphaMul = 1.0;

  if (kind > 2.5 && kind < 3.5) {
    // Assimilis Core tilted orbital rings
    float ringIdx = aMeta.z;
    float dir = mod(ringIdx, 2.0) < 0.5 ? 1.0 : -1.0;
    float speed = (0.10 + ringIdx * 0.024) * (1.0 + uPulse * 1.6) * dir;
    float theta = phase + uTime * speed;
    float r = aMeta.w * (1.0 + uAudio * 0.03);
    float tilt = 0.78 + mod(ringIdx * 0.29, 0.64);
    float node = ringIdx * 1.18 + 0.35;
    float lx = r * cos(theta);
    float ly = r * sin(theta) * cos(tilt);
    float lz = r * sin(theta) * sin(tilt);
    float cn = cos(node), sn = sin(node);
    p = vec3(lx * cn - ly * sn, lx * sn + ly * cn, lz);
    alphaMul = 0.75 + 0.25 * sin(uTime * 2.0 + phase * 9.0);
    alphaMul *= clamp(uAssemble * 1.4, 0.0, 1.0);
  } else if (kind > 3.5 && kind < 4.5) {
    // Drifting sparks
    float ang = uTime * 0.045 + phase;
    float ca = cos(ang), sa = sin(ang);
    p = vec3(p.x * ca - p.z * sa, p.y + sin(uTime * 0.6 + phase * 2.7) * 0.02, p.x * sa + p.z * ca);
    alphaMul = 0.55 + 0.45 * sin(uTime * aMeta.w + phase);
  } else {
    // The mask: assemble from the sphere, then breathe, scatter while thinking, follow the voice
    float a = clamp((uAssemble - aMeta.z * 0.5) / 0.5, 0.0, 1.0);
    float e = 1.0 - pow(1.0 - a, 3.0);
    float sw = (1.0 - e) * 2.6;
    float cs = cos(sw), ss = sin(sw);
    vec3 from = vec3(aFrom.x * cs - aFrom.z * ss, aFrom.y, aFrom.x * ss + aFrom.z * cs);
    vec3 target = aPos;
    target.y += sin(uTime * 1.3 + phase * 0.2) * 0.004;
    target.z += cos(uTime * 1.05 + target.x * 3.0) * 0.003;
    if (kind > 4.5 && kind < 5.5) {
      float openAmt = uAudio * 0.05 + uPulse * 0.006;
      target.y += openAmt * max(0.0, 1.0 - abs(target.x) * 5.0);
      target.z -= openAmt * 0.2;
    }
    if (kind > 5.5) {
      target.x += uLook.x * 0.012;
      target.y += uLook.y * 0.007;
    }
    target += wobble(target, uTime) * uThink * 0.018;
    p = mix(from, target, e);
    alphaMul = (0.88 + 0.12 * sin(uTime * aMeta.w + phase)) * (0.25 + 0.75 * e);
    // Chappa V2's eyes: dormant when silent, blazing while speaking
    if (kind > 5.5) alphaMul *= 0.25 + 0.75 * clamp(uAudio * 2.2 + uPulse * 0.3, 0.0, 1.0);
  }
  // Each digit flips between 0 and 1 now and then (faster while thinking)
  vBit = mod(floor(phase * 7.3 + uTime * (0.35 + aMeta.w * 0.12) * (1.0 + uPulse * 2.0)), 2.0);

  // Camera: yaw, then pitch
  float cy = cos(uYaw), sy = sin(uYaw);
  float cp = cos(uPitch), sp = sin(uPitch);
  float x1 = p.x * cy + p.z * sy;
  float z1 = -p.x * sy + p.z * cy;
  float y2 = p.y * cp - z1 * sp;
  float z2 = p.y * sp + z1 * cp;

  float persp = uCamF / max(0.45, (uCamF + z2));
  float sx = uCenter.x + x1 * uScale * persp;
  float sy2 = uCenter.y + y2 * uScale * persp;
  gl_Position = vec4((sx / uRes.x) * 2.0 - 1.0, 1.0 - (sy2 / uRes.y) * 2.0, clamp(z2 * 0.25, -0.95, 0.95), 1.0);

  float voice = (kind < 2.5 || kind > 4.5) ? (1.0 + uAudio * 0.18) : (1.0 + uAudio * 0.08);
  gl_PointSize = clamp(aSize * persp * uDpr * voice, 2.0, 48.0);

  float depth = clamp(0.78 - z2 * 0.55, 0.25, 1.0);
  vColor = vec4(aColor.rgb * (0.72 + 0.38 * depth), aColor.a * alphaMul * (0.6 + 0.4 * depth));
}`;

  const PT_FS = `#version 300 es
precision mediump float;
in vec4 vColor;
in float vBit;
uniform sampler2D uGlyphs;
uniform float uFlat;
out vec4 outColor;

void main() {
  // The glyph atlas: '0' on the left half, '1' on the right; R = the sharp digit, G = its soft glow
  vec4 g = texture(uGlyphs, vec2((gl_PointCoord.x + vBit) * 0.5, gl_PointCoord.y));
  if (uFlat > 0.5) {
    if (g.r < 0.15) discard;
    outColor = vec4(vColor.rgb, vColor.a * g.r);
    return;
  }
  float a = clamp((g.r * 0.98 + g.g * 0.34) * vColor.a, 0.0, 1.0);
  if (a < 0.03) discard;
  outColor = vec4(mix(vColor.rgb * 0.82, vColor.rgb * 1.12, g.r), a);
}`;

  const WIRE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aAccent;

uniform vec2 uRes;
uniform vec2 uCenter;
uniform float uScale;
uniform float uCamF;
uniform float uYaw;
uniform float uPitch;

out float vAccent;
out float vDepth;

void main() {
  float cy = cos(uYaw), sy = sin(uYaw);
  float cp = cos(uPitch), sp = sin(uPitch);
  float x1 = aPos.x * cy + aPos.z * sy;
  float z1 = -aPos.x * sy + aPos.z * cy;
  float y2 = aPos.y * cp - z1 * sp;
  float z2 = aPos.y * sp + z1 * cp;
  float persp = uCamF / max(0.45, (uCamF + z2));
  float sx = uCenter.x + x1 * uScale * persp;
  float sy2 = uCenter.y + y2 * uScale * persp;
  gl_Position = vec4((sx / uRes.x) * 2.0 - 1.0, 1.0 - (sy2 / uRes.y) * 2.0, clamp(z2 * 0.25, -0.95, 0.95), 1.0);
  vAccent = aAccent;
  vDepth = clamp(0.65 - z2 * 0.4, 0.15, 1.0);
}`;

  const WIRE_FS = `#version 300 es
precision mediump float;
in float vAccent;
in float vDepth;
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform float uFlat;
uniform float uFade;
out vec4 outColor;

void main() {
  vec3 c = mix(uPrimary, uSecondary, vAccent);
  float a = (uFlat > 0.5 ? 0.20 : 0.22) * vDepth * uFade;
  outColor = vec4(c, a);
}`;

  const PALETTES = {
    crimson: {
      name: 'Chappa Crimson',
      shadow: [0.36, 0.02, 0.06],
      primary: [0.96, 0.09, 0.20],
      secondary: [1.0, 0.36, 0.42],
      hot: [1.0, 0.86, 0.88],
      eye: [1.0, 0.18, 0.26],
      blush: [1.0, 0.30, 0.42],
      flat: false,
    },
    assimilis: {
      name: 'Assimilis Violet',
      shadow: [0.22, 0.08, 0.42],
      primary: [0.64, 0.36, 1.0],
      secondary: [0.26, 0.86, 1.0],
      hot: [0.92, 0.94, 1.0],
      eye: [0.42, 0.96, 1.0],
      blush: [0.95, 0.40, 0.85],
      flat: false,
    },
    cyan: {
      name: 'Hologram Cyan',
      shadow: [0.03, 0.22, 0.38],
      primary: [0.08, 0.80, 1.0],
      secondary: [0.50, 0.94, 1.0],
      hot: [0.92, 0.99, 1.0],
      eye: [0.62, 0.96, 1.0],
      blush: [0.40, 0.70, 1.0],
      flat: false,
    },
    matrix: {
      name: 'Emerald Matrix',
      shadow: [0.02, 0.24, 0.10],
      primary: [0.08, 0.88, 0.42],
      secondary: [0.44, 1.0, 0.68],
      hot: [0.88, 1.0, 0.92],
      eye: [0.65, 1.0, 0.78],
      blush: [0.55, 1.0, 0.45],
      flat: false,
    },
    graphite: {
      name: 'Graphite Pro',
      shadow: [0.22, 0.25, 0.31],
      primary: [0.58, 0.66, 0.78],
      secondary: [0.38, 0.64, 0.98],
      hot: [0.92, 0.95, 1.0],
      eye: [0.44, 0.72, 1.0],
      blush: [0.62, 0.70, 0.90],
      flat: true,
    },
  };

  function seededRand(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  const gauss = (v, w) => Math.exp(-(v * v) / (w * w));

  // --- The mask's shape. Units: x right, y down, z toward the back (the viewer looks from -z). -------------------

  const MASK_TOP = -0.50;
  const MASK_BOTTOM = 0.565;
  const MASK_HALF = 0.405;

  // Proportions measured from the reference mask (front view): width/height 0.77, squarish forehead, straight sides,
  // big almond eyes at 37% height, nose tip at 59%, thin curled moustache, wide smile line, narrow pointed goatee.

  /** Half-width of the mask's front silhouette at height y (0 outside). */
  function maskHalfWidth(y) {
    if (y < MASK_TOP || y > MASK_BOTTOM) return 0;
    if (y <= -0.25) {
      // Broad, squarish forehead with rounded corners
      const u = (y + 0.25) / (MASK_TOP + 0.25);
      return MASK_HALF * Math.pow(Math.max(0, 1 - Math.pow(u, 4)), 1 / 4);
    }
    if (y <= 0.18) {
      // Straight sides, a slight bulge over the cheekbones
      return MASK_HALF + 0.008 * Math.sin(((y + 0.25) / 0.43) * Math.PI);
    }
    // The jaw: tapering to a narrow, slightly rounded chin
    const t = (y - 0.18) / (MASK_BOTTOM - 0.18);
    return MASK_HALF * Math.pow(Math.cos(t * Math.PI * 0.5), 0.82);
  }

  /** Surface depth (more negative = closer to the viewer). */
  function maskZ(x, y) {
    const ax = Math.abs(x);
    // The curved shell: the sides sweep back so it reads as a 3D mask when it turns
    const nx = ax / 0.44;
    const ny = (y - 0.03) / 0.62;
    let z = -0.30 * Math.sqrt(Math.max(0.02, 1 - nx * nx * 0.92 - ny * ny * 0.5));

    // Brow ridge and the recessed eye sockets
    z -= gauss(y + 0.255, 0.05) * gauss(ax - 0.19, 0.13) * 0.04;
    const eu = (ax - 0.196) / 0.095;
    const ev = (y + 0.127) / 0.055;
    z += Math.exp(-(eu * eu + ev * ev) * 1.3) * 0.05;

    // Long straight nose, rounded tip and nostril wings
    const bridge = gauss(ax, 0.036) * smoothstep(-0.20, -0.09, y) * (1 - smoothstep(0.08, 0.15, y));
    const tip = gauss(ax, 0.052) * gauss(y - 0.11, 0.045);
    const wings = gauss(ax - 0.06, 0.028) * gauss(y - 0.125, 0.026);
    z -= bridge * 0.10 + tip * 0.09 + wings * 0.032;

    // High cheekbones and the round, smiling apple cheeks
    z -= gauss(ax - 0.25, 0.10) * gauss(y + 0.0, 0.08) * 0.05;
    z -= gauss(ax - 0.22, 0.08) * gauss(y - 0.13, 0.07) * 0.06;

    // Moustache, lips and the forward chin
    z -= gauss(ax, 0.13) * gauss(y - 0.215, 0.03) * 0.02;
    z -= gauss(ax, 0.10) * gauss(y - 0.28, 0.03) * 0.028;
    z -= gauss(ax, 0.07) * gauss(y - 0.47, 0.08) * 0.045;
    return z;
  }

  /**
   * The painted features at (x, y). `widen` thickens strokes and eyes for coarser (digit-sized) sampling.
   * @returns {{ hole: boolean, paint: number, blush: number, lip: boolean }} hole = the open eyes; paint = how
   *   strongly a painted stroke covers this point (0..1); blush = rosy-cheek amount; lip = the lower lip (moves when
   *   speaking).
   */
  function maskFeatures(x, y, widen = 1) {
    const ax = Math.abs(x);
    let paint = 0;
    const stroke = (dist, half) => smoothstep(half * widen + 0.0045, half * widen - 0.0015, dist);

    // Big almond eyes, slightly smiling (the outer corners dip), open
    const eu = (ax - 0.196) / 0.08;
    if (Math.abs(eu) <= 1) {
      const yc = -0.127 + 0.012 * eu * eu + 0.004 * eu;
      const top = 0.034 * Math.sqrt(widen) * Math.pow(1 - eu * eu, 0.62);
      const bottom = 0.024 * Math.sqrt(widen) * Math.pow(1 - eu * eu, 0.75);
      if (y > yc - top && y < yc + bottom) return { hole: true, paint: 0, blush: 0, lip: false };
    }

    // Bold brows: from above the inner eye corners, sweeping up and out to a peak, then down at the temples
    if (ax >= 0.05 && ax <= 0.32) {
      const t = (ax - 0.05) / 0.27;
      const yb = -0.222 - 0.09 * Math.sin(Math.pow(t, 1.3) * Math.PI * 0.62);
      const half = 0.006 + 0.011 * Math.pow(Math.sin(Math.min(1, t * 1.1) * Math.PI), 0.5);
      paint = Math.max(paint, stroke(Math.abs(y - yb), half));
    }

    // Thin handlebar moustache: from under the nose, out and up, the tips curling back at cheek level
    if (ax >= 0.008 && ax <= 0.265) {
      const t = (ax - 0.008) / 0.257;
      const ym = 0.19 + 0.025 * Math.sin(t * Math.PI * 0.8) - 0.13 * Math.pow(t, 3.2);
      const half = 0.006 + 0.012 * Math.pow(Math.sin(Math.min(1, t * 1.2) * Math.PI * 0.5), 0.5) * (1 - 0.65 * Math.pow(t, 3));
      paint = Math.max(paint, stroke(Math.abs(y - ym), half));
    }
    // The curls at the moustache tips
    {
      const d = Math.hypot(ax - 0.25, y - 0.072);
      paint = Math.max(paint, stroke(Math.abs(d - 0.017), 0.006) * (y < 0.08 || ax > 0.25 ? 1 : 0));
    }

    // The wide smile: a thin line from cheek to cheek, curving up at the ends
    let lip = false;
    if (ax <= 0.30) {
      const u = ax / 0.30;
      const ys = 0.262 - 0.15 * Math.pow(u, 2.1);
      const half = 0.004 + 0.002 * (1 - u * u);
      paint = Math.max(paint, stroke(Math.abs(y - ys), half));
      lip = y > ys + 0.004 && y < ys + 0.045 * (1 - u * u);
    }

    // The narrow, pointed goatee down to the chin
    if (y >= 0.30 && y <= 0.548) {
      const t = (y - 0.30) / 0.248;
      const half = 0.004 + 0.011 * Math.sin(Math.min(1, t * 2.2) * Math.PI * 0.5) * (1 - Math.pow(t, 1.8));
      paint = Math.max(paint, stroke(ax, half));
    }

    // Rosy cheeks at the outer edges
    const blush = gauss(Math.hypot(ax - 0.355, (y - 0.03) * 0.9), 0.045);
    return { hole: false, paint, blush, lip };
  }

  /**
   * Build the Core's particles: the mask (face, painted features, silhouette, eye glints) and the orbital rings,
   * sparks and CAD tracks around it.
   * @param {string} paletteKey - A PALETTES key.
   * @param {number[][] | null} customObjVertices - Normalized vertices of a custom .obj mask (replaces the built-in).
   */
  function generateCoreGeometry(paletteKey, customObjVertices) {
    const pal = PALETTES[paletteKey] || PALETTES.crimson;
    const rand = seededRand(20261130);
    const pts = { pos: [], size: [], col: [], meta: [], from: [] };
    const wireVerts = [];
    const wireAccents = [];

    const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const sphereFrom = () => {
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const r = 1.25 + rand() * 0.9;
      const s = Math.sqrt(1 - u * u);
      return [r * s * Math.cos(phi), r * u, r * s * Math.sin(phi)];
    };
    const push = (p, size, rgb, alpha, kind, phase, delayOrRing, twinkleOrRadius, from) => {
      pts.pos.push(p[0], p[1], p[2]);
      pts.size.push(size);
      pts.col.push(rgb[0], rgb[1], rgb[2], alpha);
      pts.meta.push(kind, phase, delayOrRing, twinkleOrRadius);
      const f = from || p;
      pts.from.push(f[0], f[1], f[2]);
    };
    const pushSeg = (a, b, accent) => {
      wireVerts.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      wireAccents.push(accent, accent);
    };

    // Chappa V2 colours: crimson digits shaded by the light, a few white-hot ones
    const digitLit = mix3(pal.primary, pal.secondary, 0.3).map((v) => Math.min(1, v * 1.08));
    const digitShade = mix3(pal.shadow, pal.primary, 0.72);

    if (Array.isArray(customObjVertices) && customObjVertices.length > 200) {
      const step = Math.max(1, Math.floor(customObjVertices.length / 3200));
      for (let i = 0; i < customObjVertices.length; i += step) {
        const v = customObjVertices[i];
        const lum = clamp(0.45 - v[2] * 0.6, 0.15, 1);
        push([v[0] * 0.72, v[1] * 0.72, v[2] * 0.72], 9, mix3(digitShade, digitLit, lum), 0.55 + lum * 0.4, 0,
          rand() * 6.28, rand(), 1.5 + rand() * 2.5, sphereFrom());
      }
    } else {
      const L = [-0.2, -0.35, -0.91];
      const eps = 0.006;
      const face = [];
      // Two layers of digits on the mask's surface: readable ones, and finer ones between them for texture
      const layers = [
        { step: 0.0198, size: 13.5, alpha: 1.0 },
        { step: 0.0128, size: 7.5, alpha: 0.42 },
      ];
      for (const layer of layers) {
        const cols = Math.ceil(0.84 / layer.step);
        const rows = Math.ceil((MASK_BOTTOM - MASK_TOP) / layer.step);
        for (let r = 0; r < rows; r += 1) {
          for (let c = 0; c < cols; c += 1) {
            const x = -0.42 + (c + 0.15 + rand() * 0.7) * layer.step;
            const y = MASK_TOP + (r + 0.15 + rand() * 0.7) * layer.step;
            const hw = maskHalfWidth(y);
            if (hw <= 0.004 || Math.abs(x) > hw - 0.004) continue;
            const f = maskFeatures(x, y, 1.9);
            // Features as negative space, as on Chappa V2
            if (f.hole || f.paint > 0.5) continue;
            const z = maskZ(x, y);
            const dzdx = (maskZ(x + eps, y) - maskZ(x - eps, y)) / (2 * eps);
            const dzdy = (maskZ(x, y + eps) - maskZ(x, y - eps)) / (2 * eps);
            const nl = Math.hypot(dzdx, dzdy, 1);
            const ndotl = Math.max(0, (dzdx * L[0] + dzdy * L[1] - L[2]) / nl);
            const edge = smoothstep(0, 0.12, 1 - Math.abs(x) / hw);
            const lum = clamp(0.38 + ndotl * 0.62 + Math.pow(ndotl, 10) * 0.25, 0.2, 1) * (0.68 + 0.32 * edge);
            const hotDigit = layer.alpha === 1.0 && rand() < 0.05 + 0.08 * Math.pow(lum, 3);
            let col = hotDigit ? pal.hot : mix3(digitShade, digitLit, lum);
            if (!hotDigit) col = mix3(col, pal.blush, f.blush * 0.5);
            const fade = 1 - clamp(f.paint * 2, 0, 1);
            const alpha = layer.alpha * (0.55 + 0.45 * lum) * fade;
            const size = layer.size * (0.9 + rand() * 0.25) * (hotDigit ? 1.08 : 1);
            face.push({ x, y, z, size, col, alpha, kind: f.lip ? 5 : 0, twinkle: 0.6 + rand() * 2.2,
              delay: ((y - MASK_TOP) / (MASK_BOTTOM - MASK_TOP)) * 0.6 + rand() * 0.4 });
          }
        }
      }
      // Far digits first, so nearer ones draw over them (normal alpha blending)
      face.sort((a, b) => b.z - a.z);
      for (const d of face) {
        push([d.x, d.y, d.z], d.size, d.col, d.alpha, d.kind, rand() * 6.28, d.delay, d.twinkle, sphereFrom());
      }

      // Chappa V2's eyes: digits deep in the eye holes, dormant until Chappa speaks
      for (const side of [-1, 1]) {
        for (let i = 0; i < 14; i += 1) {
          const ang = rand() * Math.PI * 2;
          const rad = Math.pow(rand(), 0.8);
          const ex = side * 0.196 + Math.cos(ang) * rad * 0.03;
          const ey = -0.124 + Math.sin(ang) * rad * 0.012;
          push([ex, ey, maskZ(ex, ey) + 0.04], 8 + (1 - rad) * 4, i % 3 === 0 ? pal.hot : pal.eye, 0.55 + (1 - rad) * 0.4, 6,
            rand() * 6.28, 0.9, 3 + rand() * 3, sphereFrom());
        }
      }
    }

    const maskCount = pts.size.length;

    // Assimilis Core tilted orbital rings
    const ringRadii = [0.86, 0.95, 1.04, 1.13, 1.22];
    for (let rIdx = 0; rIdx < ringRadii.length; rIdx += 1) {
      const radius = ringRadii[rIdx];
      const count = 260;
      const col = rIdx % 2 === 1 ? pal.secondary : pal.primary;
      for (let j = 0; j < count; j += 1) {
        const theta = (j / count) * Math.PI * 2 + (rand() - 0.5) * 0.02;
        const beacon = j % 33 === 0;
        push([0, 0, 0], beacon ? 9.5 : 6.5 + rand() * 1.5, beacon ? pal.hot : col, beacon ? 0.95 : 0.32 + rand() * 0.3, 3,
          theta, rIdx, radius + (rand() - 0.5) * 0.012);
      }
      const segs = 72;
      const tilt = 0.78 + ((rIdx * 0.29) % 0.64);
      const node = rIdx * 1.18 + 0.35;
      const cn = Math.cos(node);
      const sn = Math.sin(node);
      const ringPt = (a) => {
        const lx = radius * Math.cos(a);
        const ly = radius * Math.sin(a) * Math.cos(tilt);
        const lz = radius * Math.sin(a) * Math.sin(tilt);
        return [lx * cn - ly * sn, lx * sn + ly * cn, lz];
      };
      for (let s = 0; s < segs; s += 2) {
        pushSeg(ringPt((s / segs) * Math.PI * 2), ringPt(((s + 1) / segs) * Math.PI * 2), rIdx % 2);
      }
    }

    // Drifting sparks around the Core
    for (let i = 0; i < 420; i += 1) {
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const r = 1.05 + rand() * 0.55;
      const s = Math.sqrt(1 - u * u);
      push([r * s * Math.cos(phi), r * u, r * s * Math.sin(phi)], 6 + rand() * 2.5, i % 3 === 0 ? pal.secondary : pal.primary,
        0.20 + rand() * 0.30, 4, rand() * 6.28, 0, 0.6 + rand() * 1.4);
    }

    // Outer CAD reticle
    const outerR = 1.28;
    for (let i = 0; i < 64; i += 1) {
      if (i % 4 === 3) continue;
      const a0 = (i / 64) * Math.PI * 2;
      const a1 = ((i + 0.68) / 64) * Math.PI * 2;
      pushSeg([Math.cos(a0) * outerR, Math.sin(a0) * outerR, 0], [Math.cos(a1) * outerR, Math.sin(a1) * outerR, 0], i % 2);
    }

    return {
      pointCount: pts.size.length,
      maskCount,
      pos: new Float32Array(pts.pos),
      sizes: new Float32Array(pts.size),
      cols: new Float32Array(pts.col),
      metas: new Float32Array(pts.meta),
      froms: new Float32Array(pts.from),
      wireCount: wireVerts.length / 3,
      wireVerts: new Float32Array(wireVerts),
      wireAccents: new Float32Array(wireAccents),
    };
  }

  function parseObjVertices(objText) {
    const verts = [];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const line of String(objText || '').split(/\r?\n/)) {
      const m = /^v\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)/.exec(line.trim());
      if (!m) continue;
      const x = Number(m[1]), y = -Number(m[2]), z = -Number(m[3]);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      verts.push([x, y, z]);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    if (!verts.length) return [];
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
    const span = Math.max(0.001, maxX - minX, maxY - minY, maxZ - minZ);
    return verts.map((v) => [(v[0] - cx) / (span * 0.5), (v[1] - cy) / (span * 0.5), (v[2] - cz) / (span * 0.5)]);
  }

  /** A sharp '0' (left half) and '1' (right half): R = the digit, G = its soft glow. */
  function createBinaryGlyphTexture(gl) {
    const w = 512;
    const h = 256;
    const sharp = document.createElement('canvas');
    sharp.width = w;
    sharp.height = h;
    const sc = sharp.getContext('2d');
    sc.fillStyle = '#ffffff';
    sc.textAlign = 'center';
    sc.textBaseline = 'middle';
    sc.font = '800 184px "JetBrains Mono", "Consolas", "SFMono-Regular", ui-monospace, monospace';
    sc.fillText('0', 128, 134);
    sc.fillText('1', 384, 134);
    const glow = document.createElement('canvas');
    glow.width = w;
    glow.height = h;
    const gc = glow.getContext('2d');
    gc.filter = 'blur(16px)';
    gc.drawImage(sharp, 0, 0);
    gc.filter = 'none';
    const sd = sc.getImageData(0, 0, w, h).data;
    const gd = gc.getImageData(0, 0, w, h).data;
    const out = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      out[i * 4] = sd[i * 4 + 3];
      out[i * 4 + 1] = gd[i * 4 + 3];
      out[i * 4 + 3] = 255;
    }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, out);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return tex;
  }

  function compileProgram(gl, vsSrc, fsSrc) {
    const make = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const msg = gl.getShaderInfoLog(sh);
        gl.deleteShader(sh);
        throw new Error(`shader compile failed: ${msg}`);
      }
      return sh;
    };
    const vs = make(gl.VERTEX_SHADER, vsSrc);
    const fs = make(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const msg = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error(`program link failed: ${msg}`);
    }
    return prog;
  }

  const ASSEMBLE_SECONDS = 2.6;

  function mount(canvas, opts) {
    const options = opts || {};
    let paletteKey = PALETTES[options.palette] ? options.palette : 'crimson';
    let state = 'idle';
    let audioLevel = 0;
    let targetAudio = 0;
    let think = 0;
    let customVerts = null;
    let disposed = false;
    let paused = false;
    let rafId = 0;
    let yaw = 0;
    let pitch = 0.03;
    let targetYaw = 0;
    let targetPitch = 0.03;
    let lookX = 0;
    let lookY = 0;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    const startTime = performance.now();
    let assembleFrom = startTime;

    const reducedMotion = Boolean(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);

    let gl = null;
    try {
      gl = canvas.getContext('webgl2', {
        alpha: true,
        antialias: true,
        depth: false,
        premultipliedAlpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      // No WebGL2 here: the Canvas 2D fallback below draws the mask.
      gl = null;
    }

    let ptProg = null;
    let wireProg = null;
    let ptVao = null;
    let glyphTex = null;
    let wireVao = null;
    let buffers = [];
    let geom = generateCoreGeometry(paletteKey, customVerts);
    let ctx2d = null;
    const uni = {};

    function uploadGeometry() {
      if (!gl || !ptProg || !wireProg) return;
      for (const b of buffers) gl.deleteBuffer(b);
      buffers = [];
      if (ptVao) gl.deleteVertexArray(ptVao);
      if (wireVao) gl.deleteVertexArray(wireVao);
      const attr = (loc, data, size) => {
        const buf = gl.createBuffer();
        buffers.push(buf);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      };
      ptVao = gl.createVertexArray();
      gl.bindVertexArray(ptVao);
      attr(0, geom.pos, 3);
      attr(1, geom.sizes, 1);
      attr(2, geom.cols, 4);
      attr(3, geom.metas, 4);
      attr(4, geom.froms, 3);
      wireVao = gl.createVertexArray();
      gl.bindVertexArray(wireVao);
      attr(0, geom.wireVerts, 3);
      attr(1, geom.wireAccents, 1);
      gl.bindVertexArray(null);
    }

    if (gl) {
      try {
        ptProg = compileProgram(gl, PT_VS, PT_FS);
        wireProg = compileProgram(gl, WIRE_VS, WIRE_FS);
        glyphTex = createBinaryGlyphTexture(gl);
        for (const n of ['uRes', 'uCenter', 'uScale', 'uCamF', 'uDpr', 'uYaw', 'uPitch', 'uTime', 'uAudio', 'uPulse', 'uThink', 'uAssemble', 'uLook', 'uFlat', 'uGlyphs']) {
          uni[n] = gl.getUniformLocation(ptProg, n);
        }
        for (const n of ['uRes', 'uCenter', 'uScale', 'uCamF', 'uYaw', 'uPitch', 'uPrimary', 'uSecondary', 'uFlat', 'uFade']) {
          uni[`w_${n}`] = gl.getUniformLocation(wireProg, n);
        }
        uploadGeometry();
      } catch {
        // Shaders did not compile on this GPU: use the Canvas 2D fallback.
        gl = null;
      }
    }
    if (!gl) ctx2d = canvas.getContext('2d');

    const onDown = (e) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onMove = (e) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        lookX = clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
        lookY = clamp(((e.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
      }
      if (!dragging) return;
      targetYaw = clamp(targetYaw + (e.clientX - lastX) * 0.008, -1.15, 1.15);
      targetPitch = clamp(targetPitch + (e.clientY - lastY) * 0.007, -0.65, 0.65);
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onUp = () => { dragging = false; };
    const onDblClick = () => { targetYaw = 0; targetPitch = 0.03; };
    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    canvas.addEventListener('dblclick', onDblClick);

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, root.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      return { w, h, cssW: Math.max(1, rect.width), cssH: Math.max(1, rect.height), dpr };
    }

    function schedule() {
      if (!disposed && !paused && !rafId) rafId = requestAnimationFrame(renderFrame);
    }

    function renderFrame(now) {
      rafId = 0;
      if (disposed || paused) return;
      schedule();
      if (document.hidden) return;

      const { w, h, cssW, cssH, dpr } = resize();
      const t = reducedMotion ? 0 : (now - startTime) * 0.001;
      const assemble = reducedMotion ? 2 : (now - assembleFrom) / 1000 / ASSEMBLE_SECONDS;
      const pal = PALETTES[paletteKey] || PALETTES.crimson;
      const pulse = state === 'thinking' ? 0.85 : state === 'listening' ? 0.5 : state === 'speaking' ? 0.4 : 0.06;
      think += ((state === 'thinking' ? 1 : 0) - think) * 0.06;
      audioLevel += (targetAudio - audioLevel) * 0.18;
      const voice = state === 'speaking' ? Math.max(audioLevel, 0.22 + 0.2 * Math.abs(Math.sin(t * 7.5))) : audioLevel;

      if (!dragging && !reducedMotion) {
        yaw += (Math.sin(t * 0.26) * 0.18 + lookX * 0.14 - yaw) * 0.05;
        pitch += (0.03 + Math.cos(t * 0.21) * 0.04 + lookY * 0.08 - pitch) * 0.05;
      } else {
        yaw += (targetYaw - yaw) * 0.12;
        pitch += (targetPitch - pitch) * 0.12;
      }

      const scale = Math.min(cssW, cssH) * 0.40;
      const cx = cssW * 0.5;
      const cy = cssH * 0.49;

      if (gl && ptProg && wireProg) {
        gl.viewport(0, 0, w, h);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND);

        gl.useProgram(wireProg);
        gl.blendFunc(gl.SRC_ALPHA, pal.flat ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE);
        gl.bindVertexArray(wireVao);
        gl.uniform2f(uni.w_uRes, cssW, cssH);
        gl.uniform2f(uni.w_uCenter, cx, cy);
        gl.uniform1f(uni.w_uScale, scale);
        gl.uniform1f(uni.w_uCamF, 2.75);
        gl.uniform1f(uni.w_uYaw, yaw);
        gl.uniform1f(uni.w_uPitch, pitch);
        gl.uniform3fv(uni.w_uPrimary, pal.primary);
        gl.uniform3fv(uni.w_uSecondary, pal.secondary);
        gl.uniform1f(uni.w_uFlat, pal.flat ? 1 : 0);
        gl.uniform1f(uni.w_uFade, clamp(assemble * 1.4, 0, 1));
        gl.drawArrays(gl.LINES, 0, geom.wireCount);

        gl.useProgram(ptProg);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, glyphTex);
        gl.uniform1i(uni.uGlyphs, 0);
        gl.uniform2f(uni.uRes, cssW, cssH);
        gl.uniform2f(uni.uCenter, cx, cy);
        gl.uniform1f(uni.uScale, scale);
        gl.uniform1f(uni.uCamF, 2.75);
        gl.uniform1f(uni.uDpr, dpr);
        gl.uniform1f(uni.uYaw, yaw);
        gl.uniform1f(uni.uPitch, pitch);
        gl.uniform1f(uni.uTime, t);
        gl.uniform1f(uni.uAudio, voice);
        gl.uniform1f(uni.uPulse, pulse);
        gl.uniform1f(uni.uThink, think);
        gl.uniform1f(uni.uAssemble, assemble);
        gl.uniform2f(uni.uLook, lookX, lookY);
        gl.uniform1f(uni.uFlat, pal.flat ? 1 : 0);
        gl.bindVertexArray(ptVao);
        // The mask: crisp digits, normal alpha blending (sorted far to near)
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.drawArrays(gl.POINTS, 0, geom.maskCount);
        // Rings and sparks: glowing, additive (Graphite stays flat)
        gl.blendFunc(gl.SRC_ALPHA, pal.flat ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE);
        gl.drawArrays(gl.POINTS, geom.maskCount, geom.pointCount - geom.maskCount);
        gl.bindVertexArray(null);
      } else if (ctx2d) {
        // Canvas 2D fallback: the assembled mask as small additive dots
        ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx2d.clearRect(0, 0, cssW, cssH);
        ctx2d.font = '700 8px "JetBrains Mono", Consolas, monospace';
        ctx2d.textAlign = 'center';
        ctx2d.textBaseline = 'middle';
        const cyY = Math.cos(yaw), syY = Math.sin(yaw);
        const cpP = Math.cos(pitch), spP = Math.sin(pitch);
        const pos = geom.pos;
        const col = geom.cols;
        for (let i = 0; i < geom.maskCount; i += 1) {
          if (geom.sizes[i] < 8) continue;
          const px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2];
          const x1 = px * cyY + pz * syY;
          const z1 = -px * syY + pz * cyY;
          const y2 = py * cpP - z1 * spP;
          const z2 = py * spP + z1 * cpP;
          const persp = 2.75 / Math.max(0.45, 2.75 + z2);
          const r8 = Math.round(col[i * 4] * 255);
          const g8 = Math.round(col[i * 4 + 1] * 255);
          const b8 = Math.round(col[i * 4 + 2] * 255);
          ctx2d.fillStyle = `rgba(${r8},${g8},${b8},${(col[i * 4 + 3] * 0.8).toFixed(2)})`;
          ctx2d.fillText(i % 2 ? '1' : '0', cx + x1 * scale * persp, cy + y2 * scale * persp);
        }
      }
    }

    schedule();

    const rebuild = () => {
      geom = generateCoreGeometry(paletteKey, customVerts);
      uploadGeometry();
    };

    return {
      get mode() { return gl ? 'webgl2' : 'canvas2d'; },
      get pointCount() { return geom.pointCount; },
      get maskCount() { return geom.maskCount; },
      setPalette(nextKey) {
        if (!PALETTES[nextKey] || nextKey === paletteKey) return;
        paletteKey = nextKey;
        rebuild();
      },
      setState(nextState) {
        state = String(nextState || 'idle');
      },
      setAudioLevel(lvl) {
        targetAudio = clamp(Number(lvl) || 0, 0, 1);
      },
      setPaused(p) {
        paused = Boolean(p);
        if (!paused) schedule();
      },
      /** Play the assembly again (the particles swirl in and form the mask). */
      reassemble() {
        assembleFrom = performance.now();
      },
      loadObj(objText) {
        const verts = parseObjVertices(objText);
        if (verts.length <= 200) return false;
        customVerts = verts;
        rebuild();
        assembleFrom = performance.now();
        return true;
      },
      resetMask() {
        customVerts = null;
        rebuild();
        assembleFrom = performance.now();
      },
      dispose() {
        disposed = true;
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        canvas.removeEventListener('pointerdown', onDown);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        canvas.removeEventListener('dblclick', onDblClick);
        if (gl) {
          for (const b of buffers) gl.deleteBuffer(b);
          if (ptVao) gl.deleteVertexArray(ptVao);
          if (wireVao) gl.deleteVertexArray(wireVao);
          if (glyphTex) gl.deleteTexture(glyphTex);
          if (ptProg) gl.deleteProgram(ptProg);
          if (wireProg) gl.deleteProgram(wireProg);
        }
      },
    };
  }

  root.ChappaParticleCore = {
    mount,
    PALETTES,
    parseObjVertices,
    /** For tests and previews: the built-in mask's shape. */
    _shape: { maskHalfWidth, maskZ, maskFeatures, generateCoreGeometry },
  };
})(typeof window !== 'undefined' ? window : globalThis);
