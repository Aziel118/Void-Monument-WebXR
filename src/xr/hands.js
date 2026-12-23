import * as THREE from 'three';
import { XRHandModelFactory } from 'three/addons/webxr/XRHandModelFactory.js';

// The visitor's own hands in the headset, in place of the controllers'
// plastic models: plain, matte and dark, like the ink figures in the
// participants' drawings, so they belong to the spaces rather than to the
// device.
export const HAND_COLOR = 0x34363d;
const handMaterial = new THREE.MeshStandardMaterial({ color: HAND_COLOR, roughness: 0.85, metalness: 0 });

function capsule(radius, length, x, y, z, rx = 0, rz = 0) {
  const g = new THREE.CapsuleGeometry(radius, length, 4, 8);
  g.rotateX(Math.PI / 2 + rx); // lie along -z, the controller's forward
  g.rotateZ(rz);
  g.translate(x, y, z);
  return new THREE.Mesh(g, handMaterial);
}

// A relaxed hand, loosely curled, as if holding the controller. Built for
// the right hand; the left is its mirror image.
export function createControllerHand(handedness) {
  const hand = new THREE.Group();
  hand.name = 'ink-hand';
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.026, 0.085), handMaterial);
  palm.geometry.translate(0, 0, 0.035);
  palm.rotation.x = -0.25;
  hand.add(palm);
  // four fingers, curled forward and down around the grip
  [-0.027, -0.009, 0.009, 0.027].forEach((x, i) => {
    const len = [0.042, 0.05, 0.048, 0.04][i];
    hand.add(capsule(0.0085, len, x, -0.012, -0.03, 0.55, 0));
  });
  // thumb along the top
  hand.add(capsule(0.0095, 0.04, -0.04, 0.012, 0.0, 0.15, 0.6));
  hand.position.set(0, -0.01, 0.06);
  if (handedness === 'left') hand.scale.x = -1;
  hand.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });
  return hand;
}

// Hand tracking (controllers put down): the real hand model, recoloured to
// match once it has loaded.
const handFactory = new XRHandModelFactory();
export function createTrackedHand(xrHand) {
  const model = handFactory.createHandModel(xrHand, 'mesh');
  model.userData.recoloured = false;
  return model;
}
export function recolourTrackedHand(model) {
  if (model.userData.recoloured) return;
  let found = false;
  model.traverse((o) => {
    if (o.isMesh || o.isSkinnedMesh) {
      o.material = handMaterial;
      found = true;
    }
  });
  if (found) model.userData.recoloured = true;
}
