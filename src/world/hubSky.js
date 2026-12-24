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
    vec3 zenith = vec3(0.30, 0.43, 0.68);
    vec3 horizon = vec3(0.68, 0.76, 0.88);
    float nearLight = exp(-ang * 1.4);

    if (uMode == 0) {
      // --- the sky itself, the light, and below a sea of cloud ---
      vec3 col = mix(horizon, zenith, smoothstep(-0.05, 0.75, up));
      col += vec3(0.85, 0.9, 1.0) * (exp(-ang * ang * 12.0) * 0.8 + exp(-ang * 2.2) * 0.14);
      // below: no ground, no sea line; the sky just goes on into pale mist,
      // with faint soft wisps in it
      float below = smoothstep(0.12, -0.5, up);
      float wisp = fbm(d * 3.0 + 2.0);
      vec3 mistCol = mix(vec3(0.80, 0.85, 0.93), vec3(0.70, 0.77, 0.89), smoothstep(-0.1, -0.9, up));
      mistCol += (wisp - 0.5) * 0.06;
      col = mix(col, mistCol, below);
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

    vec3 lit = mix(vec3(0.72, 0.78, 0.90), vec3(0.97, 0.98, 1.0), nearLight);
    vec3 shade = mix(vec3(0.32, 0.38, 0.53), vec3(0.60, 0.67, 0.82), nearLight);
    float thick = smoothstep(lo + 0.03, lo + 0.33, dens);
    vec3 cloud = mix(lit, shade, clamp(thick * (1.2 - nearLight * 0.5), 0.0, 1.0));
    float edge = (1.0 - smoothstep(lo, lo + 0.18, dens)) * nearLight;
    cloud += vec3(0.55, 0.6, 0.66) * edge;
    gl_FragColor = vec4(toLinear(clamp(cloud, 0.0, 1.0)), cover * (B ? 0.85 : 1.0));
  }`;

// Phones and tablets get the same sky at half the resolution and with less
// fine detail, so it is drawn in a fraction of the time.
const SMALL = typeof navigator !== 'undefined' && (navigator.maxTouchPoints > 0 && matchMedia?.('(pointer: coarse)').matches);

// One picture to draw, set up but not yet drawn: it is drawn a strip at a
// time by step(), a few strips per frame, so the island shows at once and
// the sky comes in over the next second or two instead of holding up the
// loading.
function makeJob(w, h, mode, sunDir, seed, mips) {
  const rt = new THREE.WebGLRenderTarget(w, h, {
    depthBuffer: false,
    generateMipmaps: false,
    minFilter: THREE.LinearFilter,
    anisotropy: 4,
  });
  rt.texture.colorSpace = mode === 1 || mode === 2 || mode === 4 ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  if (mode === 4) rt.texture.wrapS = THREE.RepeatWrapping;
  if (mode !== 3 && mode !== 4) rt.texture.mapping = THREE.EquirectangularReflectionMapping;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uSun: { value: sunDir.clone() }, uMode: { value: mode }, uSeed: { value: seed } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: SMALL ? fragmentShader.replace('i < 9; i++', 'i < 6; i++') : fragmentShader,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const sc = new THREE.Scene();
  sc.add(quad);
  const stripH = 64;
  return { rt, sc, cam: new THREE.Camera(), mat, quad, w, h, row: 0, stripH, mips, done: false };
}

function stepJob(renderer, job) {
  const prevTarget = renderer.getRenderTarget();
  const prevXr = renderer.xr.enabled;
  renderer.xr.enabled = false;
  job.rt.scissorTest = true;
  job.rt.scissor.set(0, job.row, job.w, Math.min(job.stripH, job.h - job.row));
  renderer.setRenderTarget(job.rt);
  renderer.render(job.sc, job.cam);
  job.rt.scissorTest = false;
  renderer.setRenderTarget(prevTarget);
  renderer.xr.enabled = prevXr;
  job.row += job.stripH;
  if (job.row >= job.h) {
    job.done = true;
    if (job.mips) {
      // mipmaps once, at the end
      job.rt.texture.generateMipmaps = true;
      job.rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
      job.rt.texture.needsUpdate = true;
      renderer.setRenderTarget(job.rt);
      renderer.setRenderTarget(prevTarget);
    }
    job.quad.geometry.dispose();
    job.mat.dispose();
  }
}

// base: the sky and the light; a, b: two cloud layers that turn round the
// light at different speeds; puffs: soft clouds that float near you.
// step(renderer) draws a little more each call; ready once all are drawn.
export function createVortexSky(renderer, sunDir) {
  const k = SMALL ? 2 : 1;
  const base = makeJob(4096 / k, 2048 / k, 0, sunDir, 0, false);
  const a = makeJob(W / k, H / k, 1, sunDir, 0, false);
  const b = makeJob(W / k, H / k, 2, sunDir, 7.3, false);
  const puffs = [0, 1, 2, 3].map((i) => makeJob(512 / k, 512 / k, 3, sunDir, 11.0 + i * 5.7, true));
  const jobs = [base, a, b, ...puffs];
  const sky = {
    texture: base.rt.texture,
    layerA: a.rt.texture,
    layerB: b.rt.texture,
    puffs: puffs.map((j) => j.rt.texture),
    ready: false,
    // strips per call: fewer on a phone, to keep each frame short
    step(r, strips = SMALL ? 1 : 3) {
      for (let n = 0; n < strips; n++) {
        const job = jobs.find((j) => !j.done);
        if (!job) { sky.ready = true; return true; }
        stepJob(r, job);
      }
      if (jobs.every((j) => j.done)) sky.ready = true;
      return sky.ready;
    },
    dispose: () => jobs.forEach((j) => j.rt.dispose()),
  };
  return sky;
}

export const SKY_SMALL = SMALL;
