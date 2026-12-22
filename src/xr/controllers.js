import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';
import { findPortalRoot } from '../world/portal.js';

const tempMatrix = new THREE.Matrix4();

// Replicates the two interactions the original XR Interaction Toolkit setup
// relied on: a ray-based teleport locomotion (hold trigger -> aim -> release
// to teleport) and ray-based selection of a target (here: portals instead of
// XRI's UI buttons).
export function setupControllers({ renderer, scene, playerRig, sceneManager }) {
  const controllerModelFactory = new XRControllerModelFactory();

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

  function onSelectStart(event) {
    state.activeController = event.target;
  }

  function onSelectEnd(event) {
    const controller = event.target;
    if (state.activeController !== controller) return;

    if (state.hitType === 'portal' && state.hitPortalRoot) {
      sceneManager.goTo(state.hitPortalRoot.userData.targetLevelId);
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
    const line = new THREE.Line(rayGeometry, new THREE.LineBasicMaterial({ color: 0xffffff }));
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

    const grip = renderer.xr.getControllerGrip(i);
    grip.add(controllerModelFactory.createControllerModel(grip));
    playerRig.add(grip);
  }

  state.update = () => {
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

    const floorHits = raycaster.intersectObjects(sceneManager.content.children, true);
    if (floorHits.length > 0) {
      state.hitType = 'floor';
      state.hitPoint.copy(floorHits[0].point);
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

export function updateTeleportVisuals(xrState) {
  xrState.update();
}
