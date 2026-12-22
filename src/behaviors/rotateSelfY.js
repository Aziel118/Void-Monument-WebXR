import * as THREE from 'three';

// Equivalent of the original Unity RotateSelfY.cs: rotates an Object3D
// around its own local Y axis at a constant angular speed.
const rotators = new Set();

export function registerRotator(object3D, { speed = 50, clockwise = true } = {}) {
  const speedRad = THREE.MathUtils.degToRad(speed) * (clockwise ? -1 : 1);
  const record = { object3D, speedRad };
  rotators.add(record);
  return () => rotators.delete(record);
}

export function clearRotators() {
  rotators.clear();
}

export function updateRotators(delta) {
  for (const { object3D, speedRad } of rotators) {
    object3D.rotateY(speedRad * delta);
  }
}
