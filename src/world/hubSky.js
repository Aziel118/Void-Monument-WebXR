import * as THREE from 'three';

// A sky for the hub's opening view (draft), drawn once when the hub loads:
// clouds turning in a slow spiral round an opening of light behind the
// monument, cool blue, darker slate where the cloud is thick and far from the
// light, silver at the edges near it; below the horizon, a sea of cloud.
// It is drawn into one panorama texture (no cost per frame); the spiral
// turns by rotating that panorama about the axis of the light.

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
      vec3 col = mix(vec3(0.30, 0.37, 0.52), vec3(0.78, 0.83, 0.93), top);
      gl_FragColor = vec4(toLinear(col), a);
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
    vec3 zenith = vec3(0.17, 0.27, 0.50);
    vec3 horizon = vec3(0.52, 0.61, 0.78);
    float nearLight = exp(-ang * 1.4);

    if (uMode == 0) {
      // --- the sky itself, the light, and below a sea of cloud ---
      vec3 col = mix(horizon, zenith, smoothstep(-0.05, 0.75, up));
      col += vec3(0.85, 0.9, 1.0) * (exp(-ang * ang * 12.0) * 0.8 + exp(-ang * 2.2) * 0.14);
      if (up < 0.04) {
        float dd = max(-up, 0.02);
        vec2 g = d.xz / dd * 0.12;
        float sea = fbm(vec3(g, 0.0) * 1.2 + fbm(vec3(g * 0.6, 3.0)));
        float topLit = smoothstep(0.35, 0.72, sea);
        vec3 seaCol = mix(vec3(0.24, 0.30, 0.44), vec3(0.80, 0.85, 0.95), topLit);
        float haze = exp(-max(-up, 0.0) * 9.0);
        seaCol = mix(seaCol, horizon, clamp(haze * 0.75 + smoothstep(0.03, 0.0, -up), 0.0, 1.0));
        col = mix(col, seaCol, smoothstep(0.04, -0.01, up));
      }
      gl_FragColor = vec4(toLinear(clamp(col, 0.0, 1.0)), 1.0);
      return;
    }

    // --- a layer of cloud turning round the light (A: the main bank, B: thinner, nearer) ---
    bool B = uMode == 2;
    float swirl = 1.0 - smoothstep(0.3, 2.2, ang);
    float az2 = az + (B ? 1.0 : 1.35) * log(ang + 0.06) * swirl + 0.8 * swirl;
    float R = (B ? 3.0 : 2.2) * sin(min(ang, 1.5707)) + 0.35;
    vec3 q = vec3(ang * (B ? 9.0 : 6.5), cos(az2) * R, sin(az2) * R);
    vec3 iso = d * (B ? 4.5 : 3.2);
    vec3 p = mix(iso, q, swirl) + vec3(uSeed);
    float w = fbm(p * 1.6 + 4.0);
    float dens = fbm(p + vec3(0.0, 2.0 * w, 1.3 * w));
    dens += (fbm(p * 7.0 + 2.0) - 0.5) * 0.09;   // fine detail at the edges

    float open = smoothstep(B ? 0.22 : 0.16, B ? 0.6 : 0.5, ang);
    float rim = B ? 0.0 : exp(-pow((ang - 0.62) / 0.22, 2.0)) * 0.12;
    float lo = B ? 0.56 : 0.47 - rim;
    float cover = smoothstep(lo, lo + (B ? 0.14 : 0.2), dens) * open;

    vec3 lit = mix(vec3(0.58, 0.65, 0.80), vec3(0.96, 0.97, 1.0), nearLight);
    vec3 shade = mix(vec3(0.13, 0.17, 0.29), vec3(0.42, 0.50, 0.68), nearLight);
    float thick = smoothstep(lo + 0.03, lo + 0.33, dens);
    vec3 cloud = mix(lit, shade, clamp(thick * (1.2 - nearLight * 0.5), 0.0, 1.0));
    float edge = (1.0 - smoothstep(lo, lo + 0.18, dens)) * nearLight;
    cloud += vec3(0.55, 0.6, 0.66) * edge;
    gl_FragColor = vec4(toLinear(clamp(cloud, 0.0, 1.0)), cover * (B ? 0.85 : 1.0));
  }`;

function renderInto(renderer, w, h, mode, sunDir, seed, mips) {
  const rt = new THREE.WebGLRenderTarget(w, h, {
    depthBuffer: false,
    generateMipmaps: mips,
    minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
    anisotropy: 4,
  });
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  if (mode !== 3) rt.texture.mapping = THREE.EquirectangularReflectionMapping;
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
  const puffs = [0, 1, 2, 3].map((i) => renderInto(renderer, 512, 512, 3, sunDir, 11.0 + i * 5.7, true));
  const all = [base, a, b, ...puffs];
  return {
    texture: base.texture,
    layerA: a.texture,
    layerB: b.texture,
    puffs: puffs.map((r) => r.texture),
    dispose: () => all.forEach((r) => r.dispose()),
  };
}
