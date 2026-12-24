import * as THREE from 'three';
import { makeGlowTexture } from './portal.js';

// P7-specific fixes/additions layered on top of the raw Unity export:
//  - the real walkable ground is a giant flat "Plane" (material "Material.001")
//    plus scattered "Ground"-material rocks; both get a light wood floor look.
//  - the "fog" material (used by 4 sphere props marking where Unity's
//    particle systems emit, per the shape module offsets in P7.unity) is
//    hidden - it's an emission *volume* placeholder, not a prop - and
//    replaced by createBubbleField's grounded, climbable "home" bubbles.
//  - the real Unity return-to-hub trigger is a small default-material
//    sphere floating in the air (mis-named "Cube" in the hierarchy); its
//    position is handed back to sceneManager so the portal marker sits
//    exactly where Unity put it.
//  - the tree ("Tree" material) comes apart into fine particles from its
//    branch tips inward while you look at it (see setupTreeDissolve).

function findMeshesByMaterialName(root, name) {
  const meshes = [];
  root.traverse((obj) => {
    if (obj.isMesh && obj.material && obj.material.name === name) meshes.push(obj);
  });
  return meshes;
}

let woodTexture = null;
function makeWoodFloorTexture() {
  if (woodTexture) return woodTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#dcc094';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const plankHeight = 64;
  for (let y = 0; y < canvas.height; y += plankHeight) {
    const tone = Math.random() * 18 - 9;
    ctx.fillStyle = `rgba(${161 + tone | 0}, ${123 + tone | 0}, ${79 + tone | 0}, 0.35)`;
    ctx.fillRect(0, y, canvas.width, plankHeight);

    ctx.strokeStyle = 'rgba(96, 68, 40, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();

    for (let g = 0; g < 5; g++) {
      const gy = y + 8 + Math.random() * (plankHeight - 16);
      ctx.strokeStyle = `rgba(120, 88, 52, ${0.06 + Math.random() * 0.1})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      for (let x = 0; x <= canvas.width; x += 24) ctx.lineTo(x, gy + (Math.random() - 0.5) * 5);
      ctx.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(60, 60); // the "Plane" ground is thousands of units across
  texture.colorSpace = THREE.SRGBColorSpace;
  woodTexture = texture;
  return texture;
}

// Applies the wood floor / hidden-volume / hidden-return-marker fixes, and
// measures the real ground height under `spawnPosition` (by raycasting
// straight down through the newly-wood-floored meshes) so createBubbleField
// and the collision hookup below know where "the ground" actually is.
export function applyP7Overrides(root, spawnPosition) {
  root.updateMatrixWorld(true);

  const groundMeshes = [
    ...findMeshesByMaterialName(root, 'Ground'),
    ...findMeshesByMaterialName(root, 'Material.001'),
  ];
  if (groundMeshes.length > 0) {
    const woodMaterial = new THREE.MeshStandardMaterial({
      map: makeWoodFloorTexture(),
      roughness: 0.7,
      metalness: 0,
    });
    woodMaterial.name = 'p7-wood-floor';
    groundMeshes.forEach((mesh) => {
      mesh.material = woodMaterial;
    });
  }

  let groundY = spawnPosition ? spawnPosition.y : 0;
  if (groundMeshes.length > 0) {
    const origin = new THREE.Vector3(spawnPosition?.x ?? 0, (spawnPosition?.y ?? 0) + 300, spawnPosition?.z ?? 0);
    const down = new THREE.Raycaster(origin, new THREE.Vector3(0, -1, 0), 0, 2000);
    const hits = down.intersectObjects(groundMeshes, false);
    if (hits.length > 0) groundY = hits[0].point.y;
  }

  const volumeMeshes = findMeshesByMaterialName(root, 'fog');
  volumeMeshes.forEach((mesh) => {
    mesh.visible = false;
  });

  let returnMarkerPosition = null;
  root.traverse((obj) => {
    if (!returnMarkerPosition && obj.isMesh && obj.name === 'Cube' && obj.material?.name === 'Default-Material') {
      obj.visible = false;
      returnMarkerPosition = obj.getWorldPosition(new THREE.Vector3());
    }
  });

  return { volumeMeshes, groundY, returnMarkerPosition };
}

// Grounded "home" bubbles: some standing alone, some clustered, sizes
// varied, resting on the real floor so they can be walked up onto (see
// resolveCollision) - a stand-in for people's isolated-but-visible spaces:
// transparent glass you can see through but not pass through.
export function createBubbleField(volumeMeshes, groundY) {
  if (!volumeMeshes || volumeMeshes.length === 0) return null;

  // Reuse the original particle-volume spheres only for their combined XZ
  // footprint (where Unity's designer actually placed interest points
  // across the scene) - not their height, which was up in the canopy.
  //
  // Split that footprint into a handful of regions and give each region a
  // distinct character - most are "sparse": just one or two huge, isolated
  // bubbles with nothing else nearby; the rest are "dense": a tight cluster
  // of smaller ones - instead of one uniform density everywhere.
  const footprintBox = new THREE.Box3();
  volumeMeshes.forEach((mesh) => footprintBox.union(new THREE.Box3().setFromObject(mesh)));
  const minX = footprintBox.min.x;
  const maxX = footprintBox.max.x;
  const minZ = footprintBox.min.z;
  const maxZ = footprintBox.max.z;

  const REGION_COLS = 3;
  const REGION_ROWS = 2;
  const regionW = (maxX - minX) / REGION_COLS;
  const regionD = (maxZ - minZ) / REGION_ROWS;

  const bubbles = [];
  for (let row = 0; row < REGION_ROWS; row++) {
    for (let col = 0; col < REGION_COLS; col++) {
      const rx0 = minX + regionW * col;
      const rz0 = minZ + regionD * row;
      const isDense = Math.random() < 0.35;

      if (isDense) {
        const clusterCenterX = rx0 + regionW * (0.25 + Math.random() * 0.5);
        const clusterCenterZ = rz0 + regionD * (0.25 + Math.random() * 0.5);
        const clusterSize = 6 + Math.floor(Math.random() * 6); // 6-11 packed together
        for (let i = 0; i < clusterSize; i++) {
          const radius = 0.7 + Math.random() * 1.6;
          const angle = Math.random() * Math.PI * 2;
          const dist = Math.random() * 3.2;
          bubbles.push({
            baseX: clusterCenterX + Math.cos(angle) * dist,
            baseZ: clusterCenterZ + Math.sin(angle) * dist,
            baseY: groundY + radius - 0.05,
            radius,
            phase: Math.random() * Math.PI * 2,
            speed: 0.5 + Math.random() * 0.4,
          });
        }
      } else {
        const giantCount = 1 + Math.floor(Math.random() * 2); // 1-2, far apart, alone
        for (let i = 0; i < giantCount; i++) {
          const radius = 3.5 + Math.random() * 3.2;
          const gx = rx0 + regionW * (0.2 + Math.random() * 0.6);
          const gz = rz0 + regionD * (0.2 + Math.random() * 0.6);
          bubbles.push({
            baseX: gx,
            baseZ: gz,
            baseY: groundY + radius - 0.05,
            radius,
            phase: Math.random() * Math.PI * 2,
            speed: 0.5 + Math.random() * 0.4,
          });
        }
      }
    }
  }

  const geometry = new THREE.SphereGeometry(1, 24, 18);
  const material = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.26,
    roughness: 0.05,
    metalness: 0,
    transmission: 0.88,
    thickness: 1.2,
    iridescence: 1,
    iridescenceIOR: 1.3,
    iridescenceThicknessRange: [100, 400],
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  material.name = 'p7-bubble';

  const count = bubbles.length;
  const instanced = new THREE.InstancedMesh(geometry, material, count);
  instanced.name = 'p7-bubble-field';
  instanced.renderOrder = 10;
  instanced.frustumCulled = false;

  const currentY = new Float32Array(count);
  const dummy = new THREE.Object3D();
  function writeInstance(i) {
    dummy.position.set(bubbles[i].baseX, currentY[i], bubbles[i].baseZ);
    dummy.scale.setScalar(bubbles[i].radius);
    dummy.updateMatrix();
    instanced.setMatrixAt(i, dummy.matrix);
  }
  for (let i = 0; i < count; i++) {
    currentY[i] = bubbles[i].baseY;
    writeInstance(i);
  }
  instanced.instanceMatrix.needsUpdate = true;

  let elapsed = 0;
  function update(delta) {
    elapsed += delta;
    for (let i = 0; i < count; i++) {
      const bob = Math.sin(elapsed * bubbles[i].speed + bubbles[i].phase) * 0.05 * bubbles[i].radius;
      currentY[i] = bubbles[i].baseY + bob;
      writeInstance(i);
    }
    instanced.instanceMatrix.needsUpdate = true;
  }

  // Keeps the player from sinking through the floor and lets them walk up
  // onto whichever bubble they're standing over (their curved top acts like
  // a little hill) - there's no general physics engine here, so this is a
  // simple "stand on the highest surface under your feet" height clamp
  // rather than full collision (you can still fly straight into their
  // sides, but you can't clip down through the floor or a bubble's top).
  function resolveCollision(playerRig) {
    const px = playerRig.position.x;
    const pz = playerRig.position.z;
    let target = groundY + 0.05;
    for (let i = 0; i < count; i++) {
      const dx = px - bubbles[i].baseX;
      const dz = pz - bubbles[i].baseZ;
      const r = bubbles[i].radius;
      const distSq = dx * dx + dz * dz;
      if (distSq < r * r) {
        const top = currentY[i] + Math.sqrt(Math.max(r * r - distSq, 0));
        if (top > target) target = top;
      }
    }
    if (playerRig.position.y < target) {
      playerRig.position.y = target;
    }
  }

  function dispose() {
    geometry.dispose();
    material.dispose();
  }

  return { object3D: instanced, update, resolveCollision, dispose };
}

// The tree and its dissolve, reworked twice from P7's own feedback (23 Dec):
//  - it stands in its own colours until it is touched: pointed at with the
//    mouse, a finger or a headset controller;
//  - while touched it first slowly goes misty and see-through, then comes
//    apart from the branch tips inward, gradually, each piece turning into
//    particles where it was; the trunk and lowest main branches stay solid;
//  - the particles form a large, visible cloud around the tree that winds
//    and drifts like the original animation, but much finer: sizes vary,
//    most of them small;
//  - 新绿, "the first tender green of buds after spring rain", is the colour
//    of the particles and of the edge where the branches come apart.
// Let go and it all slowly gathers back into the tree.
// Particles move entirely in the shader (no per-frame loop over them).
const BUD_GREEN = new THREE.Color(0xb4e86a);
const CUT = 0.78; // fully dissolved, the outer 78% of each tree (by reach) is particles
const VEIL_END = 0.3; // first 30% of the progress: the tree goes misty, nothing comes apart yet

export function setupTreeDissolve(root, getPointerRays = () => []) {
  const treeMeshes = findMeshesByMaterialName(root, 'Tree');
  if (treeMeshes.length === 0) return null;

  // "tip": how far out along its tree each vertex is, by rank (0 at the
  // base of the trunk, 1 at the farthest tips), so the dissolve eats into
  // every tree at an even pace whatever shape its branches spread in.
  root.updateMatrixWorld(true);
  const samples = [];
  const v = new THREE.Vector3();
  treeMeshes.forEach((mesh) => {
    const geo = mesh.geometry = mesh.geometry.clone();
    const pos = geo.attributes.position;
    const box = new THREE.Box3().setFromObject(mesh);
    const base = new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
    const world = new Float32Array(pos.count * 3);
    const dist = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      world.set([v.x, v.y, v.z], i * 3);
      dist[i] = v.distanceTo(base);
    }
    const order = Array.from(dist.keys()).sort((x, y) => dist[x] - dist[y]);
    const tip = new Float32Array(pos.count);
    order.forEach((vi, rank) => { tip[vi] = rank / Math.max(1, pos.count - 1); });
    geo.setAttribute('tip', new THREE.BufferAttribute(tip, 1));
    const step = Math.max(1, Math.floor(pos.count / 16000));
    for (let i = 0; i < pos.count; i += step) {
      if (tip[i] < 1 - CUT - 0.02) continue;
      samples.push({ x: world[i * 3], y: world[i * 3 + 1], z: world[i * 3 + 2], tip: tip[i], bx: base.x, by: base.y, bz: base.z });
    }
  });

  const uniforms = {
    uCut: { value: 1.2 }, // tip level above which the tree is gone (>1: nothing gone)
    uVeil: { value: 0 }, // 0 its own colours .. 1 misty and see-through
    uBud: { value: BUD_GREEN.clone() },
    uMist: { value: new THREE.Color(0xd3dce6) },
    uTime: { value: 0 },
  };

  // --- the tree ---
  const treeMaterial = treeMeshes[0].material.clone();
  treeMaterial.name = 'p7-tree-dissolving';
  treeMaterial.transparent = true;
  treeMaterial.opacity = 1;
  treeMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uCut: uniforms.uCut, uVeil: uniforms.uVeil, uBud: uniforms.uBud, uMist: uniforms.uMist });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float tip;\nvarying float vTip;\nvarying vec3 vTreeWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvTip = tip;\nvTreeWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uCut;
uniform float uVeil;
uniform vec3 uBud;
uniform vec3 uMist;
varying float vTip;
varying vec3 vTreeWorld;
float treeHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float treeNoise(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(treeHash(i), treeHash(i + vec3(1, 0, 0)), f.x), mix(treeHash(i + vec3(0, 1, 0)), treeHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(treeHash(i + vec3(0, 0, 1)), treeHash(i + vec3(1, 0, 1)), f.x), mix(treeHash(i + vec3(0, 1, 1)), treeHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  float grain = treeNoise(vTreeWorld * 0.9) * 0.07 + treeNoise(vTreeWorld * 4.0) * 0.025;
  float edge = uCut - (vTip + grain);
  if (edge < 0.0) discard;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += uBud * (1.0 - smoothstep(0.0, 0.03, edge)) * step(uCut, 1.0) * 1.2;`)
      .replace('#include <opaque_fragment>', `
  // going misty: the sky's colour seeps in and the tree thins to see-through
  outgoingLight = mix(outgoingLight, uMist * 0.8, uVeil * 0.3);
  diffuseColor.a *= 1.0 - uVeil * 0.28;
  #include <opaque_fragment>`);
  };
  treeMaterial.customProgramCacheKey = () => 'p7-tree-veil-dissolve';
  treeMeshes.forEach((mesh) => { mesh.material = treeMaterial; });

  // --- the particles ---
  const COUNT = Math.min(70000, samples.length * 5) || 1;
  const pos = new Float32Array(COUNT * 3);
  const tipA = new Float32Array(COUNT);
  const axis = new Float32Array(COUNT * 3); // the tree's base: they wind around its vertical axis
  const seed = new Float32Array(COUNT);
  const size = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    const sm = samples[Math.floor(Math.random() * samples.length)];
    pos.set([sm.x + (Math.random() - 0.5) * 0.3, sm.y + (Math.random() - 0.5) * 0.3, sm.z + (Math.random() - 0.5) * 0.3], i * 3);
    tipA[i] = sm.tip;
    axis.set([sm.bx, sm.by, sm.bz], i * 3);
    seed[i] = Math.random();
    // mostly small, a few larger: a steep falloff
    size[i] = 0.06 + Math.pow(Math.random(), 4) * 0.42;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('tip', new THREE.BufferAttribute(tipA, 1));
  geometry.setAttribute('axis', new THREE.BufferAttribute(axis, 3));
  geometry.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  geometry.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const particleMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uCut: uniforms.uCut,
      uTime: uniforms.uTime,
      uTwist: { value: 0 },
      uColor: { value: BUD_GREEN.clone() },
      uScale: { value: 600 },
    },
    vertexShader: `
      attribute float tip;
      attribute vec3 axis;
      attribute float seed;
      attribute float size;
      uniform float uCut;
      uniform float uTime;
      uniform float uTwist;
      uniform float uScale;
      varying float vAlpha;
      void main() {
        float gone = tip - uCut;
        float life = clamp(gone / 0.25, 0.0, 1.0);
        vec3 p = position;
        if (gone > 0.0) {
          // out from the tree's axis, a little up, and wound round it
          vec3 rel = p - axis;
          float r = length(rel.xz);
          float a = atan(rel.z, rel.x);
          float side = seed < 0.5 ? -1.0 : 1.0;
          a += side * (0.25 + seed * 0.5) * life + side * uTwist * (0.4 + seed * 0.6);
          r *= 1.0 + life * (0.25 + seed * 0.75);
          rel = vec3(cos(a) * r, rel.y * (1.0 + life * 0.25) + life * (0.8 + seed * 3.5), sin(a) * r);
          p = axis + rel;
          // an airy drift
          p += vec3(sin(uTime * (0.3 + seed * 0.3) + seed * 40.0), sin(uTime * (0.25 + seed * 0.2) + seed * 17.0), cos(uTime * (0.28 + seed * 0.3) + seed * 29.0)) * 0.6 * life;
        }
        vAlpha = gone > 0.0 ? smoothstep(0.0, 0.08, life) * (0.75 + 0.25 * fract(seed * 7.3)) : 0.0;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = max(1.2, size * uScale / -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    // Each mote is a small lit bead, not a flat dot: a shaded sphere (light
    // from above, a white glint, a glowing core) inside a soft halo, so it
    // stands out in depth against the clouds instead of blending into them.
    fragmentShader: `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.001) discard;
        vec2 c = gl_PointCoord * 2.0 - 1.0;
        c.y = -c.y;
        float r = length(c);
        if (r > 1.0) discard;
        const float CORE = 0.6;
        vec3 col;
        float a;
        if (r < CORE) {
          vec2 q = c / CORE;
          vec3 n = vec3(q, sqrt(max(0.0, 1.0 - dot(q, q))));
          vec3 L = normalize(vec3(-0.45, 0.65, 0.6));
          float diff = max(dot(n, L), 0.0);
          float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 28.0);
          float glow = pow(n.z, 1.5);
          // a darker rim gives the bead an edge against bright sky
          col = uColor * (0.42 + 0.55 * diff) + vec3(0.9, 1.0, 0.8) * 0.28 * pow(glow, 3.0) + uColor * 0.3 * glow + vec3(1.0) * spec * 0.9;
          col *= mix(0.62, 1.0, smoothstep(0.0, 0.35, n.z));
          a = vAlpha;
        } else {
          // the halo around it
          float h = 1.0 - smoothstep(CORE, 1.0, r);
          col = uColor * 1.15;
          a = h * h * 0.7 * vAlpha;
        }
        gl_FragColor = vec4(min(col, vec3(1.0)), a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending, // tinted, not added: added light vanishes against the bright sky
  });
  const burst = new THREE.Points(geometry, particleMaterial);
  burst.name = 'p7-tree-burst';
  burst.frustumCulled = false;

  const rc = new THREE.Raycaster();
  let progress = 0; // 0 untouched .. 1 misty and dissolved as far as it goes
  let twist = 0;
  let elapsed = 0;

  function touched() {
    for (const ray of getPointerRays()) {
      rc.ray.copy(ray);
      if (rc.intersectObjects(treeMeshes, false).length > 0) return true;
    }
    return false;
  }

  function update(delta, raycaster, camera) {
    elapsed += delta;
    uniforms.uTime.value = elapsed;
    rc.camera = camera;
    const on = touched();
    // touched: ~5 s to go misty, then ~13 s to come apart; let go: ~20 s back
    const before = progress;
    progress = THREE.MathUtils.clamp(progress + (on ? delta / 18 : -delta / 20), 0, 1);
    if (typeof effect.force === 'number') progress = effect.force; // for checking the look at a given stage
    const veil = THREE.MathUtils.smoothstep(progress, 0, VEIL_END);
    const apart = THREE.MathUtils.clamp((progress - VEIL_END) / (1 - VEIL_END), 0, 1);
    const eased = apart * apart * (3 - 2 * apart);
    uniforms.uVeil.value = veil;
    uniforms.uCut.value = apart <= 0 ? 1.2 : 1.02 - eased * CUT;
    // the cloud winds while it is changing, and settles when it stops
    twist = THREE.MathUtils.damp(twist, progress !== before ? (on ? 1 : -1) : 0, 1.5, delta);
    particleMaterial.uniforms.uTwist.value += twist * delta * 0.25;
    particleMaterial.uniforms.uScale.value = (camera.isArrayCamera ? 1600 : window.innerHeight) * 0.9;
    treeMaterial.depthWrite = veil < 0.5;
  }

  function dispose() {
    treeMaterial.dispose();
    geometry.dispose();
    particleMaterial.dispose();
  }

  const effect = { object3D: burst, update, dispose, force: null };
  return effect;
}

// Falling rain, kept centered on the camera each frame (P7's content spans
// 100+ units, so a fixed-position rain volume would only cover a small
// corner of it) - streaks recycle from the top once they fall past the
// bottom of the local volume, independent of how far the player has walked.
export function createRain() {
  const count = 2200;
  const radius = 32;
  const topY = 18;
  const bottomY = -14;
  const streakLength = 0.55;

  const positions = new Float32Array(count * 2 * 3);
  const fallSpeed = new Float32Array(count);
  const currentY = new Float32Array(count);
  const offsetX = new Float32Array(count);
  const offsetZ = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    offsetX[i] = (Math.random() - 0.5) * radius * 2;
    offsetZ[i] = (Math.random() - 0.5) * radius * 2;
    currentY[i] = topY - Math.random() * (topY - bottomY);
    fallSpeed[i] = 13 + Math.random() * 9;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const material = new THREE.LineBasicMaterial({
    color: 0xcfe3f0,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
  });
  const rain = new THREE.LineSegments(geometry, material);
  rain.name = 'p7-rain';
  rain.frustumCulled = false;

  function writeVertex(i) {
    const idx = i * 6;
    const x = offsetX[i];
    const z = offsetZ[i];
    const y = currentY[i];
    const posArr = geometry.attributes.position.array;
    posArr[idx] = x;
    posArr[idx + 1] = y;
    posArr[idx + 2] = z;
    posArr[idx + 3] = x;
    posArr[idx + 4] = y - streakLength;
    posArr[idx + 5] = z;
  }
  for (let i = 0; i < count; i++) writeVertex(i);
  geometry.attributes.position.needsUpdate = true;

  const followPos = new THREE.Vector3();
  function update(delta, raycaster, camera) {
    for (let i = 0; i < count; i++) {
      currentY[i] -= fallSpeed[i] * delta;
      if (currentY[i] < bottomY) {
        currentY[i] = topY;
        offsetX[i] = (Math.random() - 0.5) * radius * 2;
        offsetZ[i] = (Math.random() - 0.5) * radius * 2;
      }
      writeVertex(i);
    }
    geometry.attributes.position.needsUpdate = true;

    if (camera) {
      camera.getWorldPosition(followPos);
      rain.position.set(followPos.x, followPos.y, followPos.z);
    }
  }

  function dispose() {
    geometry.dispose();
    material.dispose();
  }

  return { object3D: rain, update, dispose };
}
