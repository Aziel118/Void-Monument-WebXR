import * as THREE from 'three';

// P4 closed in: the room had only two walls (the one behind the TV and the
// one with the window) and no ceiling. The two missing walls and a ceiling
// are added in the room's own wall material. They cast no shadows, so the
// sunlight and its shadows inside stay exactly as they were. You stay inside.
export function createP4Enclosure(root) {
  let wallMesh = null;
  root.traverse((o) => {
    if (!wallMesh && o.isMesh && /^Room_Material001/.test(o.name)) wallMesh = o;
  });
  if (!wallMesh) return null;

  const box = new THREE.Box3().setFromObject(wallMesh);
  // the inner faces of the two walls already there
  const xMin = box.min.x; // open side
  const xMax = box.max.x;
  const zMin = box.min.z; // open side
  const zMax = box.max.z;
  // the floor and the walls' top
  let floorY = box.min.y;
  root.traverse((o) => {
    if (o.isMesh && /^Room_Material002/.test(o.name)) floorY = new THREE.Box3().setFromObject(o).max.y;
  });
  const topY = box.max.y;
  const T = 2.4; // thickness, about the existing walls'
  const h = topY - floorY;

  const src = Array.isArray(wallMesh.material) ? wallMesh.material[0] : wallMesh.material;
  const mat = src.clone();
  mat.side = THREE.DoubleSide;
  if (src.onBeforeCompile) mat.onBeforeCompile = src.onBeforeCompile;
  // these sides face away from the sun, so on their own they would go dark
  // navy; a little of their own light keeps them the room's teal, a shade
  // darker than the sunlit walls
  mat.emissive = src.color.clone().multiplyScalar(0.5);
  if (src.map) mat.emissiveMap = src.map;

  const group = new THREE.Group();
  group.name = 'p4-closed';
  const add = (w, hh, d, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), mat);
    m.position.set(x, y, z);
    m.castShadow = false; // the sun still comes in as before
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  // the side opposite the window
  add(T, h + T, zMax - zMin + 2 * T, xMin - T / 2, floorY + (h + T) / 2 - T / 2, (zMin + zMax) / 2);
  // the side opposite the TV
  add(xMax - xMin + 2 * T, h + T, T, (xMin + xMax) / 2, floorY + (h + T) / 2 - T / 2, zMin - T / 2);
  // the ceiling
  add(xMax - xMin + 2 * T, T, zMax - zMin + 2 * T, (xMin + xMax) / 2, topY + T / 2, (zMin + zMax) / 2);

  const pad = 0.8;
  return {
    object3D: group,
    update() {},
    resolveCollision(rig) {
      const p = rig.position;
      // the existing walls are thicker (about 4 and 5 units)
      p.x = THREE.MathUtils.clamp(p.x, xMin + pad, xMax - 4.2 - pad);
      p.z = THREE.MathUtils.clamp(p.z, zMin + pad, zMax - 5.2 - pad);
      if (p.y > topY - 2.5) p.y = topY - 2.5;
    },
    dispose() {
      group.children.forEach((m) => m.geometry.dispose());
      mat.dispose();
    },
  };
}
