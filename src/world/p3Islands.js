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
// The "camera move" she imagined is carried out by the island itself, so it
// works the same with a headset on: the visitor stands still on their island
// and the island slowly lifts and drifts back, the way a lift or a boat
// moves you. Nothing turns or pushes the visitor's own view.
//
//   0s    alone on a small island in dark water; ripples spread from it
//   6s    a neighbour appears on the next island, holding a lit phone
//   9s    a red thread runs from the visitor to the neighbour's phone
//   13s   the island starts to rise and drift back; the thread stretches
//         between the two; phone lights come on across the water, nearest
//         first, until the water below is a second starry sky
//   49s   the island comes to rest high above, and stays there

const ISLAND_RADIUS = 1.6; // the visitor's own island, walkable to this radius minus a margin
const RISE_START = 13;
const RISE_DURATION = 36;
const RISE_HEIGHT = 38;
const RISE_BACK = 16; // drift away from the neighbour while rising
const NEIGHBOUR = new THREE.Vector3(3.1, 0, -5.6);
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

export function createIslandsOfLight({ scene, portals, spawn, renderer }) {
  const group = new THREE.Group();
  group.name = 'p3-islands-of-light';
  const disposables = [];
  const track = (o) => {
    disposables.push(o);
    return o;
  };

  const base = spawn.clone();
  base.y = 0;

  // Night light: a faint cold moon and a little ambient, so islands and
  // figures read as dark shapes against darker water.
  const moon = new THREE.DirectionalLight(0x9fb2d8, 0.35);
  moon.position.set(-40, 60, -30);
  group.add(moon, new THREE.HemisphereLight(0x2a3550, 0x05060a, 0.25));

  // Water.
  const waterUniforms = {
    uTime: { value: 0 },
    uRingA: { value: new THREE.Vector2(base.x, base.z) },
    uRingB: { value: new THREE.Vector2(base.x + NEIGHBOUR.x, base.z + NEIGHBOUR.z) },
    uRingB_on: { value: 0 },
    uLights: { value: 0 },
    uCam: { value: new THREE.Vector3() },
  };
  const water = new THREE.Mesh(
    track(new THREE.CircleGeometry(1400, 96)),
    track(new THREE.ShaderMaterial({ uniforms: waterUniforms, vertexShader: waterVertex, fragmentShader: waterFragment }))
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(base.x, -0.12, base.z);
  water.name = 'water';
  group.add(water);

  const stone = track(new THREE.MeshStandardMaterial({ color: 0x6f7480, roughness: 0.95, metalness: 0 }));
  const ink = track(new THREE.MeshStandardMaterial({ color: 0x0b0b0e, roughness: 0.9 }));
  const figureGeo = track(figureGeometry());

  // The visitor's own island: it carries them up.
  const mine = new THREE.Group();
  mine.position.copy(base);
  const myStone = new THREE.Mesh(track(islandGeometry(7, ISLAND_RADIUS, 0.9)), stone);
  myStone.position.y = -0.18;
  mine.add(myStone);
  group.add(mine);

  // The neighbour, close enough to see clearly, too far to reach.
  const theirs = new THREE.Group();
  theirs.position.copy(base).add(NEIGHBOUR);
  const theirStone = new THREE.Mesh(track(islandGeometry(19, 1.3, 0.8)), stone);
  theirStone.position.y = -0.18;
  const neighbour = new THREE.Mesh(figureGeo, ink);
  neighbour.lookAt(new THREE.Vector3(-NEIGHBOUR.x, 0, -NEIGHBOUR.z));
  theirs.add(theirStone, neighbour);
  theirs.visible = false;
  group.add(theirs);
  const theirPhone = PHONE_OFFSET.clone().applyQuaternion(neighbour.quaternion).add(theirs.position);

  // The archipelago: thousands of islands, each with someone on it holding
  // a phone. Near ones get a figure and a stone; far ones are just their light.
  const r = rng(3);
  const NEAR = 260;
  const FAR = 2200;
  const nearStones = new THREE.InstancedMesh(track(islandGeometry(31, 1.25, 0.8)), stone, NEAR);
  const nearFigures = new THREE.InstancedMesh(figureGeo, ink, NEAR);
  const lightPos = [];
  const lightReveal = [];
  const lightPhase = [];
  const lightSize = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const MAX_D = 1100;
  for (let i = 0; i < NEAR + FAR; i++) {
    const near = i < NEAR;
    // near: 9 to 140 m; far: out to the horizon, thinning with distance
    const d = near ? 9 + Math.sqrt(r()) * 131 : 140 + Math.pow(r(), 0.8) * (MAX_D - 140);
    const a = r() * Math.PI * 2;
    pos.set(base.x + Math.cos(a) * d, 0, base.z + Math.sin(a) * d);
    if (near && pos.distanceTo(theirs.position) < 4) pos.x += 6;
    const yaw = r() * Math.PI * 2;
    q.setFromAxisAngle(up, yaw);
    if (near) {
      const k = 0.7 + r() * 0.6;
      s.set(k, 1, k);
      m.compose(pos, q, s);
      nearStones.setMatrixAt(i, m);
      s.set(1, 1, 1);
      m.compose(pos, q, s);
      nearFigures.setMatrixAt(i, m);
    }
    const phone = PHONE_OFFSET.clone().applyQuaternion(q).add(pos);
    lightPos.push(phone.x, phone.y, phone.z);
    // the lights come on outward from the visitor, as the view opens up
    lightReveal.push(0.05 + 0.85 * Math.pow((d - 9) / (MAX_D - 9), 0.7) + r() * 0.04);
    lightPhase.push(r());
    lightSize.push(0.7 + r() * 0.6);
  }
  nearStones.position.y = -0.18;
  nearStones.instanceMatrix.needsUpdate = true;
  nearFigures.instanceMatrix.needsUpdate = true;
  group.add(nearStones, nearFigures);

  // The neighbour's phone is one more light, switched on by hand.
  lightPos.push(theirPhone.x, theirPhone.y, theirPhone.z);
  lightReveal.push(-1);
  lightPhase.push(0.3);
  lightSize.push(1.4);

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
  // The neighbour's own light needs to show before the others: give it a
  // separate, always-on sprite that fades in with them.
  const theirGlow = new THREE.Points(
    track(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(theirPhone.toArray(), 3))),
    track(
      new THREE.PointsMaterial({
        color: PHONE_RED,
        size: 0.35,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        map: glowTexture(),
      })
    )
  );
  group.add(theirGlow);

  // The red thread: from the visitor's hand to the neighbour's phone. It is
  // drawn out first, then stretches as the visitor's island rises.
  const THREAD_SEGMENTS = 48;
  const threadPoints = new Float32Array((THREAD_SEGMENTS + 1) * 3);
  const threadGeo = track(new THREE.BufferGeometry());
  threadGeo.setAttribute('position', new THREE.BufferAttribute(threadPoints, 3));
  const thread = new THREE.Line(threadGeo, track(new THREE.LineBasicMaterial({ color: THREAD_RED, transparent: true, opacity: 0.95 })));
  thread.frustumCulled = false;
  thread.visible = false;
  group.add(thread);
  // A soft halo line so the thread still reads at a distance.
  const halo = new THREE.Line(
    threadGeo,
    track(new THREE.LineBasicMaterial({ color: THREAD_RED, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending }))
  );
  halo.frustumCulled = false;
  halo.visible = false;
  group.add(halo);

  // Comfort: a soft dark vignette while the island is moving, shown in the
  // headset and on screen alike.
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

  // Night: a dark fog that thins as the view opens, so at first the visitor
  // sees only their own island and the water around it.
  const fog = new THREE.FogExp2(0x04050a, 0.11);
  scene.fog = fog;

  // The return portal sits on the island, just behind the visitor's right
  // shoulder, and rides up with it.
  const portalPosition = base.clone().add(new THREE.Vector3(1.25, 1.25, 1.1));

  let t = 0;
  let lift = 0;
  let back = 0;
  let lastLift = 0;
  const hand = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const camPos = new THREE.Vector3();

  function writeThread(drawn, sag) {
    // hand: in front of the visitor, at chest height, on the moving island
    hand.set(base.x + 0.22, lift + 1.15, base.z + back - 0.35);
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

      // the neighbour and their light
      const nb = smooth(clamp01((t - 6) / 2.5));
      theirs.visible = nb > 0;
      theirGlow.material.opacity = nb;
      waterUniforms.uRingB_on.value = nb;

      // the island rises and drifts back
      const rise = smooth(clamp01((t - RISE_START) / RISE_DURATION));
      lift = rise * RISE_HEIGHT;
      back = rise * RISE_BACK;
      mine.position.set(base.x, base.y + lift, base.z + back);
      portals.position.set(0, lift, back);

      // the thread is drawn out, then hangs and stretches
      const drawn = smooth(clamp01((t - 9) / 3.5));
      thread.visible = halo.visible = drawn > 0;
      if (drawn > 0) writeThread(drawn, 0.3 * (1 - rise));

      // lights across the water come on as the view opens
      lightUniforms.uProgress.value = rise > 0 ? 0.02 + rise * 1.0 : -1;
      waterUniforms.uLights.value = rise;
      fog.density = THREE.MathUtils.lerp(0.11, 0.0012, smooth(clamp01((t - 6) / 8)) * 0.35 + rise * 0.65);

      // comfort vignette follows the speed of the rise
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
    // Keep the visitor on their island, standing on it as it rises.
    resolveCollision(playerRig) {
      const cx = base.x;
      const cz = base.z + back;
      const dx = playerRig.position.x - cx;
      const dz = playerRig.position.z - cz;
      const d = Math.hypot(dx, dz);
      const limit = ISLAND_RADIUS - 0.45;
      if (d > limit) {
        playerRig.position.x = cx + (dx / d) * limit;
        playerRig.position.z = cz + (dz / d) * limit;
      }
      playerRig.position.y = base.y + lift;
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
