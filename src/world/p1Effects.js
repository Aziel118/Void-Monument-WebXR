import * as THREE from 'three';

// A hand-drawn "eyeball" texture (bloodshot sclera + iris + pupil), baked
// once and reused across every eye - matching the project's other
// procedural-canvas-texture props (portal glow, P7's wood floor).
let eyeballTexture = null;
// A whole-sphere eyeball, painted once: first a "front view" disc (pupil,
// fibrous grey-brown iris, dark limbal ring, white sclera reddening toward
// the back, capillaries branching in from behind), then unwrapped onto the
// sphere's equirectangular UVs so nothing stretches. The iris sits on the
// sphere's local +X, as the orientation code below expects.
function makeEyeballTexture() {
  if (eyeballTexture) return eyeballTexture;
  const F = 1024;
  const R = F / 2;
  const front = document.createElement('canvas');
  front.width = front.height = F;
  const ctx = front.getContext('2d');
  const rand = (a, b) => a + Math.random() * (b - a);
  // radius on the disc is proportional to the angle from the iris axis
  const IRIS = 0.53 / Math.PI; // ~30 degrees
  const PUPIL = 0.19 / Math.PI;

  // sclera: clean white in front, flushed pink-red toward the back
  const sclera = ctx.createRadialGradient(R, R, 0, R, R, R);
  sclera.addColorStop(0, '#f4efea');
  sclera.addColorStop(0.42, '#efe6df');
  sclera.addColorStop(0.62, '#e8cfc6');
  sclera.addColorStop(0.8, '#d79b8f');
  sclera.addColorStop(1, '#b8574c');
  ctx.fillStyle = sclera;
  ctx.fillRect(0, 0, F, F);
  // faint mottling
  for (let i = 0; i < 900; i++) {
    const a = rand(0, Math.PI * 2);
    const r = Math.sqrt(Math.random()) * R;
    ctx.fillStyle = `rgba(${r > R * 0.55 ? '170,60,50' : '200,170,160'},${rand(0.03, 0.08)})`;
    ctx.beginPath();
    ctx.arc(R + Math.cos(a) * r, R + Math.sin(a) * r, rand(4, 22), 0, Math.PI * 2);
    ctx.fill();
  }

  // capillaries: branching walks from the back in toward the iris
  const vein = (x, y, ang, width, depth) => {
    ctx.beginPath();
    ctx.moveTo(x, y);
    let len = 0;
    const steps = Math.floor(rand(10, 22));
    for (let k = 0; k < steps; k++) {
      ang += rand(-0.45, 0.45);
      // drift toward the centre
      const toC = Math.atan2(R - y, R - x);
      ang += Math.atan2(Math.sin(toC - ang), Math.cos(toC - ang)) * 0.18;
      const st = rand(6, 14);
      x += Math.cos(ang) * st;
      y += Math.sin(ang) * st;
      len += st;
      ctx.lineTo(x, y);
      if (Math.hypot(x - R, y - R) < R * IRIS * 1.08) break;
      if (depth < 3 && Math.random() < 0.13) {
        ctx.strokeStyle = `rgba(150,18,22,${0.75 - depth * 0.15})`;
        ctx.lineWidth = width;
        ctx.stroke();
        vein(x, y, ang + rand(-1, 1), width * 0.6, depth + 1);
        ctx.beginPath();
        ctx.moveTo(x, y);
      }
    }
    ctx.strokeStyle = `rgba(150,18,22,${0.75 - depth * 0.15})`;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  };
  for (let i = 0; i < 46; i++) {
    const a = rand(0, Math.PI * 2);
    const r = R * rand(0.72, 0.98);
    vein(R + Math.cos(a) * r, R + Math.sin(a) * r, a + Math.PI + rand(-0.4, 0.4), rand(1.2, 3.2), 0);
  }

  // iris: dark limbal edge, grey-blue outer, warm brown collarette, fibres
  const ir = R * IRIS;
  const pr = R * PUPIL;
  const iris = ctx.createRadialGradient(R, R, pr, R, R, ir);
  iris.addColorStop(0, '#4a3420');
  iris.addColorStop(0.28, '#6e5434');
  iris.addColorStop(0.45, '#6d6a66');
  iris.addColorStop(0.85, '#5c636b');
  iris.addColorStop(1, '#2b2e33');
  ctx.fillStyle = iris;
  ctx.beginPath();
  ctx.arc(R, R, ir, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 520; i++) {
    const a = rand(0, Math.PI * 2);
    const r0 = pr * rand(1, 1.15);
    const r1 = ir * rand(0.7, 0.98);
    const bend = rand(-0.08, 0.08);
    ctx.strokeStyle = Math.random() < 0.5 ? `rgba(220,210,190,${rand(0.05, 0.16)})` : `rgba(30,24,18,${rand(0.08, 0.22)})`;
    ctx.lineWidth = rand(0.8, 2.2);
    ctx.beginPath();
    ctx.moveTo(R + Math.cos(a) * r0, R + Math.sin(a) * r0);
    ctx.quadraticCurveTo(R + Math.cos(a + bend) * (r0 + r1) / 2, R + Math.sin(a + bend) * (r0 + r1) / 2, R + Math.cos(a) * r1, R + Math.sin(a) * r1);
    ctx.stroke();
  }
  const limbus = ctx.createRadialGradient(R, R, ir * 0.86, R, R, ir * 1.05);
  limbus.addColorStop(0, 'rgba(20,22,26,0)');
  limbus.addColorStop(0.7, 'rgba(20,22,26,0.7)');
  limbus.addColorStop(1, 'rgba(20,22,26,0)');
  ctx.fillStyle = limbus;
  ctx.beginPath();
  ctx.arc(R, R, ir * 1.05, 0, Math.PI * 2);
  ctx.fill();
  const pupil = ctx.createRadialGradient(R, R, pr * 0.8, R, R, pr * 1.12);
  pupil.addColorStop(0, '#050505');
  pupil.addColorStop(1, 'rgba(5,5,5,0)');
  ctx.fillStyle = pupil;
  ctx.beginPath();
  ctx.arc(R, R, pr * 1.12, 0, Math.PI * 2);
  ctx.fill();

  // unwrap the disc onto the sphere (three's SphereGeometry: u = phi / 2pi,
  // v = theta / pi; direction x = -cos(phi) sin(theta), y = cos(theta),
  // z = sin(phi) sin(theta)); the iris axis is +X.
  const W = 1024;
  const H = 512;
  const src = ctx.getImageData(0, 0, F, F).data;
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const octx = out.getContext('2d');
  const img = octx.createImageData(W, H);
  for (let j = 0; j < H; j++) {
    const theta = ((j + 0.5) / H) * Math.PI;
    const st = Math.sin(theta);
    const y = Math.cos(theta);
    for (let i = 0; i < W; i++) {
      const phi = ((i + 0.5) / W) * Math.PI * 2;
      const x = -Math.cos(phi) * st;
      const z = Math.sin(phi) * st;
      const ang = Math.acos(Math.max(-1, Math.min(1, x)));
      const around = Math.atan2(y, z);
      const rr = (ang / Math.PI) * (R - 1);
      const sx = Math.round(R + Math.cos(around) * rr);
      const sy = Math.round(R - Math.sin(around) * rr);
      const si = (sy * F + sx) * 4;
      const di = (j * W + i) * 4;
      img.data[di] = src[si];
      img.data[di + 1] = src[si + 1];
      img.data[di + 2] = src[si + 2];
      img.data[di + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  eyeballTexture = new THREE.CanvasTexture(out);
  eyeballTexture.colorSpace = THREE.SRGBColorSpace;
  eyeballTexture.anisotropy = 8;
  return eyeballTexture;
}

// A wet eyeball surface: the texture under a clear, glossy coat.
function eyeballMaterial() {
  return new THREE.MeshPhysicalMaterial({
    map: makeEyeballTexture(),
    roughness: 0.42,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.2,
  });
}

const SHARD_MATERIAL_NAME = 'cube';
// Compared via getHexString() rather than THREE.Color(...).equals(), since
// the loader's sRGB-decoded material color and a freshly constructed
// THREE.Color from the same hex literal are not equal as raw linear values.
const SHARD_COLOR_HEX = '9d0000';

// Every crystal shard cladding P1's hanging cone ("圆锥") gets swapped for
// an eyeball rather than a handful placed by hand, and the same red shard
// material also clads a separate ground-level ring below the cone that gets
// its own tumble animation instead - so this reads the cone's own live
// bounding profile (post any level-wide rescale) and sorts every matching
// shard into one bucket or the other by height, instead of hardcoded
// coordinates that would drift out of alignment the moment the level's
// scale changes. Both effects share this single classification (rather
// than each recomputing the cone's Box3 independently) because two
// separate recomputations of the same static cone were observed to
// disagree between calls - an "immediately after load" measurement lags
// behind what it settles to a couple of frames later - which then desyncs
// which shards each effect thinks it owns.
export function classifyShards(root) {
  root.updateMatrixWorld(true);

  let cone = null;
  root.traverse((obj) => {
    if (!cone && obj.isMesh && obj.name === '圆锥') cone = obj;
  });
  if (!cone) return null;

  const coneBox = new THREE.Box3().setFromObject(cone);
  const coneCenter = coneBox.getCenter(new THREE.Vector3());
  const apexY = coneBox.min.y;
  const axisX = coneCenter.x;
  const axisZ = coneCenter.z;

  const onCone = [];
  const onGround = [];
  root.traverse((obj) => {
    if (!obj.isMesh || obj === cone || obj.name === 'center') return;
    const mat = obj.material;
    if (!mat || mat.name !== SHARD_MATERIAL_NAME || !mat.color || mat.color.getHexString() !== SHARD_COLOR_HEX) return;

    const pos = obj.getWorldPosition(new THREE.Vector3());
    // There's a clean, wide gap between the ground-level ring and the
    // shards actually cladding the cone, so a plain height cutoff at the
    // cone's own apex is enough to separate the two (verified empirically:
    // no candidate falls near that boundary). No upper bound on the cone
    // side - the topmost crown of shards legitimately protrudes above the
    // cone mesh's own bounding box.
    if (pos.y >= apexY) {
      const radialDist = Math.hypot(pos.x - axisX, pos.z - axisZ);
      const box = new THREE.Box3().setFromObject(obj);
      const size = box.getSize(new THREE.Vector3());
      const radius = Math.max(size.x, size.y, size.z) / 2;
      onCone.push({ obj, pos, radialDist, radius });
    } else {
      onGround.push({ obj });
    }
  });

  return { axisX, axisZ, onCone, onGround };
}

export function replaceConeShardsWithEyeballs(root, classified) {
  const { axisX, axisZ, onCone } = classified ?? classifyShards(root) ?? {};
  if (!onCone || onCone.length === 0) return null;

  const geometry = new THREE.SphereGeometry(1, 16, 12);
  const material = eyeballMaterial();
  const instanced = new THREE.InstancedMesh(geometry, material, onCone.length);
  instanced.name = 'p1-eyeball-field';

  // Builds the same "outward-facing" orientation quaternion as before, but
  // as a reusable function of an arbitrary look direction rather than a
  // one-off - the per-frame tracking below needs to rebuild it toward a
  // moving target, not just once toward the fixed outward direction.
  function quaternionFor(position, lookDir) {
    dummy.position.copy(position);
    dummy.lookAt(position.clone().add(lookDir));
    // SphereGeometry's default UV mapping centers the texture on local +X,
    // not -Z, so the usual -Z-to-target lookAt is corrected with an extra
    // quarter turn to bring the drawn iris to face outward.
    dummy.rotateY(-Math.PI / 2);
    return dummy.quaternion.clone();
  }

  // Spherical interpolation between two unit vectors - used below to clamp
  // how far off its resting direction an eye is allowed to swivel, which a
  // straight lerp-and-renormalize would do unevenly.
  function slerpVectors(a, b, t) {
    const angle = a.angleTo(b);
    if (angle < 1e-5) return a.clone();
    const sinTotal = Math.sin(angle);
    const ra = Math.sin((1 - t) * angle) / sinTotal;
    const rb = Math.sin(t * angle) / sinTotal;
    return a.clone().multiplyScalar(ra).add(b.clone().multiplyScalar(rb)).normalize();
  }

  const dummy = new THREE.Object3D();
  const eyes = onCone.map((c) => {
    const { obj, pos, radialDist, radius } = c;
    // her feedback: fewer bloodshot eyeballs. About 4 in 10 stay; the rest
    // are her own shards again.
    c.keep = Math.random() < 0.4;
    obj.visible = !c.keep;
    const outward =
      radialDist > 1e-4
        ? new THREE.Vector3(pos.x - axisX, 0, pos.z - axisZ).normalize()
        : new THREE.Vector3(1, 0, 0);
    const eyeRadius = Math.max(radius, 0.08);
    const position = pos.clone().addScaledVector(outward, eyeRadius * 0.5 + 0.05);

    return {
      position,
      outward,
      scale: c.keep ? eyeRadius : 0,
      boost: 1, // grows when clicked (see createWatchedRoom)
      currentQuaternion: quaternionFor(position, outward),
      phaseX: Math.random() * Math.PI * 2,
      phaseY: Math.random() * Math.PI * 2,
      speedX: 0.3 + Math.random() * 0.5,
      speedY: 0.25 + Math.random() * 0.45,
      // Personality per eye, so they don't all move identically: how wide
      // their own idle glance is, how closely they track the player versus
      // staying mostly idle, how far they're willing to swivel off their
      // resting direction, and how briskly they ease toward wherever
      // they're currently aiming.
      idleAmplitude: 0.08 + Math.random() * 0.16,
      trackStrength: 0.7 + Math.random() * 0.3,
      maxSwivel: THREE.MathUtils.degToRad(55 + Math.random() * 25),
      easeSpeed: 1.8 + Math.random() * 2.4,
    };
  });

  const toTarget = new THREE.Vector3();
  const idleDir = new THREE.Vector3();
  const trackedDir = new THREE.Vector3();
  const desiredDir = new THREE.Vector3();
  const desiredQuaternion = new THREE.Quaternion();
  const YAW_AXIS = new THREE.Vector3(0, 1, 0);
  const PITCH_AXIS = new THREE.Vector3(1, 0, 0);

  // Each eye's pupil glances around its own resting direction, and also
  // leans toward `gazeTarget` - computed upstream in main.js as either the
  // player's VR hand controllers, or on desktop a point out along the
  // camera's current look direction (not just the camera's position, which
  // barely moves from mouse-look alone) - so the cone visibly watches
  // wherever the player is actually looking or reaching, not just where
  // they're standing. The iris/pupil is painted onto the sphere's texture
  // rather than a separate part, so rotating the whole eye is what makes
  // the pupil itself appear to move.
  function applyFrame(t, delta, gazeTarget) {
    eyes.forEach((eye, i) => {
      const {
        position,
        outward,
        scale,
        phaseX,
        phaseY,
        speedX,
        speedY,
        idleAmplitude,
        trackStrength,
        maxSwivel,
        easeSpeed,
      } = eye;

      const yaw = Math.sin(t * speedX + phaseX) * idleAmplitude;
      const pitch = Math.sin(t * speedY + phaseY) * idleAmplitude * 0.75;
      idleDir.copy(outward).applyAxisAngle(YAW_AXIS, yaw);
      idleDir.applyAxisAngle(PITCH_AXIS, pitch).normalize();

      if (gazeTarget) {
        toTarget.subVectors(gazeTarget, position).normalize();
        // An eye can't usefully track something behind it - blend less
        // toward tracking the closer that direction gets to pointing
        // backward, so it eases back to its idle glance instead of
        // snapping to a direction it has no business facing.
        const facingAmount = THREE.MathUtils.smoothstep(toTarget.dot(outward), -0.45, 0.35);
        const angleToTarget = outward.angleTo(toTarget);
        trackedDir.copy(
          angleToTarget > maxSwivel ? slerpVectors(outward, toTarget, maxSwivel / angleToTarget) : toTarget
        );
        desiredDir.copy(slerpVectors(idleDir, trackedDir, trackStrength * facingAmount));
      } else {
        desiredDir.copy(idleDir);
      }

      desiredQuaternion.copy(quaternionFor(position, desiredDir));
      eye.currentQuaternion.slerp(desiredQuaternion, 1 - Math.exp(-easeSpeed * delta));

      dummy.position.copy(position);
      dummy.quaternion.copy(eye.currentQuaternion);
      dummy.scale.setScalar(scale * eye.boost);
      dummy.updateMatrix();
      instanced.setMatrixAt(i, dummy.matrix);
    });
    instanced.instanceMatrix.needsUpdate = true;
  }

  applyFrame(0, 0, null);
  instanced.userData.eyes = eyes;

  let t = 0;
  const viewer = new THREE.Vector3();
  return {
    object3D: instanced,
    update(delta, _raycaster, camera, gazeTarget) {
      t += delta;
      // they watch you, not what you look at
      applyFrame(t, delta, camera ? camera.getWorldPosition(viewer) : gazeTarget);
    },
  };
}

// The same red shard material also clads a separate ground-level ring below
// the cone (see the apex-height cutoff above) - those shards are left alone
// by replaceConeShardsWithEyeballs and just sit there statically, so give
// them their own small tumble so the ring reads as restless rather than a
// frozen prop. "center" (the return-marker's own visual anchor) is
// deliberately excluded - it needs to stay still and in place.
// Many identical still pieces in her model (hundreds of small cubes sharing
// one geometry and material) are drawn as one instanced mesh per kind
// instead of one draw call each, which a headset cannot afford.
export function batchStillDuplicates(root, minCount = 8) {
  root.updateMatrixWorld(true);
  const rootInverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map();
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || !o.visible || Array.isArray(o.material)) return;
    if (o.morphTargetInfluences || o.children.length) return;
    const key = o.geometry.uuid + '|' + o.material.uuid;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  });
  const made = [];
  groups.forEach((items) => {
    if (items.length < minCount) return;
    // only pieces that are really shown (every ancestor visible)
    const shown = items.filter((o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; });
    if (shown.length < minCount) return;
    const { geometry, material } = shown[0];
    const mesh = new THREE.InstancedMesh(geometry, material, shown.length);
    mesh.name = 'p1-batched';
    mesh.castShadow = shown[0].castShadow;
    mesh.receiveShadow = shown[0].receiveShadow;
    const m = new THREE.Matrix4();
    shown.forEach((o, i) => {
      mesh.setMatrixAt(i, m.multiplyMatrices(rootInverse, o.matrixWorld));
      o.visible = false;
    });
    mesh.computeBoundingSphere();
    root.add(mesh);
    made.push(mesh);
  });
  return {
    update() {},
    dispose() {
      made.forEach((mesh) => { mesh.removeFromParent(); mesh.dispose(); });
    },
  };
}

export function createGroundRingTumble(root, classified) {
  const { onGround } = classified ?? classifyShards(root) ?? {};
  if (!onGround || onGround.length === 0) return null;

  // Hundreds of separate shard meshes cost one draw call each (more with
  // shadows), far too many for a headset. They share one geometry and a
  // couple of materials, so each geometry+material pair becomes a single
  // InstancedMesh and the originals are hidden; the tumble then turns the
  // instances instead of the objects.
  root.updateMatrixWorld(true);
  const rootInverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map();
  onGround.forEach(({ obj }) => {
    const key = obj.geometry.uuid + '|' + obj.material.uuid;
    if (!groups.has(key)) groups.set(key, { geometry: obj.geometry, material: obj.material, castShadow: obj.castShadow, receiveShadow: obj.receiveShadow, items: [] });
    groups.get(key).items.push(obj);
  });
  const batches = [];
  // one-off pieces (and anything another effect may hide later, such as the
  // coral under the cone's blood) keep turning as themselves
  const loose = [];
  groups.forEach(({ geometry, material, castShadow, receiveShadow, items }) => {
    if (items.length < 2) {
      items.forEach((obj) => loose.push({
        obj,
        axis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
        speed: 0.5 + Math.random() * 1.6,
      }));
      return;
    }
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    mesh.name = 'p1-ring-shards';
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    const state = items.map((obj) => {
      const m = new THREE.Matrix4().multiplyMatrices(rootInverse, obj.matrixWorld);
      const position = new THREE.Vector3();
      const quaternion = new THREE.Quaternion();
      const scale = new THREE.Vector3();
      m.decompose(position, quaternion, scale);
      obj.visible = false;
      return {
        position, quaternion, scale,
        axis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
        speed: 0.5 + Math.random() * 1.6,
      };
    });
    root.add(mesh);
    batches.push({ mesh, state });
  });
  const spin = new THREE.Quaternion();
  const m = new THREE.Matrix4();
  const place = (delta) => {
    batches.forEach(({ mesh, state }) => {
      state.forEach((s, i) => {
        if (delta) s.quaternion.multiply(spin.setFromAxisAngle(s.axis, s.speed * delta));
        mesh.setMatrixAt(i, m.compose(s.position, s.quaternion, s.scale));
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    });
  };
  place(0);

  return {
    update(delta) {
      place(delta);
      loose.forEach(({ obj, axis, speed }) => obj.rotateOnAxis(axis, speed * delta));
    },
    dispose() {
      batches.forEach(({ mesh }) => {
        mesh.removeFromParent();
        mesh.dispose();
      });
    },
  };
}

// A wet, mottled "blood" surface for 网格_2 - the glossy mesh that gives the
// cone its dripping look and directly backs the eyeballs - with a hidden
// capillary-vein layer that breathes in and out via emissive intensity
// (mostly faint, occasionally surging brighter) rather than staying equally
// visible all the time, plus a slow scrolling UV offset so the blood itself
// reads as flowing rather than a static texture.
let bloodTexture = null;
function makeBloodTexture() {
  if (bloodTexture) return bloodTexture;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#4a0707';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 50; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 18 + Math.random() * 70;
    const dark = Math.random() > 0.5;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, dark ? 'rgba(20,1,1,0.55)' : 'rgba(150,25,20,0.4)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
  }
  bloodTexture = new THREE.CanvasTexture(canvas);
  bloodTexture.colorSpace = THREE.SRGBColorSpace;
  bloodTexture.wrapS = THREE.RepeatWrapping;
  bloodTexture.wrapT = THREE.RepeatWrapping;
  bloodTexture.repeat.set(2, 2);
  return bloodTexture;
}

// How much of the shell actually carries blood, rather than a closed skin
// over the whole cone - soft-edged, irregular patches (like it dripped down
// from a few points) rather than an even coat, leaving real gaps where the
// cone's own original material shows through underneath.
let coverageTexture = null;
function makeCoverageTexture() {
  if (coverageTexture) return coverageTexture;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  for (let i = 0; i < 9; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 60 + Math.random() * 110;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, 'rgba(255,255,255,1)');
    glow.addColorStop(0.65, 'rgba(255,255,255,0.8)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
  }
  coverageTexture = new THREE.CanvasTexture(canvas);
  coverageTexture.wrapS = THREE.RepeatWrapping;
  coverageTexture.wrapT = THREE.RepeatWrapping;
  coverageTexture.repeat.set(2, 2);
  return coverageTexture;
}

let capillaryTexture = null;
function makeCapillaryTexture() {
  if (capillaryTexture) return capillaryTexture;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(255,45,60,0.9)';
  ctx.lineCap = 'round';

  function branch(x, y, angle, len, width, depth) {
    if (depth <= 0 || len < 4) return;
    const x2 = x + Math.cos(angle) * len;
    const y2 = y + Math.sin(angle) * len;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    const branches = Math.random() > 0.35 ? 2 : 1;
    for (let i = 0; i < branches; i++) {
      branch(x2, y2, angle + (Math.random() - 0.5) * 1.2, len * (0.6 + Math.random() * 0.25), width * 0.7, depth - 1);
    }
  }

  for (let i = 0; i < 7; i++) {
    branch(Math.random() * size, Math.random() * size, Math.random() * Math.PI * 2, 40 + Math.random() * 30, 2.6, 5);
  }

  capillaryTexture = new THREE.CanvasTexture(canvas);
  capillaryTexture.wrapS = THREE.RepeatWrapping;
  capillaryTexture.wrapT = THREE.RepeatWrapping;
  capillaryTexture.repeat.set(2, 2);
  return capillaryTexture;
}

// The mesh this used to reskin ("网格_2") turned out to be the wrong thing
// to build a "soft liquid" surface out of at any level of shader trickery:
// it's a dense, porous, coral-like sculpt with real holes and cracks baked
// into its actual geometry (confirmed visually - the gaps are there at every
// camera angle, not a lighting artifact), so no material can make something
// with visible holes in it read as a continuous liquid. Instead this builds
// a brand-new smooth cone-shaped shell that hugs the real cone ("圆锥") from
// just outside it, hides the porous original, and puts the liquid material
// on that instead - a single continuous, welded, hole-free surface, which is
// also why (unlike 网格_2) it's safe to displace its vertices for real.
export function applyBloodSurface(root) {
  root.updateMatrixWorld(true);

  let cone = null;
  let coral = null;
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    if (!cone && obj.name === '圆锥') cone = obj;
    if (!coral && obj.name === '网格_2') coral = obj;
  });
  if (!cone) return null;
  if (coral) coral.visible = false;

  const box = new THREE.Box3().setFromObject(cone);
  const center = box.getCenter(new THREE.Vector3());
  const apexY = box.min.y;
  const baseY = box.max.y;
  const height = baseY - apexY;
  // Only a little larger than the real cone (not the old 1.08x) - now that
  // the shell is patchy rather than a closed skin, a wider gap would show
  // as a visible floating offset right at the edge of every bare patch.
  const radius = (Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2) * 1.015;

  const geometry = new THREE.ConeGeometry(radius, height, 48, 20, false);
  // ConeGeometry's apex points +Y (up) by default; this cone hangs with its
  // apex pointing down, so flip it before baking the organic bumps below -
  // otherwise their "up/down" character would end up backwards.
  geometry.rotateX(Math.PI);

  // A one-time, static, low-frequency bumpiness so the shell reads as an
  // organic blob rather than a perfect mathematical cone. Safe to do a real
  // position edit here (unlike 网格_2) because this geometry is a single
  // welded surface with no seams to pull apart.
  const posAttr = geometry.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i);
    const radial = Math.hypot(v.x, v.z);
    const angle = Math.atan2(v.z, v.x);
    const bump = Math.sin(angle * 3 + v.y * 1.5) * 0.05 + Math.sin(angle * 5.3 - v.y * 2.1 + 1.7) * 0.03;
    // Adding a fixed radial offset (rather than scaling position by
    // bump/radial) avoids the near-zero-radius instability a division would
    // hit right at the point, and tapering it out entirely within the last
    // 15% of the radius keeps the tip itself sharp and clean instead of
    // spiky.
    const taper = Math.min(radial / (radius * 0.15), 1);
    if (radial > 1e-4) {
      v.x += (v.x / radial) * bump * taper;
      v.z += (v.z / radial) * bump * taper;
    }
    posAttr.setXYZ(i, v.x, v.y, v.z);
  }
  posAttr.needsUpdate = true;
  geometry.computeVertexNormals();

  const material = new THREE.MeshPhysicalMaterial({
    map: makeBloodTexture(),
    emissiveMap: makeCapillaryTexture(),
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.15,
    alphaMap: makeCoverageTexture(),
    alphaTest: 0.45,
    roughness: 0.35,
    metalness: 0,
    clearcoat: 0.4,
    clearcoatRoughness: 0.25,
    transmission: 0.1,
    thickness: 0.3,
  });

  // A genuine liquid-surface undulation, both real and faked. Real: a small
  // per-vertex wave along each vertex's own normal, safe here because this
  // shell (unlike the porous mesh it replaces) is one continuous surface -
  // nothing to tear apart. Faked on top: the same normal-perturbation trick
  // water shaders use, perturbing the shading normal per-fragment so light
  // catches it like rolling waves even between the coarser real bumps.
  const rippleUniforms = {
    uTime: { value: 0 },
    uAmplitude: { value: 0.045 },
    uTipRadius: { value: radius * 0.15 },
  };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = rippleUniforms.uTime;
    shader.uniforms.uAmplitude = rippleUniforms.uAmplitude;
    shader.uniforms.uTipRadius = rippleUniforms.uTipRadius;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uAmplitude;
        uniform float uTipRadius;
        varying vec3 vLocalPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vLocalPos = position;
        float vertWave = sin(position.y * 2.2 + position.x * 1.1 + uTime * 1.3)
                        + sin(position.z * 1.9 - position.y * 0.8 - uTime * 0.9) * 0.6;
        float tipTaper = clamp(length(position.xz) / uTipRadius, 0.0, 1.0);
        transformed += normalize(normal) * (vertWave * uAmplitude * tipTaper);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        varying vec3 vLocalPos;`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float rippleA = sin(vLocalPos.y * 4.2 + vLocalPos.x * 2.4 + uTime * 1.7);
        float rippleB = sin(vLocalPos.z * 3.3 - vLocalPos.y * 1.6 - uTime * 1.3);
        normal = normalize(normal + vec3(rippleA, rippleB, rippleA * rippleB) * 0.06);`
      );
  };

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'p1-blood-shell';
  mesh.position.copy(center);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  let t = 0;
  return {
    object3D: mesh,
    update(delta) {
      t += delta;
      rippleUniforms.uTime.value = t;
      material.map.offset.y = (material.map.offset.y - delta * 0.035) % 1;
      material.map.offset.x = Math.sin(t * 0.15) * 0.05;
      material.emissiveMap.offset.y = (material.emissiveMap.offset.y - delta * 0.02) % 1;
      // Skewed toward dim with occasional sharper surges, rather than a
      // plain symmetric pulse, so the veins mostly hide and only sometimes
      // show through strongly.
      const pulse = ((Math.sin(t * 0.6) + 1) / 2) ** 3;
      material.emissiveIntensity = 0.12 + pulse * 1.1;
    },
  };
}

// ---------------------------------------------------------------------------
// P1, from the participant's own account and drawing in the workshop:
// - "the whole tone is grey", oppressive, hard to breathe, with mist;
// - masks left only the eyes showing: eyes everywhere, watching you, and
//   you watching them back ("spy"); her drawing is full of loose eyes,
//   eyeball webcams on stands and box cameras;
// - the eyes are joined by blood vessels, "the web between people": soft,
//   elastic and strong, yet fragile, and once one snaps it cannot go on.

// Living tissue for the vessels: a wet pink-red membrane laced with darker,
// raised capillaries (painted procedurally, tiling along the tube).
let tissueMaps = null;
function makeTissueMaps() {
  if (tissueMaps) return tissueMaps;
  const W = 512;
  const H = 256;
  const rand = (a, b) => a + Math.random() * (b - a);
  const colour = document.createElement('canvas');
  const bump = document.createElement('canvas');
  colour.width = bump.width = W;
  colour.height = bump.height = H;
  const c = colour.getContext('2d');
  const b = bump.getContext('2d');
  c.fillStyle = '#b8584c';
  c.fillRect(0, 0, W, H);
  b.fillStyle = '#404040';
  b.fillRect(0, 0, W, H);
  // soft, lumpy membrane: light and dark blotches, drawn wrapped so it tiles
  const wrapped = (fn) => { for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) fn(dx, dy); };
  for (let i = 0; i < 260; i++) {
    const x = rand(0, W);
    const y = rand(0, H);
    const r = rand(8, 40);
    const light = Math.random() < 0.5;
    wrapped((dx, dy) => {
      const g = c.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      g.addColorStop(0, light ? 'rgba(236,160,140,0.35)' : 'rgba(120,30,30,0.25)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
      const gb = b.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      gb.addColorStop(0, light ? 'rgba(120,120,120,0.5)' : 'rgba(20,20,20,0.4)');
      gb.addColorStop(1, 'rgba(0,0,0,0)');
      b.fillStyle = gb;
      b.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
    });
  }
  // capillaries: branching dark red lines, raised in the bump map
  const vein = (x, y, ang, w, depth) => {
    const pts = [[x, y]];
    const steps = Math.floor(rand(8, 18));
    for (let k = 0; k < steps; k++) {
      ang += rand(-0.6, 0.6);
      x += Math.cos(ang) * rand(6, 13);
      y += Math.sin(ang) * rand(6, 13);
      pts.push([x, y]);
      if (depth < 3 && Math.random() < 0.16) vein(x, y, ang + rand(-1.2, 1.2), w * 0.6, depth + 1);
    }
    wrapped((dx, dy) => {
      for (const [ctx, style, extra] of [
        [c, `rgba(110,8,16,${0.9 - depth * 0.15})`, 0],
        [c, `rgba(170,30,30,${0.5 - depth * 0.1})`, -w * 0.45],
        [b, 'rgba(235,235,235,0.9)', 0],
      ]) {
        ctx.beginPath();
        pts.forEach(([px, py], i) => (i ? ctx.lineTo(px + dx, py + dy) : ctx.moveTo(px + dx, py + dy)));
        ctx.strokeStyle = style;
        ctx.lineWidth = Math.max(0.6, w + extra);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
      }
    });
  };
  for (let i = 0; i < 34; i++) vein(rand(0, W), rand(0, H), rand(0, Math.PI * 2), rand(2.5, 5.5), 0);
  const map = new THREE.CanvasTexture(colour);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bump);
  for (const t of [map, bumpMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
  }
  tissueMaps = { map, bumpMap };
  return tissueMaps;
}

// An eye drawn in marker on white paper, cut out along its outline, in the
// hand of the participant's own drawing: a wobbly almond, a ringed iris, a
// dark pupil with a gap of light, a lash line under it.
function paperEyeTexture(ink) {
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const rand = (a, b) => a + Math.random() * (b - a);
  const almond = (pad) => {
    ctx.beginPath();
    ctx.moveTo(pad, H / 2 + rand(-4, 4));
    ctx.bezierCurveTo(W * 0.3, pad - 10, W * 0.7, pad - 6 + rand(-6, 6), W - pad, H / 2 + rand(-6, 6));
    ctx.bezierCurveTo(W * 0.7, H - pad + 8, W * 0.3, H - pad + 6, pad, H / 2);
    ctx.closePath();
  };
  // the paper, cut a little outside the line
  ctx.fillStyle = '#f3f0ea';
  almond(6);
  ctx.fill();
  // paper grain
  for (let i = 0; i < 1400; i++) {
    ctx.fillStyle = `rgba(120,110,100,${rand(0.02, 0.06)})`;
    ctx.fillRect(rand(0, W), rand(0, H), 2, 2);
  }
  // marker strokes: drawn twice, slightly off, like a real pen going over
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = ink;
  for (let pass = 0; pass < 2; pass++) {
    ctx.globalAlpha = pass ? 0.55 : 0.95;
    ctx.lineWidth = rand(9, 13);
    almond(24 + pass * 3);
    ctx.stroke();
  }
  const cx = W / 2 + rand(-30, 30);
  const cy = H / 2 + rand(-6, 10);
  const ir = rand(62, 78);
  ctx.globalAlpha = 0.95;
  ctx.lineWidth = rand(8, 11);
  ctx.beginPath();
  ctx.ellipse(cx, cy, ir, ir * rand(0.92, 1.05), rand(-0.2, 0.2), 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#141417';
  ctx.beginPath();
  ctx.ellipse(cx + rand(-6, 6), cy + rand(-4, 4), ir * 0.42, ir * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f3f0ea';
  ctx.beginPath();
  ctx.ellipse(cx + ir * 0.12, cy - ir * 0.14, ir * 0.11, ir * 0.08, 0.5, 0, Math.PI * 2);
  ctx.fill();
  // the heavy lower line under the eye, as she drew it
  ctx.strokeStyle = ink;
  ctx.lineWidth = rand(10, 14);
  ctx.beginPath();
  ctx.moveTo(W * 0.28, H - 30);
  ctx.quadraticCurveTo(W * 0.55, H - 12, W * 0.8, H - 38);
  ctx.stroke();
  ctx.globalAlpha = 1;
  // keep only the cut-out paper
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = '#000';
  almond(6);
  ctx.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

const NO_HIT = () => {};
function noRaycast(o) {
  if (o.name === 'p1-far-floor') return; // the one piece here that is ground
  if (o.raycast !== NO_HIT) o.raycast = NO_HIT;
}

const _tmp = new THREE.Vector3();
const _tmp2 = new THREE.Vector3();

function closestOnSegment(p, a, b, out) {
  const ab = _tmp2.subVectors(b, a);
  const t = THREE.MathUtils.clamp(_tmp.subVectors(p, a).dot(ab) / Math.max(ab.lengthSq(), 1e-8), 0, 1);
  return out.copy(a).addScaledVector(ab, t);
}

export function createWatchedRoom(root, classified, spawn, eyeField = null) {
  root.updateMatrixWorld(true);
  const group = new THREE.Group();
  group.name = 'p1-watched';
  const disposables = [];

  let floor = null;
  let cone = null;
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (o.name === '平面') floor = o;
    if (o.name === '圆锥') cone = o;
  });
  if (!floor || !cone) return null;
  const floorBox = new THREE.Box3().setFromObject(floor);
  const floorY = floorBox.max.y;
  const coneBox = new THREE.Box3().setFromObject(cone);
  const coneCentre = coneBox.getCenter(new THREE.Vector3());
  const rand = (a, b) => a + Math.random() * (b - a);
  const inRoom = (x, z) => x > floorBox.min.x + 1 && x < floorBox.max.x - 1 && z > floorBox.min.z + 1 && z < floorBox.max.z - 1;

  // --- loose eyes hanging in the mist, all turning to you, blinking ---
  // eyes like the ones in her drawing: marker on paper, cut out
  const paperEyes = ['#24345e', '#1a1a1e', '#4a3a6a'].map((ink) => {
    const tex = paperEyeTexture(ink);
    const mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 });
    disposables.push(tex, mat);
    return mat;
  });
  const eyeGeo = new THREE.PlaneGeometry(1, 0.5, 6, 1);
  // a slight bend, as paper has
  { const pos = eyeGeo.attributes.position; for (let i = 0; i < pos.count; i++) pos.setZ(i, -Math.pow(pos.getX(i) * 2, 2) * 0.05); eyeGeo.computeVertexNormals(); }
  disposables.push(eyeGeo);
  const watchers = [];
  // her feedback: more of these narrow eyes, large and small, in every corner
  for (let tries = 0; watchers.length < 150 && tries < 4000; tries++) {
    const a = rand(0, Math.PI * 2);
    const r = Math.sqrt(rand(0, 1)) * 21 + 2.5;
    const x = coneCentre.x + Math.cos(a) * r;
    const z = coneCentre.z + Math.sin(a) * r;
    if (spawn && Math.hypot(x - spawn.x, z - spawn.z) < 2.5) continue;
    const mesh = new THREE.Mesh(eyeGeo, paperEyes[watchers.length % paperEyes.length]);
    const roll = Math.random();
    const size = roll < 0.65 ? rand(0.22, 0.7) : roll < 0.92 ? rand(0.8, 1.6) : rand(2.0, 3.4);
    // the big ones higher up in the mist, small ones anywhere, some low down
    const y = size > 1.8 ? rand(3.5, 7) : Math.random() < 0.2 ? rand(0.3, 1.2) : rand(1.0, 6.8);
    mesh.position.set(x, floorY + y, z);
    mesh.scale.set(size, size * 0.85, size); // a little narrower
    group.add(mesh);
    watchers.push({ mesh, size, base: mesh.position.y, phase: rand(0, 6), ease: rand(1.5, 3.5), tilt: rand(-0.25, 0.25) });
  }

  // --- the vessel web: soft red tubes from the eyes on the cone out to the
  //     eyes in the mist, and between them ---
  const { map: tissueMap, bumpMap: tissueBump } = makeTissueMaps();
  const vesselMat = new THREE.MeshPhysicalMaterial({
    map: tissueMap,
    bumpMap: tissueBump,
    bumpScale: 2.2,
    roughness: 0.38,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    emissive: 0x3a0306,
    emissiveIntensity: 0.5,
  });
  // the tissue pattern keeps the same scale along every vessel, whatever its length
  const tileAlong = (geo, length, radius) => {
    const k = length / (2 * Math.PI * radius * 2);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * k);
  };
  disposables.push(vesselMat);
  const coneEyes = (classified?.onCone ?? []).filter((c) => c.keep !== false).map((c) => c.pos);
  const vessels = [];
  const addVessel = (a, b, thick = 0.022) => {
    if (!a || !b) return;
    // keep the web clear of where the visitor arrives
    if (spawn) {
      const head = _tmp.set(spawn.x, floorY + 1.5, spawn.z);
      const m = a.clone().lerp(b, 0.5);
      m.y -= Math.min(1.6, a.distanceTo(b) * 0.12);
      const n = new THREE.Vector3();
      if (closestOnSegment(head, a, m, n).distanceTo(head) < 2.2 || closestOnSegment(head, m, b, n).distanceTo(head) < 2.2) return;
    }
    const sag = Math.min(1.6, a.distanceTo(b) * 0.12);
    vessels.push({ a: a.clone(), b: b.clone(), sag, push: new THREE.Vector3(), mesh: null, snapped: 0, dirty: true, phase: rand(0, 6), r: thick });
  };
  const sortedWatchers = [...watchers];
  for (let i = 0; i < 18 && coneEyes.length; i++) {
    const from = coneEyes[Math.floor(Math.random() * coneEyes.length)];
    const to = sortedWatchers[(i * 7) % sortedWatchers.length]?.mesh.position;
    addVessel(from, to, rand(0.03, 0.042));
  }
  watchers.slice(0, 70).forEach((w, i, near70) => {
    let best = null;
    let bestD = Infinity;
    near70.forEach((o, j) => {
      if (j <= i) return;
      const d = o.mesh.position.distanceTo(w.mesh.position);
      if (d < bestD && d > 1.2) { bestD = d; best = o; }
    });
    if (best && bestD < 6 && Math.random() < 0.45) addVessel(w.mesh.position, best.mesh.position, rand(0.014, 0.024));
  });
  const curveFor = (v) => {
    const mid = v.a.clone().lerp(v.b, 0.5);
    mid.y -= v.sag;
    mid.add(v.push);
    return new THREE.CatmullRomCurve3([v.a, v.a.clone().lerp(mid, 0.6), mid, v.b.clone().lerp(mid, 0.6), v.b]);
  };
  const buildVessel = (v) => {
    if (v.mesh) { v.mesh.geometry.dispose(); group.remove(v.mesh); }
    const tension = THREE.MathUtils.clamp(v.push.length() / 1.1, 0, 1);
    const curve = curveFor(v);
    const radius = v.r * (1 - tension * 0.55);
    const geo = new THREE.TubeGeometry(curve, 32, radius, 8, false);
    tileAlong(geo, curve.getLength(), v.r);
    v.mesh = new THREE.Mesh(geo, vesselMat);
    group.add(v.mesh);
    v.dirty = false;
  };
  vessels.forEach(buildVessel);
  // once snapped, two loose ends shrink back toward their eyes and stay apart
  const buildSnapped = (v) => {
    if (v.mesh) { v.mesh.geometry.dispose(); group.remove(v.mesh); }
    const curve = curveFor(v);
    const k = Math.max(0.02, 0.42 * (1 - v.snapped));
    const half = (from, to) => new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(Array.from({ length: 6 }, (_, i) => {
        const t = from + (to - from) * (i / 5);
        const p = curve.getPoint(t);
        p.y -= Math.sin((i / 5) * Math.PI * 0.5) * 0.25 * v.snapped;
        return p;
      })), 10, v.r * 0.85, 8, false);
    const g1 = half(0, k);
    const g2 = half(1, 1 - k);
    const m = new THREE.Group();
    m.add(new THREE.Mesh(g1, vesselMat), new THREE.Mesh(g2, vesselMat));
    m.geometry = { dispose: () => { g1.dispose(); g2.dispose(); } };
    v.mesh = m;
    group.add(m);
  };

  // --- cameras: box cameras on poles and eyeball webcams on stands ---
  const camBodyMat = new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.6, metalness: 0.3 });
  const lensMat = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.05, metalness: 0.2 });
  const ledMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
  const eyeBallMat = eyeballMaterial();
  disposables.push(camBodyMat, lensMat, ledMat, eyeBallMat);
  const trackers = [];
  const placeCamera = (x, z, h) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, h, 8), camBodyMat);
    pole.position.set(x, floorY + h / 2, z);
    const head = new THREE.Group();
    head.position.set(x, floorY + h + 0.12, z);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.46), camBodyMat);
    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.03, 0.52), camBodyMat);
    hood.position.set(0, 0.115, -0.03);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.04, 20), lensMat);
    lens.rotation.x = Math.PI / 2;
    lens.position.z = 0.24;
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.015, 8, 6), ledMat);
    led.position.set(0.07, 0.06, 0.235);
    head.add(body, hood, lens, led);
    group.add(pole, head);
    trackers.push({ kind: 'cam', obj: head, led, lens, speed: rand(0.8, 1.6), on: true, wake: 0, alarm: 0 });
  };
  const placeWebcam = (x, z) => {
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.04, 24), camBodyMat);
    stand.position.set(x, floorY + 0.02, z);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 8), camBodyMat);
    neck.position.set(x, floorY + 0.27, z);
    const head = new THREE.Group();
    head.position.set(x, floorY + 0.72, z);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.16, 32, 20), eyeBallMat);
    ball.rotation.y = -Math.PI / 2; // texture's iris sits on +X; turn it to face +Z
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.014, 8, 40), camBodyMat);
    head.add(ball, rim);
    group.add(stand, neck, head);
    trackers.push({ kind: 'eye', obj: head, ball, speed: rand(1.5, 2.5) });
  };
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + rand(-0.2, 0.2);
    const r = rand(5, 11);
    const x = coneCentre.x + Math.cos(a) * r;
    const z = coneCentre.z + Math.sin(a) * r;
    if (inRoom(x, z)) placeCamera(x, z, rand(2.2, 3.6));
  }
  for (let i = 0; i < 5; i++) {
    const a = rand(0, Math.PI * 2);
    const r = rand(2.5, 8);
    const x = coneCentre.x + Math.cos(a) * r;
    const z = coneCentre.z + Math.sin(a) * r;
    if (inRoom(x, z)) placeWebcam(x, z);
  }

  // --- no edge: the floor runs on far past where the mist lets you see,
  //     and a soft limit well inside it keeps you from ever reaching its
  //     end. The same floor material, mapped at the same scale as hers. ---
  const FAR = 160;
  // the air wall: a ring a little beyond the last eyes, a floor you cannot
  // sink through and a ceiling under the mist's top. Well inside the floor's
  // far rim and deep in the mist, so it is never seen.
  const LIMIT = 26;
  const CEILING = 7.5;
  const span = Math.max(floorBox.max.x - floorBox.min.x, floorBox.max.z - floorBox.min.z);
  const farGeo = new THREE.CircleGeometry(FAR, 96);
  farGeo.rotateX(-Math.PI / 2);
  {
    const pos = farGeo.attributes.position;
    const uv = farGeo.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / span + 0.5, -pos.getZ(i) / span + 0.5);
  }
  const floorMat = Array.isArray(floor.material) ? floor.material[0] : floor.material;
  for (const key of ['map', 'normalMap', 'roughnessMap', 'aoMap', 'metalnessMap', 'bumpMap']) {
    // mirrored repeat: no seams where the tiles meet
    if (floorMat[key]) { floorMat[key].wrapS = floorMat[key].wrapT = THREE.MirroredRepeatWrapping; floorMat[key].needsUpdate = true; }
  }
  const farFloor = new THREE.Mesh(farGeo, floorMat);
  farFloor.name = 'p1-far-floor';
  farFloor.position.set(coneCentre.x, floorY - 0.02, coneCentre.z);
  farFloor.receiveShadow = true;
  group.add(farFloor);
  disposables.push(farGeo);

  // --- light: one cold light from above on the cone, the eyes catching it;
  //     a low red glow from the ring onto the wet floor ---
  const key = new THREE.SpotLight(0xd8e2f0, 120, 40, 0.5, 0.8, 1.3);
  key.position.set(coneCentre.x + 1.5, floorY + 16, coneCentre.z - 2);
  key.target.position.copy(coneCentre).setY(floorY + 1);
  const ember = new THREE.PointLight(0xc4141e, 6, 9, 1.6);
  ember.position.set(coneCentre.x, floorY + 0.5, coneCentre.z);
  group.add(key, key.target, ember);

  // --- "oxygen bottles like intubation tubes": clear tubes hanging down out
  //     of the mist, swaying, with air bubbles running down them; some end
  //     in a mask cup, some in an eye ---
  const tubeMat = new THREE.MeshPhysicalMaterial({
    color: 0xdfe8ee, roughness: 0.08, transparent: true, opacity: 0.32, clearcoat: 1, clearcoatRoughness: 0.03, depthWrite: false, side: THREE.DoubleSide,
  });
  const cupMat = new THREE.MeshPhysicalMaterial({ color: 0xe6eef2, roughness: 0.15, transparent: true, opacity: 0.5, clearcoat: 1, side: THREE.DoubleSide });
  const bubbleMat = new THREE.MeshBasicMaterial({ color: 0xf2f7fb, transparent: true, opacity: 0.7 });
  const bubbleGeo = new THREE.SphereGeometry(0.018, 8, 6);
  const cupGeo = new THREE.CylinderGeometry(0.06, 0.13, 0.14, 20, 1, true);
  const tipEyeGeo = new THREE.SphereGeometry(0.075, 24, 16);
  const tipEyeMat = eyeballMaterial();
  disposables.push(tubeMat, cupMat, bubbleMat, bubbleGeo, cupGeo, tipEyeGeo, tipEyeMat);
  const tubes = [];
  for (let tries = 0; tubes.length < 12 && tries < 400; tries++) {
    const a = rand(0, Math.PI * 2);
    const r = rand(2.2, 10);
    const x = coneCentre.x + Math.cos(a) * r;
    const z = coneCentre.z + Math.sin(a) * r;
    if (!inRoom(x, z)) continue;
    if (spawn && Math.hypot(x - spawn.x, z - spawn.z) < 1.8) continue;
    const top = new THREE.Vector3(x, floorY + 20, z);
    const endY = floorY + rand(1.6, 4.2);
    const tip = Math.random() < 0.75 ? new THREE.Mesh(cupGeo, cupMat) : new THREE.Mesh(tipEyeGeo, tipEyeMat);
    group.add(tip);
    const bubbles = Array.from({ length: 4 }, () => {
      const b = new THREE.Mesh(bubbleGeo, bubbleMat);
      group.add(b);
      return { mesh: b, s: Math.random() };
    });
    tubes.push({ top, endY, len: top.y - endY, phase: rand(0, 6), swing: rand(0.25, 0.6), speed: rand(0.25, 0.45), radius: rand(0.035, 0.05), tip, bubbles, mesh: null, curve: null });
  }
  const tubeCurve = (tb) => {
    const pts = [];
    for (let i = 0; i <= 6; i++) {
      const k = i / 6;
      // a hanging tube swings most at its free end
      const sway = Math.pow(k, 1.6) * tb.swing;
      pts.push(new THREE.Vector3(
        tb.top.x + Math.sin(t * tb.speed + tb.phase) * sway,
        tb.top.y - tb.len * k,
        tb.top.z + Math.cos(t * tb.speed * 0.8 + tb.phase) * sway * 0.7,
      ));
    }
    return new THREE.CatmullRomCurve3(pts);
  };
  const updateTubes = (delta) => {
    tubes.forEach((tb) => {
      tb.curve = tubeCurve(tb);
      if (tb.mesh) tb.mesh.geometry.dispose();
      const geo = new THREE.TubeGeometry(tb.curve, 24, tb.radius, 8, false);
      if (tb.mesh) tb.mesh.geometry = geo;
      else { tb.mesh = new THREE.Mesh(geo, tubeMat); tb.mesh.renderOrder = 2; group.add(tb.mesh); }
      const end = tb.curve.getPoint(1);
      const dir = tb.curve.getTangent(1);
      tb.tip.position.copy(end).addScaledVector(dir, 0.06);
      if (tb.tip.geometry === cupGeo) tb.tip.quaternion.setFromUnitVectors(_tmp.set(0, -1, 0), dir);
      else { lookObj.position.copy(tb.tip.position); lookObj.updateMatrixWorld(); lookObj.lookAt(eyePos); lookObj.rotateY(-Math.PI / 2); tb.tip.quaternion.copy(lookObj.quaternion); }
      tb.bubbles.forEach((bb) => {
        bb.s = (bb.s + delta * 0.09) % 1;
        bb.mesh.position.copy(tb.curve.getPoint(bb.s));
      });
    });
  };

  // --- "blurry, like wearing glasses": on screen only, when you stand still
  //     the edges of your sight go soft; moving clears them. (Not in the
  //     headset, where blur makes people dizzy; the headset never shows it.)
  const haze = document.createElement('div');
  haze.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:1;opacity:0;'
    + 'backdrop-filter:blur(5px);-webkit-backdrop-filter:blur(5px);'
    + '-webkit-mask-image:radial-gradient(ellipse 62% 58% at 50% 50%, transparent 45%, #000 100%);'
    + 'mask-image:radial-gradient(ellipse 62% 58% at 50% 50%, transparent 45%, #000 100%);'
    + 'transition:opacity .2s linear';
  document.body.appendChild(haze);
  disposables.push({ dispose: () => haze.remove() });
  const lastPos = new THREE.Vector3(Infinity, 0, 0);
  let still = 0;
  let hazeLevel = 0;

  // --- drifting veils of mist among the eyes, so some are only half seen ---
  const veilTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    for (let i = 0; i < 14; i++) {
      const x = 64 + (Math.random() - 0.5) * 50;
      const y = 64 + (Math.random() - 0.5) * 30;
      const r = 18 + Math.random() * 30;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(255,255,255,0.32)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  })();
  disposables.push(veilTex);
  const veils = [];
  for (let i = 0; i < 46; i++) {
    const mat = new THREE.SpriteMaterial({ map: veilTex, color: 0x9aa0a8, transparent: true, opacity: rand(0.35, 0.7), depthWrite: false, fog: true });
    const sp = new THREE.Sprite(mat);
    const w = rand(2.5, 7);
    sp.scale.set(w, w * rand(0.45, 0.7), 1);
    const a = rand(0, Math.PI * 2);
    const r = Math.sqrt(rand(0, 1)) * 20 + 2;
    veils.push({ sp, a, r, y: floorY + rand(0.6, 6), w: rand(-0.02, 0.02), bob: rand(0, 6) });
    group.add(sp);
    disposables.push(mat);
  }

  // --- clicking an eye: it swells, and then for a moment there is nothing
  //     around you but eyes ---
  const WALL = 2.3;
  const wall = new THREE.Group();
  wall.visible = false;
  const wallBackMat = new THREE.MeshBasicMaterial({ color: 0x2a2c30, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false });
  const wallBack = new THREE.Mesh(new THREE.SphereGeometry(WALL + 0.3, 24, 16), wallBackMat);
  wallBack.renderOrder = 1000;
  wall.add(wallBack);
  disposables.push(wallBackMat, wallBack.geometry);
  const wallMats = paperEyes.map((m) => {
    const mm = m.clone();
    mm.transparent = true;
    mm.opacity = 0;
    mm.depthTest = false;
    mm.depthWrite = false;
    mm.fog = false;
    mm.side = THREE.DoubleSide;
    disposables.push(mm);
    return mm;
  });
  const wallEyes = [];
  {
    const N = 330;
    const per = Math.ceil(N / wallMats.length);
    wallMats.forEach((mat, k) => {
      const inst = new THREE.InstancedMesh(eyeGeo, mat, per);
      inst.renderOrder = 1001;
      inst.frustumCulled = false;
      wall.add(inst);
      for (let j = 0; j < per; j++) {
        const i = k * per + j;
        // spread evenly over a sphere round the head
        const yv = 1 - ((i + 0.5) / (per * wallMats.length)) * 2;
        const rr = Math.sqrt(1 - yv * yv);
        const th = i * 2.39996;
        const dir = new THREE.Vector3(Math.cos(th) * rr, yv, Math.sin(th) * rr);
        wallEyes.push({ inst, j, dir, size: rand(0.26, 0.72), blink: rand(2.5, 6), phase: rand(0, 6), roll: rand(-0.3, 0.3) });
      }
    });
  }
  group.add(wall);
  let stare = null; // { t, target, base } while a clicked eye takes over
  const wallM = new THREE.Matrix4();
  const wallQ = new THREE.Quaternion();
  const wallS = new THREE.Vector3();
  const wallP = new THREE.Vector3();
  const updateWall = (dt) => {
    if (!stare) return;
    stare.t = stare.hold ?? stare.t + dt;
    const T = stare.t;
    // 0-0.8 s the eye swells; 0.8-1.6 the eyes close in; hold; 5.6-6.8 they go
    const swell = T < 0.8 ? T / 0.8 : T < 5.6 ? 1 : Math.max(0, 1 - (T - 5.6) / 1.2);
    stare.setBoost(1 + 1.8 * swell * swell);
    const fade = T < 0.8 ? 0 : T < 1.6 ? (T - 0.8) / 0.8 : T < 5.6 ? 1 : Math.max(0, 1 - (T - 5.6) / 1.0);
    wall.visible = fade > 0;
    wallBackMat.opacity = fade * 0.92;
    wallMats.forEach((m) => { m.opacity = fade; });
    if (wall.visible) {
      wall.position.copy(eyePos);
      wallEyes.forEach((e) => {
        wallP.copy(e.dir).multiplyScalar(WALL * (1.12 - 0.12 * fade));
        lookObj.position.copy(wallP);
        lookObj.updateMatrixWorld();
        lookObj.lookAt(0, 0, 0);
        lookObj.rotateZ(e.roll);
        const open = 1 - Math.pow(Math.max(0, Math.sin(T * (6.28 / e.blink) + e.phase)), 40); // a blink now and then
        wallS.set(e.size, e.size * 0.85 * Math.max(0.05, open), e.size);
        wallM.compose(wallP, lookObj.quaternion, wallS);
        e.inst.setMatrixAt(e.j, wallM);
      });
      wall.children.forEach((c) => { if (c.isInstancedMesh) c.instanceMatrix.needsUpdate = true; });
    }
    if (T > 6.8) { stare.setBoost(1); stare = null; wall.visible = false; }
  };

  // what can be clicked: the eyeballs (on the cone, on the webcams, at the
  // tube ends) and the box cameras
  const clickRay = new THREE.Raycaster();
  clickRay.far = 40;
  const MESH_RAYCAST = THREE.Mesh.prototype.raycast;
  const INST_RAYCAST = THREE.InstancedMesh.prototype.raycast;
  const pick = (ray) => {
    clickRay.ray.copy(ray);
    const hits = [];
    const test = (mesh, fn, info) => {
      const before = hits.length;
      mesh.updateMatrixWorld();
      fn.call(mesh, clickRay, hits);
      for (let i = before; i < hits.length; i++) hits[i].info = info;
    };
    trackers.forEach((c) => {
      if (c.kind === 'eye') test(c.ball, MESH_RAYCAST, { kind: 'eye', obj: c.obj });
      else c.obj.children.forEach((m) => test(m, MESH_RAYCAST, { kind: 'cam', cam: c }));
    });
    tubes.forEach((tb) => { if (tb.tip.geometry === tipEyeGeo) test(tb.tip, MESH_RAYCAST, { kind: 'eye', obj: tb.tip }); });
    if (eyeField) test(eyeField, INST_RAYCAST, { kind: 'field' });
    hits.sort((a, b) => a.distance - b.distance);
    return hits[0] ?? null;
  };
  const switchCamera = (c) => {
    c.on = !c.on;
    if (c.on) {
      c.wake = 1.2; // snaps back to you, quickly
    } else {
      // the others notice: their lights flicker fast and they turn to you
      trackers.forEach((o) => { if (o.kind === 'cam' && o !== c && o.on) o.alarm = 1.8; });
    }
    c.lens.material = c.on ? lensMat : lensOffMat;
  };
  const lensOffMat = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.6, metalness: 0.1 });
  disposables.push(lensOffMat);

  // --- breathing mist ---
  const BASE_FOG = 0.072; // her feedback: the mist can be stronger, half hiding the eyes

  const eyePos = new THREE.Vector3();
  const near = new THREE.Vector3();
  const inv = new THREE.Matrix4();
  const lookM = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
  const lookObj = new THREE.Object3D();
  let t = 0;
  let scene = null;

  return {
    object3D: group,
    // testing: hold the eye-wall sequence at a given second
    debugHold(v) { if (stare) stare.hold = v; },
    // a click / tap / trigger: true if it landed on something here
    onSelect(ray) {
      const hit = pick(ray);
      if (!hit) return false;
      const info = hit.info;
      if (info.kind === 'cam') { switchCamera(info.cam); return true; }
      if (stare) return true;
      if (info.kind === 'field') {
        const e = eyeField.userData.eyes?.[hit.instanceId];
        if (!e || !e.scale) return false;
        stare = { t: 0, setBoost: (k) => { e.boost = k; } };
      } else {
        const o = info.obj;
        const base = o.scale.x;
        stare = { t: 0, setBoost: (k) => o.scale.setScalar(base * k) };
      }
      return true;
    },
    // the soft limit: past it you slide along an unseen circle
    resolveCollision(playerRig) {
      // judge by the head, not the rig: in the headset you can also walk
      // away from the rig in your room
      const head = lastPos.x === Infinity ? playerRig.position : lastPos;
      const offX = head.x - playerRig.position.x;
      const offZ = head.z - playerRig.position.z;
      const offY = head === playerRig.position ? 1.6 : head.y - playerRig.position.y;
      const dx = head.x - coneCentre.x;
      const dz = head.z - coneCentre.z;
      const d = Math.hypot(dx, dz);
      if (d > LIMIT) {
        playerRig.position.x = coneCentre.x + (dx / d) * LIMIT - offX;
        playerRig.position.z = coneCentre.z + (dz / d) * LIMIT - offZ;
        lastPos.x = coneCentre.x + (dx / d) * LIMIT;
        lastPos.z = coneCentre.z + (dz / d) * LIMIT;
      }
      // no flying up out of the mist, no sinking through the floor
      const eyeY = playerRig.position.y + offY;
      if (eyeY > floorY + CEILING) playerRig.position.y = floorY + CEILING - offY;
      else if (eyeY < floorY + 0.4) playerRig.position.y = floorY + 0.4 - offY;
    },
    update(delta, _raycaster, camera) {
      t += delta;
      if (!camera) return;
      camera.getWorldPosition(eyePos);
      // standing still slowly blurs the edges of sight; moving clears them
      const moved = lastPos.distanceTo(eyePos);
      lastPos.copy(eyePos);
      still = moved > 0.004 ? 0 : still + delta;
      const want = still > 1.5 ? Math.min(1, (still - 1.5) / 4) : 0;
      hazeLevel += (want - hazeLevel) * (1 - Math.exp(-(want > hazeLevel ? 1 : 6) * delta));
      haze.style.opacity = hazeLevel.toFixed(3);
      updateTubes(delta);
      if (!scene) { let p = group; while (p.parent) p = p.parent; scene = p; }

      // heavy, uneven breath: the mist closes in, eases, closes in again
      if (scene.fog?.isFogExp2) {
        const breath = Math.pow(Math.sin(t * (Math.PI * 2 / 6.5)) * 0.5 + 0.5, 2);
        scene.fog.density = BASE_FOG + breath * 0.034;
      }

      watchers.forEach((w) => {
        w.mesh.position.y = w.base + Math.sin(t * 0.4 + w.phase) * 0.08;
        // the paper turns to face you, a little loosely, as if hung on a thread
        lookObj.position.copy(w.mesh.position);
        lookObj.updateMatrixWorld();
        lookObj.lookAt(eyePos);
        lookObj.rotateZ(w.tilt + Math.sin(t * 0.7 + w.phase) * 0.06);
        w.mesh.quaternion.slerp(lookObj.quaternion, 1 - Math.exp(-w.ease * delta));
      });

      veils.forEach((v) => {
        const a = v.a + t * v.w;
        v.sp.position.set(coneCentre.x + Math.cos(a) * v.r, v.y + Math.sin(t * 0.15 + v.bob) * 0.3, coneCentre.z + Math.sin(a) * v.r);
      });
      updateWall(delta);

      trackers.forEach((c) => {
        if (c.kind === 'cam' && !c.on) {
          // switched off: the light goes out and it sags, looking at the floor
          c.led.visible = false;
          lookObj.position.set(0, 0, 0);
          lookObj.rotation.set(0.9, c.speed * 2, 0);
          c.obj.quaternion.slerp(lookObj.quaternion, 1 - Math.exp(-1.2 * delta));
          return;
        }
        c.wake = Math.max(0, (c.wake ?? 0) - delta);
        c.alarm = Math.max(0, (c.alarm ?? 0) - delta);
        lookM.lookAt(eyePos, c.obj.getWorldPosition(_tmp), UP);
        q.setFromRotationMatrix(lookM);
        if (c.obj.parent) {
          inv.extractRotation(c.obj.parent.matrixWorld);
          q.premultiply(new THREE.Quaternion().setFromRotationMatrix(inv).invert());
        }
        const urgency = c.wake > 0 || c.alarm > 0 ? 6 : 1;
        c.obj.quaternion.slerp(q, 1 - Math.exp(-c.speed * urgency * delta));
        if (c.led) c.led.visible = c.alarm > 0 ? Math.sin(t * 40) > 0 : Math.sin(t * 3 + c.speed * 5) > -0.2;
      });

      // the web: pushed aside where you walk into it; stretched too far, it snaps
      vessels.forEach((v) => {
        if (v.snapped > 0) {
          if (v.snapped < 1) { v.snapped = Math.min(1, v.snapped + delta * 1.4); buildSnapped(v); }
          return;
        }
        const mid = _tmp.copy(v.a).lerp(v.b, 0.5);
        mid.y -= v.sag;
        mid.add(v.push);
        let d = Infinity;
        const pts = [v.a, mid.clone(), v.b];
        for (let i = 0; i < 2; i++) {
          closestOnSegment(eyePos, pts[i], pts[i + 1], near);
          d = Math.min(d, near.distanceTo(eyePos));
        }
        const REACH = 0.55;
        if (d < REACH) {
          const away = near.copy(pts[1]).sub(eyePos);
          away.y *= 0.3;
          if (away.lengthSq() < 1e-6) away.set(0, -1, 0);
          v.push.addScaledVector(away.normalize(), (REACH - d) * 0.9);
          v.dirty = true;
        } else if (v.push.lengthSq() > 1e-5) {
          // elastic: it eases back when you step away
          v.push.multiplyScalar(Math.exp(-2.2 * delta));
          if (v.push.lengthSq() < 1e-5) v.push.set(0, 0, 0);
          v.dirty = true;
        }
        if (v.push.length() > 1.1) {
          v.snapped = 0.001;
          buildSnapped(v);
          return;
        }
        if (v.dirty) buildVessel(v);
      });
      vesselMat.emissiveIntensity = 0.45 + Math.sin(t * 2.2) * 0.25; // a slow pulse
      // none of this is ground: keep the headset's teleport ray from landing
      // on an eye, a vessel or a tube (new meshes appear as vessels rebuild)
      group.traverse(noRaycast);

    },
    dispose() {
      disposables.forEach((d) => d.dispose());
      // every geometry made here (cameras, stands, vessels, tubes)
      group.traverse((o) => o.geometry?.dispose?.());
    },
  };
}
