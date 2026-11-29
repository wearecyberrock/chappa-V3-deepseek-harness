/* ==========================================================================
   Chappa V3 — Crimson WebGL2 Binary (0/1) Particle Guy Fawkes Core
   Hardware-accelerated WebGL2 GLSL ES 3.00 GPU particle engine textured with
   a razor-sharp 512x256 monospace `0` / `1` glyph atlas + Assimilis Core
   tilted orbital binary rings & CAD wireframes.

   Two-pass GPU rendering:
     Pass 1 (Depth-sorted alpha blend): Hooded Guy Fawkes Hacker Mask sculpted
       from crisp, individually readable glowing crimson `0` and `1` particles
       with analytical 3D studio normal shading (zero white blowout!), dark
       carved almond eye slits, arched eyebrows, prominent nose & cheekbones,
       curly upturned handlebar mustache, smirk, pointed goatee, and draped hood.
     Pass 2 (Additive holographic blend): Assimilis Core tilted 3D orbital
       binary rings & drifting neural `0`/`1` sparks surrounding the mask.

   Defaults to Crimson Red (`crimson`) with 5 live-switchable palettes.
   Gracefully falls back to Canvas 2D when WebGL2 is unavailable.
   ========================================================================== */
(function (root) {
  'use strict';
  if (root && root.ChappaParticleCore) return;

  const PT_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aSize;
layout(location = 2) in vec4 aColor;
// x = kind (0=face, 1=eye-glint, 2=hood, 3=ring, 4=dust, 5=mouth-lip)
// y = phase (or orbit theta for rings)
// z = ringIdx (for kind==3) OR initialBit (0.0 / 1.0)
// w = orbitRadius (for kind==3) OR flickerRate
layout(location = 3) in vec4 aMeta;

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
uniform vec2 uLook;

out vec4 vColor;
out float vDepth;
out float vKind;
out float vBit;

void main() {
  vec3 p = aPos;
  float kind = aMeta.x;
  float phase = aMeta.y;
  float bitVal = 0.0;

  if (kind > 2.5 && kind < 3.5) {
    // Assimilis Core tilted orbital binary rings revolving cleanly around the hooded mask
    float ringIdx = aMeta.z;
    float dir = mod(ringIdx, 2.0) < 0.5 ? 1.0 : -1.0;
    float speed = (0.11 + ringIdx * 0.026) * (1.0 + uPulse * 1.25) * dir;
    float theta = phase + uTime * speed;
    float r = aMeta.w * (1.0 + uAudio * 0.032);
    float tilt = 0.78 + mod(ringIdx * 0.29, 0.64);
    float node = ringIdx * 1.18 + 0.35;
    float lx = r * cos(theta);
    float ly = r * sin(theta) * cos(tilt);
    float lz = r * sin(theta) * sin(tilt);
    float cn = cos(node), sn = sin(node);
    p = vec3(lx * cn - ly * sn, lx * sn + ly * cn, lz);
    bitVal = mod(floor(phase * 13.7 + uTime * (1.1 + uPulse * 2.0)), 2.0);
  } else {
    float baseBit = aMeta.z;
    float flick = aMeta.w;
    bitVal = mod(baseBit + floor(uTime * flick * (1.0 + uPulse * 1.6) + phase), 2.0);

    // Subtle organic breathing on mask & hood
    if (kind < 2.5 || kind > 4.5) {
      float breath = sin(uTime * 1.35 + phase * 0.35) * 0.0045;
      p.y += breath;
      p.z += cos(uTime * 1.1 + p.x * 3.5) * 0.0035;
    }

    // Speaking smirk/jaw pulse on lower lip rim
    if (kind > 4.5) {
      float openAmt = uAudio * 0.068 + uPulse * 0.012;
      p.y += openAmt * max(0.0, 1.0 - abs(p.x) * 4.5);
      p.z -= openAmt * 0.22;
    }

    // Subtle crimson iris scanner glint deep inside the dark almond eye cutouts
    if (kind > 0.5 && kind < 1.5) {
      p.x += uLook.x * 0.016;
      p.y += uLook.y * 0.010;
    }

    // Ambient outer binary dust gently drifting
    if (kind > 3.5 && kind < 4.5) {
      float ang = uTime * 0.042 + phase;
      float ca = cos(ang), sa = sin(ang);
      p = vec3(
        p.x * ca - p.z * sa,
        p.y + sin(uTime * 0.65 + phase * 2.7) * 0.02,
        p.x * sa + p.z * ca
      );
    }
  }

  // Camera orbit rotation (yaw then pitch)
  float cy = cos(uYaw), sy = sin(uYaw);
  float cp = cos(uPitch), sp = sin(uPitch);
  float x1 = p.x * cy + p.z * sy;
  float z1 = -p.x * sy + p.z * cy;
  float y2 = p.y * cp - z1 * sp;
  float z2 = p.y * sp + z1 * cp;

  float persp = uCamF / max(0.45, (uCamF + z2));
  float sx = uCenter.x + x1 * uScale * persp;
  float sy2 = uCenter.y + y2 * uScale * persp;
  float ndcX = (sx / uRes.x) * 2.0 - 1.0;
  float ndcY = 1.0 - (sy2 / uRes.y) * 2.0;

  gl_Position = vec4(ndcX, ndcY, clamp(z2 * 0.25, -0.95, 0.95), 1.0);
  float voiceBoost = (kind > 4.5) ? (1.0 + uAudio * 0.32) : (1.0 + uAudio * 0.08);
  gl_PointSize = clamp(aSize * persp * uDpr * voiceBoost, 3.0, 24.0);

  vDepth = clamp(0.72 - z2 * 0.45, 0.16, 1.0);
  vColor = vec4(aColor.rgb * (0.78 + 0.34 * vDepth), aColor.a * (0.68 + 0.32 * vDepth));
  vKind = kind;
  vBit = step(0.5, bitVal);
}`;

  const PT_FS = `#version 300 es
precision mediump float;
in vec4 vColor;
in float vDepth;
in float vKind;
in float vBit;

uniform sampler2D uGlyphAtlas;
uniform float uFlat;
uniform float uPass; // 0.0 = sculpted mask/hood (crisp alpha blend), 1.0 = glowing additive rings/sparks

out vec4 outColor;

void main() {
  vec2 uv = vec2((gl_PointCoord.x + vBit) * 0.5, gl_PointCoord.y);
  vec4 tex = texture(uGlyphAtlas, uv);
  float sharpGlyph = tex.r;
  float softHalo   = tex.g;

  if (uFlat > 0.5) {
    if (sharpGlyph < 0.12) discard;
    outColor = vec4(vColor.rgb, vColor.a * sharpGlyph);
    return;
  }

  if (uPass < 0.5) {
    // Sculpted Hooded Guy Fawkes Mask pass: razor-crisp individually readable '0' and '1' digits
    float haloAmt = (vKind > 1.5 && vKind < 2.5) ? 0.14 : 0.26;
    float alpha = clamp((sharpGlyph * 0.96 + softHalo * haloAmt) * vColor.a, 0.0, 1.0);
    if (alpha < 0.04) discard;
    // Keep rich saturated crimson on the glyph body; crisp bright core only at glyph center
    vec3 rgb = mix(vColor.rgb * 0.82, vColor.rgb * 1.18, sharpGlyph);
    outColor = vec4(rgb, alpha);
  } else {
    // Assimilis Core orbital binary rings & sparks pass: glowing additive holography
    float alpha = clamp((sharpGlyph * 0.92 + softHalo * 0.44) * vColor.a, 0.0, 1.0);
    if (alpha < 0.02) discard;
    vec3 rgb = mix(vColor.rgb, vec3(1.0, 0.9, 0.92), sharpGlyph * 0.34 * vDepth);
    outColor = vec4(rgb, alpha);
  }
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
out vec4 outColor;

void main() {
  vec3 c = mix(uPrimary, uSecondary, vAccent);
  float a = (uFlat > 0.5 ? 0.20 : 0.26) * vDepth;
  outColor = vec4(c, a);
}`;

  const PALETTES = {
    crimson: {
      name: 'Chappa Crimson',
      shadow: [0.36, 0.02, 0.06],
      primary: [0.96, 0.09, 0.20],
      secondary: [1.0, 0.36, 0.42],
      hot: [1.0, 0.84, 0.86],
      eye: [1.0, 0.14, 0.22],
      hood: [0.44, 0.03, 0.08],
      flat: false,
    },
    assimilis: {
      name: 'Assimilis Violet',
      shadow: [0.22, 0.08, 0.42],
      primary: [0.64, 0.36, 1.0],
      secondary: [0.26, 0.86, 1.0],
      hot: [0.90, 0.94, 1.0],
      eye: [0.42, 0.96, 1.0],
      hood: [0.26, 0.10, 0.50],
      flat: false,
    },
    cyan: {
      name: 'Hologram Cyan',
      shadow: [0.03, 0.22, 0.38],
      primary: [0.08, 0.80, 1.0],
      secondary: [0.50, 0.94, 1.0],
      hot: [0.90, 0.99, 1.0],
      eye: [0.62, 0.96, 1.0],
      hood: [0.05, 0.28, 0.48],
      flat: false,
    },
    matrix: {
      name: 'Emerald Matrix',
      shadow: [0.02, 0.24, 0.10],
      primary: [0.08, 0.88, 0.42],
      secondary: [0.44, 1.0, 0.68],
      hot: [0.86, 1.0, 0.90],
      eye: [0.65, 1.0, 0.78],
      hood: [0.04, 0.30, 0.15],
      flat: false,
    },
    graphite: {
      name: 'Graphite Pro',
      shadow: [0.22, 0.25, 0.31],
      primary: [0.58, 0.66, 0.78],
      secondary: [0.38, 0.64, 0.98],
      hot: [0.92, 0.95, 1.0],
      eye: [0.44, 0.72, 1.0],
      hood: [0.24, 0.27, 0.33],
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

  /**
   * Build a razor-sharp 512x256 WebGL2 glyph atlas containing crisp bold '0' (left) and '1' (right):
   *   R channel = high-contrast monospace digit glyph
   *   G channel = soft radial bloom halo
   */
  function createBinaryGlyphTexture(gl) {
    const w = 512;
    const h = 256;
    const sharpCv = document.createElement('canvas');
    sharpCv.width = w;
    sharpCv.height = h;
    const sc = sharpCv.getContext('2d');
    sc.clearRect(0, 0, w, h);
    sc.fillStyle = '#ffffff';
    sc.textAlign = 'center';
    sc.textBaseline = 'middle';
    sc.font = '800 184px "JetBrains Mono", "Consolas", "SFMono-Regular", ui-monospace, monospace';
    sc.fillText('0', 128, 134);
    sc.fillText('1', 384, 134);

    const haloCv = document.createElement('canvas');
    haloCv.width = w;
    haloCv.height = h;
    const hc = haloCv.getContext('2d');
    hc.clearRect(0, 0, w, h);
    hc.filter = 'blur(16px)';
    hc.drawImage(sharpCv, 0, 0);
    hc.filter = 'none';

    const sData = sc.getImageData(0, 0, w, h).data;
    const hData = hc.getImageData(0, 0, w, h).data;
    const out = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      const idx = i * 4;
      out[idx] = sData[idx + 3];
      out[idx + 1] = hData[idx + 3];
      out[idx + 2] = 0;
      out[idx + 3] = 255;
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

  // --- Sculpted Guy Fawkes Hacker Mask Analytical Geometry (smooth forehead, iconic V-chin) ---

  /** Half-width of the Guy Fawkes porcelain mask silhouette at vertical coordinate y in [-0.44, 0.52]. */
  function maskHalfWidth(y) {
    if (y < -0.44 || y > 0.52) return 0;
    if (y <= -0.10) {
      // Smooth rounded oval forehead (zero pointy peak!)
      const u = (y + 0.10) / -0.34; // 0 at temples -> 1 at top crown
      return 0.345 * Math.sqrt(Math.max(0, 1.0 - u * u));
    }
    if (y <= 0.08) {
      // Broad high cheekbones
      const t = (y + 0.10) / 0.18;
      return 0.345 + 0.015 * Math.sin(t * Math.PI);
    }
    // Iconic sharp Guy Fawkes V-tapered jaw down to crisp pointed chin at y = 0.52
    const t = (y - 0.08) / 0.44;
    const vTaper = Math.pow(Math.max(0, 1 - t), 0.88);
    const chinTip = Math.pow(Math.max(0, 1 - t * t), 0.32);
    return 0.345 * vTaper * (0.76 + 0.24 * chinTip);
  }

  /** Analytical 3D relief heightfield z(x, y) — MORE NEGATIVE Z protrudes toward the viewer. */
  function maskZ(x, y) {
    const ax = Math.abs(x);
    const w = Math.max(0.05, maskHalfWidth(y));
    const nx = clamp(ax / w, 0, 1);
    const ny = clamp((y - 0.02) / 0.52, -1, 1);
    const dome = Math.sqrt(Math.max(0.015, 1.0 - nx * nx * 0.82 - ny * ny * 0.62));
    let z = -0.26 * dome;

    // Prominent arched brow bone right above eye sockets
    const browCurveY = -0.182 - 0.030 * Math.sin(clamp((ax - 0.04) / 0.21, 0, 1) * Math.PI);
    const browRidge = Math.exp(-Math.pow((y - browCurveY) / 0.044, 2)) * Math.exp(-Math.pow((ax - 0.135) / 0.115, 2));
    z -= browRidge * 0.055;

    // Recessed orbital eye sockets + sculpted upper/lower porcelain eyelids
    const eu = (ax - 0.144) / 0.086;
    const ev = (y + 0.092 + eu * 0.010) / 0.044;
    const eyeR2 = eu * eu + ev * ev;
    z += Math.exp(-eyeR2 * 1.45) * 0.072;
    const lidRim = Math.exp(-Math.pow(Math.sqrt(eyeR2) - 0.96, 2) / 0.09);
    z -= lidRim * 0.034;

    // Long, straight-curved, proud Guy Fawkes nose bridge & sculpted rounded tip
    const noseBridge = Math.exp(-Math.pow(ax / 0.036, 2)) * smoothstep(-0.17, -0.06, y) * (1 - smoothstep(0.07, 0.155, y));
    const noseTip = Math.exp(-Math.pow(ax / 0.052, 2)) * Math.exp(-Math.pow((y - 0.098) / 0.044, 2));
    const nostril = Math.exp(-Math.pow((ax - 0.056) / 0.025, 2)) * Math.exp(-Math.pow((y - 0.108) / 0.024, 2));
    z -= noseBridge * 0.115 + noseTip * 0.098 + nostril * 0.036;

    // Prominent high rounded cheekbones (catching dramatic studio light)
    const cheek = Math.exp(-Math.pow((ax - 0.195) / 0.095, 2)) * Math.exp(-Math.pow((y - 0.018) / 0.082, 2));
    z -= cheek * 0.082;

    // Subtle concave cheek hollow beneath cheekbones
    const hollow = Math.exp(-Math.pow((ax - 0.19) / 0.078, 2)) * Math.exp(-Math.pow((y - 0.185) / 0.085, 2));
    z += hollow * 0.028;

    // Sculpted upper lip, lower lip, and pointed chin
    const upperLip = Math.exp(-Math.pow(ax / 0.125, 2)) * Math.exp(-Math.pow((y - 0.185) / 0.038, 2));
    const lowerLip = Math.exp(-Math.pow(ax / 0.10, 2)) * Math.exp(-Math.pow((y - 0.258) / 0.032, 2));
    const chinProm = Math.exp(-Math.pow(ax / 0.075, 2)) * Math.exp(-Math.pow((y - 0.425) / 0.085, 2));
    z -= upperLip * 0.032 + lowerLip * 0.034 + chinProm * 0.052;

    return z;
  }

  /**
   * Evaluate dark carved Guy Fawkes mask features:
   *   cut: true inside dark carved features (eyebrows, eye slits, curly mustache, smirk, goatee)
   *   rim: [0..1] crisp crimson rim highlight right along feature contours
   *   isLip: true along the lower smirk rim for speaking animation
   */
  function evaluateGuyFawkesFeatures(x, y) {
    const ax = Math.abs(x);
    let rim = 0;

    // 1. Dark almond eye slits (clean dark cutout, crisp crimson eyelids)
    const eu = (ax - 0.144) / 0.084;
    if (Math.abs(eu) < 1.25) {
      const eyeCenterY = -0.092 - eu * 0.009;
      if (Math.abs(eu) < 1.0) {
        const hh = 0.028 * Math.pow(Math.max(0, 1 - eu * eu), 0.78);
        const dy = Math.abs(y - eyeCenterY);
        if (dy < hh) return { cut: true, rim: 0, isLip: false };
        if (dy < hh + 0.022) rim = Math.max(rim, 1.0 - (dy - hh) / 0.022);
      }
    }

    // 2. Arched Guy Fawkes eyebrows (angled upward from bridge, peaking over eye)
    if (ax >= 0.042 && ax <= 0.268) {
      const t = (ax - 0.042) / 0.226;
      const browY = -0.156 - 0.056 * Math.sin(Math.pow(t, 0.85) * Math.PI) - 0.012 * t;
      const thick = 0.017 * Math.sin(Math.pow(t, 0.75) * Math.PI);
      const dy = Math.abs(y - browY);
      if (dy < thick) return { cut: true, rim: 0, isLip: false };
      if (dy < thick + 0.018) rim = Math.max(rim, (1.0 - (dy - thick) / 0.018) * 0.82);
    }

    // 3. Iconic curly upturned handlebar mustache
    if (ax >= 0.012 && ax <= 0.258) {
      const t = (ax - 0.012) / 0.246;
      const musY = 0.162 + 0.032 * Math.sin(t * Math.PI * 0.72) - 0.126 * Math.pow(t, 1.92);
      const thick = 0.023 * Math.pow(Math.sin(t * Math.PI), 0.62) + 0.005 * (1 - t);
      const dy = Math.abs(y - musY);
      if (dy < thick) return { cut: true, rim: 0, isLip: false };
      if (dy < thick + 0.020) rim = Math.max(rim, (1.0 - (dy - thick) / 0.020) * 0.88);
    }

    // 4. Subtle knowing smirk line beneath the mustache
    let isLip = false;
    if (ax <= 0.185) {
      const u = ax / 0.185;
      const smirkY = 0.228 - 0.068 * u * u;
      const thick = 0.010 * (1.0 - 0.52 * u * u);
      const dy = Math.abs(y - smirkY);
      if (dy < thick) return { cut: true, rim: 0, isLip: true };
      if (dy < thick + 0.026) {
        isLip = y >= smirkY;
        rim = Math.max(rim, (1.0 - (dy - thick) / 0.026) * 0.72);
      }
    }

    // 5. Pointed vertical Guy Fawkes goatee / soul patch tapering cleanly to chin tip
    if (y >= 0.285 && y <= 0.512) {
      const t = (y - 0.285) / 0.227;
      const gw = t < 0.22
        ? 0.030 + (t / 0.22) * 0.012
        : 0.042 * Math.pow(Math.max(0, 1 - (t - 0.22) / 0.78), 0.90);
      if (ax < gw) return { cut: true, rim: 0, isLip: false };
      if (ax < gw + 0.020) rim = Math.max(rim, (1.0 - (ax - gw) / 0.020) * 0.76);
    }

    return { cut: false, rim, isLip };
  }

  /**
   * Sculpt the Hooded Guy Fawkes Hacker Mask + Assimilis Orbital Rings in two clean GPU passes:
   *   solidPts (Pass 1, back-to-front sorted alpha blend): crisp, individually legible `0` & `1`
   *     particles forming the dark hood and sculpted crimson Guy Fawkes mask with zero white blowout.
   *   glowPts  (Pass 2, additive blend): Assimilis Core tilted orbital binary rings & sparks.
   */
  function generateCoreGeometry(paletteKey, customObjVertices) {
    const pal = PALETTES[paletteKey] || PALETTES.crimson;
    const rand = seededRand(20261129);
    const solidList = [];
    const glowPos = [];
    const glowSizes = [];
    const glowCols = [];
    const glowMetas = [];
    const wireVerts = [];
    const wireAccents = [];

    const pushSolid = (x, y, z, size, rgb, alpha, kind, phase, bit, flick) => {
      solidList.push({ x, y, z, size, r: rgb[0], g: rgb[1], b: rgb[2], a: alpha, kind, phase, bit, flick });
    };

    const pushGlow = (x, y, z, size, rgb, alpha, kind, phase, metaZ, metaW) => {
      glowPos.push(x, y, z);
      glowSizes.push(size);
      glowCols.push(rgb[0], rgb[1], rgb[2], alpha);
      glowMetas.push(kind, phase, metaZ, metaW);
    };

    const pushSeg = (a, b, accent) => {
      wireVerts.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      wireAccents.push(accent, accent);
    };

    const mix3 = (a, b, t) => [
      a[0] * (1 - t) + b[0] * t,
      a[1] * (1 - t) + b[1] * t,
      a[2] * (1 - t) + b[2] * t,
    ];

    if (Array.isArray(customObjVertices) && customObjVertices.length > 200) {
      const step = Math.max(1, Math.floor(customObjVertices.length / 8000));
      for (let i = 0; i < customObjVertices.length; i += step) {
        const v = customObjVertices[i];
        const mixT = clamp((v[1] + 0.7) / 1.4, 0, 1);
        const col = mix3(pal.primary, pal.secondary, mixT);
        pushSolid(v[0] * 0.78, v[1] * 0.78, v[2] * 0.78, 7.2 + rand() * 3.0, col, 0.88, 0, rand() * 6.28, rand() < 0.5 ? 0 : 1, 0.25 + rand() * 0.65);
      }
    } else {
      // Front-top studio light matching iconic Guy Fawkes photography
      const lx = -0.14;
      const ly = -0.32;
      const lz = -0.94;
      const eps = 0.008;

      // 1. Crisp, Individually Legible Binary 0/1 Guy Fawkes Mask (~4,800 spaced 0/1 glyphs on 3D relief)
      const cols = 74;
      const rows = 92;
      const xMin = -0.37;
      const xMax = 0.37;
      const yMin = -0.445;
      const yMax = 0.525;
      const dxStep = (xMax - xMin) / cols;
      const dyStep = (yMax - yMin) / rows;

      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          // Mild jitter keeps organic particle flow while preserving crisp readable '0' and '1' digits
          const x = xMin + (c + 0.30 + rand() * 0.40) * dxStep;
          const y = yMin + (r + 0.30 + rand() * 0.40) * dyStep;
          const halfW = maskHalfWidth(y);
          if (halfW <= 0.005 || Math.abs(x) > halfW) continue;

          const feat = evaluateGuyFawkesFeatures(x, y);
          if (feat.cut) continue;

          const z = maskZ(x, y);
          // Outward normal facing -Z for surface z = f(x, y): N = normalize(+df/dx, +df/dy, -1)
          const dzdx = (maskZ(x + eps, y) - maskZ(x - eps, y)) / (2 * eps);
          const dzdy = (maskZ(x, y + eps) - maskZ(x, y - eps)) / (2 * eps);
          const nLen = Math.hypot(dzdx, dzdy, -1.0) || 1;
          const nx = dzdx / nLen;
          const ny = dzdy / nLen;
          const nz = -1.0 / nLen;

          const ndotl = Math.max(0, nx * lx + ny * ly + nz * lz);
          // Boost proud nose bridge & cheekbones softly for unmistakable sculptural depth
          const noseHighlight = Math.exp(-Math.pow(x / 0.042, 2)) * smoothstep(-0.15, -0.02, y) * (1 - smoothstep(0.08, 0.15, y)) * 0.32;
          const cheekHighlight = Math.exp(-Math.pow((Math.abs(x) - 0.19) / 0.095, 2)) * Math.exp(-Math.pow((y - 0.015) / 0.08, 2)) * 0.24;
          const spec = Math.pow(Math.max(0, ndotl), 5.0) * 0.34;
          const edgeDist = 1.0 - Math.abs(x) / Math.max(0.03, halfW);
          const edgeShade = smoothstep(0.0, 0.16, edgeDist);

          const lum = clamp(
            (0.14 + ndotl * 0.62 + noseHighlight + cheekHighlight + spec + feat.rim * 0.28) * (0.48 + 0.52 * edgeShade),
            0.12,
            1.0,
          );

          // Rich Crimson 3-stop tonal shading: deep blood shadow -> laser crimson -> coral-white highlights
          let col;
          if (lum < 0.45) {
            col = mix3(pal.shadow, pal.primary, lum / 0.45);
          } else if (lum < 0.82) {
            col = mix3(pal.primary, pal.secondary, (lum - 0.45) / 0.37);
          } else {
            col = mix3(pal.secondary, pal.hot, (lum - 0.82) / 0.18);
          }

          const ptSize = 6.2 + lum * 3.8 + feat.rim * 1.4;
          const alpha = clamp(0.42 + lum * 0.54, 0.36, 0.96);
          const bit = ((r * 3 + c * 5) & 1) ^ (rand() < 0.3 ? 1 : 0);
          const flick = feat.rim > 0.35 ? 0.16 : (0.30 + rand() * 0.55);

          pushSolid(x, y, z, ptSize, col, alpha, feat.isLip ? 5 : 0, rand() * 6.28, bit, flick);
        }
      }

      // 2. Subtle sinister crimson scanner glints deep inside the dark almond eye slits
      for (const side of [-1, 1]) {
        for (let i = 0; i < 18; i += 1) {
          const ang = rand() * Math.PI * 2;
          const rad = Math.pow(rand(), 0.75);
          const ex = side * 0.144 + Math.cos(ang) * rad * 0.015;
          const ey = -0.092 + Math.sin(ang) * rad * 0.008;
          const ez = -0.175;
          const core = 1 - rad;
          pushSolid(ex, ey, ez, 4.6 + core * 2.8, pal.eye, 0.35 + core * 0.55, 1, rand() * 6.28, i % 2, 1.4);
        }
      }

      // 3. Dramatic Pointed Dark Hood & Draped Hoodie Shoulders (~3,400 shadowed crimson 0/1 particles)
      //    Cleanly arches behind and around the mask without ever colliding with the rounded forehead
      for (let i = 0; i < 3400; i += 1) {
        const t = rand();
        let hx;
        let hy;
        let hz;
        let rimLight = 0;
        if (t < 0.70) {
          const u = t / 0.70; // 0 = tall hood crown peak, 1 = cowl collar below chin
          const angle = (rand() - 0.5) * Math.PI * 1.62;
          const arch = Math.pow(Math.sin(u * Math.PI), 0.72);
          const rx = 0.22 + arch * 0.38;
          hx = Math.sin(angle) * rx;
          hy = -0.78 + u * 1.32 + (1 - Math.cos(angle)) * 0.08;
          hz = -0.14 + (1 - Math.cos(angle)) * 0.52 + (rand() - 0.5) * 0.03;

          // Keep a clean dark framing gap around the entire Guy Fawkes mask silhouette
          const mW = maskHalfWidth(hy);
          if (hz < 0.06 && mW > 0 && Math.abs(hx) < mW + 0.065 && hy > -0.47 && hy < 0.54) continue;
          // Crisp crimson edge highlight along the inner cowl fold framing the mask
          rimLight = Math.exp(-Math.pow((hz + 0.09) / 0.09, 2)) * smoothstep(0.05, 0.25, u);
        } else {
          // Draped black-crimson hoodie shoulders sweeping smoothly below the chin
          const s = (t - 0.70) / 0.30;
          const side = rand() < 0.5 ? -1 : 1;
          const spread = Math.pow(s, 0.82);
          hx = side * (0.08 + spread * 0.74) + (rand() - 0.5) * 0.06;
          hy = 0.46 + spread * 0.42 + Math.pow(Math.max(0, Math.abs(hx) - 0.24), 1.5) * 0.16 + (rand() - 0.5) * 0.04;
          hz = -0.02 + (rand() - 0.5) * 0.28 + spread * 0.22;
          rimLight = Math.exp(-Math.pow((hy - 0.50) / 0.13, 2)) * 0.48;
        }

        const col = mix3(pal.hood, pal.primary, rimLight * 0.78);
        const alpha = 0.22 + rimLight * 0.42;
        pushSolid(hx, hy, hz, 5.8 + rimLight * 2.6 + rand() * 1.4, col, alpha, 2, rand() * 6.28, i % 2, 0.22 + rand() * 0.35);
      }
    }

    // Sort Pass-1 solid binary mask+hood particles back-to-front (largest z first, since front is -Z)
    // so foreground sculpted '0'/'1' mask digits cleanly sit in front of the darker hood
    solidList.sort((a, b) => b.z - a.z);

    const solidCount = solidList.length;
    const solidPos = new Float32Array(solidCount * 3);
    const solidSizes = new Float32Array(solidCount);
    const solidCols = new Float32Array(solidCount * 4);
    const solidMetas = new Float32Array(solidCount * 4);
    for (let i = 0; i < solidCount; i += 1) {
      const p = solidList[i];
      solidPos[i * 3] = p.x;
      solidPos[i * 3 + 1] = p.y;
      solidPos[i * 3 + 2] = p.z;
      solidSizes[i] = p.size;
      solidCols[i * 4] = p.r;
      solidCols[i * 4 + 1] = p.g;
      solidCols[i * 4 + 2] = p.b;
      solidCols[i * 4 + 3] = p.a;
      solidMetas[i * 4] = p.kind;
      solidMetas[i * 4 + 1] = p.phase;
      solidMetas[i * 4 + 2] = p.bit;
      solidMetas[i * 4 + 3] = p.flick;
    }

    // 4. Assimilis Core Tilted Orbital Binary Rings (5 glowing crimson 0/1 rings outside the hood, ~3,400 particles)
    const ringRadii = [0.85, 0.94, 1.03, 1.12, 1.21];
    for (let rIdx = 0; rIdx < ringRadii.length; rIdx += 1) {
      const radius = ringRadii[rIdx];
      const count = 680;
      const isSecondary = rIdx % 2 === 1;
      const col = isSecondary ? pal.secondary : pal.primary;
      for (let j = 0; j < count; j += 1) {
        const theta = (j / count) * Math.PI * 2 + (rand() - 0.5) * 0.018;
        const isBeacon = j % 85 === 0;
        const rJitter = radius + (rand() - 0.5) * 0.014;
        pushGlow(
          0,
          0,
          0,
          isBeacon ? 11.5 : (5.4 + rand() * 2.2),
          isBeacon ? pal.hot : col,
          isBeacon ? 0.95 : (0.28 + rand() * 0.34),
          3,
          theta,
          rIdx,
          rJitter,
        );
      }

      // Crisp Assimilis CAD hairline orbital track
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
        pushSeg(ringPt((s / segs) * Math.PI * 2), ringPt(((s + 1) / segs) * Math.PI * 2), isSecondary ? 1 : 0);
      }
    }

    // 5. Outer Volumetric Binary Sparks (~900 floating 0/1 bits)
    for (let i = 0; i < 900; i += 1) {
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const r = 1.05 + rand() * 0.55;
      const s = Math.sqrt(Math.max(0, 1 - u * u));
      pushGlow(
        r * s * Math.cos(phi),
        r * u,
        r * s * Math.sin(phi),
        5.0 + rand() * 2.8,
        i % 3 === 0 ? pal.secondary : pal.primary,
        0.18 + rand() * 0.28,
        4,
        rand() * 6.28,
        i % 2,
        0.5 + rand() * 1.1,
      );
    }

    // 6. Outer CAD Reticle Ring
    const outerR = 1.28;
    for (let i = 0; i < 64; i += 1) {
      if (i % 4 === 3) continue;
      const a0 = (i / 64) * Math.PI * 2;
      const a1 = ((i + 0.68) / 64) * Math.PI * 2;
      pushSeg([Math.cos(a0) * outerR, Math.sin(a0) * outerR, 0], [Math.cos(a1) * outerR, Math.sin(a1) * outerR, 0], i % 2);
    }

    return {
      pointCount: solidCount + glowPos.length / 3,
      solidCount,
      solidPos,
      solidSizes,
      solidCols,
      solidMetas,
      glowCount: glowPos.length / 3,
      glowPos: new Float32Array(glowPos),
      glowSizes: new Float32Array(glowSizes),
      glowCols: new Float32Array(glowCols),
      glowMetas: new Float32Array(glowMetas),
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

  function compileProgram(gl, vsSrc, fsSrc) {
    const vs = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vs, vsSrc);
    gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      const msg = gl.getShaderInfoLog(vs);
      gl.deleteShader(vs);
      throw new Error(`VS compile failed: ${msg}`);
    }
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fs, fsSrc);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      const msg = gl.getShaderInfoLog(fs);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      throw new Error(`FS compile failed: ${msg}`);
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const msg = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error(`Program link failed: ${msg}`);
    }
    return prog;
  }

  function mount(canvas, opts) {
    const options = opts || {};
    let paletteKey = PALETTES[options.palette] ? options.palette : 'crimson';
    let state = 'idle';
    let audioLevel = 0;
    let targetAudio = 0;
    let customVerts = null;
    let disposed = false;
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
    let startTime = performance.now();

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
      gl = null;
    }

    let ptProg = null;
    let wireProg = null;
    let glyphTex = null;
    let solidVao = null;
    let glowVao = null;
    let wireVao = null;
    let buffers = [];
    let geom = generateCoreGeometry(paletteKey, customVerts);
    let ctx2d = null;

    function uploadGeometry() {
      if (!gl || !ptProg || !wireProg) return;
      for (const b of buffers) gl.deleteBuffer(b);
      buffers = [];
      if (solidVao) gl.deleteVertexArray(solidVao);
      if (glowVao) gl.deleteVertexArray(glowVao);
      if (wireVao) gl.deleteVertexArray(wireVao);

      const makeAttr = (loc, data, size) => {
        const buf = gl.createBuffer();
        buffers.push(buf);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      };

      solidVao = gl.createVertexArray();
      gl.bindVertexArray(solidVao);
      makeAttr(0, geom.solidPos, 3);
      makeAttr(1, geom.solidSizes, 1);
      makeAttr(2, geom.solidCols, 4);
      makeAttr(3, geom.solidMetas, 4);

      glowVao = gl.createVertexArray();
      gl.bindVertexArray(glowVao);
      makeAttr(0, geom.glowPos, 3);
      makeAttr(1, geom.glowSizes, 1);
      makeAttr(2, geom.glowCols, 4);
      makeAttr(3, geom.glowMetas, 4);

      wireVao = gl.createVertexArray();
      gl.bindVertexArray(wireVao);
      makeAttr(0, geom.wireVerts, 3);
      makeAttr(1, geom.wireAccents, 1);
      gl.bindVertexArray(null);
    }

    if (gl) {
      try {
        ptProg = compileProgram(gl, PT_VS, PT_FS);
        wireProg = compileProgram(gl, WIRE_VS, WIRE_FS);
        glyphTex = createBinaryGlyphTexture(gl);
        uploadGeometry();
      } catch {
        gl = null;
      }
    }
    if (!gl) {
      ctx2d = canvas.getContext('2d');
    }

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
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      targetYaw = clamp(targetYaw + dx * 0.008, -1.15, 1.15);
      targetPitch = clamp(targetPitch + dy * 0.007, -0.65, 0.65);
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

    function renderFrame(now) {
      if (disposed) return;
      rafId = requestAnimationFrame(renderFrame);
      if (document.hidden) return;

      const { w, h, cssW, cssH, dpr } = resize();
      const t = reducedMotion ? 0 : (now - startTime) * 0.001;
      const pal = PALETTES[paletteKey] || PALETTES.crimson;
      const pulse = state === 'thinking' ? 0.85 : state === 'listening' ? 0.55 : state === 'speaking' ? 0.45 : 0.08;
      audioLevel += (targetAudio - audioLevel) * 0.18;
      const synthAudio = state === 'speaking' ? Math.max(audioLevel, 0.25 + 0.2 * Math.abs(Math.sin(t * 7.5))) : audioLevel;

      if (!dragging && !reducedMotion) {
        const autoYaw = Math.sin(t * 0.28) * 0.16 + lookX * 0.14;
        const autoPitch = 0.03 + Math.cos(t * 0.22) * 0.04 + lookY * 0.08;
        yaw += (autoYaw - yaw) * 0.05;
        pitch += (autoPitch - pitch) * 0.05;
      } else {
        yaw += (targetYaw - yaw) * 0.12;
        pitch += (targetPitch - pitch) * 0.12;
      }

      const scale = Math.min(cssW, cssH) * 0.40;
      const cx = cssW * 0.5;
      const cy = cssH * 0.49;

      if (gl && ptProg && wireProg && glyphTex) {
        gl.viewport(0, 0, w, h);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND);

        // 1. Hairline Assimilis CAD Orbital Wireframes
        gl.blendFunc(gl.SRC_ALPHA, pal.flat ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE);
        gl.useProgram(wireProg);
        gl.bindVertexArray(wireVao);
        gl.uniform2f(gl.getUniformLocation(wireProg, 'uRes'), cssW, cssH);
        gl.uniform2f(gl.getUniformLocation(wireProg, 'uCenter'), cx, cy);
        gl.uniform1f(gl.getUniformLocation(wireProg, 'uScale'), scale);
        gl.uniform1f(gl.getUniformLocation(wireProg, 'uCamF'), 2.75);
        gl.uniform1f(gl.getUniformLocation(wireProg, 'uYaw'), yaw);
        gl.uniform1f(gl.getUniformLocation(wireProg, 'uPitch'), pitch);
        gl.uniform3fv(gl.getUniformLocation(wireProg, 'uPrimary'), pal.primary);
        gl.uniform3fv(gl.getUniformLocation(wireProg, 'uSecondary'), pal.secondary);
        gl.uniform1f(gl.getUniformLocation(wireProg, 'uFlat'), pal.flat ? 1.0 : 0.0);
        gl.drawArrays(gl.LINES, 0, geom.wireCount);

        // Shared uniforms for both binary particle passes
        gl.useProgram(ptProg);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, glyphTex);
        gl.uniform1i(gl.getUniformLocation(ptProg, 'uGlyphAtlas'), 0);
        gl.uniform2f(gl.getUniformLocation(ptProg, 'uRes'), cssW, cssH);
        gl.uniform2f(gl.getUniformLocation(ptProg, 'uCenter'), cx, cy);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uScale'), scale);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uCamF'), 2.75);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uDpr'), dpr);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uYaw'), yaw);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uPitch'), pitch);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uTime'), t);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uAudio'), synthAudio);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uPulse'), pulse);
        gl.uniform2f(gl.getUniformLocation(ptProg, 'uLook'), lookX, lookY);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uFlat'), pal.flat ? 1.0 : 0.0);

        // 2. Pass 1 — Hooded Guy Fawkes Mask (alpha blend = crisp, vivid crimson 0/1 digits, ZERO white blowout!)
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uPass'), 0.0);
        gl.bindVertexArray(solidVao);
        gl.drawArrays(gl.POINTS, 0, geom.solidCount);

        // 3. Pass 2 — Assimilis Core Tilted Orbital Binary Rings & Sparks (glowing holographic additive blend)
        gl.blendFunc(gl.SRC_ALPHA, pal.flat ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uPass'), 1.0);
        gl.bindVertexArray(glowVao);
        gl.drawArrays(gl.POINTS, 0, geom.glowCount);
        gl.bindVertexArray(null);
      } else if (ctx2d) {
        // Software Canvas 2D fallback (renders crisp binary 0/1 Guy Fawkes mask)
        ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx2d.clearRect(0, 0, cssW, cssH);
        ctx2d.font = '700 8px "JetBrains Mono", Consolas, monospace';
        ctx2d.textAlign = 'center';
        ctx2d.textBaseline = 'middle';
        const cyYaw = Math.cos(yaw), syYaw = Math.sin(yaw);
        const cpPit = Math.cos(pitch), spPit = Math.sin(pitch);
        const pos = geom.solidPos;
        const col = geom.solidCols;
        const met = geom.solidMetas;
        for (let i = 0; i < geom.solidCount; i += 2) {
          const px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2];
          const bit = met[i * 4 + 2] > 0.5 ? '1' : '0';
          const x1 = px * cyYaw + pz * syYaw;
          const z1 = -px * syYaw + pz * cyYaw;
          const y2 = py * cpPit - z1 * spPit;
          const z2 = py * spPit + z1 * cpPit;
          const persp = 2.75 / Math.max(0.45, 2.75 + z2);
          const sx = cx + x1 * scale * persp;
          const sy = cy + y2 * scale * persp;
          const r8 = Math.round(col[i * 4] * 255);
          const g8 = Math.round(col[i * 4 + 1] * 255);
          const b8 = Math.round(col[i * 4 + 2] * 255);
          ctx2d.fillStyle = `rgba(${r8},${g8},${b8},${(col[i * 4 + 3] * 0.9).toFixed(2)})`;
          ctx2d.fillText(bit, sx, sy);
        }
      }
    }

    rafId = requestAnimationFrame(renderFrame);

    return {
      get mode() { return gl ? 'webgl2' : 'canvas2d'; },
      get pointCount() { return geom.pointCount; },
      setPalette(nextKey) {
        if (!PALETTES[nextKey]) return;
        paletteKey = nextKey;
        geom = generateCoreGeometry(paletteKey, customVerts);
        uploadGeometry();
      },
      setState(nextState) {
        state = String(nextState || 'idle');
      },
      setAudioLevel(lvl) {
        targetAudio = clamp(Number(lvl) || 0, 0, 1);
      },
      loadObj(objText) {
        const verts = parseObjVertices(objText);
        if (verts.length > 200) {
          customVerts = verts;
          geom = generateCoreGeometry(paletteKey, customVerts);
          uploadGeometry();
          return true;
        }
        return false;
      },
      resetMask() {
        customVerts = null;
        geom = generateCoreGeometry(paletteKey, null);
        uploadGeometry();
      },
      dispose() {
        disposed = true;
        cancelAnimationFrame(rafId);
        canvas.removeEventListener('pointerdown', onDown);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        canvas.removeEventListener('dblclick', onDblClick);
        if (gl) {
          for (const b of buffers) gl.deleteBuffer(b);
          if (glyphTex) gl.deleteTexture(glyphTex);
          if (solidVao) gl.deleteVertexArray(solidVao);
          if (glowVao) gl.deleteVertexArray(glowVao);
          if (wireVao) gl.deleteVertexArray(wireVao);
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
  };
})(typeof window !== 'undefined' ? window : globalThis);
