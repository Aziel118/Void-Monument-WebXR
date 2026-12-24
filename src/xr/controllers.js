import * as THREE from 'three';
import { createControllerHand, createTrackedHand, recolourTrackedHand } from './hands.js';
import { findPortalRoot } from '../world/portal.js';

const tempMatrix = new THREE.Matrix4();

// Replicates the two interactions the original XR Interaction Toolkit setup
// relied on: a ray-based teleport locomotion (hold trigger -> aim -> release
// to teleport) and ray-based selection of a target (here: portals instead of
// XRI's UI buttons).
export function setupControllers({ renderer, scene, playerRig, sceneManager }) {

  const rayGeometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, -1),
  ]);

  const teleportMarker = new THREE.Mesh(
    new THREE.RingGeometry(0.18, 0.24, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x44e0ff, transparent: true, opacity: 0.85 })
  );
  teleportMarker.visible = false;
  scene.add(teleportMarker);

  const raycaster = new THREE.Raycaster();
  const controllers = [];
  const grips = [];
  const trackedHands = [];
  const state = {
    teleportMarker,
    activeController: null,
    hitType: null, // 'floor' | 'portal' | null
    hitPoint: new THREE.Vector3(),
    hitPortalRoot: null,
    // Exposed so other systems (e.g. P1's eyes watching the player) can
    // aim at the actual hand controllers in VR instead of just the headset.
    controllers,
  };

  const selectRay = new THREE.Ray();
  function onSelectStart(event) {
    state.activeController = event.target;
  }

  function onSelectEnd(event) {
    const controller = event.target;
    if (state.activeController !== controller) return;

    tempMatrix.identity().extractRotation(controller.matrixWorld);
    selectRay.origin.setFromMatrixPosition(controller.matrixWorld);
    selectRay.direction.set(0, 0, -1).applyMatrix4(tempMatrix);
    if (state.hitType === 'portal' && state.hitPortalRoot) {
      sceneManager.goTo(state.hitPortalRoot.userData.targetLevelId);
    } else if (sceneManager.trySelect?.(selectRay)) {
      // the trigger went to something in the level (P1's eyes, its cameras)
    } else if (state.hitType === 'floor') {
      playerRig.position.x = state.hitPoint.x;
      playerRig.position.z = state.hitPoint.z;
    }

    teleportMarker.visible = false;
    state.activeController = null;
    state.hitType = null;
  }

  for (let i = 0; i < 2; i++) {
    const controller = renderer.xr.getController(i);
    controllers.push(controller);
    // a soft pointer ray, quieter than the scenes it points into
    const line = new THREE.Line(rayGeometry, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 }));
    line.name = 'ray';
    line.scale.z = 5;
    controller.add(line);

    controller.addEventListener('selectstart', onSelectStart);
    controller.addEventListener('selectend', onSelectEnd);
    // Tracked explicitly rather than assumed from the controller object's
    // mere existence - it's created up front for both slots regardless of
    // whether a second controller is actually connected, so its last-known
    // transform (often the origin) would otherwise look like a valid target.
    controller.addEventListener('connected', () => { controller.userData.connected = true; });
    controller.addEventListener('disconnected', () => { controller.userData.connected = false; });
    playerRig.add(controller);

    // the visitor's hand, in place of the controller's model
    const grip = renderer.xr.getControllerGrip(i);
    grip.addEventListener('connected', (event) => {
      const handedness = event.data?.handedness || 'right';
      grip.userData.handedness = handedness;
      grip.userData.connected = true;
      grip.getObjectByName('ink-hand')?.removeFromParent();
      if (!event.data?.hand) grip.add(createControllerHand(handedness));
    });
    grip.addEventListener('disconnected', () => {
      grip.userData.connected = false;
      grip.getObjectByName('ink-hand')?.removeFromParent();
    });
    grips.push(grip);
    playerRig.add(grip);

    // with hand tracking, the tracked hand itself
    const xrHand = renderer.xr.getHand(i);
    const handModel = createTrackedHand(xrHand);
    xrHand.add(handModel);
    xrHand.addEventListener('connected', (event) => {
      xrHand.userData.handedness = event.data?.handedness || 'right';
      xrHand.userData.connected = true;
    });
    xrHand.addEventListener('disconnected', () => {
      xrHand.userData.connected = false;
    });
    trackedHands.push({ xrHand, handModel });
    playerRig.add(xrHand);
  }

  // Where the visitor's (preferably right) hand is, for anything that should
  // be held in it: the controller grip, or the wrist of a tracked hand.
  // every hand that is there: a controller's grip, or a tracked hand's wrist
  state.getHandAnchors = () => {
    const out = [];
    grips.forEach((g) => { if (g.userData.connected) out.push(g); });
    if (out.length === 0) trackedHands.forEach(({ xrHand }) => { if (xrHand.userData.connected) out.push(xrHand.joints?.wrist || xrHand); });
    return out;
  };
  state.getHandAnchor = () => {
    const pick = (list) => list.find((o) => o.userData.connected && o.userData.handedness === 'right') || list.find((o) => o.userData.connected);
    const grip = pick(grips);
    if (grip) return grip;
    const tracked = pick(trackedHands.map((h) => h.xrHand));
    return tracked ? tracked.joints?.wrist || tracked : null;
  };

  state.update = () => {
    trackedHands.forEach(({ xrHand, handModel }) => xrHand.userData.connected && recolourTrackedHand(handModel));
    const controller = state.activeController;
    if (!controller) {
      teleportMarker.visible = false;
      return;
    }

    tempMatrix.identity().extractRotation(controller.matrixWorld);
    raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMatrix);

    const line = controller.getObjectByName('ray');

    const portalHits = raycaster.intersectObjects(sceneManager.getSelectableObjects(), true);
    if (portalHits.length > 0) {
      state.hitType = 'portal';
      state.hitPortalRoot = findPortalRoot(portalHits[0].object);
      teleportMarker.visible = false;
      if (line) line.material.color.set(0x44ff88);
      return;
    }

    // the raycaster does not skip hidden meshes, so drop hits on anything
    // that is not actually shown (hidden originals, hidden props)
    const floorHit = raycaster.intersectObjects(sceneManager.content.children, true).find((h) => isShown(h.object));
    if (floorHit) {
      state.hitType = 'floor';
      state.hitPoint.copy(floorHit.point);
      teleportMarker.position.copy(state.hitPoint);
      teleportMarker.visible = true;
      if (line) line.material.color.set(0xffffff);
    } else {
      state.hitType = null;
      teleportMarker.visible = false;
      if (line) line.material.color.set(0xff4444);
    }
  };

  return state;
}

function isShown(obj) {
  for (let o = obj; o; o = o.parent) if (!o.visible) return false;
  return true;
}

export function updateTeleportVisuals(xrState) {
  xrState.update();
}
