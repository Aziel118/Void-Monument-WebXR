import * as THREE from 'three';

// A sky for the hub's opening view (draft), drawn once when the hub loads:
// a calm, luminous sky with soft cloud banks parting round a light behind
// the monument; below the horizon, a sea of cloud. The clouds drift slowly
// sideways (see the dome in hubEffects.js).

const W = 4096; // the cloud layers (4096 is the widest a headset reliably takes)
const H = 2048;

const fragmentShader = /* glsl */ `
  precision highp float;
  uniform vec3 uSun;
  uniform int uMode;
  uniform float uSeed;
  varying vec2 vUv;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i + vec3(0, 0, 0)), hash(i + vec3(1, 0, 0)), f.x),
                   mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
                   mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 9; i++) {
      s += a * noise(p);
      p = p * 2.03 + vec3(1.7, 9.2, 3.1);
      a *= 0.5;
    }
    return s;
  }

  vec3 toLinear(vec3 c) { return pow(c, vec3(2.2)); }

  void main() {
    // a single soft cloud puff, for the clouds floating near you
    if (uMode == 3) {
      vec2 c = vUv * 2.0 - 1.0;
      float r = length(c * vec2(1.0, 1.6));
      vec3 p = vec3(vUv * 3.2, uSeed);
      float n = fbm(p + fbm(p * 1.8));
      float a = smoothstep(0.42, 0.72, n + 0.55 * (1.0 - smoothstep(0.0, 1.0, r)) - 0.35) * (1.0 - smoothstep(0.55, 1.0, r));
      float top = clamp(0.55 + c.y * 0.6 + (n - 0.5) * 0.8, 0.0, 1.0);   // lit from above
      vec3 col = mix(vec3(0.62, 0.68, 0.80), vec3(0.97, 0.98, 1.0), top);
      gl_FragColor = vec4(toLinear(col), a);
      return;
    }

    // the rings of cloud round the light, one band per row of the atlas:
    // x goes once round the light, y across the band from its edge nearest
    // the light outward. r: shade (0 lit .. 1 in shadow), g: the bright rim
    // where the cloud faces the light, a: cloud
    if (uMode == 4) {
      float N = 8.0;
      float k = floor(vUv.y * N);
      float v = fract(vUv.y * N);
      float u = vUv.x * 6.2831853;
      // where this pixel of the band actually is in the sky (same band
      // layout as the dome), so the billows are round, not streaked
      float a0 = 0.16 + 0.17 * k + 0.012 * k * k;
      float w = 0.32 + 0.06 * k;
      float ang = a0 + v * w;
      vec3 S = normalize(uSun);
      vec3 b1 = normalize(cross(S, vec3(0.0, 1.0, 0.0)));
      vec3 b2 = cross(b1, S);
      vec3 P = S * cos(ang) + (b1 * cos(u - 3.1415927) + b2 * sin(u - 3.1415927)) * sin(ang);
      vec2 c = vec2(cos(u), sin(u));
      float R1 = 2.0 + k * 0.45;     // the big lobes of the ring's edge
      float edge = fbm(vec3(c * R1, k * 3.7 + uSeed));
      float e = 0.06 + 0.4 * smoothstep(0.25, 0.75, edge);
      vec3 q = P * (9.0 + k * 1.5) + vec3(k * 13.1);
      float bill = fbm(q + fbm(q * 0.6 + 2.0) * 0.9);
      float fine = fbm(q * 3.0 + 5.0);
      // fine streaks running round the ring (brushed, layered cloud)
      float streak = fbm(vec3(c * (R1 * 1.2), v * (14.0 + k * 2.0) + k * 9.0) + vec3(bill * 1.5));
      float rad = v + (bill - 0.5) * 0.3 + (fine - 0.5) * 0.06 + (streak - 0.5) * 0.1;
      float presence = smoothstep(e - 0.02, e + 0.18, rad) * (1.0 - smoothstep(0.62, 1.0, v));
      presence *= smoothstep(0.3, 0.55, fbm(P * 3.2 + vec3(k * 5.3 + 1.0)) + 0.1);
      presence *= 0.85 + 0.15 * smoothstep(0.3, 0.7, streak);   // thinner between the streaks: see-through
      float shade = clamp(smoothstep(e, e + 0.5, rad) * 0.8 + (0.5 - bill) * 0.45 + (0.5 - streak) * 0.35, 0.0, 1.0);
      float rim = exp(-pow((rad - e - 0.03) / 0.08, 2.0)) * smoothstep(0.45, 0.7, bill) * 0.7;
      gl_FragColor = vec4(shade, rim, 0.0, presence);
      return;
    }

    // panorama pixel -> direction (the inverse of three's equirect lookup)
    float phi = (vUv.x - 0.5) * 6.2831853;
    float th = (vUv.y - 0.5) * 3.1415927;
    vec3 d = vec3(cos(th) * cos(phi), sin(th), cos(th) * sin(phi));

    vec3 S = normalize(uSun);
    vec3 b1 = normalize(cross(S, vec3(0.0, 1.0, 0.0)));
    vec3 b2 = cross(b1, S);
    float ang = acos(clamp(dot(d, S), -1.0, 1.0));   // 0 at the light
    float az = atan(dot(d, b2), dot(d, b1));
    float up = d.y;
    vec3 zenith = vec3(0.27, 0.40, 0.67);
    vec3 horizon = vec3(0.76, 0.82, 0.92);
    float nearLight = exp(-ang * 1.4);

    if (uMode == 0) {
      // --- the sky itself, the light, and below a sea of cloud ---
      vec3 col = mix(horizon, zenith, smoothstep(-0.05, 0.75, up));
      col += vec3(0.95, 0.97, 1.0) * (exp(-ang * ang * 10.0) * 0.6 + exp(-ang * 1.6) * 0.2);
      float side = smoothstep(0.2, -0.9, dot(normalize(vec3(d.x, 0.0, d.z)), b1));
      col = mix(col, vec3(0.80, 0.74, 0.86), side * exp(-abs(up) * 5.0) * 0.35);
      if (up < 0.04) {
        float dd = max(-up, 0.02);
        vec2 g = d.xz / dd * 0.12;
        float sea = fbm(vec3(g, 0.0) * 1.2 + fbm(vec3(g * 0.6, 3.0)));
        float topLit = smoothstep(0.35, 0.72, sea);
        vec3 seaCol = mix(vec3(0.50, 0.57, 0.71), vec3(0.93, 0.95, 0.99), topLit);
        float haze = exp(-max(-up, 0.0) * 9.0);
        seaCol = mix(seaCol, horizon, clamp(haze * 0.75 + smoothstep(0.03, 0.0, -up), 0.0, 1.0));
        col = mix(col, seaCol, smoothstep(0.04, -0.01, up));
      }
      gl_FragColor = vec4(toLinear(clamp(col, 0.0, 1.0)), 1.0);
      return;
    }

    // --- a layer of soft cloud (A: the main bank, B: thinner, higher) ---
    // only its shape is stored here (r: thickness, a: cover); the colour,
    // the opening round the light and the bright edges are put on in the
    // dome, so the layer can drift across the sky while the light stays put
    bool B = uMode == 2;
    vec3 p = d * vec3(1.0, 2.4, 1.0) * (B ? 4.2 : 2.8) + vec3(uSeed);   // flatter, like real cloud banks
    float w = fbm(p * 1.4 + 4.0);
    float dens = fbm(p + vec3(1.3 * w, 0.6 * w, 1.7 * w));
    dens += (fbm(p * 6.0 + 2.0) - 0.5) * 0.08;   // fine detail at the edges
    float lo = B ? 0.57 : 0.5;
    float cover = smoothstep(lo, lo + (B ? 0.12 : 0.16), dens);
    cover *= smoothstep(-0.02, 0.10, up) * (1.0 - smoothstep(0.55, 0.95, up) * (B ? 0.2 : 0.6));
    float thick = smoothstep(lo + 0.04, lo + 0.3, dens);
    gl_FragColor = vec4(thick, 0.0, 0.0, cover * (B ? 0.75 : 1.0));
  }`;

function renderInto(renderer, w, h, mode, sunDir, seed, mips) {
  const rt = new THREE.WebGLRenderTarget(w, h, {
    depthBuffer: false,
    generateMipmaps: mips,
    minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
    anisotropy: 4,
  });
  rt.texture.colorSpace = mode === 1 || mode === 2 || mode === 4 ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  if (mode === 4) rt.texture.wrapS = THREE.RepeatWrapping;
  if (mode !== 3 && mode !== 4) rt.texture.mapping = THREE.EquirectangularReflectionMapping;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uSun: { value: sunDir.clone() }, uMode: { value: mode }, uSeed: { value: seed } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const sc = new THREE.Scene();
  sc.add(quad);
  const prevTarget = renderer.getRenderTarget();
  const prevXr = renderer.xr.enabled;
  renderer.xr.enabled = false;
  renderer.setRenderTarget(rt);
  // in strips, so no single draw runs long enough to stall a headset's GPU
  const cam = new THREE.Camera();
  const strips = Math.max(1, Math.round(h / 128));
  const sh = h / strips;
  rt.scissorTest = true;
  for (let i = 0; i < strips; i++) {
    rt.scissor.set(0, Math.floor(i * sh), w, Math.ceil(sh));
    renderer.setRenderTarget(rt);
    renderer.render(sc, cam);
  }
  rt.scissorTest = false;
  renderer.setRenderTarget(prevTarget);
  renderer.xr.enabled = prevXr;
  quad.geometry.dispose();
  mat.dispose();
  return rt;
}

// base: the sky, the light and the sea of cloud (also lights the monument);
// a, b: two cloud layers that turn round the light at different speeds;
// puffs: soft clouds that float near you
export function createVortexSky(renderer, sunDir) {
  const base = renderInto(renderer, 4096, 2048, 0, sunDir, 0, true);
  const a = renderInto(renderer, W, H, 1, sunDir, 0, false);
  const b = renderInto(renderer, W, H, 2, sunDir, 7.3, false);
  const rings = renderInto(renderer, 2048, 2048, 4, sunDir, 2.0, false);
  const puffs = [0, 1, 2, 3].map((i) => renderInto(renderer, 512, 512, 3, sunDir, 11.0 + i * 5.7, true));
  const all = [base, a, b, rings, ...puffs];
  return {
    texture: base.texture,
    layerA: a.texture,
    layerB: b.texture,
    rings: rings.texture,
    puffs: puffs.map((r) => r.texture),
    dispose: () => all.forEach((r) => r.dispose()),
  };
}
