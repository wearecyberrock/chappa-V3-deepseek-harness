/* ==========================================================================
   Chappa V3 — Assimilis WebGL2 22,000+ GPU Particle 3D Core Face & Orbital Rings
   Uses hardware-accelerated WebGL2 GLSL ES 3.00 volumetric particles + sharp
   CAD wireframes (adapted from Assimilis Holo WebGL2 + Assimilis Core orbits).
   Replaces legacy flat 1/0 text canvas with a dense volumetric 3D holographic
   hooded face surrounded by tilted orbital rings for DeepSeek, Antigravity,
   God's Eye View, Vigil SOC, HackingTool, and Terminal.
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
layout(location = 3) in vec4 aMeta; // x=kind(0=face,1=eye,2=hood,3=ring,4=dust,5=mouth), y=phase, z=ringIdx, w=radius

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

void main() {
  vec3 p = aPos;
  float kind = aMeta.x;
  float phase = aMeta.y;

  // Breathing micro-motion on face & hood
  if (kind < 2.5 || kind > 4.5) {
    float breath = sin(uTime * 1.45 + phase) * 0.008;
    p.y += breath;
    p.z += cos(uTime * 1.15 + p.x * 4.0) * 0.006;
  }

  // Speaking mouth wave & voice pulse
  if (kind > 4.5) {
    float openAmt = uAudio * 0.14 + uPulse * 0.03;
    p.y += sign(p.y - 0.16) * openAmt * (1.0 - abs(p.x) * 3.5);
    p.z -= openAmt * 0.35;
  }

  // Luminous eyes track pointer slightly
  if (kind > 0.5 && kind < 1.5) {
    p.x += uLook.x * 0.025;
    p.y += uLook.y * 0.018;
  }

  // Tilted Assimilis orbital rings revolve continuously around the face
  if (kind > 2.5 && kind < 3.5) {
    float ringIdx = aMeta.z;
    float dir = mod(ringIdx, 2.0) < 0.5 ? 1.0 : -1.0;
    float speed = (0.14 + ringIdx * 0.035) * (1.0 + uPulse * 1.4) * dir;
    float ang = uTime * speed;
    float c = cos(ang), s = sin(ang);
    // Rotate around local Y before tilt was baked? Rings store orbit theta in phase & radius in w
    float theta = phase + ang;
    float r = aMeta.w * (1.0 + uAudio * 0.045);
    float tilt = 0.72 + mod(ringIdx * 0.31, 0.72);
    float node = ringIdx * 1.0472;
    float lx = r * cos(theta);
    float ly = r * sin(theta) * cos(tilt);
    float lz = r * sin(theta) * sin(tilt);
    float cn = cos(node), sn = sin(node);
    p = vec3(lx * cn - ly * sn, lx * sn + ly * cn, lz);
  }

  // Ambient outer neural dust gently drifts
  if (kind > 3.5 && kind < 4.5) {
    float ang = uTime * 0.06 + phase;
    float ca = cos(ang), sa = sin(ang);
    p = vec3(p.x * ca - p.z * sa, p.y + sin(uTime * 0.7 + phase * 3.0) * 0.025, p.x * sa + p.z * ca);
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
  float boost = (kind > 0.5 && kind < 1.5) ? (1.15 + uAudio * 0.55) : (1.0 + uAudio * 0.25);
  gl_PointSize = clamp(aSize * persp * uDpr * boost, 1.35, 18.0);

  vDepth = clamp(0.62 - z2 * 0.42, 0.14, 1.0);
  vColor = vec4(aColor.rgb * (0.72 + 0.52 * vDepth), aColor.a * (0.55 + 0.45 * vDepth));
  vKind = kind;
}`;

  const PT_FS = `#version 300 es
precision mediump float;
in vec4 vColor;
in float vDepth;
in float vKind;
uniform float uFlat;
out vec4 outColor;

void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  if (uFlat > 0.5) {
    float mask = 1.0 - smoothstep(0.55, 1.0, r2);
    outColor = vec4(vColor.rgb, vColor.a * mask);
  } else {
    float core = exp(-r2 * 7.2);
    float halo = exp(-r2 * 2.15) * (vKind > 0.5 && vKind < 1.5 ? 0.85 : 0.46);
    float alpha = clamp((core + halo) * vColor.a, 0.0, 1.0);
    vec3 rgb = mix(vColor.rgb, vec3(1.0), core * (vKind > 0.5 && vKind < 1.5 ? 0.65 : 0.34) * vDepth);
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
  float a = (uFlat > 0.5 ? 0.26 : 0.34) * vDepth;
  outColor = vec4(c, a);
}`;

  const PALETTES = {
    assimilis: {
      name: 'Assimilis Violet',
      primary: [0.68, 0.42, 1.0],
      secondary: [0.22, 0.88, 1.0],
      eye: [0.42, 0.96, 1.0],
      hood: [0.48, 0.22, 0.92],
      flat: false,
    },
    cyan: {
      name: 'Hologram Cyan',
      primary: [0.16, 0.86, 1.0],
      secondary: [0.58, 0.72, 1.0],
      eye: [0.75, 0.98, 1.0],
      hood: [0.08, 0.48, 0.84],
      flat: false,
    },
    crimson: {
      name: 'Crimson Ops',
      primary: [1.0, 0.24, 0.36],
      secondary: [1.0, 0.58, 0.28],
      eye: [1.0, 0.86, 0.78],
      hood: [0.72, 0.1, 0.26],
      flat: false,
    },
    matrix: {
      name: 'Emerald Matrix',
      primary: [0.12, 0.92, 0.56],
      secondary: [0.35, 0.96, 0.84],
      eye: [0.85, 1.0, 0.9],
      hood: [0.06, 0.52, 0.34],
      flat: false,
    },
    graphite: {
      name: 'Graphite Pro',
      primary: [0.58, 0.68, 0.86],
      secondary: [0.32, 0.58, 0.98],
      eye: [0.44, 0.72, 1.0],
      hood: [0.42, 0.46, 0.56],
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

  /**
   * Sculpt a realistic, high-density 3D hooded hacker face + Assimilis orbital rings (~22,000 particles).
   * Coordinates live in normalized core space [-1.25 .. 1.25] with -Z facing toward the viewer.
   */
  function generateCoreGeometry(paletteKey, customObjVertices) {
    const pal = PALETTES[paletteKey] || PALETTES.assimilis;
    const rand = seededRand(20261128);
    const positions = [];
    const sizes = [];
    const colors = [];
    const metas = [];
    const wireVerts = [];
    const wireAccents = [];

    const pushPt = (x, y, z, size, rgb, alpha, kind, phase, ringIdx, radius) => {
      positions.push(x, y, z);
      sizes.push(size);
      colors.push(rgb[0], rgb[1], rgb[2], alpha);
      metas.push(kind, phase, ringIdx, radius);
    };

    const pushSeg = (a, b, accent) => {
      wireVerts.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      wireAccents.push(accent, accent);
    };

    if (Array.isArray(customObjVertices) && customObjVertices.length > 200) {
      // Sample uploaded custom .obj 3D mask mesh directly into WebGL2 volumetric particles
      const step = Math.max(1, Math.floor(customObjVertices.length / 18000));
      for (let i = 0; i < customObjVertices.length; i += step) {
        const v = customObjVertices[i];
        const mixT = Math.max(0, Math.min(1, (v[1] + 0.7) / 1.4));
        const col = [
          pal.primary[0] * (1 - mixT) + pal.secondary[0] * mixT,
          pal.primary[1] * (1 - mixT) + pal.secondary[1] * mixT,
          pal.primary[2] * (1 - mixT) + pal.secondary[2] * mixT,
        ];
        pushPt(v[0] * 0.78, v[1] * 0.78, v[2] * 0.78, 2.2 + rand() * 1.4, col, 0.85, 0, rand() * 6.28, 0, 0);
      }
    } else {
      // 1. Sculpted 3D Cybernetic Hacker Mask / Face (~11,500 particles)
      //    y: -0.52 (forehead) to +0.52 (chin), x: -0.38 to +0.38
      const facePoints = 11500;
      for (let i = 0; i < facePoints; i += 1) {
        // Sample elliptical face region with higher density on facial landmarks
        const u = (rand() - 0.5) * 2.0; // -1..1
        const v = (rand() - 0.5) * 2.0; // -1..1 (top = -1, chin = +1)
        const xNorm = u * 0.39;
        const yNorm = v * 0.51;

        // Taper jaw smoothly below y = 0.05
        const jawTaper = yNorm > 0.04 ? Math.max(0.28, 1.0 - Math.pow((yNorm - 0.04) / 0.54, 1.65) * 0.68) : 1.0 - Math.pow(Math.max(0, -yNorm - 0.14) / 0.45, 2.0) * 0.28;
        const maxWidth = 0.37 * jawTaper;
        if (Math.abs(xNorm) > maxWidth) continue;
        const radial = Math.hypot(xNorm / Math.max(0.08, maxWidth), yNorm / 0.51);
        if (radial > 1.0) continue;

        const ax = Math.abs(xNorm);
        // Base ellipsoidal skull curvature (front faces -Z)
        let z = -Math.sqrt(Math.max(0.01, 1.0 - radial * radial)) * 0.34;

        // Brow ridge (prominent horizontal arch around y = -0.14)
        const brow = Math.exp(-Math.pow((yNorm + 0.145) / 0.048, 2)) * Math.exp(-Math.pow((ax - 0.12) / 0.14, 2));
        z -= brow * 0.058;

        // Orbital eye cavities (deep dark sockets around x = +-0.125, y = -0.06)
        const eyeDist = Math.hypot((ax - 0.125) / 0.072, (yNorm + 0.055) / 0.044);
        if (eyeDist < 0.72) {
          // Leave clean aperture for glowing eyes
          continue;
        }
        const socketRim = Math.exp(-Math.pow(eyeDist - 0.92, 2) / 0.14);
        z += Math.exp(-eyeDist * eyeDist * 1.4) * 0.082;

        // Sculpted nose bridge & tip (x near 0, y from -0.11 to +0.10)
        const noseBridge = Math.exp(-Math.pow(ax / 0.038, 2)) * Math.exp(-Math.pow((yNorm - 0.005) / 0.125, 2));
        const noseTip = Math.exp(-Math.pow(ax / 0.046, 2)) * Math.exp(-Math.pow((yNorm - 0.095) / 0.042, 2));
        z -= noseBridge * 0.085 + noseTip * 0.068;

        // High cybernetic cheekbones (x = +-0.19, y = +0.03)
        const cheek = Math.exp(-Math.pow((ax - 0.195) / 0.085, 2)) * Math.exp(-Math.pow((yNorm - 0.03) / 0.09, 2));
        z -= cheek * 0.052;

        // Subtle sculpted mouth/visor seam (y ~ +0.20..+0.27)
        const mouthBand = Math.exp(-Math.pow((yNorm - 0.225) / 0.032, 2)) * Math.exp(-Math.pow(ax / 0.125, 2));
        const isMouth = Math.abs(yNorm - 0.225) < 0.028 && ax < 0.11;
        z -= mouthBand * 0.028;

        // Sharp chin highlight
        const chin = Math.exp(-Math.pow(ax / 0.085, 2)) * Math.exp(-Math.pow((yNorm - 0.42) / 0.075, 2));
        z -= chin * 0.036;

        // Emphasize structural ridge lines so the mask reads unmistakably as a crisp 3D face
        const highlight = Math.min(1, brow * 0.9 + noseBridge * 0.8 + cheek * 0.65 + socketRim * 0.75 + chin * 0.6);
        const col = [
          pal.primary[0] * (1 - highlight * 0.65) + pal.secondary[0] * (highlight * 0.65),
          pal.primary[1] * (1 - highlight * 0.65) + pal.secondary[1] * (highlight * 0.65),
          pal.primary[2] * (1 - highlight * 0.65) + pal.secondary[2] * (highlight * 0.65),
        ];
        const size = 1.65 + highlight * 1.9 + rand() * 0.85;
        const alpha = 0.38 + highlight * 0.54;
        pushPt(xNorm, yNorm, z, size, col, alpha, isMouth ? 5 : 0, rand() * 6.28, 0, 0);
      }

      // 2. Luminous Volumetric Eyes (~1,200 particles)
      for (const side of [-1, 1]) {
        for (let i = 0; i < 600; i += 1) {
          const ang = rand() * Math.PI * 2;
          const r = Math.pow(rand(), 0.55);
          const ex = side * 0.125 + Math.cos(ang) * r * 0.056;
          const ey = -0.055 + Math.sin(ang) * r * 0.026;
          const ez = -0.245 + (1 - r) * -0.025;
          const coreGlow = 1 - r;
          pushPt(ex, ey, ez, 2.0 + coreGlow * 2.6, pal.eye, 0.55 + coreGlow * 0.45, 1, rand() * 6.28, 0, 0);
        }
      }

      // 3. Sculpted Hooded Cowl & Organic Draped Shoulders (~4,600 particles)
      for (let i = 0; i < 4600; i += 1) {
        const t = rand(); // 0 = top peak of hood, 1 = shoulders drape
        let hx;
        let hy;
        let hz;
        if (t < 0.72) {
          const u = t / 0.72;
          const angle = (rand() - 0.5) * Math.PI * 1.72;
          const arch = Math.sin(u * Math.PI);
          const rx = 0.44 + arch * 0.15;
          hx = Math.sin(angle) * rx;
          hy = -0.66 + u * 1.18 + (1 - Math.cos(angle)) * 0.07;
          hz = -0.22 + (1 - Math.cos(angle)) * 0.48 + (rand() - 0.5) * 0.04;
          // Keep clean open front aperture framing the sculpted face
          if (hz < -0.06 && Math.abs(hx) < 0.36 && hy > -0.48 && hy < 0.46) continue;
        } else {
          // Soft draped mantle & shoulders sweeping continuously from cowl base
          const s = (t - 0.72) / 0.28;
          const side = rand() < 0.5 ? -1 : 1;
          const spread = Math.pow(s, 0.85);
          hx = side * (0.14 + spread * 0.58) + (rand() - 0.5) * 0.08;
          hy = 0.44 + spread * 0.30 + Math.pow(Math.max(0, Math.abs(hx) - 0.22), 1.6) * 0.18 + (rand() - 0.5) * 0.06;
          hz = -0.06 + (rand() - 0.5) * 0.32 + spread * 0.16;
        }
        const edgeBoost = Math.exp(-Math.pow(hz + 0.14, 2) / 0.045);
        const col = [
          pal.hood[0] * (1 - edgeBoost * 0.55) + pal.primary[0] * edgeBoost * 0.55,
          pal.hood[1] * (1 - edgeBoost * 0.55) + pal.primary[1] * edgeBoost * 0.55,
          pal.hood[2] * (1 - edgeBoost * 0.55) + pal.primary[2] * edgeBoost * 0.55,
        ];
        pushPt(hx, hy, hz, 1.45 + edgeBoost * 1.6 + rand() * 0.7, col, 0.24 + edgeBoost * 0.42, 2, rand() * 6.28, 0, 0);
      }
    }

    // 4. Assimilis Core Tilted Orbital Particle Rings (6 modules orbiting the face, ~4,800 particles)
    const ringRadii = [0.68, 0.78, 0.88, 0.97, 1.06, 1.15];
    for (let rIdx = 0; rIdx < ringRadii.length; rIdx += 1) {
      const radius = ringRadii[rIdx];
      const count = 780;
      const isSecondary = rIdx % 2 === 1;
      const col = isSecondary ? pal.secondary : pal.primary;
      for (let j = 0; j < count; j += 1) {
        const theta = (j / count) * Math.PI * 2 + (rand() - 0.5) * 0.02;
        const isBeacon = j % 95 === 0;
        const rJitter = radius + (rand() - 0.5) * 0.018;
        pushPt(
          0,
          0,
          0,
          isBeacon ? 4.4 : (1.35 + rand() * 0.9),
          isBeacon ? pal.eye : col,
          isBeacon ? 0.95 : (0.28 + rand() * 0.34),
          3,
          theta,
          rIdx,
          rJitter,
        );
      }

      // CAD wireframe ring guide for outer shells
      const segs = 72;
      const tilt = 0.72 + ((rIdx * 0.31) % 0.72);
      const node = rIdx * 1.0472;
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

    // 5. Outer Volumetric Hologram Dust (~1,800 particles)
    for (let i = 0; i < 1800; i += 1) {
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const r = 0.95 + rand() * 0.55;
      const s = Math.sqrt(Math.max(0, 1 - u * u));
      pushPt(
        r * s * Math.cos(phi),
        r * u,
        r * s * Math.sin(phi),
        1.2 + rand() * 1.1,
        i % 3 === 0 ? pal.secondary : pal.primary,
        0.16 + rand() * 0.24,
        4,
        rand() * 6.28,
        0,
        r,
      );
    }

    // 6. Subtle CAD Face Reticle & Contour Wireframe Arcs
    const outerR = 1.24;
    for (let i = 0; i < 64; i += 1) {
      if (i % 4 === 3) continue;
      const a0 = (i / 64) * Math.PI * 2;
      const a1 = ((i + 0.7) / 64) * Math.PI * 2;
      pushSeg([Math.cos(a0) * outerR, Math.sin(a0) * outerR, 0], [Math.cos(a1) * outerR, Math.sin(a1) * outerR, 0], i % 2);
    }

    return {
      pointCount: positions.length / 3,
      positions: new Float32Array(positions),
      sizes: new Float32Array(sizes),
      colors: new Float32Array(colors),
      metas: new Float32Array(metas),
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
    let paletteKey = PALETTES[options.palette] ? options.palette : 'assimilis';
    let state = 'idle';
    let audioLevel = 0;
    let customVerts = null;
    let disposed = false;
    let rafId = 0;
    let yaw = 0;
    let pitch = 0.04;
    let targetYaw = 0;
    let targetPitch = 0.04;
    let zoom = 1.0;
    let lookX = 0;
    let lookY = 0;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    let gl = null;
    let ptProg = null;
    let wireProg = null;
    let ptVao = null;
    let wireVao = null;
    let buffers = [];
    let geom = generateCoreGeometry(paletteKey, null);
    let mode = 'canvas2d';

    try {
      gl = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'high-performance' });
    } catch {
      gl = null;
    }

    function uploadToGl() {
      if (!gl || !ptProg || !wireProg) return;
      for (const b of buffers) gl.deleteBuffer(b);
      buffers = [];
      if (ptVao) gl.deleteVertexArray(ptVao);
      if (wireVao) gl.deleteVertexArray(wireVao);

      const makeBuf = (data, loc, size) => {
        const b = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
        buffers.push(b);
      };

      ptVao = gl.createVertexArray();
      gl.bindVertexArray(ptVao);
      makeBuf(geom.positions, 0, 3);
      makeBuf(geom.sizes, 1, 1);
      makeBuf(geom.colors, 2, 4);
      makeBuf(geom.metas, 3, 4);

      wireVao = gl.createVertexArray();
      gl.bindVertexArray(wireVao);
      makeBuf(geom.wireVerts, 0, 3);
      makeBuf(geom.wireAccents, 1, 1);
      gl.bindVertexArray(null);
    }

    if (gl) {
      try {
        ptProg = compileProgram(gl, PT_VS, PT_FS);
        wireProg = compileProgram(gl, WIRE_VS, WIRE_FS);
        uploadToGl();
        mode = 'webgl2';
      } catch {
        gl = null;
        mode = 'canvas2d';
      }
    }

    const ctx2d = !gl ? canvas.getContext('2d') : null;

    const onDown = (e) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onMove = (e) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        lookX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        lookY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      }
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      targetYaw += dx * 0.0065;
      targetPitch = Math.max(-0.65, Math.min(0.65, targetPitch + dy * 0.0055));
    };
    const onUp = () => { dragging = false; };
    const onWheel = (e) => {
      e.preventDefault();
      zoom = Math.max(0.65, Math.min(2.0, zoom * (e.deltaY > 0 ? 0.94 : 1.06)));
    };

    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    function resize() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(120, Math.floor(rect.width * dpr));
      const h = Math.max(120, Math.floor(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      return { w, h, dpr };
    }

    const startTime = performance.now();
    function render(now) {
      if (disposed) return;
      rafId = requestAnimationFrame(render);
      if (document.hidden) return;

      const t = (now - startTime) * 0.001;
      const { w, h, dpr } = resize();
      const pulse = state === 'thinking' ? 0.85 : (state === 'listening' ? 0.55 : (state === 'speaking' ? 0.7 : 0.12));
      const voiceAmp = state === 'speaking'
        ? Math.max(audioLevel, 0.25 + Math.abs(Math.sin(t * 9.5) * Math.cos(t * 4.3)) * 0.55)
        : (state === 'listening' ? Math.max(audioLevel, 0.18 + Math.sin(t * 4.2) * 0.12) : audioLevel * 0.5);

      if (!dragging) {
        const autoYaw = Math.sin(t * 0.28) * 0.26 + lookX * 0.16;
        const autoPitch = 0.03 + Math.cos(t * 0.22) * 0.06 + lookY * 0.1;
        targetYaw += (autoYaw - targetYaw) * 0.015;
        targetPitch += (autoPitch - targetPitch) * 0.015;
      }
      yaw += (targetYaw - yaw) * 0.08;
      pitch += (targetPitch - pitch) * 0.08;

      const pal = PALETTES[paletteKey] || PALETTES.assimilis;
      const scale = Math.min(w, h) * 0.38 * zoom;
      const cx = w * 0.5;
      const cy = h * 0.49;

      if (gl && ptProg && wireProg) {
        gl.viewport(0, 0, w, h);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        if (pal.flat) {
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        } else {
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        }

        // 1. CAD wireframe rings & reticle
        gl.useProgram(wireProg);
        gl.uniform2f(gl.getUniformLocation(wireProg, 'uRes'), w, h);
        gl.uniform2f(gl.getUniformLocation(wireProg, 'uCenter'), cx, cy);
        gl.uniform1f(gl.getUniformLocation(wireProg, 'uScale'), scale);
        gl.uniform1f(gl.getUniformLocation(wireProg, 'uCamF'), 2.8);
        gl.uniform1f(gl.getUniformLocation(wireProg, 'uYaw'), yaw);
        gl.uniform1f(gl.getUniformLocation(wireProg, 'uPitch'), pitch);
        gl.uniform3f(gl.getUniformLocation(wireProg, 'uPrimary'), pal.primary[0], pal.primary[1], pal.primary[2]);
        gl.uniform3f(gl.getUniformLocation(wireProg, 'uSecondary'), pal.secondary[0], pal.secondary[1], pal.secondary[2]);
        gl.uniform1f(gl.getUniformLocation(wireProg, 'uFlat'), pal.flat ? 1.0 : 0.0);
        gl.bindVertexArray(wireVao);
        gl.drawArrays(gl.LINES, 0, geom.wireCount);

        // 2. 22,000+ volumetric GPU particles
        gl.useProgram(ptProg);
        gl.uniform2f(gl.getUniformLocation(ptProg, 'uRes'), w, h);
        gl.uniform2f(gl.getUniformLocation(ptProg, 'uCenter'), cx, cy);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uScale'), scale);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uCamF'), 2.8);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uDpr'), dpr);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uYaw'), yaw);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uPitch'), pitch);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uTime'), t);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uAudio'), voiceAmp);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uPulse'), pulse);
        gl.uniform2f(gl.getUniformLocation(ptProg, 'uLook'), lookX, lookY);
        gl.uniform1f(gl.getUniformLocation(ptProg, 'uFlat'), pal.flat ? 1.0 : 0.0);
        gl.bindVertexArray(ptVao);
        gl.drawArrays(gl.POINTS, 0, geom.pointCount);
        gl.bindVertexArray(null);
      } else if (ctx2d) {
        // High-density Canvas 2D fallback (additive holographic glow particles)
        ctx2d.clearRect(0, 0, w, h);
        ctx2d.save();
        ctx2d.globalCompositeOperation = pal.flat ? 'source-over' : 'lighter';
        const cyYaw = Math.cos(yaw), syYaw = Math.sin(yaw);
        const cpPit = Math.cos(pitch), spPit = Math.sin(pitch);
        const step = Math.max(1, Math.floor(geom.pointCount / 4500));
        for (let i = 0; i < geom.pointCount; i += step) {
          const p3 = i * 3;
          const m4 = i * 4;
          const c4 = i * 4;
          const kind = geom.metas[m4];
          let px = geom.positions[p3];
          let py = geom.positions[p3 + 1];
          let pz = geom.positions[p3 + 2];
          if (kind === 3) {
            const rIdx = geom.metas[m4 + 2];
            const dir = rIdx % 2 === 0 ? 1 : -1;
            const theta = geom.metas[m4 + 1] + t * (0.14 + rIdx * 0.035) * dir;
            const rr = geom.metas[m4 + 3];
            const tilt = 0.72 + ((rIdx * 0.31) % 0.72);
            const node = rIdx * 1.0472;
            const lx = rr * Math.cos(theta);
            const ly = rr * Math.sin(theta) * Math.cos(tilt);
            const lz = rr * Math.sin(theta) * Math.sin(tilt);
            px = lx * Math.cos(node) - ly * Math.sin(node);
            py = lx * Math.sin(node) + ly * Math.cos(node);
            pz = lz;
          }
          const x1 = px * cyYaw + pz * syYaw;
          const z1 = -px * syYaw + pz * cyYaw;
          const y2 = py * cpPit - z1 * spPit;
          const z2 = py * spPit + z1 * cpPit;
          const persp = 2.8 / Math.max(0.45, 2.8 + z2);
          const sx = cx + x1 * scale * persp;
          const sy = cy + y2 * scale * persp;
          const rad = Math.max(0.9, geom.sizes[i] * persp * 0.58 * dpr);
          const r8 = Math.round(geom.colors[c4] * 255);
          const g8 = Math.round(geom.colors[c4 + 1] * 255);
          const b8 = Math.round(geom.colors[c4 + 2] * 255);
          const a = Math.min(1, geom.colors[c4 + 3] * (0.65 + 0.35 * (0.6 - z2 * 0.4)));
          ctx2d.fillStyle = `rgba(${r8},${g8},${b8},${a.toFixed(3)})`;
          ctx2d.beginPath();
          ctx2d.arc(sx, sy, rad, 0, Math.PI * 2);
          ctx2d.fill();
        }
        ctx2d.restore();
      }
    }

    rafId = requestAnimationFrame(render);

    return {
      get mode() { return mode; },
      get pointCount() { return geom.pointCount; },
      setState(nextState) { state = nextState || 'idle'; },
      setAudioLevel(level) { audioLevel = Math.max(0, Math.min(1, Number(level) || 0)); },
      setPalette(key) {
        if (!PALETTES[key]) return;
        paletteKey = key;
        geom = generateCoreGeometry(paletteKey, customVerts);
        uploadToGl();
      },
      loadObj(objText) {
        const verts = parseObjVertices(objText);
        if (verts.length > 200) {
          customVerts = verts;
          geom = generateCoreGeometry(paletteKey, customVerts);
          uploadToGl();
          return true;
        }
        return false;
      },
      dispose() {
        disposed = true;
        cancelAnimationFrame(rafId);
        canvas.removeEventListener('pointerdown', onDown);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        canvas.removeEventListener('wheel', onWheel);
        if (gl) {
          for (const b of buffers) gl.deleteBuffer(b);
          if (ptVao) gl.deleteVertexArray(ptVao);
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
  };
})(typeof window !== 'undefined' ? window : globalThis);
