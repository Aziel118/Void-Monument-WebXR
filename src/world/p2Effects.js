import * as THREE from 'three';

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
  const material = new THREE.MeshStandardMaterial({
    color: 0xf5f3ee,
    roughness: 0.1,
    metalness: 0.2,
  });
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

  // A handful of long, soft, additive-blended shafts fixed to the sun's
  // position and aimed roughly toward where the hands are, each at a
  // slightly different angle - not a single beam, a loose fan of them, the
  // way light breaks up through uneven haze/dust rather than one clean ray.
  const shaftTexture = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, 'rgba(255,230,180,0.55)');
    g.addColorStop(0.6, 'rgba(255,200,130,0.16)');
    g.addColorStop(1, 'rgba(255,200,130,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 256);
    const gx = ctx.createLinearGradient(0, 0, 64, 0);
    gx.addColorStop(0, 'rgba(0,0,0,0)');
    gx.addColorStop(0.5, 'rgba(0,0,0,1)');
    gx.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = gx;
    ctx.fillRect(0, 0, 64, 256);
    return new THREE.CanvasTexture(canvas);
  })();

  const shafts = [];
  const SHAFT_COUNT = 5;
  for (let i = 0; i < SHAFT_COUNT; i++) {
    const shaftMat = new THREE.MeshBasicMaterial({
      map: shaftTexture,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 20), shaftMat);
    plane.position.copy(sunWorldPos);
    plane.position.y -= 8;
    const baseAngle = (i / SHAFT_COUNT) * Math.PI * 2;
    plane.rotation.z = baseAngle * 0.15;
    plane.rotation.y = baseAngle;
    group.add(plane);
    shafts.push({ mesh: plane, baseAngle });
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

      shafts.forEach(({ mesh, baseAngle }, i) => {
        mesh.rotation.y = baseAngle + Math.sin(t * 0.08 + i) * 0.05;
        mesh.material.opacity = 0.55 + Math.sin(t * 0.3 + i * 1.3) * 0.2;
      });
    },
  };
}
