import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';

// P3, after the participant's own account in the digital storytelling
// workshop and her three drawings:
//
//   "Each person stands on a lonely little island. In isolation we could only
//    live on our own island ... physically very close, yet very far, because
//    we could not touch each other, only reach each other through our
//    phones. Finally a wide view shows thousands of islands, everyone holding
//    their phone. In the dark the light of a phone screen is like a small
//    star; countless little screens in the city make a starry sky."
//
// Her own P3 scene stays as it was built (the three rocky islands in the
// lake, the small central island); this dresses it for night and adds the
// sequence. The "camera move" she imagined is carried out by the visitor's
// own island, so it works the same with a headset on: the visitor stands
// still and their island slowly lifts and drifts back, the way a lift or a
// boat moves you. Nothing turns or pushes the visitor's own view.
//
//   arrive   night; alone on the sand of their island, inside its rocks
//   shore    when the visitor walks to the island's edge and the water,
//            the whole island starts to rise and drift back, slowly,
//            carrying them with it
//   +8s      high enough to see out: someone stands on the shore of the
//            next island, holding a lit phone, and a red thread runs to it
//            from the visitor's hand; it stretches as they keep rising.
//            People with lit phones show on all her islands, and lights come
//            on across the water, nearest first, until the water below is a
//            second starry sky, every light on an island of its own
//   +42s     the island comes to rest high above, and stays there

const RISE_DURATION = 42;
// Phone screens: a cool white, like the starlight she compared them to.
const PHONE_LIGHT = new THREE.Color(0xe6eeff);
const THREAD_RED = new THREE.Color(0xd8302f);

const smooth = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.min(Math.max(t, 0), 1);

// A deterministic random, so the archipelago is the same on every visit.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// A low, uneven stone: a flattened, jittered icosahedron with a flat-ish top.
function islandGeometry(seed, radius, height) {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const r = rng(seed);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  const jitter = new Map();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    if (!jitter.has(key)) jitter.set(key, 0.82 + r() * 0.3);
    const k = jitter.get(key);
    let y = v.y;
    y = y > 0 ? Math.min(y, 0.35) * 0.55 : y; // flatten the top so it can be stood on
    p.setXYZ(i, v.x * radius * k, y * height, v.z * radius * k);
  }
  g.computeVertexNormals();
  return g;
}

// A tileable normal map for the waves, made in code (sums of sine waves at
// whole-number frequencies, so it repeats seamlessly).
let normals = null;
function waveNormals() {
  if (normals) return normals;
  const N = 256;
  const h = new Float32Array(N * N);
  const r = rng(77);
  const waves = Array.from({ length: 24 }, () => ({
    fx: Math.round((r() - 0.5) * 14),
    fy: Math.round((r() - 0.5) * 14),
    a: 0.4 + r(),
    p: r() * Math.PI * 2,
  })).filter((w) => w.fx || w.fy);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let v = 0;
      for (const w of waves) v += (w.a / Math.hypot(w.fx, w.fy)) * Math.sin(((w.fx * x + w.fy * y) / N) * Math.PI * 2 + w.p);
      h[y * N + x] = v;
    }
  }
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  const img = g.createImageData(N, N);
  const at = (x, y) => h[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 2.2;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 2.2;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * N + x) * 4;
      img.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  normals = new THREE.CanvasTexture(c);
  normals.wrapS = normals.wrapT = THREE.RepeatWrapping;
  normals.anisotropy = 8;
  return normals;
}

// The same, coarser, for the thousands of far islands.
function lowIslandGeometry(seed, radius, height) {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const r = rng(seed);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 0.85 + r() * 0.25;
    p.setXYZ(i, v.x * radius * k, (v.y > 0 ? Math.min(v.y, 0.35) * 0.55 : v.y) * height, v.z * radius * k);
  }
  g.computeVertexNormals();
  return g;
}

// A thin standing figure, like the ink figures in her drawings.
function figureGeometry() {
  const body = new THREE.CylinderGeometry(0.11, 0.14, 1.25, 8);
  body.translate(0, 0.62 + 0.12, 0);
  const head = new THREE.SphereGeometry(0.13, 10, 8);
  head.translate(0, 1.55, 0);
  const legs = new THREE.CylinderGeometry(0.08, 0.06, 0.4, 6);
  legs.translate(0, 0.2, 0);
  const arm = new THREE.CylinderGeometry(0.035, 0.035, 0.5, 6);
  arm.rotateX(-1.0);
  arm.translate(0.16, 1.08, -0.2);
  const parts = [body, head, legs, arm];
  const merged = new THREE.BufferGeometry();
  const positions = [];
  const normals = [];
  const indices = [];
  let offset = 0;
  for (const part of parts) {
    const g = part.toNonIndexed();
    positions.push(...g.attributes.position.array);
    normals.push(...g.attributes.normal.array);
    for (let i = 0; i < g.attributes.position.count; i++) indices.push(offset + i);
    offset += g.attributes.position.count;
  }
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setIndex(indices);
  return merged;
}
// Where a figure's phone sits, relative to its feet.
const PHONE_OFFSET = new THREE.Vector3(0.18, 1.2, -0.42);

const waterVertex = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

// Dark water: a faint moving sheen, rings spreading out from the visitor's
// island and the neighbour's, and a glow of red where the phones are lit
// (sampled as a soft blur by distance from the nearest few lights would be
// costly, so the glow is a broad wash that grows as the lights come on).
const waterFragment = /* glsl */ `
  uniform float uTime;
  uniform vec2 uRingA;
  uniform vec2 uRingB;
  uniform float uRingB_on;
  uniform float uLights;
  uniform vec3 uCam;
  varying vec3 vWorld;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float rings(vec2 p, vec2 c, float t) {
    float d = length(p - c);
    float wave = sin(d * 5.5 - t * 1.6);
    float band = smoothstep(0.93, 1.0, wave);
    return band * exp(-d * 0.45) * smoothstep(1.4, 2.2, d);
  }
  void main() {
    vec2 p = vWorld.xz;
    float dist = length(vWorld - uCam);
    float n = noise(p * 0.35 + vec2(uTime * 0.05, uTime * 0.03)) * 0.6 + noise(p * 1.3 - uTime * 0.08) * 0.4;
    vec3 col = vec3(0.035, 0.045, 0.075) + vec3(0.03, 0.036, 0.055) * n;
    float r = rings(p, uRingA, uTime) + uRingB_on * rings(p, uRingB, uTime + 1.7);
    col += vec3(0.38, 0.42, 0.5) * r * 0.3;
    // the lights on the water warm the far distance a little as they come on
    col += vec3(0.05, 0.06, 0.09) * uLights * smoothstep(30.0, 300.0, dist) * 0.25;
    // fade into the night sky at the horizon
    float fade = smoothstep(900.0, 1400.0, length(p));
    gl_FragColor = vec4(mix(col, vec3(0.05, 0.078, 0.15), fade), 1.0);
  }
`;

const lightVertex = /* glsl */ `
  attribute float aReveal;
  attribute float aPhase;
  attribute float aSize;
  uniform float uTime;
  uniform float uProgress;
  uniform float uPixel;
  varying float vAlpha;
  void main() {
    // each light comes on when the wave of lights reaches it, then breathes
    float on = smoothstep(aReveal, aReveal + 0.06, uProgress);
    float flicker = 0.78 + 0.22 * sin(uTime * (0.6 + aPhase * 0.4) + aPhase * 6.28);
    vAlpha = on * flicker;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    // a floor on the size, so far lights still read as points of light
    gl_PointSize = max(aSize * uPixel * 320.0 / -mv.z, 7.0 * uPixel) * (0.6 + 0.4 * on);
    gl_Position = projectionMatrix * mv;
  }
`;

const lightFragment = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;
    float core = smoothstep(0.55, 0.0, d);
    float halo = (1.0 - d) * (1.0 - d) * 0.6;
    gl_FragColor = vec4((uColor * (core + halo) * 1.5 + vec3(core * 0.45)) * vAlpha, 1.0);
  }
`;

const vignetteFragment = /* glsl */ `
  uniform float uStrength;
  varying vec2 vUv;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float a = smoothstep(0.42, 1.0, r) * uStrength;
    gl_FragColor = vec4(0.0, 0.0, 0.0, a);
  }
`;

const ISLAND_NAME = /^Aset_rock_assembly_M_udxmahefa/;
const OTHER_ISLAND_NAME = /^Aset_rock_assembly/;
const LAKE_NAME = 'Plane';

export function createIslandsOfLight({ scene, portals, spawn, root, getHand }) {
  const group = new THREE.Group();
  group.name = 'p3-islands-of-light';
  const disposables = [];
  const track = (o) => {
    disposables.push(o);
    return o;
  };
  root.updateMatrixWorld(true);
  const base = spawn.clone();
  const groundY = spawn.y;

  // Her islands: the one the visitor starts on, and the others.
  const islands = [];
  let lake = null;
  root.traverse((o) => {
    if (o.isMesh && OTHER_ISLAND_NAME.test(o.name)) islands.push(o);
    if (o.isMesh && o.name === LAKE_NAME) lake = o;
  });
  const boxOf = (o) => new THREE.Box3().setFromObject(o);
  let mine = null;
  let mineBox = null;
  for (const o of islands) {
    if (!ISLAND_NAME.test(o.name)) continue;
    const b = boxOf(o);
    if (base.x >= b.min.x && base.x <= b.max.x && base.z >= b.min.z && base.z <= b.max.z) {
      mine = o;
      mineBox = b;
    }
  }
  if (!mine) return null;
  const others = islands.filter((o) => o !== mine);
  const lakeY = lake ? boxOf(lake).max.y : groundY - 1;

  // Where on her island one can stand: a grid of its footprint, worked out
  // once from its triangles (raycasting a mesh this detailed every frame
  // would be too slow, above all on a headset). The visitor is "at the
  // shore" when open water is within a couple of metres.
  const CELL = 0.75;
  const gx0 = mineBox.min.x;
  const gz0 = mineBox.min.z;
  const GW = Math.ceil((mineBox.max.x - gx0) / CELL) + 1;
  const GH = Math.ceil((mineBox.max.z - gz0) / CELL) + 1;
  const land = new Uint8Array(GW * GH);
  {
    const g = mine.geometry;
    const pa = g.attributes.position;
    const idx = g.index;
    const triCount = idx ? idx.count / 3 : pa.count / 3;
    const A = new THREE.Vector3();
    const B = new THREE.Vector3();
    const C = new THREE.Vector3();
    const vi = (i) => (idx ? idx.getX(i) : i);
    for (let n = 0; n < triCount; n++) {
      A.fromBufferAttribute(pa, vi(n * 3)).applyMatrix4(mine.matrixWorld);
      B.fromBufferAttribute(pa, vi(n * 3 + 1)).applyMatrix4(mine.matrixWorld);
      C.fromBufferAttribute(pa, vi(n * 3 + 2)).applyMatrix4(mine.matrixWorld);
      if (Math.max(A.y, B.y, C.y) < lakeY) continue; // under water
      const x0 = Math.floor((Math.min(A.x, B.x, C.x) - gx0) / CELL);
      const x1 = Math.floor((Math.max(A.x, B.x, C.x) - gx0) / CELL);
      const z0 = Math.floor((Math.min(A.z, B.z, C.z) - gz0) / CELL);
      const z1 = Math.floor((Math.max(A.z, B.z, C.z) - gz0) / CELL);
      for (let x = Math.max(x0, 0); x <= Math.min(x1, GW - 1); x++) {
        for (let z = Math.max(z0, 0); z <= Math.min(z1, GH - 1); z++) land[z * GW + x] = 1;
      }
    }
  }
  const cellAt = (x, z) => {
    const i = Math.floor((x - gx0) / CELL);
    const j = Math.floor((z - gz0) / CELL);
    if (i < 0 || j < 0 || i >= GW || j >= GH) return 0;
    return land[j * GW + i];
  };
  const SHORE = 1.0;
  const atShore = (x, z) => {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      if (!cellAt(x + Math.cos(a) * SHORE, z + Math.sin(a) * SHORE)) return true;
    }
    return false;
  };

  // Night: her flat lake is replaced by open water (below), with a cold moon.
  if (lake) {
    lake.visible = false;
    disposables.push({ dispose: () => (lake.visible = true) });
  }
  // One palette for the whole night: her islands' warm sand and rock are
  // washed in the same cold moonlight as the water and sky (their textures
  // kept, only tinted), so nothing reads as yellow against blue.
  const MOONLIT = new THREE.Color(0x8794b4);
  const tinted = new Set();
  root.traverse((o) => {
    if (!o.isMesh || o === lake) return;
    for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!mat?.color || tinted.has(mat)) continue;
      tinted.add(mat);
      const original = mat.color.clone();
      mat.color.multiply(MOONLIT);
      disposables.push({ dispose: () => mat.color.copy(original) });
    }
  });
  root.traverse((o) => {
    if (o.isMesh && o.material && 'envMapIntensity' in o.material) o.material.envMapIntensity = 0.15;
  });
  const moon = new THREE.DirectionalLight(0xb4c4e6, 1.3);
  moon.position.set(-40, 160, -30);
  group.add(moon, new THREE.HemisphereLight(0x4a5a80, 0x141822, 0.9));

  // The night sky: deep at the top, a little paler toward the horizon, with
  // a low moon in the direction its light comes from.
  const moonDir = new THREE.Vector3(-0.42, 0.36, -0.83).normalize();
  moon.position.copy(moonDir).multiplyScalar(200).add(base);
  moon.target.position.copy(base);
  group.add(moon.target);
  const skyUniforms = { uMoon: { value: moonDir } };
  const sky = new THREE.Mesh(
    track(new THREE.SphereGeometry(450, 48, 24)), // inside the camera's far plane; it follows the camera
    track(
      new THREE.ShaderMaterial({
        uniforms: skyUniforms,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `
          uniform vec3 uMoon;
          varying vec3 vDir;
          void main() {
            float h = clamp(vDir.y, -0.2, 1.0);
            vec3 zenith = vec3(0.016, 0.026, 0.06);
            vec3 horizon = vec3(0.09, 0.12, 0.2);
            vec3 col = mix(horizon, zenith, pow(max(h, 0.0), 0.55));
            float m = max(dot(normalize(vDir), uMoon), 0.0);
            col += vec3(0.55, 0.6, 0.7) * smoothstep(0.9993, 0.9996, m);        // the disc
            col += vec3(0.16, 0.19, 0.27) * pow(m, 120.0) + vec3(0.05, 0.06, 0.09) * pow(m, 12.0); // its halo
            gl_FragColor = vec4(col, 1.0);
          }`,
      })
    )
  );
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  group.userData.sky = sky;
  group.add(sky);


  const waterUniforms = {
    uTime: { value: 0 },
    uRingA: { value: new THREE.Vector2(1e6, 1e6) },
    uRingB: { value: new THREE.Vector2(1e6, 1e6) },
    uRingB_on: { value: 0 },
    uLights: { value: 0 },
    uCam: { value: new THREE.Vector3() },
  };
  // Open water: rolling waves that mirror the islands, the people, their
  // phone lights and the moon, darkening to deep teal where it looks down
  // into it and brightening to sky at a glancing angle, as real water does.
  const waterCenter = lake ? boxOf(lake).getCenter(new THREE.Vector3()) : base.clone();
  const ocean = new Water(track(new THREE.PlaneGeometry(3000, 3000)), {
    textureWidth: 512,
    textureHeight: 512,
    waterNormals: waveNormals(),
    sunDirection: moonDir,
    sunColor: 0xc9d6ff,
    waterColor: 0x0c2238,
    distortionScale: 2.2,
    fog: true,
  });
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.set(waterCenter.x, lakeY, waterCenter.z);
  ocean.material.uniforms.size.value = 0.7;
  // Calm the waves with distance: far off, many small ripples only shimmer
  // into stripes, so the surface settles toward a smooth sheen there.
  ocean.material.fragmentShader = ocean.material.fragmentShader.replace(
    'vec3 surfaceNormal = normalize( noise.xzy * vec3( 1.5, 1.0, 1.5 ) );',
    `float calm = smoothstep( 30.0, 220.0, length( eye - worldPosition.xyz ) );
     vec3 surfaceNormal = normalize( mix( noise.xzy * vec3( 1.5, 1.0, 1.5 ), vec3( 0.0, 1.0, 0.0 ), calm * 0.8 ) );`
  );
  group.add(ocean);
  disposables.push(ocean.material, { dispose: () => ocean.material.uniforms.mirrorSampler?.value?.dispose?.() });
  // the comfort vignette sits in front of the visitor's eyes; keep it out of
  // the water's reflection
  const oceanBeforeRender = ocean.onBeforeRender;
  ocean.onBeforeRender = function (...args) {
    const was = vignette.visible;
    vignette.visible = false;
    oceanBeforeRender.apply(this, args);
    vignette.visible = was;
  };

  // the small islands wear her own rock material, so they read as more of hers
  const stone = Array.isArray(mine.material) ? mine.material[0] : mine.material;
  const ink = track(new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.9 }));
  const figureGeo = track(figureGeometry());

  // Standing spots on her other islands: sandy, nearly flat ground near
  // water level, found by dropping rays onto them.
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  function groundOn(mesh, x, z) {
    ray.set(new THREE.Vector3(x, lakeY + 60, z), down);
    const hit = ray.intersectObject(mesh, false)[0];
    if (!hit || !hit.face) return null;
    const n = hit.face.normal.clone().transformDirection(mesh.matrixWorld);
    if (n.y < 0.8 || hit.point.y > lakeY + 2.5) return null;
    return hit.point;
  }
  const r = rng(3);
  function spotsOn(mesh, count, near) {
    const b = boxOf(mesh);
    const out = [];
    for (let tries = 0; tries < 400 && out.length < count; tries++) {
      let x;
      let z;
      if (near) {
        // the shore facing the visitor
        const t = 0.15 + r() * 0.2;
        x = THREE.MathUtils.lerp(b.min.x, b.max.x, 0.5) + (near.x - b.getCenter(new THREE.Vector3()).x) * t + (r() - 0.5) * 6;
        z = THREE.MathUtils.lerp(b.min.z, b.max.z, 0.5) + (near.z - b.getCenter(new THREE.Vector3()).z) * t + (r() - 0.5) * 6;
      } else {
        x = THREE.MathUtils.lerp(b.min.x, b.max.x, r());
        z = THREE.MathUtils.lerp(b.min.z, b.max.z, r());
      }
      const p = groundOn(mesh, x, z);
      if (p && out.every((q) => q.distanceTo(p) > 3)) out.push(p);
    }
    return out;
  }

  // The neighbour: on a small island of their own just off the nearest
  // shore, close enough to see their face lit by their phone, with water
  // between. "Physically very close, yet very far."
  const shorePoint = new THREE.Vector3();
  {
    let bestD = Infinity;
    for (let j = 0; j < GH; j++) {
      for (let i = 0; i < GW; i++) {
        if (land[j * GW + i]) continue;
        const x = gx0 + (i + 0.5) * CELL;
        const z = gz0 + (j + 0.5) * CELL;
        // open water next to land
        if (!cellAt(x + CELL, z) && !cellAt(x - CELL, z) && !cellAt(x, z + CELL) && !cellAt(x, z - CELL)) continue;
        const d = Math.hypot(x - base.x, z - base.z);
        if (d < bestD) {
          bestD = d;
          shorePoint.set(x, lakeY, z);
        }
      }
    }
    if (bestD === Infinity) shorePoint.set(base.x, lakeY, base.z - 6);
  }
  const outward = new THREE.Vector3(shorePoint.x - base.x, 0, shorePoint.z - base.z).normalize();
  // the moon hangs low over the water, a little to the side of the
  // neighbour, so its path on the water runs toward them
  moonDir.copy(outward).multiplyScalar(0.86).add(new THREE.Vector3(-outward.z, 0, outward.x).multiplyScalar(0.3)).setY(0.34).normalize();
  moon.position.copy(moonDir).multiplyScalar(200).add(base);
  const isletCenter = shorePoint.clone().addScaledVector(outward, 6.5);
  const islet = new THREE.Mesh(track(islandGeometry(19, 2.2, 1.6)), stone);
  islet.position.copy(isletCenter).setY(lakeY - 0.1);
  group.add(islet);
  const neighbourSpot = isletCenter.clone().setY(lakeY + 0.12);
  const neighbour = new THREE.Mesh(figureGeo, ink);
  neighbour.position.copy(neighbourSpot);
  neighbour.lookAt(shorePoint.x, neighbourSpot.y, shorePoint.z);
  group.add(neighbour);
  const theirPhone = PHONE_OFFSET.clone().applyQuaternion(neighbour.quaternion).add(neighbourSpot);

  // People on her islands, and thousands more on small islands beyond them.
  const people = [];
  for (const o of others) people.push(...spotsOn(o, ISLAND_NAME.test(o.name) ? 6 : 3, null));
  const FIELD_NEAR = 220;
  const FIELD_FAR = 2200;
  const fieldCenter = lake ? boxOf(lake).getCenter(new THREE.Vector3()) : base.clone();
  const islandBoxes = islands.map(boxOf);
  const nearStones = new THREE.InstancedMesh(track(islandGeometry(31, 2.4, 1.4)), stone, FIELD_NEAR);
  const farStones = new THREE.InstancedMesh(track(lowIslandGeometry(43, 2.6, 1.2)), stone, FIELD_FAR);
  const figures = new THREE.InstancedMesh(figureGeo, ink, FIELD_NEAR + people.length);
  const lightPos = [];
  const lightReveal = [];
  const lightPhase = [];
  const lightSize = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const MAX_D = 1150;
  const revealFor = (d) => 0.04 + 0.86 * Math.pow(Math.max(d - 20, 0) / (MAX_D - 20), 0.7) + r() * 0.04;
  let fi = 0;
  function addPerson(p, withStone, si) {
    q.setFromAxisAngle(up, r() * Math.PI * 2);
    if (withStone) {
      const k = 0.7 + r() * 0.6;
      m.compose(p.clone().setY(lakeY - 0.15), q, sc.set(k, 1, k));
      nearStones.setMatrixAt(si, m);
      p.y = lakeY + 0.3;
    }
    m.compose(p, q, sc.set(1, 1, 1));
    figures.setMatrixAt(fi++, m);
    const phone = PHONE_OFFSET.clone().applyQuaternion(q).add(p);
    lightPos.push(phone.x, phone.y, phone.z);
    lightReveal.push(revealFor(p.distanceTo(base)));
    lightPhase.push(r());
    lightSize.push(0.7 + r() * 0.6);
  }
  people.forEach((p) => {
    addPerson(p, false);
    lightReveal[lightReveal.length - 1] = -1; // already lit when the visitor arrives
  });
  let si = 0;
  let fsi = 0;
  for (let i = 0; i < FIELD_NEAR + FIELD_FAR; i++) {
    const near = i < FIELD_NEAR;
    const d = near ? 150 + Math.sqrt(r()) * 200 : 350 + Math.pow(r(), 0.8) * (MAX_D - 350);
    const a = r() * Math.PI * 2;
    pos.set(fieldCenter.x + Math.cos(a) * d, lakeY + 0.05, fieldCenter.z + Math.sin(a) * d);
    if (islandBoxes.some((b) => b.distanceToPoint(pos) < 6)) continue;
    if (near) {
      addPerson(pos.clone(), true, si++);
    } else {
      q.setFromAxisAngle(up, r() * Math.PI * 2);
      const k = 0.6 + r() * 0.9;
      m.compose(pos.clone().setY(lakeY - 0.15), q, sc.set(k, 1, k));
      farStones.setMatrixAt(fsi++, m);
      lightPos.push(pos.x, lakeY + 1.5, pos.z);
      lightReveal.push(revealFor(pos.distanceTo(base)));
      lightPhase.push(r());
      lightSize.push(0.7 + r() * 0.6);
    }
  }
  nearStones.count = si;
  farStones.count = fsi;
  figures.count = fi;
  nearStones.instanceMatrix.needsUpdate = true;
  farStones.instanceMatrix.needsUpdate = true;
  figures.instanceMatrix.needsUpdate = true;
  group.add(nearStones, farStones, figures);

  const lightGeo = track(new THREE.BufferGeometry());
  lightGeo.setAttribute('position', new THREE.Float32BufferAttribute(lightPos, 3));
  lightGeo.setAttribute('aReveal', new THREE.Float32BufferAttribute(lightReveal, 1));
  lightGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(lightPhase, 1));
  lightGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(lightSize, 1));
  const lightUniforms = {
    uTime: { value: 0 },
    uProgress: { value: -1 },
    uPixel: { value: Math.min(window.devicePixelRatio || 1, 2) },
    uColor: { value: PHONE_LIGHT.clone() },
  };
  const lights = new THREE.Points(
    lightGeo,
    track(
      new THREE.ShaderMaterial({
        uniforms: lightUniforms,
        vertexShader: lightVertex,
        fragmentShader: lightFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    )
  );
  lights.frustumCulled = false;
  group.add(lights);
  const theirGlow = new THREE.Points(
    track(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(theirPhone.toArray(), 3))),
    track(
      new THREE.PointsMaterial({
        color: PHONE_LIGHT,
        size: 0.5,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        map: glowTexture(),
      })
    )
  );
  group.add(theirGlow);

  // The red thread, from the visitor's own hand (the phone in it, in the
  // headset) to the neighbour's phone. It is a cord whose thickness grows
  // with distance so it never thins below a couple of pixels: a fixed thin
  // tube breaks up into dashes far away. Drawn over everything, so rocks,
  // sand or water between the two of them never cut it.
  const THREAD_SEGMENTS = 64;
  const SIDES = 6;
  const threadCurvePoints = Array.from({ length: THREAD_SEGMENTS + 1 }, () => new THREE.Vector3());
  function cordGeometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((THREAD_SEGMENTS + 1) * SIDES * 3), 3));
    const index = [];
    for (let i = 0; i < THREAD_SEGMENTS; i++) {
      for (let k = 0; k < SIDES; k++) {
        const a0 = i * SIDES + k;
        const a1 = i * SIDES + ((k + 1) % SIDES);
        const b0 = a0 + SIDES;
        const b1 = a1 + SIDES;
        index.push(a0, b0, a1, a1, b0, b1);
      }
    }
    g.setIndex(index);
    return track(g);
  }
  const threadMat = track(new THREE.MeshBasicMaterial({ color: THREAD_RED, depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide }));
  const haloMat = track(
    new THREE.MeshBasicMaterial({
      color: THREAD_RED,
      transparent: true,
      opacity: 0.16,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    })
  );
  const thread = new THREE.Mesh(cordGeometry(), threadMat);
  const halo = new THREE.Mesh(cordGeometry(), haloMat);
  thread.frustumCulled = halo.frustumCulled = false;
  thread.renderOrder = 20;
  halo.renderOrder = 19;
  thread.visible = halo.visible = false;
  group.add(thread, halo);
  const tangent = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const bin = new THREE.Vector3();
  const upY = new THREE.Vector3(0, 1, 0);
  function writeCord(mesh, scale, minRadius) {
    const arr = mesh.geometry.attributes.position.array;
    for (let i = 0; i <= THREAD_SEGMENTS; i++) {
      const p = threadCurvePoints[i];
      const q = threadCurvePoints[Math.min(i + 1, THREAD_SEGMENTS)];
      const o = threadCurvePoints[Math.max(i - 1, 0)];
      tangent.subVectors(q, o);
      if (tangent.lengthSq() < 1e-10) tangent.set(1, 0, 0);
      tangent.normalize();
      nrm.crossVectors(tangent, upY);
      if (nrm.lengthSq() < 1e-6) nrm.set(1, 0, 0);
      nrm.normalize();
      bin.crossVectors(tangent, nrm).normalize();
      // about 1.5 pixels wide wherever it is, never thinner than minRadius
      const radius = Math.max(minRadius, p.distanceTo(camPos) * 0.0013) * scale;
      for (let k = 0; k < SIDES; k++) {
        const a = (k / SIDES) * Math.PI * 2;
        const c = Math.cos(a) * radius;
        const s2 = Math.sin(a) * radius;
        const j = (i * SIDES + k) * 3;
        arr[j] = p.x + nrm.x * c + bin.x * s2;
        arr[j + 1] = p.y + nrm.y * c + bin.y * s2;
        arr[j + 2] = p.z + nrm.z * c + bin.z * s2;
      }
    }
    mesh.geometry.attributes.position.needsUpdate = true;
  }

  // In the headset, the visitor holds a phone of their own, its screen lit:
  // one of the people on the islands. The thread starts from it.
  const myPhone = new THREE.Group();
  {
    const body = new THREE.Mesh(track(new THREE.BoxGeometry(0.07, 0.008, 0.14)), track(new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.6 })));
    const screen = new THREE.Mesh(track(new THREE.PlaneGeometry(0.062, 0.128)), track(new THREE.MeshBasicMaterial({ color: PHONE_LIGHT })));
    screen.rotation.x = -Math.PI / 2;
    screen.position.y = 0.0045;
    const glow = new THREE.Sprite(
      track(new THREE.SpriteMaterial({ map: glowTexture(), color: PHONE_LIGHT, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }))
    );
    glow.scale.setScalar(0.35);
    glow.position.y = 0.02;
    myPhone.add(body, screen, glow);
    // held in the palm, screen turned up toward the face
    myPhone.position.set(0, 0.03, -0.02);
    myPhone.rotation.x = 0.55;
  }
  let phoneHolder = null;
  const phoneTip = new THREE.Vector3();

  // Comfort vignette while the island moves.
  const vignetteUniforms = { uStrength: { value: 0 } };
  const vignette = new THREE.Mesh(
    track(new THREE.PlaneGeometry(2, 2)),
    track(
      new THREE.ShaderMaterial({
        uniforms: vignetteUniforms,
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: vignetteFragment,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      })
    )
  );
  vignette.position.z = -0.35;
  vignette.scale.setScalar(0.6);
  vignette.renderOrder = 999;
  vignette.frustumCulled = false;
  let vignetteParent = null;

  const fog = new THREE.FogExp2(0x101828, 0.012);
  scene.fog = fog;

  const awayFromNeighbour = new THREE.Vector3(base.x - neighbourSpot.x, 0, base.z - neighbourSpot.z).normalize();
  const RISE_H = 46;
  const RISE_D = 22;
  const offset = new THREE.Vector3();

  // Her island itself rises, with the visitor on it. It is moved in its
  // parent's space so its own transform from Unity is kept.
  const mineWorld = mine.getWorldPosition(new THREE.Vector3());
  const mineLocal = mine.position.clone();

  let lastX = base.x;
  let lastZ = base.z;
  let shoreAt = null; // when the visitor first reaches the water's edge
  const TRIGGER_DISTANCE = 2.0;
  let riseAt = null; // when the island starts to rise

  // The way back: a quiet glass bead on her island near where the visitor
  // arrived, riding up with it.
  // (behind the visitor's arrival view, so it stays out of the way)
  const portalPosition = base.clone().add(new THREE.Vector3(0, 0.9, 0)).addScaledVector(awayFromNeighbour, 2.4);

  let t = 0;
  let lastLift = 0;
  const hand = new THREE.Vector3();
  const look = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const camPos = new THREE.Vector3();

  function writeThread(drawn, sag) {
    for (let i = 0; i <= THREAD_SEGMENTS; i++) {
      const u = (i / THREAD_SEGMENTS) * drawn;
      threadCurvePoints[i].lerpVectors(hand, theirPhone, u);
      threadCurvePoints[i].y -= Math.sin(Math.PI * u) * sag;
    }
    writeCord(thread, 1, 0.006);
    writeCord(halo, 2.6, 0.006);
  }

  const carried = new THREE.Vector3();
  let playerX = base.x;
  let playerZ = base.z;
  return {
    object3D: group,
    portalPosition,
    // the view on arrival looks out at the neighbour's island
    faceTarget: isletCenter.clone().setY(lakeY + 1.2),
    update(delta, raycaster, camera) {
      t += delta;
      if (scene.fog !== fog) scene.fog = fog;
      waterUniforms.uTime.value = t;
      lightUniforms.uTime.value = t;
      if (camera) camera.getWorldPosition(camPos);
      waterUniforms.uCam.value.copy(camPos);

      // at the water's edge: the thread runs out to the neighbour, and then
      // the island begins to rise
      // (only at the stretch of shore facing them, so stepping about
      // elsewhere on the island doesn't set it off)
      if (shoreAt === null && Math.hypot(playerX - shorePoint.x, playerZ - shorePoint.z) < TRIGGER_DISTANCE) shoreAt = t;
      if (shoreAt !== null && riseAt === null && t - shoreAt > 4.5) riseAt = t;
      const rise = riseAt === null ? 0 : smooth(clamp01((t - riseAt) / RISE_DURATION));
      offset.copy(awayFromNeighbour).multiplyScalar(rise * RISE_D).setY(rise * RISE_H);
      portals.position.copy(offset);
      if (mine.parent) mine.position.copy(mine.parent.worldToLocal(mineWorld.clone().add(offset)));
      else mine.position.copy(mineLocal).add(offset);

      theirGlow.material.opacity = 1;

      // the thread starts from the visitor: the phone in their hand in the
      // headset; on a screen, from their chest, just below the view, so it
      // comes out of them rather than out of the air
      const holder = getHand?.() || null;
      if (holder !== phoneHolder) {
        myPhone.removeFromParent();
        if (holder) holder.add(myPhone);
        phoneHolder = holder;
      }
      if (holder) {
        myPhone.getWorldPosition(phoneTip);
        hand.copy(phoneTip);
      } else if (camera) {
        camera.getWorldDirection(look);
        look.y = 0;
        if (look.lengthSq() < 1e-6) look.set(0, 0, -1);
        look.normalize();
        hand.copy(camPos).addScaledVector(look, 0.18);
        hand.y -= 0.62;
      } else {
        hand.set(playerX, groundY + offset.y + 1.15, playerZ);
      }
      const drawn = shoreAt === null ? 0 : smooth(clamp01((t - shoreAt) / 3.5));
      thread.visible = halo.visible = drawn > 0;
      if (drawn > 0) writeThread(drawn, 0.6 * (1 - rise));

      lightUniforms.uProgress.value = rise > 0 ? 0.02 + rise : -1;
      waterUniforms.uLights.value = rise;
      ocean.material.uniforms.time.value += delta * 0.55;
      group.userData.sky.position.copy(camPos);
      const sheen = group.userData.sheen;
      if (sheen) {
        sheen.userData.uniforms.uTime.value = t;
        sheen.userData.uniforms.uCam.value.copy(camPos);
      }
      fog.density = THREE.MathUtils.lerp(0.012, 0.0012, rise);

      const lift = offset.y;
      const speed = Math.abs(lift - lastLift) / Math.max(delta, 1e-3);
      lastLift = lift;
      if (camera && vignetteParent !== camera) {
        vignetteParent?.remove(vignette);
        camera.add(vignette);
        vignetteParent = camera;
      }
      const target = Math.min(speed / 1.6, 1) * 0.75;
      vignetteUniforms.uStrength.value += (target - vignetteUniforms.uStrength.value) * Math.min(delta * 3, 1);
    },
    // Keep the visitor on their island (they can walk to the water's edge,
    // not into it), carried with it as it rises.
    resolveCollision(playerRig) {
      playerRig.position.x += offset.x - carried.x;
      playerRig.position.z += offset.z - carried.z;
      lastX += offset.x - carried.x;
      lastZ += offset.z - carried.z;
      carried.copy(offset);
      if (cellAt(playerRig.position.x - offset.x, playerRig.position.z - offset.z)) {
        lastX = playerRig.position.x;
        lastZ = playerRig.position.z;
      } else {
        playerRig.position.x = lastX;
        playerRig.position.z = lastZ;
      }
      playerRig.position.y = groundY + offset.y;
      playerX = playerRig.position.x;
      playerZ = playerRig.position.z;
    },
    dispose() {
      vignetteParent?.remove(vignette);
      myPhone.removeFromParent();
      portals.position.set(0, 0, 0);
      mine.position.copy(mineLocal);
      if (scene.fog === fog) scene.fog = null;
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

let glow = null;
function glowTexture() {
  if (glow) return glow;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  glow = new THREE.CanvasTexture(c);
  return glow;
}
