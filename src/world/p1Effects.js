import * as THREE from 'three';

// A hand-drawn "eyeball" texture (bloodshot sclera + iris + pupil), baked
// once and reused across every eye - matching the project's other
// procedural-canvas-texture props (portal glow, P7's wood floor).
let eyeballTexture = null;
function makeEyeballTexture() {
  if (eyeballTexture) return eyeballTexture;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = '#f2e6d8';
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(157, 0, 0, 0.35)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + i * 0.37;
    const r0 = size * 0.16;
    const r1 = size * 0.46;
    const wob = ((i % 3) - 1) * 0.25;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.quadraticCurveTo(
      cx + Math.cos(a + wob) * ((r0 + r1) / 2),
      cy + Math.sin(a + wob) * ((r0 + r1) / 2),
      cx + Math.cos(a) * r1,
      cy + Math.sin(a) * r1
    );
    ctx.stroke();
  }

  const irisR = size * 0.27;
  const irisGrad = ctx.createRadialGradient(cx, cy, irisR * 0.1, cx, cy, irisR);
  irisGrad.addColorStop(0, '#5a0a0a');
  irisGrad.addColorStop(0.55, '#8f1414');
  irisGrad.addColorStop(1, '#3a0505');
  ctx.fillStyle = irisGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, irisR, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * irisR * 0.25, cy + Math.sin(a) * irisR * 0.25);
    ctx.lineTo(cx + Math.cos(a) * irisR * 0.95, cy + Math.sin(a) * irisR * 0.95);
    ctx.stroke();
  }

  ctx.fillStyle = '#0a0505';
  ctx.beginPath();
  ctx.arc(cx, cy, irisR * 0.42, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.arc(cx - irisR * 0.32, cy - irisR * 0.32, irisR * 0.14, 0, Math.PI * 2);
  ctx.fill();

  eyeballTexture = new THREE.CanvasTexture(canvas);
  eyeballTexture.colorSpace = THREE.SRGBColorSpace;
  return eyeballTexture;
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
  const material = new THREE.MeshStandardMaterial({
    map: makeEyeballTexture(),
    roughness: 0.15,
    metalness: 0,
  });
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
  const eyes = onCone.map(({ obj, pos, radialDist, radius }) => {
    obj.visible = false;
    const outward =
      radialDist > 1e-4
        ? new THREE.Vector3(pos.x - axisX, 0, pos.z - axisZ).normalize()
        : new THREE.Vector3(1, 0, 0);
    const eyeRadius = Math.max(radius, 0.08);
    const position = pos.clone().addScaledVector(outward, eyeRadius * 0.5 + 0.05);

    return {
      position,
      outward,
      scale: eyeRadius,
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
      trackStrength: 0.35 + Math.random() * 0.55,
      maxSwivel: THREE.MathUtils.degToRad(28 + Math.random() * 22),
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
        const facingAmount = THREE.MathUtils.clamp(toTarget.dot(outward), 0, 1);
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
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      instanced.setMatrixAt(i, dummy.matrix);
    });
    instanced.instanceMatrix.needsUpdate = true;
  }

  applyFrame(0, 0, null);

  let t = 0;
  return {
    object3D: instanced,
    update(delta, _raycaster, _camera, gazeTarget) {
      t += delta;
      applyFrame(t, delta, gazeTarget);
    },
  };
}

// The same red shard material also clads a separate ground-level ring below
// the cone (see the apex-height cutoff above) - those shards are left alone
// by replaceConeShardsWithEyeballs and just sit there statically, so give
// them their own small tumble so the ring reads as restless rather than a
// frozen prop. "center" (the return-marker's own visual anchor) is
// deliberately excluded - it needs to stay still and in place.
export function createGroundRingTumble(root, classified) {
  const { onGround } = classified ?? classifyShards(root) ?? {};
  if (!onGround || onGround.length === 0) return null;

  const items = onGround.map(({ obj }) => ({
    obj,
    axis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
    speed: 0.5 + Math.random() * 1.6,
  }));

  return {
    update(delta) {
      items.forEach(({ obj, axis, speed }) => obj.rotateOnAxis(axis, speed * delta));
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
