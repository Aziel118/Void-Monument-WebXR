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
//  - the tree ("Tree" material) dissolves into particles under the
//    crosshair - the original project had a stub TreeDissolveEffect.cs with
//    no implementation, so this recreates the intended effect from scratch.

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

// Crosshair-hover interaction: while the player is looking at the tree, it
// fades out while a burst of particles fades in to take its place, then
// reverses when they look away - reusing the same crosshair-raycast idiom
// as the portal "look at it to select" interaction, just continuous instead
// of click-triggered.
export function setupTreeDissolve(root) {
  const treeMeshes = findMeshesByMaterialName(root, 'Tree');
  if (treeMeshes.length === 0) return null;

  const sharedMaterial = treeMeshes[0].material.clone();
  sharedMaterial.transparent = true;
  sharedMaterial.opacity = 1;
  sharedMaterial.name = 'p7-tree-dissolving';
  treeMeshes.forEach((mesh) => {
    mesh.material = sharedMaterial;
  });

  const box = new THREE.Box3();
  treeMeshes.forEach((mesh) => box.union(new THREE.Box3().setFromObject(mesh)));
  const center = box.getCenter(new THREE.Vector3());

  // Sample real vertex positions (world space) instead of filling the
  // bounding box at random, so the burst traces the tree's actual branching
  // silhouette - then push each sample outward from the tree's center by a
  // *randomized* amount (not one fixed shell) so the result reads as a
  // voluminous particle mass wrapping the tree, not a thin, gappy outline.
  const MAX_SAMPLES_PER_MESH = 9000;
  const samplePoints = [];
  const v = new THREE.Vector3();
  treeMeshes.forEach((mesh) => {
    mesh.updateWorldMatrix(true, false);
    const posAttr = mesh.geometry.attributes.position;
    const step = Math.max(1, Math.floor(posAttr.count / MAX_SAMPLES_PER_MESH));
    for (let i = 0; i < posAttr.count; i += step) {
      v.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
      samplePoints.push(v.clone());
    }
  });

  // Dense and voluminous enough that hovering the tree reads as "packed
  // with particles", not a sparse haze you can see through to empty air.
  const count = Math.min(26000, samplePoints.length * 3) || 1;
  const basePositions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const driftSpeeds = new Float32Array(count);
  // Cylindrical coordinates (around the tree's vertical axis) so the
  // dissolve can wind particles around that axis as they peel off, instead
  // of just fading/wobbling in place.
  const baseRadius = new Float32Array(count);
  const baseAngle = new Float32Array(count);
  const baseHeight = new Float32Array(count);
  const spiralDir = new Float32Array(count);
  const spiralAmount = new Float32Array(count);
  // How far each *source* vertex sits from the tree's center, used below to
  // stagger the reveal so branch tips (the farthest points) turn to
  // particles first and the wave of dissolve works inward toward the trunk.
  const revealAt = new Float32Array(count);

  let maxDist = 0.001;
  const distFromCenter = samplePoints.map((p) => p.distanceTo(center));
  distFromCenter.forEach((d) => {
    if (d > maxDist) maxDist = d;
  });

  const REVEAL_SPAN = 0.8; // stagger reveal across the first 80% of the dissolve; last 20% is settle/spread
  for (let i = 0; i < count; i++) {
    const sourceIndex = Math.floor(Math.random() * samplePoints.length);
    const source = samplePoints[sourceIndex] || center;
    // A modest, uniform expansion once fully dissolved keeps the particle
    // cloud clearly tree-shaped (not scattered into a shapeless haze) while
    // still visibly reaching further out into the surrounding space than
    // the original branch surface did.
    const expansion = 1.05 + Math.random() * 0.4;
    const p = source.clone().sub(center).multiplyScalar(expansion).add(center);
    basePositions[i * 3] = p.x;
    basePositions[i * 3 + 1] = p.y;
    basePositions[i * 3 + 2] = p.z;
    phases[i] = Math.random() * Math.PI * 2;
    driftSpeeds[i] = 0.4 + Math.random() * 0.5;

    const dx = p.x - center.x;
    const dz = p.z - center.z;
    baseRadius[i] = Math.sqrt(dx * dx + dz * dz);
    baseAngle[i] = Math.atan2(dz, dx);
    baseHeight[i] = p.y;
    spiralDir[i] = Math.random() < 0.5 ? 1 : -1;
    spiralAmount[i] = 0.5 + Math.random() * 0.9; // transient winding while actively dissolving

    const tipFactor = THREE.MathUtils.clamp((distFromCenter[sourceIndex] || 0) / maxDist, 0, 1);
    revealAt[i] = (1 - tipFactor) * REVEAL_SPAN + (Math.random() - 0.5) * 0.05; // small per-particle jitter, not a hard front
  }
  const positions = basePositions.slice();
  const colors = new Float32Array(count * 3); // used purely as a per-particle brightness/visibility multiplier
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const burstMaterial = new THREE.PointsMaterial({
    size: 0.55,
    map: makeGlowTexture(),
    color: 0x4ade80, // fresh green
    vertexColors: true, // per-particle visibility below rides on this (additive blending: black = invisible)
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const burst = new THREE.Points(geometry, burstMaterial);
  burst.name = 'p7-tree-burst';
  burst.frustumCulled = false;

  const screenCenter = new THREE.Vector2(0, 0);
  let dissolve = 0;
  let targetDissolve = 0;
  let twistEnergy = 0; // rises while dissolve is actively changing, decays once it settles
  let elapsed = 0;
  const REVEAL_BAND = 0.08;

  function update(delta, raycaster, camera) {
    elapsed += delta;
    raycaster.setFromCamera(screenCenter, camera);
    const hits = raycaster.intersectObjects(treeMeshes, false);
    targetDissolve = hits.length > 0 ? 1 : 0;

    const prevDissolve = dissolve;
    // Slow, deliberate dissipation rather than a quick crossfade - "the
    // branches slowly come apart" rather than "flicker into dust".
    const rate = targetDissolve > dissolve ? 1.1 : 1.6;
    dissolve = THREE.MathUtils.damp(dissolve, targetDissolve, rate, delta);
    if (Math.abs(dissolve - targetDissolve) < 0.01) dissolve = targetDissolve;

    // The coiling/winding motion is transient: strong while dissolve is
    // actively moving, fading to ~0 once it settles (fully dissolved or
    // fully reformed) so the settled particle cloud sits still in its
    // tree-shaped arrangement instead of endlessly spinning apart.
    const changing = Math.abs(dissolve - prevDissolve) > 0.0004;
    twistEnergy = THREE.MathUtils.damp(twistEnergy, changing ? 1 : 0, changing ? 4 : 1.2, delta);

    sharedMaterial.opacity = 1 - dissolve * 0.95;

    if (dissolve > 0.005 || twistEnergy > 0.01) {
      const posAttr = geometry.attributes.position;
      const colorAttr = geometry.attributes.color;
      for (let i = 0; i < count; i++) {
        const idx = i * 3;

        // Smooth 0->1 band around this particle's reveal point, so tips
        // (low revealAt) light up first and the trunk-side particles
        // (high revealAt) catch up as dissolve keeps climbing.
        const t = THREE.MathUtils.clamp(
          (dissolve - (revealAt[i] - REVEAL_BAND)) / (REVEAL_BAND * 2),
          0,
          1
        );
        const visibility = t * t * (3 - 2 * t); // smoothstep

        const twist = spiralDir[i] * spiralAmount[i] * twistEnergy;
        const angle = baseAngle[i] + twist;
        const radius = baseRadius[i] * (1 + 0.18 * dissolve);
        const wobble = 0.15 * visibility;
        const rise = dissolve * 0.9 * (0.4 + 0.6 * Math.sin(phases[i]));

        posAttr.array[idx] = center.x + Math.cos(angle) * radius + Math.sin(elapsed * driftSpeeds[i] + phases[i]) * wobble;
        posAttr.array[idx + 1] =
          baseHeight[i] + rise + Math.sin(elapsed * driftSpeeds[i] * 0.8 + phases[i] * 1.3) * wobble;
        posAttr.array[idx + 2] = center.z + Math.sin(angle) * radius + Math.cos(elapsed * driftSpeeds[i] + phases[i]) * wobble;

        colorAttr.array[idx] = visibility;
        colorAttr.array[idx + 1] = visibility;
        colorAttr.array[idx + 2] = visibility;
      }
      posAttr.needsUpdate = true;
      colorAttr.needsUpdate = true;
    }
  }

  function dispose() {
    sharedMaterial.dispose();
    geometry.dispose();
    burstMaterial.dispose();
  }

  return { object3D: burst, update, dispose };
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
