import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { assetUrl } from '../assetUrl.js';
import { makeFeatherTexture } from './portal.js';

const HAND_NAME = /^Genesis8Male/;
const SUN_NAME = '太阳';

// The boundary at "c" in the section drawing: an invisible line the body
// cannot cross, while sight carries on past the hands and the peak to the
// sun. It is a circle on the ground centred under the sun, drawn just
// outside the nearest hand that stands on the ground, so those hands are
// all on the far side of it and it sits at the same distance from the sun
// whichever way the visitor approaches. (Arms floating overhead don't
// count: the body passes under them.) Nothing marks it in the scene. The
// visitor slides along it rather than stopping dead, can still turn and
// look anywhere, and can move freely on their own side. It is measured on
// the ground plane only, so flying up on desktop doesn't get over it.
export function createSightBoundary(root, groundY, margin = 0.5) {
  root.updateMatrixWorld(true);
  let sun = null;
  const hands = [];
  root.traverse((obj) => {
    if (!sun && obj.name === SUN_NAME) sun = obj.getWorldPosition(new THREE.Vector3());
    if (obj.isMesh && HAND_NAME.test(obj.name)) hands.push(obj);
  });
  if (!sun || hands.length === 0) return null;

  const cx = sun.x;
  const cz = sun.z;
  const v = new THREE.Vector3();
  let radius = 0;
  hands.forEach((hand) => {
    const pos = hand.geometry.attributes.position;
    let lowest = Infinity;
    let farthest = 0;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(hand.matrixWorld);
      lowest = Math.min(lowest, v.y);
      farthest = Math.max(farthest, Math.hypot(v.x - cx, v.z - cz));
    }
    if (lowest < groundY + 2) radius = Math.max(radius, farthest);
  });
  if (radius === 0) return null;
  radius += margin;

  return {
    radius,
    center: new THREE.Vector2(cx, cz),
    update() {},
    resolveCollision(playerRig) {
      const dx = playerRig.position.x - cx;
      const dz = playerRig.position.z - cz;
      const d = Math.hypot(dx, dz);
      if (d >= radius) return;
      if (d < 1e-6) {
        playerRig.position.z = cz + radius;
        return;
      }
      playerRig.position.x = cx + (dx / d) * radius;
      playerRig.position.z = cz + (dz / d) * radius;
    },
  };
}

// The real topmost vertex of a mesh, in world space - not its bounding
// box's max corner, which combines the independently-maximized X/Y/Z axes
// into a point that usually isn't actually on the surface at all. These
// arms are reaching straight up, so the true highest vertex sits right at
// the fingertip and a thread anchored there reads as attached to the hand
// rather than floating near it.
function findTipPoint(mesh) {
  const pos = mesh.geometry.attributes.position;
  const v = new THREE.Vector3();
  let best = null;
  let bestY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    if (v.y > bestY) {
      bestY = v.y;
      best = v.clone();
    }
  }
  return best;
}

// A web of thin, faintly reflective threads strung between the raised
// hands' fingertips. Each hand connects to its three nearest neighbors (not
// every pair - full connectivity for 23 hands would be an unreadable mess)
// so the result spreads across the whole cluster of hands as a web rather
// than a uniform net or a single isolated cluster.
export function createFingerThreads(root) {
  root.updateMatrixWorld(true);

  const tips = [];
  root.traverse((obj) => {
    if (obj.isMesh && HAND_NAME.test(obj.name)) {
      tips.push(findTipPoint(obj));
    }
  });
  if (tips.length < 2) return null;

  const edgeKeys = new Set();
  const edges = [];
  const NEIGHBORS = 3;
  tips.forEach((tip, i) => {
    const distances = tips
      .map((other, j) => ({ j, d: i === j ? Infinity : tip.distanceTo(other) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, NEIGHBORS);
    distances.forEach(({ j }) => {
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (!edgeKeys.has(key)) {
        edgeKeys.add(key);
        edges.push([tips[i], tips[j]]);
      }
    });
  });

  const geometry = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
  const material = fishingLineMaterial();
  const instanced = new THREE.InstancedMesh(geometry, material, edges.length);
  instanced.name = 'p2-finger-threads';

  const dummy = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  edges.forEach(([a, b], i) => {
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const dir = b.clone().sub(a);
    const length = dir.length();
    dir.normalize();

    dummy.position.copy(mid);
    dummy.scale.set(0.0016, length, 0.0016);
    dummy.quaternion.setFromUnitVectors(up, dir);
    dummy.updateMatrix();
    instanced.setMatrixAt(i, dummy.matrix);
  });
  instanced.instanceMatrix.needsUpdate = true;

  return instanced;
}

// Clear fishing line: nearly see-through, picking up the sky, and catching
// the sun in small bright glints along its length as you move.
const FISHING_SUN = new THREE.Vector3(0, 7, -8);
export function fishingLineMaterial(strength = 1, opacity = 0.38) {
  const m = new THREE.MeshStandardMaterial({ color: 0xe9f2f4, roughness: 0.04, metalness: 0.0, transparent: true, opacity, depthWrite: false, envMapIntensity: 1.6 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uLineSun = { value: FISHING_SUN };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLineW;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec4 w = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            w = instanceMatrix * w;
          #endif
          vLineW = (modelMatrix * w).xyz;
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLineW;\nuniform vec3 uLineSun;')
      .replace('#include <opaque_fragment>', `{
          vec3 N = normalize(normal);
          vec3 V = normalize(vViewPosition);
          vec3 L = normalize((viewMatrix * vec4(normalize(uLineSun - vLineW), 0.0)).xyz);
          float glint = pow(max(dot(reflect(-L, N), V), 0.0), 24.0);
          float sheen = pow(1.0 - abs(dot(N, V)), 2.0);
          outgoingLight += vec3(1.0, 0.95, 0.84) * (glint * 2.2 + sheen * 0.25) * ${strength.toFixed(2)};
          diffuseColor.a = clamp(diffuseColor.a + glint * 0.6 + sheen * 0.25, 0.0, 1.0);
        }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `p2-fishing-line-${strength}-${opacity}`;
  return m;
}

let moteTexture = null;
function makeMoteTexture() {
  if (moteTexture) return moteTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,235,190,0.95)');
  gradient.addColorStop(0.4, 'rgba(255,210,140,0.5)');
  gradient.addColorStop(1, 'rgba(255,200,120,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  moteTexture = new THREE.CanvasTexture(canvas);
  return moteTexture;
}

// Warm, backlit dust motes drifting through the light, a handful of soft
// additive "god ray" shafts fanning out from the sun, and a real point
// light anchored at the sun's own position with physical distance falloff
// (decay) - the level's existing light is a flat directional sun that lights
// everything in the scene equally regardless of distance, which read as
// uniformly bright with no sense of a single light source; this point light
// is what actually makes things fall into shadow the farther they are from
// it, rather than just fog fading things toward the fog color.
export function createSunAtmosphere(sunWorldPos) {
  const group = new THREE.Group();
  group.name = 'p2-sun-atmosphere';

  const sunLight = new THREE.PointLight(0xffdca0, 18, 40, 2);
  sunLight.position.copy(sunWorldPos);
  group.add(sunLight);

  // the sun itself: a white-hot core inside a gold halo inside a wide warm
  // glow, every layer feathered to nothing, so it reads as a sun low in a
  // hazy sky (not a ball): it is still the way back, tapped as before
  const feather = makeFeatherTexture();
  const sunLayer = (color, size, opacity) => {
    const m = new THREE.SpriteMaterial({ map: feather, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const sp = new THREE.Sprite(m);
    sp.scale.setScalar(size);
    sp.position.copy(sunWorldPos);
    sp.raycast = () => {};
    group.add(sp);
    return sp;
  };
  const sunGlow = sunLayer(0xff8a30, 38, 0.32);
  const sunHalo = sunLayer(0xffc168, 12, 0.7);
  const sunCore = sunLayer(0xfff8ea, 3.4, 1.0);
  const sunCore2 = sunLayer(0xffffff, 1.6, 1.0);

  const MOTE_COUNT = 260;
  const positions = new Float32Array(MOTE_COUNT * 3);
  const speeds = new Float32Array(MOTE_COUNT);
  const phases = new Float32Array(MOTE_COUNT);
  for (let i = 0; i < MOTE_COUNT; i++) {
    positions[i * 3 + 0] = sunWorldPos.x + (Math.random() - 0.5) * 24;
    positions[i * 3 + 1] = Math.random() * 10 - 1;
    positions[i * 3 + 2] = sunWorldPos.z + (Math.random() - 0.5) * 18 + 9;
    speeds[i] = 0.15 + Math.random() * 0.35;
    phases[i] = Math.random() * Math.PI * 2;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    size: 0.14,
    map: makeMoteTexture(),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: 0xffdca0,
  });
  const motes = new THREE.Points(geometry, material);
  group.add(motes);

  // Light coming out of the sun: soft rays spreading from it in every
  // direction, most of them down and out over the hands. Each is a long open
  // cone whose sides fade with the angle you see them at (no edge, from any
  // side), brightest at the sun and fading to nothing along its length and
  // before it reaches the sand.
  const rayMat = (strength, seed) => new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uStrength: { value: strength }, uTime: { value: 0 }, uSeed: { value: seed } },
    vertexShader: /* glsl */ `
      varying float vAlong;
      varying vec3 vN;
      varying vec3 vW;
      void main() {
        vAlong = uv.y;                    // 1 at the tip (the sun), 0 at the far end
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uStrength;
      uniform float uTime;
      uniform float uSeed;
      varying float vAlong;
      varying vec3 vN;
      varying vec3 vW;
      void main() {
        float facing = abs(dot(normalize(vN), normalize(cameraPosition - vW)));
        float side = pow(facing, 2.5);                          // feathered sides
        float len = pow(vAlong, 1.6) * smoothstep(1.0, 0.92, vAlong); // from the sun outward, soft at the sun too
        float ground = smoothstep(0.8, 3.0, vW.y);              // gone before the sand
        float breathe = 0.85 + 0.15 * sin(uTime * 0.35 + uSeed);
        float a = side * len * ground * uStrength * breathe;
        gl_FragColor = vec4(vec3(1.0, 0.86, 0.6) * a, a);
      }`,
  });
  const shafts = [];
  const SHAFT_COUNT = 13;
  for (let i = 0; i < SHAFT_COUNT; i++) {
    // around the sun, mostly downward and outward
    const az = (i / SHAFT_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
    const down = -0.15 - Math.random() * 0.75;
    const dir = new THREE.Vector3(Math.cos(az), down, Math.sin(az) * 0.9 + 0.35).normalize();
    const len = 16 + Math.random() * 16;
    const radius = 1.4 + Math.random() * 3.2;
    const geo = new THREE.ConeGeometry(radius, len, 28, 1, true);
    const mat = rayMat(0.35 + Math.random() * 0.3, Math.random() * 10);
    const cone = new THREE.Mesh(geo, mat);
    // the cone's tip (+y) at the sun, opening along dir
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    cone.position.copy(sunWorldPos).addScaledVector(dir, len / 2);
    cone.frustumCulled = false;
    cone.raycast = () => {};
    group.add(cone);
    shafts.push({ mesh: cone, baseQ: cone.quaternion.clone(), dir, len, i });
  }

  let t = 0;
  return {
    object3D: group,
    update(delta) {
      t += delta;
      const posAttr = geometry.attributes.position;
      for (let i = 0; i < MOTE_COUNT; i++) {
        let y = posAttr.array[i * 3 + 1] + speeds[i] * delta;
        if (y > 10) y = -1;
        posAttr.array[i * 3 + 1] = y;
        posAttr.array[i * 3 + 0] += Math.sin(t * 0.4 + phases[i]) * 0.003;
      }
      posAttr.needsUpdate = true;

      shafts.forEach(({ mesh }) => { mesh.material.uniforms.uTime.value = t; });
      sunHalo.material.opacity = 0.62 + Math.sin(t * 0.5) * 0.08;
      sunGlow.scale.setScalar(38 + Math.sin(t * 0.21) * 2);
    },
  };
}

// ---------------------------------------------------------------------------
// After her feedback (24 Dec): "the cage could frame the whole world; the
// hands could cover the whole floor, and I could walk in this 'forest' of
// hands and lines". "I wanted to walk into the woven net, but an air wall
// stopped me." And her bug: Space took her up into a view from above, Shift
// through the floor: "the person had better stay on the ground".
//
// So: no wall at the hands any more; hands (her own hand models, lighter
// copies of four of them) rising out of the ground all round, the threads
// running fingertip to fingertip between them; above it all a net of the
// same thread closing over the whole world from the horizon, held at its
// rim by the outer hands. You stay on the ground. The net's rim is as far
// as you can go.
const PHONE_AT = new THREE.Vector3(-1.5, 1.6, 2.0); // to your left, at the height of your hand, clear of her hands
// her own idea from the second round: a mirror on the island, so you can see
// that you are a puppet. To your right as you arrive (the telephone is to
// your left), where none of her own hands stands between you and it.
const MIRROR_AT = new THREE.Vector2(4.0, 4.15);
// on a screen the eye was at a person's height on the sand, which with her
// giant hands read as crawling ("like a crawling animal", and it made her
// feel 3D-sick): raised a little. In the headset your own height stays.
const SCREEN_LIFT = 0.7;

export function createHandForest(root, spawnPos, getHands = () => []) {
  const group = new THREE.Group();
  group.name = 'p2-hand-forest';
  const disposables = [];
  const groundY = 0.7; // her sand plane
  const centre = new THREE.Vector2(0, -6); // under the sun, among her hands
  const REACH = 37; // the net's rim: as far as you can walk
  const NET = 41;
  const rand = (a, b) => a + Math.random() * (b - a);
  const spawnY = spawnPos.y;

  // her hands' own material, so the copies look like hers
  // (the pale one most of her hands wear)
  let handMat = null;
  const count = new Map();
  root.traverse((o) => { if (o.isMesh && HAND_NAME.test(o.name)) count.set(o.material, (count.get(o.material) || 0) + 1); });
  handMat = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? new THREE.MeshStandardMaterial({ color: 0xe8cfa8 });

  // backlight (borrowed loosely from the render she showed: the light, not
  // its picture): the hands and her rock peaks stand against the sun, a
  // little darker on the side facing you, their edges catching its light.
  // Their own copies of the material, so the sand is left as it is.
  let sunPos = new THREE.Vector3(0, 7, -8);
  root.traverse((o) => { if (o.name === SUN_NAME) sunPos = o.getWorldPosition(new THREE.Vector3()); });
  FISHING_SUN.copy(sunPos);

  // --- no walking into a hand (no seeing inside one) ---
  // Each hand, at the height of your eyes, is a small circle you are kept
  // out of: the middle of its cross-section there and its reach, plus a
  // little room. Hands that pass over your head or end below your eyes
  // don't stop you.
  const EYE_Y = spawnY + 1.6;
  const colliders = [];
  const v = new THREE.Vector3();
  const addCollider = (count, getPoint) => {
    let sx = 0, sz = 0, n = 0;
    const pts = [];
    for (let i = 0; i < count; i += 3) {
      getPoint(i, v);
      if (Math.abs(v.y - EYE_Y) > 0.45) continue;
      sx += v.x; sz += v.z; n++;
      pts.push(v.x, v.z);
    }
    if (n < 4) return;
    const cx = sx / n, cz = sz / n;
    let r = 0;
    for (let i = 0; i < pts.length; i += 2) r = Math.max(r, Math.hypot(pts[i] - cx, pts[i + 1] - cz));
    colliders.push({ x: cx, z: cz, r: Math.min(r, 0.9) + 0.3 });
  };
  const capsules = []; // each hand as a line from its lowest to its highest point, with a thickness
  root.traverse((o) => {
    if (!o.isMesh || !HAND_NAME.test(o.name)) return;
    o.updateMatrixWorld();
    const pos = o.geometry.attributes.position;
    addCollider(pos.count, (i, out) => out.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
    let lo = null, hi = null;
    for (let i = 0; i < pos.count; i += 7) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      if (!lo || v.y < lo.y) lo = v.clone();
      if (!hi || v.y > hi.y) hi = v.clone();
    }
    if (lo && hi) capsules.push({ a: lo, b: hi, r: 0.35 });
  });
  const rimCopies = new Map();
  const rimOf = (mat) => {
    if (!rimCopies.has(mat)) {
      const c = mat.clone();
      c.userData = { rim: true };
      rimCopies.set(mat, c);
      disposables.push(c);
    }
    return rimCopies.get(mat);
  };
  root.traverse((o) => {
    if (!o.isMesh || Array.isArray(o.material)) return;
    if (HAND_NAME.test(o.name) || /^p{6,}/.test(o.name)) o.material = rimOf(o.material);
  });
  handMat = rimOf(handMat);

  const threadMat = fishingLineMaterial();
  const netMat = fishingLineMaterial(1.4);
  const threadGeo = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
  disposables.push(threadMat, netMat, threadGeo);

  const strings = (pairs, radius, mat, name) => {
    const inst = new THREE.InstancedMesh(threadGeo, mat, pairs.length);
    inst.name = name;
    const dummy = new THREE.Object3D();
    const up = new THREE.Vector3(0, 1, 0);
    pairs.forEach(([a, b], i) => {
      const dir = b.clone().sub(a);
      const length = dir.length();
      dummy.position.copy(a).add(b).multiplyScalar(0.5);
      dummy.scale.set(radius, length, radius);
      dummy.quaternion.setFromUnitVectors(up, dir.normalize());
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.raycast = () => {};
    group.add(inst);
    return inst;
  };

  // where hands already stand (hers), so new ones don't crowd them
  const taken = [];
  root.traverse((o) => {
    if (o.isMesh && HAND_NAME.test(o.name)) {
      const c = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      taken.push(new THREE.Vector2(c.x, c.z));
    }
  });

  new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(assetUrl('/p2/hands.glb')).then((gltf) => {
    // each hand shape: baked, standing with its base at the origin, and the
    // top of its fingers known (that is where the threads tie on)
    const shapes = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
      g.computeBoundingBox();
      const bb = g.boundingBox;
      g.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
      const pos = g.attributes.position;
      const tip = new THREE.Vector3(0, -Infinity, 0);
      for (let i = 0; i < pos.count; i++) if (pos.getY(i) > tip.y) tip.fromBufferAttribute(pos, i);
      if (!g.attributes.normal) g.computeVertexNormals();
      shapes.push({ g, tip, n: 0 });
      disposables.push(g);
    });
    if (!shapes.length) return;

    // a forest of hands across the ground, spaced so you can walk between
    const placed = [];
    for (let tries = 0; placed.length < 190 && tries < 6000; tries++) {
      const a = rand(0, Math.PI * 2);
      const r = Math.sqrt(rand(0, 1)) * (REACH - 1);
      const x = centre.x + Math.cos(a) * r;
      const z = centre.y + Math.sin(a) * r;
      if (Math.hypot(x - spawnPos.x, z - spawnPos.z) < 2.6) continue;
      const p = new THREE.Vector2(x, z);
      if (taken.some((q) => q.distanceTo(p) < 1.8)) continue;
      if (peaks.some((pk) => Math.hypot(x - pk.x, z - pk.z) < pk.r + 1.2)) continue;
      if (Math.hypot(x - PHONE_AT.x, z - PHONE_AT.z) < 2.8) continue; // room round the telephone
      if (Math.hypot(x - MIRROR_AT.x, z - MIRROR_AT.y) < 4.3) continue; // and round the mirror, so none leans across it
      { // and off the way from where you arrive to the mirror, so you see it, and yourself in it
        const ax = MIRROR_AT.x - spawnPos.x, az = MIRROR_AT.y - spawnPos.z;
        const t = THREE.MathUtils.clamp(((x - spawnPos.x) * ax + (z - spawnPos.z) * az) / (ax * ax + az * az), 0, 1);
        if (Math.hypot(x - spawnPos.x - ax * t, z - spawnPos.z - az * t) < 2.6) continue;
      }
      if (placed.some((q) => q.p.distanceTo(p) < 2.3)) continue;
      const shape = shapes[placed.length % shapes.length];
      const s = r > 26 ? rand(1.2, 2.2) : rand(0.8, 1.45);
      placed.push({ p, shape, s, yaw: rand(0, Math.PI * 2), tilt: new THREE.Euler(rand(-0.12, 0.12), 0, rand(-0.12, 0.12)), sink: rand(0.2, 1.0), r });
      shape.n++;
    }
    const tips = [];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    shapes.forEach((shape) => {
      if (!shape.n) return;
      const inst = new THREE.InstancedMesh(shape.g, handMat, shape.n);
      inst.name = 'p2-forest-hands';
      inst.raycast = () => {};
      let k = 0;
      placed.filter((h) => h.shape === shape).forEach((h) => {
        q.setFromEuler(new THREE.Euler(h.tilt.x, h.yaw, h.tilt.z, 'YXZ'));
        m.compose(new THREE.Vector3(h.p.x, groundY - h.sink * h.s, h.p.y), q, new THREE.Vector3(h.s, h.s, h.s));
        inst.setMatrixAt(k++, m);
        const pos = shape.g.attributes.position;
        const mm = m.clone();
        addCollider(pos.count, (i, out) => out.fromBufferAttribute(pos, i).applyMatrix4(mm));
        const tip = shape.tip.clone().applyMatrix4(m);
        tips.push({ tip, r: h.r });
        capsules.push({ a: new THREE.Vector3(h.p.x, groundY - h.sink * h.s, h.p.y), b: tip.clone(), r: 0.3 * h.s });
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
    });
    // her own hands' fingertips join the web too
    root.traverse((o) => { if (o.isMesh && HAND_NAME.test(o.name)) tips.push({ tip: findTipPoint(o), r: 0 }); });

    // threads fingertip to fingertip: each to its three nearest
    const pairs = [];
    const seen = new Set();
    tips.forEach((t, i) => {
      tips.map((o, j) => ({ j, d: i === j ? Infinity : t.tip.distanceTo(o.tip) }))
        .sort((a, b) => a.d - b.d).slice(0, 3)
        .forEach(({ j, d }) => {
          if (d > 9) return;
          const key = i < j ? `${i}-${j}` : `${j}-${i}`;
          if (seen.has(key)) return;
          seen.add(key);
          pairs.push([t.tip, tips[j].tip]);
        });
    });
    strings(pairs, 0.005, threadMat, 'p2-forest-threads');

    // the net over the whole world: rings of knots climbing from the rim to
    // the top, each tied to its neighbours and to the ring above
    const rings = [[8, 32], [22, 28], [36, 22], [50, 16], [64, 10], [78, 5]];
    const knots = rings.map(([elev, n], ri) => Array.from({ length: n }, (_, i) => {
      const az = (i / n) * Math.PI * 2 + ri * 0.37 + rand(-0.08, 0.08);
      const el = THREE.MathUtils.degToRad(elev + rand(-3, 3));
      return new THREE.Vector3(centre.x + Math.cos(az) * Math.cos(el) * NET, groundY + Math.sin(el) * NET * 0.62, centre.y + Math.sin(az) * Math.cos(el) * NET);
    }));
    const top = new THREE.Vector3(centre.x, groundY + NET * 0.62, centre.y);
    const net = [];
    knots.forEach((ring, ri) => {
      ring.forEach((k, i) => {
        net.push([k, ring[(i + 1) % ring.length]]);
        const above = knots[ri + 1];
        if (above) {
          const near = above.map((o) => ({ o, d: o.distanceTo(k) })).sort((a, b) => a.d - b.d);
          net.push([k, near[0].o]);
          if (Math.random() < 0.6) net.push([k, near[1].o]);
        } else net.push([k, top]);
      });
    });
    // the rim tied down to the outermost hands' fingertips
    const outer = tips.filter((t) => t.r > 24);
    knots[0].forEach((k) => {
      const near = outer.map((t) => ({ t, d: t.tip.distanceTo(k) })).sort((a, b) => a.d - b.d);
      if (near[0]) net.push([k, near[0].t.tip]);
      if (near[1] && Math.random() < 0.5) net.push([k, near[1].t.tip]);
    });
    strings(net, 0.016, netMat, 'p2-world-net');

    // --- the telephone, as in her drawing: a push-button desk telephone,
    //     its receiver on top and its coiled cord down one side, standing in
    //     the air to the puppet's left at the height of its hand, and a line
    //     from the puppet's hand to it. You are the puppet: the line runs
    //     from your left hand to the telephone wherever you go. ---
    {
      const phone = new THREE.Group();
      phone.name = 'p2-telephone';
      const black = new THREE.MeshStandardMaterial({ color: 0x17140f, roughness: 0.32, metalness: 0.1 });
      const key = new THREE.MeshStandardMaterial({ color: 0xe6dccb, roughness: 0.55 });
      disposables.push(black, key);
      // the body, its front (with the keys) facing you and leaning back a little
      const bodyGeo = new THREE.BoxGeometry(0.46, 0.56, 0.2);
      const body = new THREE.Mesh(bodyGeo, black);
      // a raised frame round the keypad
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.4, 0.02), black);
      panel.position.set(0.02, -0.04, 0.11);
      const keys = new THREE.Group();
      const keyGeo = new THREE.BoxGeometry(0.07, 0.07, 0.025);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
        const k = new THREE.Mesh(keyGeo, key);
        k.position.set(-0.08 + c * 0.1 + 0.02, 0.08 - r * 0.11 - 0.04, 0.125);
        keys.add(k);
      }
      // the receiver lying across the top, its two ends on the cradle
      const handle = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.3, 0, 0), new THREE.Vector3(-0.18, 0.07, 0), new THREE.Vector3(0, 0.1, 0),
        new THREE.Vector3(0.18, 0.07, 0), new THREE.Vector3(0.3, 0, 0),
      ]), 30, 0.038, 10, false);
      const cup = new THREE.CylinderGeometry(0.075, 0.055, 0.06, 20);
      const receiver = new THREE.Group();
      receiver.position.set(0, 0.33, 0);
      const cl = new THREE.Mesh(cup, black); cl.position.set(-0.3, -0.035, 0);
      const cr = new THREE.Mesh(cup, black); cr.position.set(0.3, -0.035, 0);
      receiver.add(new THREE.Mesh(handle, black), cl, cr);
      const cradle = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.16), black);
      cradle.position.set(0, 0.29, 0);
      // the coiled cord down its left side
      const coil = [];
      for (let i = 0; i <= 150; i++) {
        const k = i / 150;
        const a = k * Math.PI * 2 * 16;
        coil.push(new THREE.Vector3(-0.31 + Math.cos(a) * 0.028 - Math.sin(k * Math.PI) * 0.05, 0.3 - k * 0.6, Math.sin(a) * 0.028));
      }
      const cord = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coil), 560, 0.008, 5, false);
      phone.add(body, panel, keys, cradle, receiver, new THREE.Mesh(cord, black));
      disposables.push(bodyGeo, panel.geometry, keyGeo, handle, cup, cradle.geometry, cord);
      phone.position.copy(PHONE_AT);
      phone.scale.setScalar(1.25);
      // facing you as you arrive, leaning back a little, slightly askew
      phone.lookAt(spawnPos.x, PHONE_AT.y, spawnPos.z);
      phone.rotateX(-0.18);
      phone.rotateZ(0.06);
      phone.traverse((o) => { o.raycast = () => {}; });
      group.add(phone);
      phone.updateMatrixWorld(true);
      phoneHook = new THREE.Vector3(0.24, -0.05, 0.05).applyMatrix4(phone.matrixWorld); // its right side, toward the puppet
      // the eyes round the telephone (drawn on her page by another
      // participant, kept by her): a few small eyes in thin dark line with a
      // little red, only here. Half shut; as you come near the telephone
      // they open and turn to you.
      const eyeTex = (() => {
        const c = document.createElement('canvas');
        c.width = 256; c.height = 128;
        const g = c.getContext('2d');
        g.lineWidth = 6; g.strokeStyle = '#2a2420'; g.fillStyle = '#f3ece1';
        g.beginPath(); g.moveTo(14, 64); g.quadraticCurveTo(128, -18, 242, 64); g.quadraticCurveTo(128, 146, 14, 64); g.closePath();
        g.fill(); g.stroke();
        g.save(); g.clip();
        g.fillStyle = '#9a2a22'; g.beginPath(); g.arc(128, 64, 34, 0, Math.PI * 2); g.fill();
        g.lineWidth = 3; g.strokeStyle = '#5a1712'; g.stroke();
        g.fillStyle = '#1c1612'; g.beginPath(); g.arc(128, 64, 13, 0, Math.PI * 2); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.8)'; g.beginPath(); g.arc(138, 55, 5, 0, Math.PI * 2); g.fill();
        g.restore();
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        return t;
      })();
      const eyeMat = new THREE.MeshBasicMaterial({ map: eyeTex, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, toneMapped: false });
      const eyeGeo = new THREE.PlaneGeometry(1, 0.5);
      disposables.push(eyeTex, eyeMat, eyeGeo);
      for (let i = 0; i < 6; i++) {
        const m = new THREE.Mesh(eyeGeo, eyeMat);
        const a = (i / 6) * Math.PI * 2 + 0.4;
        const off = new THREE.Vector3(Math.cos(a) * (0.75 + (i % 2) * 0.25), Math.sin(a) * (0.55 + (i % 3) * 0.12), (i % 2 ? 0.15 : -0.1));
        m.position.copy(off).applyMatrix4(phone.matrixWorld);
        m.position.y = Math.max(m.position.y, PHONE_AT.y - 0.3); // none down in the sand
        m.raycast = () => {};
        group.add(m);
        phoneEyes.push({ m, size: 0.2 + (i % 3) * 0.06, base: m.position.clone(), phase: i * 1.7 });
      }
      // the strings that hold you keep clear of it, and of its eyes
      capsules.push({ a: new THREE.Vector3(0, -0.35, 0).applyMatrix4(phone.matrixWorld), b: new THREE.Vector3(0, 0.45, 0).applyMatrix4(phone.matrixWorld), r: 1.15, phone: true });
    }

    // --- light and shadow: the cage presses down through its shadow ---
    // Light from the sky above the sun falls through the net and the web
    // between the fingertips; their shadow lies across the sand and the
    // hands, the net's in broad soft bands, the web's in fine lines, and
    // creeps slowly as the light shifts. The threads themselves stay thin and
    // far apart, so the space keeps the air she asked for; only the shadow
    // closes in.
    buildShadow([...pairs.map((e) => [...e, 0.09]), ...net.map((e) => [...e, 0.45])]);
  }).catch((err) => console.warn('[P2] hand forest not loaded', err));

  // the shadow picture: every thread projected down along the light onto the
  // ground plane, drawn soft into one texture; the ground, the rocks and all
  // the hands darken where it falls (a shader change on their materials)
  const LIGHT = new THREE.Vector3(0, -1, 0.42).normalize(); // falling from the sun's side toward you
  const AREA = { x0: -75, z0: -75, size: 150 };
  const shadowUniforms = { uNetShadow: { value: null }, uShadowDrift: { value: new THREE.Vector2() }, uShadowOn: { value: 0 }, uSunPos: { value: sunPos } };
  function buildShadow(edges) {
    const N = 2048;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const g = c.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, N, N);
    const toPx = (p) => {
      const k = (p.y - groundY) / -LIGHT.y;
      const x = p.x + LIGHT.x * k;
      const z = p.z + LIGHT.z * k;
      return [((x - AREA.x0) / AREA.size) * N, ((z - AREA.z0) / AREA.size) * N];
    };
    g.lineCap = 'round';
    edges.forEach(([a, b, w]) => {
      const [ax, az] = toPx(a);
      const [bx, bz] = toPx(b);
      const px = (w / AREA.size) * N;
      // a soft core with a wider faint edge
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.lineWidth = px * 2.4;
      g.beginPath(); g.moveTo(ax, az); g.lineTo(bx, bz); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.9)';
      g.lineWidth = px;
      g.beginPath(); g.moveTo(ax, az); g.lineTo(bx, bz); g.stroke();
    });
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.NoColorSpace;
    tex.anisotropy = 8;
    disposables.push(tex);
    shadowUniforms.uNetShadow.value = tex;
    const mats = new Set();
    root.traverse((o) => { if (o.isMesh && o.material && !Array.isArray(o.material)) mats.add(o.material); });
    group.traverse((o) => { if (o.name === 'p2-forest-hands') mats.add(o.material); });
    mats.forEach((m) => {
      if (m.userData.netShadow || !m.isMeshStandardMaterial) return;
      m.userData.netShadow = true;
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (shader, r) => {
        prev?.call(m, shader, r);
        Object.assign(shader.uniforms, shadowUniforms);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vNetWorld;')
          .replace('#include <project_vertex>', `#include <project_vertex>
            {
              vec4 w = vec4(transformed, 1.0);
              #ifdef USE_INSTANCING
                w = instanceMatrix * w;
              #endif
              vNetWorld = (modelMatrix * w).xyz;
            }`);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>
            varying vec3 vNetWorld;
            uniform sampler2D uNetShadow;
            uniform vec2 uShadowDrift;
            uniform float uShadowOn;
            uniform vec3 uSunPos;`)
          .replace('#include <opaque_fragment>', `{
              vec3 L = vec3(${LIGHT.x.toFixed(4)}, ${LIGHT.y.toFixed(4)}, ${LIGHT.z.toFixed(4)});
              float k = (vNetWorld.y - ${groundY.toFixed(2)}) / -L.y;
              vec2 gxz = vNetWorld.xz + L.xz * k + uShadowDrift;
              vec2 uv = (gxz - vec2(${AREA.x0.toFixed(1)}, ${AREA.z0.toFixed(1)})) / ${AREA.size.toFixed(1)};
              float sh = texture2D(uNetShadow, vec2(uv.x, 1.0 - uv.y)).r;
              outgoingLight *= 1.0 - sh * 0.62 * uShadowOn;
              ${m.userData.rim ? `{
                vec3 Vv = normalize(vViewPosition);
                vec3 Lv = normalize((viewMatrix * vec4(normalize(uSunPos - vNetWorld), 0.0)).xyz);
                float edge = pow(1.0 - clamp(abs(dot(normalize(normal), Vv)), 0.0, 1.0), 2.2);   // a wide, soft falloff
                float against = pow(max(dot(-Vv, Lv), 0.0), 2.0);   // you look toward the sun past it
                outgoingLight *= 1.0 - 0.55 * against * (1.0 - edge);
                outgoingLight *= vec3(1.0, 0.96, 0.80);                // a faint yellow light over them               // its near side falls into shade
                outgoingLight += vec3(1.0, 0.86, 0.48) * edge * (0.06 + 0.9 * against) * (1.0 - sh * 0.5);   // and pale yellow at their edges
              }` : ''}
            }
            #include <opaque_fragment>`);
      };
      m.customProgramCacheKey = () => `p2-net-shadow-${m.userData.rim ? 'rim-' : ''}${m.uuid}`;
      m.needsUpdate = true;
    });
  }

  // her answer to the air wall: "put it between the mountain and the
  // person". An unseen ring round each of her rock peaks, a little out from
  // its foot; everything else (the hands, the web) you can walk into.
  const peaks = [];
  root.traverse((o) => {
    if (!o.isMesh || !/^p{6,}/.test(o.name)) return;
    const b = new THREE.Box3().setFromObject(o);
    const c = b.getCenter(new THREE.Vector3());
    peaks.push({ x: c.x, z: c.z, r: Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2 + 0.7, h: b.max.y - b.min.y, top: b.max.y, mesh: o });
  });
  // second round: "the biggest, main mountain you can't go up, but the two
  // smaller ones you could stand on to feel it". The tallest keeps its ring;
  // on the other two you walk up their slopes and stand on top.
  const tallest = peaks.reduce((m, pk) => (pk.h > (m?.h ?? -1) ? pk : m), null);
  peaks.forEach((pk) => { pk.climb = pk !== tallest; });
  const downRay = new THREE.Raycaster();
  downRay.far = 50;
  const DOWN = new THREE.Vector3(0, -1, 0);
  const rayFrom = new THREE.Vector3();
  // how far above the sand the rock is under (x, z), 0 off the rock
  function rockUnder(x, z) {
    let best = 0;
    for (const pk of peaks) {
      if (!pk.climb || Math.hypot(x - pk.x, z - pk.z) > pk.r) continue;
      rayFrom.set(x, pk.top + 5, z);
      downRay.set(rayFrom, DOWN);
      const hit = downRay.intersectObject(pk.mesh, false)[0];
      if (hit) best = Math.max(best, hit.point.y - spawnY);
    }
    return best;
  }
  let climbY = 0;
  let groundNow = spawnY;

  const vignette = document.createElement('div');
  vignette.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:1;'
    + 'background:radial-gradient(ellipse 75% 70% at 50% 45%, rgba(0,0,0,0) 50%, rgba(26,12,3,0.68) 100%);';
  document.body.appendChild(vignette);
  disposables.push({ dispose: () => vignette.remove() });

  // --- "'I' can be that puppet": fishing lines come down from the net and
  // hold you, one to each hand and one above your head. In the headset they
  // are tied to your real hands and follow them; on a screen, to where your
  // hands would be, just below the edge of the view. ---
  const puppetMat = fishingLineMaterial(1.3);
  disposables.push(puppetMat);
  const puppet = new THREE.InstancedMesh(threadGeo, puppetMat, 4);
  puppet.name = 'p2-puppet-strings';
  puppet.frustumCulled = false;
  puppet.raycast = () => {};
  group.add(puppet);
  const pHead = new THREE.Vector3();
  const pQ = new THREE.Quaternion();
  const pEnds = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const pTop = new THREE.Vector3();
  const pDummy = new THREE.Object3D();
  const UPV = new THREE.Vector3(0, 1, 0);
  const SCREEN_HANDS = [new THREE.Vector3(-0.3, -0.42, -0.5), new THREE.Vector3(0.3, -0.42, -0.5)];
  const netHeightAt = (x, z) => {
    const r = Math.min(NET - 0.5, Math.hypot(x - centre.x, z - centre.y));
    return groundY + Math.sqrt(NET * NET - r * r) * 0.62;
  };
  // shortest distance between two segments (for the string-against-hand test)
  const _d1 = new THREE.Vector3(), _d2 = new THREE.Vector3(), _r = new THREE.Vector3(), _c1 = new THREE.Vector3(), _c2 = new THREE.Vector3();
  function segDist(p1, q1, p2, q2) {
    _d1.subVectors(q1, p1); _d2.subVectors(q2, p2); _r.subVectors(p1, p2);
    const a = _d1.dot(_d1), e = _d2.dot(_d2), f = _d2.dot(_r);
    let sN, tN;
    const c = _d1.dot(_r), b = _d1.dot(_d2), den = a * e - b * b;
    sN = den > 1e-9 ? THREE.MathUtils.clamp((b * f - c * e) / den, 0, 1) : 0;
    tN = (b * sN + f) / e;
    if (tN < 0) { tN = 0; sN = THREE.MathUtils.clamp(-c / a, 0, 1); } else if (tN > 1) { tN = 1; sN = THREE.MathUtils.clamp((b - c) / a, 0, 1); }
    _c1.copy(p1).addScaledVector(_d1, sN); _c2.copy(p2).addScaledVector(_d2, tN);
    return _c1.distanceTo(_c2);
  }
  // how far a string from end to top would cut into the nearest hand (0: clear)
  function cut(end, top, skipPhone = false) {
    let worst = 0;
    for (const c of capsules) {
      if (skipPhone && c.phone) continue;
      const d = segDist(end, top, c.a, c.b);
      if (d < c.r + 0.08) worst = Math.max(worst, c.r + 0.08 - d);
    }
    return worst;
  }
  const pTops = [null, null, null];
  const pShown = [null, null, null];
  const pVel = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let puppetDt = 1 / 60;
  const pLast = [new THREE.Vector3(1e9, 0, 0), new THREE.Vector3(1e9, 0, 0), new THREE.Vector3(1e9, 0, 0)];
  const cand = new THREE.Vector3();
  function pickTop(i, end) {
    let best = null, bestCut = Infinity;
    for (const rad of [0, 1.2, 2.5, 4, 6, 9]) {
      for (let k = 0; k < (rad ? 14 : 1); k++) {
        const a = (k / 14) * Math.PI * 2 + i * 0.7;
        cand.set(end.x + Math.cos(a) * rad + (i - 1) * 0.5, 0, end.z + Math.sin(a) * rad);
        cand.y = netHeightAt(cand.x, cand.z);
        const c = cut(end, cand);
        if (c < bestCut) { bestCut = c; best = cand.clone(); }
        if (c === 0) return best;
      }
    }
    return best;
  }
  function updatePuppet(camera, t) {
    if (!camera) return;
    camera.getWorldPosition(pHead);
    camera.getWorldQuaternion(pQ);
    const hands = getHands();
    let n = 0;
    if (hands.length) [...hands].sort((a, b) => (a.userData.handedness === 'left' ? -1 : 0) - (b.userData.handedness === 'left' ? -1 : 0)).slice(0, 2).forEach((h) => h.getWorldPosition(pEnds[n++]));
    else SCREEN_HANDS.forEach((o, k) => {
      pEnds[n].copy(o).applyQuaternion(pQ).add(pHead);
      pEnds[n].y += Math.sin(stepPhase * Math.PI + k * Math.PI) * 0.07 * moving; // the arms jerk up in turn
      n++;
    });
    pEnds[n++].copy(pHead).add(new THREE.Vector3(0, 0.32, 0)); // above the head
    for (let i = 0; i < 3; i++) {
      if (i >= n) { pDummy.scale.set(0, 0, 0); pDummy.updateMatrix(); puppet.setMatrixAt(i, pDummy.matrix); continue; }
      const end = pEnds[i];
      // each line goes up to a point on the net from which it clears every
      // hand; looked for again when you move, or if a hand gets in the way
      if (!pTops[i] || pLast[i].distanceTo(end) > 0.25 || cut(end, pTops[i]) > 0) {
        pTops[i] = pickTop(i, end);
        pLast[i].copy(end);
        if (!pShown[i]) pShown[i] = pTops[i].clone();
      }
      // the top of each line follows slowly, so when you move the lines lean
      // back and swing after you, as a puppet's strings do from the hand
      // that works it
      pVel[i].addScaledVector(pTops[i].clone().sub(pShown[i]), 6 * puppetDt).multiplyScalar(Math.exp(-2.2 * puppetDt));
      pShown[i].addScaledVector(pVel[i], puppetDt);
      if (cut(end, pShown[i]) > 0) { pShown[i].copy(pTops[i]); pVel[i].set(0, 0, 0); }
      pTop.copy(pShown[i]);
      const dir = pTop.clone().sub(end);
      const len = dir.length();
      pDummy.position.copy(end).addScaledVector(dir, 0.5);
      pDummy.scale.set(0.0025, len, 0.0025);
      pDummy.quaternion.setFromUnitVectors(UPV, dir.normalize());
      pDummy.updateMatrix();
      puppet.setMatrixAt(i, pDummy.matrix);
    }
    // the line from your left hand to the telephone (hidden while a hand
    // stands between you, so it never cuts through one)
    if (phoneHook && n >= 2) {
      const from = pEnds[0];
      const dir = phoneHook.clone().sub(from);
      const len = dir.length();
      if (len > 0.3 && len < 40 && cut(from, phoneHook, true) === 0) {
        pDummy.position.copy(from).addScaledVector(dir, 0.5);
        pDummy.scale.set(0.0025, len, 0.0025);
        pDummy.quaternion.setFromUnitVectors(UPV, dir.normalize());
      } else pDummy.scale.set(0, 0, 0);
      pDummy.updateMatrix();
      puppet.setMatrixAt(3, pDummy.matrix);
    }
    puppet.instanceMatrix.needsUpdate = true;
  }

  // --- the mirror (her idea, second round): "if there were a mirror on the
  // island, showing yourself as a puppet with strings on its arms and legs,
  // it would say the marionette feeling more clearly". You never see your
  // own body; only in the glass is there a wooden puppet where you stand,
  // strings from its head, wrists and knees up into the net, its limbs
  // jerking with each tug of your walk. In the headset its hands are yours.
  const small = typeof navigator !== 'undefined' && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  const MW = 1.35, MH = 2.75;
  const mirrorGroup = new THREE.Group();
  mirrorGroup.name = 'p2-mirror';
  // stand it on the sand
  let sandY = spawnY;
  {
    const r = new THREE.Raycaster(new THREE.Vector3(MIRROR_AT.x, spawnY + 30, MIRROR_AT.y), DOWN, 0, 60);
    const hits = r.intersectObject(root, true).filter((h) => !HAND_NAME.test(h.object.name) && !/^p{6,}/.test(h.object.name));
    if (hits.length) sandY = hits[0].point.y;
  }
  const glass = new Reflector(new THREE.PlaneGeometry(MW, MH), {
    textureWidth: small ? 384 : 768,
    textureHeight: small ? 768 : 1536,
    clipBias: 0.003,
    color: 0xc9c2b4, // old glass, a little warm and dim
  });
  glass.position.set(0, MH / 2 + 0.12, 0.012);
  const frameMat = rimOf(new THREE.MeshStandardMaterial({ color: 0x3a2516, roughness: 0.75 }));
  const bar = (w, h, x, y) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.07), frameMat);
    m.position.set(x, y, 0);
    mirrorGroup.add(m);
    disposables.push(m.geometry);
  };
  bar(MW + 0.14, 0.07, 0, MH + 0.155); bar(MW + 0.14, 0.07, 0, 0.085);
  bar(0.07, MH + 0.14, -MW / 2 - 0.035, MH / 2 + 0.12); bar(0.07, MH + 0.14, MW / 2 + 0.035, MH / 2 + 0.12);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(MW, MH), frameMat);
  back.position.set(0, MH / 2 + 0.12, -0.02);
  back.rotation.y = Math.PI;
  mirrorGroup.add(glass, back);
  disposables.push(back.geometry, frameMat, { dispose: () => { glass.geometry.dispose(); glass.dispose(); } });
  mirrorGroup.position.set(MIRROR_AT.x, sandY - 0.08, MIRROR_AT.y);
  mirrorGroup.lookAt(spawnPos.x, sandY - 0.08, spawnPos.z);
  mirrorGroup.rotateX(-0.05); // leaning back a little in the sand
  mirrorGroup.traverse((o) => { o.raycast = () => {}; });
  group.add(mirrorGroup);

  // the puppet you are, seen only in the glass
  const wood = rimOf(new THREE.MeshStandardMaterial({ color: 0xc29467, roughness: 0.6 }));
  const joint = rimOf(new THREE.MeshStandardMaterial({ color: 0x8a5d3b, roughness: 0.55 }));
  const body = new THREE.Group();
  body.name = 'p2-mirror-puppet';
  body.visible = false;
  const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 10);
  const unitBall = new THREE.SphereGeometry(1, 14, 10);
  disposables.push(wood, joint, unitCyl, unitBall);
  const seg = () => { const m = new THREE.Mesh(unitCyl, wood); body.add(m); return m; };
  const ball = (mat = joint) => { const m = new THREE.Mesh(unitBall, mat); body.add(m); return m; };
  const head = ball(wood), neck = seg(), chest = seg(), hipsM = seg();
  const limbs = ['uaL', 'faL', 'uaR', 'faR', 'thL', 'shL', 'thR', 'shR'].reduce((o, k) => ({ ...o, [k]: seg() }), {});
  const joints = ['shL', 'elL', 'waL', 'shR', 'elR', 'waR', 'hpL', 'knL', 'ftL', 'hpR', 'knR', 'ftR'].reduce((o, k) => ({ ...o, [k]: ball() }), {});
  const stringMat = new THREE.MeshBasicMaterial({ color: 0xf4ecd8, transparent: true, opacity: 0.75 });
  disposables.push(stringMat);
  const bodyStrings = [0, 1, 2, 3, 4].map(() => { const m = new THREE.Mesh(unitCyl, stringMat); body.add(m); return m; });
  body.traverse((o) => { o.raycast = () => {}; o.frustumCulled = false; });
  group.add(body);
  const _dir = new THREE.Vector3();
  function put(m, a, b, r) {
    _dir.subVectors(b, a);
    const len = _dir.length();
    m.position.copy(a).addScaledVector(_dir, 0.5);
    m.scale.set(r, Math.max(len, 1e-4), r);
    m.quaternion.setFromUnitVectors(UPV, _dir.normalize());
  }
  const V = () => new THREE.Vector3();
  const P = { head: V(), neck: V(), chestTop: V(), hips: V(), shL: V(), shR: V(), elL: V(), elR: V(), waL: V(), waR: V(), hpL: V(), hpR: V(), knL: V(), knR: V(), ftL: V(), ftR: V() };
  const fwd = V(), side = V(), barTop = V(), tmp = V();
  let bodyYaw = null;
  // the sand rises and falls; the puppet's feet stand on it where you are
  const sandMeshes = [];
  root.traverse((o) => {
    if (!o.isMesh || HAND_NAME.test(o.name) || /^p{6,}/.test(o.name)) return;
    const bb = new THREE.Box3().setFromObject(o);
    if (bb.max.x - bb.min.x > 20 && bb.max.z - bb.min.z > 20) sandMeshes.push(o);
  });
  const sandRay = new THREE.Raycaster();
  sandRay.far = 80;
  let sandAt = null, sandX = 1e9, sandZ = 1e9;
  function sandUnder(x, z) {
    if (Math.hypot(x - sandX, z - sandZ) < 0.2 && sandAt !== null) return sandAt;
    sandX = x; sandZ = z;
    sandRay.set(new THREE.Vector3(x, spawnY + 40, z), DOWN);
    const hit = sandRay.intersectObjects(sandMeshes, false)[0];
    sandAt = hit ? hit.point.y : spawnY;
    return sandAt;
  }
  let footY = null;
  function updateMirrorPuppet(camera) {
    if (!camera) return;
    const xr = !!camera.userData?.xr || getHands().length > 0;
    const want = climbY > 0.05 ? groundNow : Math.max(groundNow, sandUnder(pHead.x, pHead.z));
    footY = footY === null ? want : footY + (want - footY) * (1 - Math.exp(-8 * puppetDt));
    const foot = footY;
    const H = Math.max(1.2, pHead.y - foot); // eye above the ground
    const k = H / 1.62;
    // which way you face (your head), the body following a little behind
    fwd.set(0, 0, -1).applyQuaternion(pQ).setY(0);
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();
    const yaw = Math.atan2(fwd.x, fwd.z);
    if (bodyYaw === null) bodyYaw = yaw;
    let dy = yaw - bodyYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    bodyYaw += dy * (1 - Math.exp(-5 * puppetDt));
    fwd.set(Math.sin(bodyYaw), 0, Math.cos(bodyYaw));
    side.set(fwd.z, 0, -fwd.x); // to the puppet's left
    const ph = stepPhase * Math.PI;
    const swing = Math.sin(ph) * moving;
    const at = (base, f, l, up) => tmp.copy(base).addScaledVector(fwd, f).addScaledVector(side, l).add(new THREE.Vector3(0, up, 0));
    const root0 = V().set(pHead.x, foot, pHead.z).addScaledVector(fwd, -0.06 * k);
    P.head.copy(root0).setY(foot + H + 0.04 * k);
    P.neck.copy(root0).setY(foot + H - 0.14 * k);
    P.chestTop.copy(root0).setY(foot + H - 0.2 * k);
    P.hips.copy(root0).setY(foot + H * 0.53);
    P.shL.copy(at(P.chestTop, 0, 0.2 * k, -0.02 * k)); P.shR.copy(at(P.chestTop, 0, -0.2 * k, -0.02 * k));
    P.hpL.copy(at(P.hips, 0, 0.1 * k, 0)); P.hpR.copy(at(P.hips, 0, -0.1 * k, 0));
    // the hands: yours in the headset; on a screen they hang, and jerk up in
    // turn with each tug, as the strings on them are pulled
    if (xr && pEnds[0] && pEnds[1]) { P.waL.copy(pEnds[0]); P.waR.copy(pEnds[1]); }
    else {
      P.waL.copy(at(P.shL, 0.1 * k + swing * 0.08 * k, 0.06 * k, -0.62 * k + Math.max(0, Math.sin(ph)) * 0.16 * k * moving));
      P.waR.copy(at(P.shR, 0.1 * k - swing * 0.08 * k, -0.06 * k, -0.62 * k + Math.max(0, -Math.sin(ph)) * 0.16 * k * moving));
    }
    [['shL', 'waL', 'elL', 1], ['shR', 'waR', 'elR', -1]].forEach(([a, b, e, sgn]) => {
      P[e].copy(P[a]).lerp(P[b], 0.5).addScaledVector(side, 0.05 * k * sgn).add(new THREE.Vector3(0, -0.04 * k, 0)).addScaledVector(fwd, -0.03 * k);
    });
    // legs: each lifted on its string in turn, stiffly, as a puppet walks
    [['hpL', 'knL', 'ftL', 1], ['hpR', 'knR', 'ftR', -1]].forEach(([h, kn, ft, sgn]) => {
      const sw = swing * sgn;
      const lift = Math.max(0, sw) * 0.16 * k;
      P[ft].copy(P[h]).setY(foot + 0.04 * k + lift * 0.6).addScaledVector(fwd, sw * 0.22 * k);
      P[kn].copy(P[h]).lerp(P[ft], 0.5).addScaledVector(fwd, 0.05 * k + lift * 0.5).add(new THREE.Vector3(0, lift * 0.4, 0));
    });
    head.position.copy(P.head); head.scale.set(0.11 * k, 0.135 * k, 0.12 * k);
    head.quaternion.copy(pQ);
    put(neck, P.neck, P.head, 0.035 * k);
    put(chest, P.hips.clone().add(new THREE.Vector3(0, 0.12 * k, 0)), P.chestTop, 0.15 * k);
    put(hipsM, P.hips.clone().add(new THREE.Vector3(0, -0.04 * k, 0)), P.hips.clone().add(new THREE.Vector3(0, 0.14 * k, 0)), 0.13 * k);
    put(limbs.uaL, P.shL, P.elL, 0.048 * k); put(limbs.faL, P.elL, P.waL, 0.042 * k);
    put(limbs.uaR, P.shR, P.elR, 0.048 * k); put(limbs.faR, P.elR, P.waR, 0.042 * k);
    put(limbs.thL, P.hpL, P.knL, 0.062 * k); put(limbs.shL, P.knL, P.ftL, 0.052 * k);
    put(limbs.thR, P.hpR, P.knR, 0.062 * k); put(limbs.shR, P.knR, P.ftR, 0.052 * k);
    Object.entries(joints).forEach(([n, m]) => {
      m.position.copy(P[n]);
      m.scale.setScalar((n.startsWith('wa') ? 0.055 : n.startsWith('ft') ? 0.065 : 0.06) * k);
    });
    // its strings: head, both wrists, both knees, up out of sight to the
    // control bar above, which sways after you
    barTop.copy(P.head).add(new THREE.Vector3(0, 2.4 * k, 0)).addScaledVector(fwd, -swing * 0.06 - 0.05);
    const ends = [P.head.clone().add(new THREE.Vector3(0, 0.12 * k, 0)), P.waL, P.waR, P.knL, P.knR];
    const offs = [[0, 0], [0.32, 0], [-0.32, 0], [0.16, 0.22], [-0.16, 0.22]];
    ends.forEach((e, i) => {
      const t = barTop.clone().addScaledVector(side, offs[i][0] * k).addScaledVector(fwd, offs[i][1] * k);
      put(bodyStrings[i], e, t, 0.0045 * k);
    });
  }
  // the puppet is there only while the glass draws its picture, and your own
  // strings (the ones you see from inside) step aside for it
  // the sky in the glass: three.js draws the background through the mirror's
  // tilted clip plane, which cut a vertical seam into it. So while the glass
  // draws, the sky picture is put on a far sphere round the mirror's eye
  // instead, read exactly as the background reads it.
  const skyBallMat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: null } },
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = (modelMatrix * vec4(position, 0.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec2 uv = vec2(atan(d.z, d.x) * 0.1591549 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.3183099 + 0.5);
        gl_FragColor = vec4(texture2D(uMap, uv).rgb, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const skyBall = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), skyBallMat);
  skyBall.renderOrder = -1000;
  skyBall.frustumCulled = false;
  skyBall.visible = false;
  skyBall.raycast = () => {};
  skyBall.onBeforeRender = (_r, _s, cam) => { cam.getWorldPosition(skyBall.position); skyBall.updateMatrixWorld(); };
  group.add(skyBall);
  disposables.push(skyBall.geometry, skyBallMat);
  const drawGlass = glass.onBeforeRender;
  const glassPos = new THREE.Vector3();
  let glassFrame = 0;
  glass.onBeforeRender = function (renderer, scene, cam) {
    glassFrame++;
    glass.getWorldPosition(glassPos);
    const far = cam.getWorldPosition(new THREE.Vector3()).distanceTo(glassPos) > 22;
    if (far || (small && !renderer.xr.isPresenting && glassFrame % 2)) return;
    const was = puppet.visible;
    // the telephone stays out of the glass: its black receiver and coiled
    // cord showed there as stray black loops (her call)
    const phoneObj = group.getObjectByName('p2-telephone');
    const phoneWas = phoneObj?.visible;
    if (phoneObj) phoneObj.visible = false;
    const bg = scene.background;
    const swapSky = !!bg?.isTexture && bg.mapping === THREE.EquirectangularReflectionMapping;
    if (swapSky) { skyBallMat.uniforms.uMap.value = bg; scene.background = null; skyBall.visible = true; }
    body.visible = true;
    puppet.visible = false;
    drawGlass.call(this, renderer, scene, cam);
    body.visible = false;
    puppet.visible = was;
    if (swapSky) { scene.background = bg; skyBall.visible = false; }
    if (phoneObj) phoneObj.visible = phoneWas;
  };

  let tShadow = 0;
  let phoneHook = null;
  let lastRigX = null;
  let lastRigZ = null;
  let stepPhase = 0;
  let moving = 0;
  const phoneEyes = [];
  let eyesOpen = 0;
  const eyeLook = new THREE.Object3D();
  const eyeCam = new THREE.Vector3();
  return {
    object3D: group,
    update(delta, _raycaster, camera) {
      tShadow += delta;
      puppetDt = Math.min(delta, 0.1);
      updatePuppet(camera, tShadow);
      updateMirrorPuppet(camera);
      if (phoneEyes.length && camera) {
        camera.getWorldPosition(eyeCam);
        // nearer than about 4 m to the telephone, they open
        const want = eyeCam.distanceTo(PHONE_AT) < 4 ? 1 : 0;
        eyesOpen += (want - eyesOpen) * (1 - Math.exp(-(want ? 1.2 : 0.6) * delta));
        phoneEyes.forEach((e) => {
          e.m.position.copy(e.base).add(new THREE.Vector3(0, Math.sin(tShadow * 0.5 + e.phase) * 0.04, 0));
          eyeLook.position.copy(e.m.position);
          eyeLook.updateMatrixWorld();
          eyeLook.lookAt(eyeCam);
          e.m.quaternion.slerp(eyeLook.quaternion, 1 - Math.exp(-(0.6 + eyesOpen * 2) * delta));
          const blink = Math.pow(Math.max(0, Math.sin(tShadow * 0.9 + e.phase * 2.3)), 60);
          const open = (0.22 + 0.78 * eyesOpen) * (1 - blink);
          e.m.scale.set(e.size, e.size * Math.max(0.06, open), e.size);
        });
      }

      // the light shifts slowly; the shadow of the cage creeps over everything
      shadowUniforms.uShadowDrift.value.set(Math.sin(tShadow * 0.045) * 2.2, Math.sin(tShadow * 0.031 + 1.3) * 1.6);
      if (shadowUniforms.uNetShadow.value) shadowUniforms.uShadowOn.value = Math.min(1, shadowUniforms.uShadowOn.value + delta / 2);
    },
    // on the ground, always (no flying up, no sinking through), and no
    // further than the net's rim
    resolveCollision(rig) {
      // walking as a puppet is walked: not a glide but a series of tugs,
      // each lifting you a little and tipping you to one side, then the
      // other; standing still, you hang and sway slightly (screens only: in
      // the headset your own body moves you, and a tipping world makes
      // people sick)
      const xr = rig.userData.xrPresenting === true;
      if (!xr && lastRigX !== null) {
        const dx = rig.position.x - lastRigX;
        const dz = rig.position.z - lastRigZ;
        const d = Math.hypot(dx, dz);
        moving += ((d > 0.002 ? 1 : 0) - moving) * (1 - Math.exp(-6 * puppetDt));
        if (d > 0.002) {
          stepPhase += d / 0.55; // one tug every ~0.55 m
          const pull = 0.3 + 0.7 * Math.pow(Math.sin(stepPhase * Math.PI), 2);
          rig.position.x = lastRigX + dx * pull * 1.35;
          rig.position.z = lastRigZ + dz * pull * 1.35;
        }
      }
      // up onto the two small peaks as you walk onto them
      const rock = rockUnder(rig.position.x, rig.position.z);
      climbY += (rock - climbY) * (1 - Math.exp(-(rock > climbY ? 7 : 5) * puppetDt));
      groundNow = spawnY + climbY;
      rig.position.y = groundNow + (xr ? 0 : SCREEN_LIFT + Math.abs(Math.sin(stepPhase * Math.PI)) * 0.07 * moving + Math.sin(tShadow * 0.7) * 0.012);
      rig.userData.p2Ground = groundNow;
      rig.rotation.z = xr ? 0 : Math.sin(stepPhase * Math.PI) * 0.035 * moving + Math.sin(tShadow * 0.45) * 0.006;
      for (const c of colliders) {
        const ex = rig.position.x - c.x;
        const ez = rig.position.z - c.z;
        const e = Math.hypot(ex, ez);
        if (e >= c.r) continue;
        if (e < 1e-6) { rig.position.x = c.x + c.r; continue; }
        rig.position.x = c.x + (ex / e) * c.r;
        rig.position.z = c.z + (ez / e) * c.r;
      }
      peaks.forEach((pk) => {
        if (pk.climb) return;
        const ex = rig.position.x - pk.x;
        const ez = rig.position.z - pk.z;
        const e = Math.hypot(ex, ez);
        if (e >= pk.r) return;
        if (e < 1e-6) { rig.position.z = pk.z + pk.r; return; }
        rig.position.x = pk.x + (ex / e) * pk.r;
        rig.position.z = pk.z + (ez / e) * pk.r;
      });
      const dx = rig.position.x - centre.x;
      const dz = rig.position.z - centre.y;
      const d = Math.hypot(dx, dz);
      if (d > REACH) {
        rig.position.x = centre.x + (dx / d) * REACH;
        rig.position.z = centre.y + (dz / d) * REACH;
      }
      lastRigX = rig.position.x;
      lastRigZ = rig.position.z;
    },
    dispose() {
      disposables.forEach((x) => x.dispose());
    },
  };
}
