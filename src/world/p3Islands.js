import * as THREE from 'three';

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
//   0s    night; alone on the sand of their island, inside its rocks
//   6s    a slab of the island under their feet starts to rise and drift
//         back, slowly, carrying them up out of the rocks
//   ~14s  clear of the rocks: someone stands on the shore of the next
//         island, holding a lit phone, and a red thread runs to it from the
//         visitor's hand; it stretches as they keep rising
//         then people with lit phones show on all her islands, and lights
//         come on across the water, nearest first, until the water below is
//         a second starry sky
//   ~48s  the slab comes to rest high above her islands, and stays there

const RISE_START = 6;
const RISE_DURATION = 42;
const PHONE_RED = new THREE.Color(0xff5a4a);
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
    vec3 col = vec3(0.012, 0.016, 0.03) + vec3(0.02, 0.026, 0.045) * n;
    float r = rings(p, uRingA, uTime) + uRingB_on * rings(p, uRingB, uTime + 1.7);
    col += vec3(0.38, 0.42, 0.5) * r * 0.3;
    // the lights on the water warm the far distance a little as they come on
    col += vec3(0.16, 0.03, 0.03) * uLights * smoothstep(30.0, 300.0, dist) * 0.12;
    // fade into the night sky at the horizon
    float fade = smoothstep(900.0, 1400.0, length(p));
    gl_FragColor = vec4(mix(col, vec3(0.012, 0.014, 0.026), fade), 1.0);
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

export function createIslandsOfLight({ scene, portals, spawn, root }) {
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
  const mineCenter = mineBox.getCenter(new THREE.Vector3());
  const mineHalf = mineBox.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const others = islands.filter((o) => o !== mine);
  const lakeY = lake ? boxOf(lake).max.y : groundY - 1;

  // Night: her lake darkened (its texture kept), a faint cold moon, and a
  // dark water disc beyond the lake so the archipelago can reach the horizon.
  if (lake && lake.material?.color) {
    const original = lake.material.color.clone();
    lake.material.color.setHex(0x1a2232);
    disposables.push({ dispose: () => lake.material.color.copy(original) });
  }
  root.traverse((o) => {
    if (o.isMesh && o.material && 'envMapIntensity' in o.material) o.material.envMapIntensity = 0.15;
  });
  const moon = new THREE.DirectionalLight(0x9fb2d8, 0.45);
  moon.position.set(-40, 160, -30);
  group.add(moon, new THREE.HemisphereLight(0x2a3550, 0x05060a, 0.3));

  const waterUniforms = {
    uTime: { value: 0 },
    uRingA: { value: new THREE.Vector2(1e6, 1e6) },
    uRingB: { value: new THREE.Vector2(1e6, 1e6) },
    uRingB_on: { value: 0 },
    uLights: { value: 0 },
    uCam: { value: new THREE.Vector3() },
  };
  const water = new THREE.Mesh(
    track(new THREE.RingGeometry(470, 1500, 96, 1)),
    track(new THREE.ShaderMaterial({ uniforms: waterUniforms, vertexShader: waterVertex, fragmentShader: waterFragment }))
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(lake ? boxOf(lake).getCenter(new THREE.Vector3()).x : base.x, lakeY - 0.05, lake ? boxOf(lake).getCenter(new THREE.Vector3()).z : base.z);
  group.add(water);

  const stone = track(new THREE.MeshStandardMaterial({ color: 0x6f7480, roughness: 0.95, metalness: 0 }));
  const ink = track(new THREE.MeshStandardMaterial({ color: 0x0b0b0e, roughness: 0.9 }));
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

  // The neighbour: on the shore of the nearest of her other big islands.
  let neighbourIsland = null;
  let best = Infinity;
  for (const o of others) {
    if (!ISLAND_NAME.test(o.name)) continue;
    const d = boxOf(o).distanceToPoint(base);
    if (d < best) {
      best = d;
      neighbourIsland = o;
    }
  }
  let neighbourSpot = null;
  if (neighbourIsland) {
    // walk from the island's middle toward the visitor until the shore
    const b = boxOf(neighbourIsland);
    const c = b.getCenter(new THREE.Vector3());
    for (let t = 0.9; t > 0 && !neighbourSpot; t -= 0.05) {
      neighbourSpot = groundOn(neighbourIsland, THREE.MathUtils.lerp(c.x, base.x, t * 0.5), THREE.MathUtils.lerp(c.z, base.z, t * 0.5));
    }
  }
  if (!neighbourSpot) neighbourSpot = base.clone().add(new THREE.Vector3(6, 0, 20));
  const neighbour = new THREE.Mesh(figureGeo, ink);
  neighbour.position.copy(neighbourSpot);
  neighbour.lookAt(base.x, neighbourSpot.y, base.z);
  neighbour.visible = false;
  group.add(neighbour);
  const theirPhone = PHONE_OFFSET.clone().applyQuaternion(neighbour.quaternion).add(neighbourSpot);

  // People on her islands, and thousands more on small islands beyond them.
  const people = [];
  for (const o of others) people.push(...spotsOn(o, ISLAND_NAME.test(o.name) ? 6 : 3, null));
  const FIELD_NEAR = 220;
  const FIELD_FAR = 2200;
  const fieldCenter = lake ? boxOf(lake).getCenter(new THREE.Vector3()) : base.clone();
  const islandBoxes = islands.map(boxOf);
  const nearStones = new THREE.InstancedMesh(track(islandGeometry(31, 1.25, 0.8)), stone, FIELD_NEAR);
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
      m.compose(p.clone().setY(lakeY - 0.1), q, sc.set(k, 1, k));
      nearStones.setMatrixAt(si, m);
    }
    m.compose(p, q, sc.set(1, 1, 1));
    figures.setMatrixAt(fi++, m);
    const phone = PHONE_OFFSET.clone().applyQuaternion(q).add(p);
    lightPos.push(phone.x, phone.y, phone.z);
    lightReveal.push(revealFor(p.distanceTo(base)));
    lightPhase.push(r());
    lightSize.push(0.7 + r() * 0.6);
  }
  people.forEach((p) => addPerson(p, false));
  let si = 0;
  for (let i = 0; i < FIELD_NEAR + FIELD_FAR; i++) {
    const near = i < FIELD_NEAR;
    const d = near ? 150 + Math.sqrt(r()) * 200 : 350 + Math.pow(r(), 0.8) * (MAX_D - 350);
    const a = r() * Math.PI * 2;
    pos.set(fieldCenter.x + Math.cos(a) * d, lakeY + 0.05, fieldCenter.z + Math.sin(a) * d);
    if (islandBoxes.some((b) => b.distanceToPoint(pos) < 6)) continue;
    if (near) {
      addPerson(pos.clone(), true, si++);
    } else {
      lightPos.push(pos.x, pos.y + 1.2, pos.z);
      lightReveal.push(revealFor(pos.distanceTo(base)));
      lightPhase.push(r());
      lightSize.push(0.7 + r() * 0.6);
    }
  }
  nearStones.count = si;
  figures.count = fi;
  nearStones.instanceMatrix.needsUpdate = true;
  figures.instanceMatrix.needsUpdate = true;
  group.add(nearStones, figures);

  const lightGeo = track(new THREE.BufferGeometry());
  lightGeo.setAttribute('position', new THREE.Float32BufferAttribute(lightPos, 3));
  lightGeo.setAttribute('aReveal', new THREE.Float32BufferAttribute(lightReveal, 1));
  lightGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(lightPhase, 1));
  lightGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(lightSize, 1));
  const lightUniforms = {
    uTime: { value: 0 },
    uProgress: { value: -1 },
    uPixel: { value: Math.min(window.devicePixelRatio || 1, 2) },
    uColor: { value: PHONE_RED.clone() },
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
        color: PHONE_RED,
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

  // The red thread, from the visitor's hand to the neighbour's phone.
  const THREAD_SEGMENTS = 64;
  const threadPoints = new Float32Array((THREAD_SEGMENTS + 1) * 3);
  const threadGeo = track(new THREE.BufferGeometry());
  threadGeo.setAttribute('position', new THREE.BufferAttribute(threadPoints, 3));
  const thread = new THREE.Line(threadGeo, track(new THREE.LineBasicMaterial({ color: THREAD_RED, transparent: true, opacity: 0.95 })));
  const halo = new THREE.Line(
    threadGeo,
    track(new THREE.LineBasicMaterial({ color: THREAD_RED, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending }))
  );
  thread.frustumCulled = halo.frustumCulled = false;
  thread.visible = halo.visible = false;
  group.add(thread, halo);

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

  const fog = new THREE.FogExp2(0x04050a, 0.03);
  scene.fog = fog;

  // The slab that carries the visitor: a piece of sand-coloured stone under
  // their feet, which appears as it starts to rise.
  const slab = new THREE.Mesh(
    track(islandGeometry(7, 1.1, 0.6)),
    track(new THREE.MeshStandardMaterial({ color: 0x8a8377, roughness: 1 }))
  );
  slab.visible = false;
  group.add(slab);
  const slabStart = new THREE.Vector3();
  let slabSet = false;
  const SLAB_RADIUS = 0.7;
  const awayFromNeighbour = new THREE.Vector3(base.x - neighbourSpot.x, 0, base.z - neighbourSpot.z).normalize();
  const RISE_H = 46;
  const RISE_D = 22;
  const offset = new THREE.Vector3();
  const portalPosition = base.clone().add(new THREE.Vector3(1.25, 1.25, 0).addScaledVector(awayFromNeighbour, 1.2));

  let t = 0;
  let lastLift = 0;
  const hand = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const camPos = new THREE.Vector3();

  function writeThread(drawn, sag) {
    for (let i = 0; i <= THREAD_SEGMENTS; i++) {
      const u = (i / THREAD_SEGMENTS) * drawn;
      tmp.lerpVectors(hand, theirPhone, u);
      tmp.y -= Math.sin(Math.PI * u) * sag;
      threadPoints[i * 3] = tmp.x;
      threadPoints[i * 3 + 1] = tmp.y;
      threadPoints[i * 3 + 2] = tmp.z;
    }
    threadGeo.attributes.position.needsUpdate = true;
  }

  const carried = new THREE.Vector3();
  let playerX = base.x;
  let playerZ = base.z;
  return {
    object3D: group,
    portalPosition,
    update(delta, raycaster, camera) {
      t += delta;
      if (scene.fog !== fog) scene.fog = fog;
      waterUniforms.uTime.value = t;
      lightUniforms.uTime.value = t;
      if (camera) camera.getWorldPosition(camPos);
      waterUniforms.uCam.value.copy(camPos);

      const rise = smooth(clamp01((t - RISE_START) / RISE_DURATION));
      offset.copy(awayFromNeighbour).multiplyScalar(rise * RISE_D).setY(rise * RISE_H);
      portals.position.copy(offset);
      if (rise > 0 && !slabSet) {
        // it rises from wherever the visitor is standing
        slabStart.set(playerX, groundY - 0.1, playerZ);
        slabSet = true;
      }
      slab.visible = slabSet;
      if (slabSet) slab.position.copy(slabStart).add(offset);

      // once above the rocks: the neighbour, then the thread
      const nb = smooth(clamp01((offset.y - 8) / 3));
      neighbour.visible = nb > 0;
      theirGlow.material.opacity = nb;

      hand.set(playerX + 0.22, groundY + offset.y + 1.15, playerZ - 0.35);
      const drawn = smooth(clamp01((offset.y - 10) / 5));
      thread.visible = halo.visible = drawn > 0;
      if (drawn > 0) writeThread(drawn, 0.6 * (1 - rise));

      lightUniforms.uProgress.value = rise > 0 ? 0.02 + rise : -1;
      waterUniforms.uLights.value = rise;
      fog.density = THREE.MathUtils.lerp(0.03, 0.0012, rise);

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
    // Keep the visitor on their island (an oval a little inside its rocks),
    // carried with it as it rises.
    resolveCollision(playerRig) {
      if (slabSet) {
        // on the rising slab: ride along with it, and stay on it
        const cx = slabStart.x + offset.x;
        const cz = slabStart.z + offset.z;
        const dx = playerRig.position.x + (offset.x - carried.x) - cx;
        const dz = playerRig.position.z + (offset.z - carried.z) - cz;
        const d = Math.hypot(dx, dz);
        const k = d > SLAB_RADIUS ? SLAB_RADIUS / d : 1;
        playerRig.position.x = cx + dx * k;
        playerRig.position.z = cz + dz * k;
      } else {
        // on her island's sand: an oval a little inside its rocks
        const cx = mineCenter.x;
        const cz = mineCenter.z;
        const rx = mineHalf.x * 0.8;
        const rz = mineHalf.z * 0.8;
        const nx = (playerRig.position.x - cx) / rx;
        const nz = (playerRig.position.z - cz) / rz;
        const k = Math.hypot(nx, nz);
        if (k > 1) {
          playerRig.position.x = cx + (nx / k) * rx;
          playerRig.position.z = cz + (nz / k) * rz;
        }
      }
      carried.copy(offset);
      playerRig.position.y = groundY + offset.y;
      playerX = playerRig.position.x;
      playerZ = playerRig.position.z;
    },
    dispose() {
      vignetteParent?.remove(vignette);
      portals.position.set(0, 0, 0);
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
