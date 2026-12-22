import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

const KEY_MAP = {
  KeyW: 'forward',
  ArrowUp: 'forward',
  KeyS: 'backward',
  ArrowDown: 'backward',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  Space: 'up',
  ShiftLeft: 'down',
  ShiftRight: 'down',
};

const SPEED = 3.5; // m/s

// Desktop free-fly navigation: mouse-look via PointerLockControls (which
// only ever touches camera *rotation*, so it's safe even though camera is
// parented under the movable playerRig) + custom WASD/Space/Shift movement
// that moves playerRig.position directly (world space, no parent, so no
// coordinate-space conflicts like the old OrbitControls setup had).
//
// Phones and tablets: dragging a finger on the view turns the camera, a short
// tap (under 8px of travel) is passed to onTouchInteract as a screen point so
// a portal can be tapped directly, and the on-screen arrow pad drives
// movement through setTouchMove().
const TOUCH_LOOK_SPEED = 0.0042; // radians per pixel dragged
const TOUCH_DRAG_THRESHOLD = 6; // px before a touch starts turning the view
const TOUCH_TAP_MAX_TRAVEL = 8; // px; more than this is a drag, not a tap

export function setupFlyControls({ camera, playerRig, renderer, onInteract, onTouchInteract, onTouchMode }) {
  const controls = new PointerLockControls(camera, renderer.domElement);
  const move = { forward: false, backward: false, left: false, right: false, up: false, down: false };
  const touchMove = new Set();
  const lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  let touch = null;
  // A tap also fires a synthetic 'click' afterwards; remembering when the
  // last touch happened stops that click from requesting pointer lock.
  let lastTouchTime = -Infinity;
  const canvas = renderer.domElement;

  canvas.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'touch' || touch || renderer.xr.isPresenting) return;
    lastTouchTime = performance.now();
    onTouchMode?.();
    touch = { id: event.pointerId, x: event.clientX, y: event.clientY, travel: 0 };
    canvas.setPointerCapture(event.pointerId);
  });

  canvas.addEventListener('pointermove', (event) => {
    if (touch?.id !== event.pointerId || renderer.xr.isPresenting) return;
    const dx = event.clientX - touch.x;
    const dy = event.clientY - touch.y;
    touch.travel += Math.hypot(dx, dy);
    touch.x = event.clientX;
    touch.y = event.clientY;
    if (touch.travel < TOUCH_DRAG_THRESHOLD) return;
    lookEuler.setFromQuaternion(camera.quaternion);
    lookEuler.y -= dx * TOUCH_LOOK_SPEED;
    lookEuler.x = THREE.MathUtils.clamp(lookEuler.x - dy * TOUCH_LOOK_SPEED, -Math.PI / 2 + 0.04, Math.PI / 2 - 0.04);
    camera.quaternion.setFromEuler(lookEuler);
  });

  const endTouch = (event) => {
    if (touch?.id !== event.pointerId) return;
    const wasTap = touch.travel < TOUCH_TAP_MAX_TRAVEL && event.type === 'pointerup';
    touch = null;
    lastTouchTime = performance.now();
    if (wasTap && !renderer.xr.isPresenting) onTouchInteract?.(event.clientX, event.clientY);
  };
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((type) => canvas.addEventListener(type, endTouch));

  window.addEventListener('blur', () => {
    touch = null;
    touchMove.clear();
    Object.keys(move).forEach((key) => (move[key] = false));
  });

  function setTouchMove(direction, pressed) {
    if (!(direction in move)) return;
    if (pressed) touchMove.add(direction);
    else touchMove.delete(direction);
  }

  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const moveDir = new THREE.Vector3();

  function onKeyDown(event) {
    const key = KEY_MAP[event.code];
    if (key) move[key] = true;
    if (event.code === 'KeyE' && controls.isLocked) onInteract?.();
  }
  function onKeyUp(event) {
    const key = KEY_MAP[event.code];
    if (key) move[key] = false;
  }
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  renderer.domElement.addEventListener('click', () => {
    if (renderer.xr.isPresenting || controls.isLocked) return;
    if (performance.now() - lastTouchTime < 850) return;
    controls.lock();
  });

  renderer.domElement.addEventListener('mousedown', (event) => {
    if (event.button === 0 && controls.isLocked) onInteract?.();
  });

  controls.addEventListener('lock', () => document.body.classList.add('pointer-locked'));
  controls.addEventListener('unlock', () => document.body.classList.remove('pointer-locked'));

  function update(delta) {
    if (!controls.isLocked && touchMove.size === 0) return;
    // Clamp so a long frame (tab switch, slow phone) can't jump the player.
    delta = Math.min(delta, 0.06);
    const held = (key) => (controls.isLocked && move[key]) || touchMove.has(key);

    camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() > 0) forward.normalize();
    right.crossVectors(forward, camera.up).normalize();

    moveDir.set(0, 0, 0);
    if (held('forward')) moveDir.add(forward);
    if (held('backward')) moveDir.sub(forward);
    if (held('right')) moveDir.add(right);
    if (held('left')) moveDir.sub(right);
    if (moveDir.lengthSq() > 0) {
      moveDir.normalize().multiplyScalar(SPEED * delta);
      playerRig.position.add(moveDir);
    }
    if (held('up')) playerRig.position.y += SPEED * delta;
    if (held('down')) playerRig.position.y -= SPEED * delta;
  }

  function faceWorldPoint(target) {
    camera.updateWorldMatrix(true, false);
    camera.lookAt(target);
  }

  function releaseIfLocked() {
    if (controls.isLocked) controls.unlock();
  }

  return { controls, update, faceWorldPoint, releaseIfLocked, setTouchMove };
}
