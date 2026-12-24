import { EYE as HUB_EYE, SUN_DIR as HUB_SUN_DIR } from './world/hubEffects.js';
import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { setupControllers, updateTeleportVisuals } from './xr/controllers.js';
import { setupFlyControls } from './desktop/flyControls.js';
import { SceneManager } from './scenes/sceneManager.js';
import { updateRotators } from './behaviors/rotateSelfY.js';
import { findPortalRoot } from './world/portal.js';
import { createLoadingCord } from './loadingCord.js';
import './style.css';

const container = document.getElementById('app');
const loadingOverlay = document.getElementById('loading-overlay');
const loadTitle = document.getElementById('load-title');
const loadDetail = document.getElementById('load-detail');
const loadRetry = document.getElementById('load-retry');
const loadStay = document.getElementById('load-stay');

// Phones and tablets (including iPads, which report themselves as a Mac)
// get the touch layout: drag-to-look, an on-screen arrow pad, bigger scene
// buttons, and a lighter renderer.
const isTouch =
  matchMedia('(pointer: coarse)').matches ||
  /iPad|iPhone|Android/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
document.body.classList.toggle('touch-mode', isTouch);

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const loadingCord = createLoadingCord(document.getElementById('load-cord'), { reducedMotion });
loadingCord.reset();
let showTimer = 0;

function setLoadingText(title, detail, retry, stay) {
  loadTitle.textContent = title;
  loadDetail.textContent = detail;
  loadRetry.hidden = !retry;
  loadRetry.onclick = retry || null;
  loadStay.hidden = !stay;
  loadStay.onclick = stay || null;
}

function showOverlay() {
  clearTimeout(showTimer);
  loadingOverlay.classList.remove('finished');
  document.body.classList.add('loading');
}

function hideOverlay() {
  clearTimeout(showTimer);
  loadingOverlay.classList.add('finished');
  loadingOverlay.classList.remove('first');
  document.body.classList.remove('loading');
}

function showLoading(title, detail, retry, stay) {
  setLoadingText(title, detail, retry, stay);
  showOverlay();
}

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 500);
camera.position.set(0, 1.6, 0);

// A "player rig" group lets teleport locomotion (and, on desktop, WASD fly
// movement) move the whole player by repositioning one object - same idea
// as moving the XR Origin in Unity's XR Interaction Toolkit. The rig itself
// never rotates; only the camera (mouse-look) and controllers (VR) rotate,
// which keeps position and rotation from ever fighting over the same math.
const playerRig = new THREE.Group();
playerRig.name = 'player-rig';
playerRig.add(camera);
scene.add(playerRig);

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: !isTouch, powerPreference: 'high-performance' });
} catch (err) {
  loadingCord.fail();
  showLoading(
    'This browser could not start 3D.',
    'The interactive edition needs WebGL 2. Try opening the link in a full browser with hardware acceleration enabled.'
  );
  throw err;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouch ? 1.25 : 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.xr.enabled = true;
container.appendChild(renderer.domElement);
// Only offer "Enter VR" where a headset session can actually start, rather
// than showing a dead "VR not supported" button on every phone and laptop.
navigator.xr
  ?.isSessionSupported?.('immersive-vr')
  .then((supported) => {
    if (supported) document.body.appendChild(VRButton.createButton(renderer));
  })
  .catch(() => {});

// Modest fallback ambient - each level now drives the actual `sun` below
// from its own real embedded Unity light, so this just keeps shadowed areas
// from going pitch black rather than acting as the main light source.
const hemi = new THREE.HemisphereLight(0xffffff, 0x3a3a40, 0.35);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(6, 10, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(isTouch ? 1024 : 2048, isTouch ? 1024 : 2048);
scene.add(sun);
scene.add(sun.target);

const raycaster = new THREE.Raycaster();
const screenCenter = new THREE.Vector2(0, 0);

// What P1's eyes (and anything else that wants to) should look at: in VR,
// the midpoint of whichever hand controllers are actually connected; on
// desktop, a point out along the camera's current look direction rather
// than the camera's own position - the camera barely moves just from
// looking around with the mouse (only WASD moves it), so tracking position
// alone would look static under mouse-look alone.
const gazeTarget = new THREE.Vector3();
const gazeForward = new THREE.Vector3();
const gazeControllerPos = new THREE.Vector3();
function updateGazeTarget(xrState) {
  const connected = renderer.xr.isPresenting ? xrState.controllers.filter((c) => c.userData.connected) : [];
  if (connected.length > 0) {
    gazeTarget.set(0, 0, 0);
    connected.forEach((c) => gazeTarget.add(c.getWorldPosition(gazeControllerPos)));
    gazeTarget.multiplyScalar(1 / connected.length);
  } else {
    camera.getWorldDirection(gazeForward);
    camera.getWorldPosition(gazeTarget);
    gazeTarget.addScaledVector(gazeForward, 6);
  }
}

const sceneManager = new SceneManager({ scene, playerRig, renderer });
const xrState = setupControllers({ renderer, scene, playerRig, sceneManager });
// lets a level put something in the visitor's hand in the headset (P3's phone)
sceneManager.getHandAnchor = () => (renderer.xr.isPresenting ? xrState.getHandAnchor() : null);
sceneManager.getHandAnchors = () => (renderer.xr.isPresenting ? xrState.getHandAnchors() : []);

function interactAtCrosshair(point = screenCenter) {
  raycaster.setFromCamera(point, camera);
  const hits = raycaster.intersectObjects(sceneManager.getSelectableObjects(), true);
  if (hits.length > 0) {
    const root = findPortalRoot(hits[0].object);
    if (root) { travelTo(root.userData.targetLevelId); return; }
  }
  sceneManager.trySelect(raycaster.ray);
}

const tapPoint = new THREE.Vector2();
const fly = setupFlyControls({
  camera,
  playerRig,
  renderer,
  onInteract: interactAtCrosshair,
  onTouchMode: () => document.body.classList.add('touch-mode'),
  onTouchInteract: (clientX, clientY) => {
    const rect = renderer.domElement.getBoundingClientRect();
    tapPoint.set(((clientX - rect.left) / rect.width) * 2 - 1, 1 - ((clientY - rect.top) / rect.height) * 2);
    interactAtCrosshair(tapPoint);
  },
});

renderer.xr.addEventListener('sessionstart', () => fly.releaseIfLocked());
renderer.xr.addEventListener('sessionstart', () => { playerRig.userData.xrPresenting = true; });
renderer.xr.addEventListener('sessionend', () => { playerRig.userData.xrPresenting = false; playerRig.rotation.z = 0; });

// Where the visitor is pointing, for things that react to being touched
// (P7's trees): the headset's controller / hand rays; on a computer the
// crosshair when the mouse is captured, otherwise the mouse itself; on a
// phone or tablet, the finger while it is on the screen.
const pointerNdc = new THREE.Vector2();
let mouseOverCanvas = false;
const fingers = new Map();
renderer.domElement.addEventListener('pointermove', (event) => {
  const rect = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((event.clientY - rect.top) / rect.height) * 2);
  if (event.pointerType === 'touch') fingers.set(event.pointerId, ndc);
  else { pointerNdc.copy(ndc); mouseOverCanvas = true; }
});
renderer.domElement.addEventListener('pointerdown', (event) => {
  if (event.pointerType !== 'touch') return;
  const rect = renderer.domElement.getBoundingClientRect();
  fingers.set(event.pointerId, new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((event.clientY - rect.top) / rect.height) * 2));
});
['pointerup', 'pointercancel'].forEach((type) => renderer.domElement.addEventListener(type, (event) => fingers.delete(event.pointerId)));
renderer.domElement.addEventListener('pointerleave', (event) => { if (event.pointerType !== 'touch') mouseOverCanvas = false; });
const pointerRays = [];
const rayPool = [];
const controllerQuat = new THREE.Quaternion();
// the headset's thumbsticks (the strongest push of either hand), for P6's
// turning tunnel
sceneManager.getXrStick = () => {
  const session = renderer.xr.getSession?.();
  const out = { x: 0, y: 0 };
  if (!session) return out;
  for (const src of session.inputSources) {
    const a = src.gamepad?.axes;
    if (!a || a.length < 2) continue;
    const ax = a.length >= 4 ? a[2] : a[0];
    const ay = a.length >= 4 ? a[3] : a[1];
    if (Math.abs(ax) > Math.abs(out.x)) out.x = ax;
    if (Math.abs(ay) > Math.abs(out.y)) out.y = ay;
  }
  return out;
};
sceneManager.getPointerRays = () => {
  pointerRays.length = 0;
  let n = 0;
  const next = () => (rayPool[n] ??= new THREE.Ray(), rayPool[n++]);
  if (renderer.xr.isPresenting) {
    xrState.controllers.forEach((c) => {
      if (!c.userData.connected) return;
      const ray = next();
      c.getWorldPosition(ray.origin);
      ray.direction.set(0, 0, -1).applyQuaternion(c.getWorldQuaternion(controllerQuat));
      pointerRays.push(ray);
    });
    return pointerRays;
  }
  const fromScreen = (ndc) => {
    raycaster.setFromCamera(ndc, camera);
    const ray = next();
    ray.copy(raycaster.ray);
    pointerRays.push(ray);
  };
  if (fly.controls.isLocked) fromScreen(screenCenter);
  else if (mouseOverCanvas) fromScreen(pointerNdc);
  fingers.forEach((ndc) => fromScreen(ndc));
  return pointerRays;
};

// Unity's directional light is defined by direction only; three.js's needs
// position+target world points, so park the source well outside the level's
// own content (opposite the direction it shines) and aim at the content
// center - far enough that moving around inside the bounds barely changes
// the angle, same as a real sun would behave.
function applyLevelLighting({ light, bbox }, level) {
  if (light) {
    sun.color.copy(light.color);
    sun.intensity = light.intensity;
    const distance = bbox.radius * 2 + 20;
    sun.position.copy(bbox.center).addScaledVector(light.direction, -distance);
    sun.target.position.copy(bbox.center);
  } else {
    sun.color.set(0xffffff);
    sun.intensity = 1.6;
    sun.position.copy(bbox.center).add(new THREE.Vector3(bbox.radius, bbox.radius * 1.5, bbox.radius));
    sun.target.position.copy(bbox.center);
  }
  // A level can turn its own flat lighting down (e.g. P2, which gets a real
  // point light with distance falloff of its own instead - see
  // p2Effects.js) so that doesn't just stack on top of an already-bright
  // scene.
  if (level?.backlight) {
    // light from behind (the hub's opening view): the side facing you falls
    // into shade, the edges catch the light
    sun.position.copy(HUB_EYE).addScaledVector(HUB_SUN_DIR, 120);
    sun.target.position.copy(bbox.center);
  }
  const scale = level?.lightScale ?? 1;
  sun.intensity *= scale;
  hemi.intensity = 0.35 * scale;
  const cam = sun.shadow.camera;
  const extent = Math.max(bbox.radius * 1.2, 5);
  cam.left = -extent;
  cam.right = extent;
  cam.top = extent;
  cam.bottom = -extent;
  cam.near = 0.5;
  cam.far = bbox.radius * 4 + 40;
  cam.updateProjectionMatrix();
}

// Switching scenes: the frost comes over the current scene and a fresh cord
// starts. A scene visited before is ready almost at once, so the frost only
// comes if loading takes longer than a moment, instead of flickering.
let loadingLevelId = null;
sceneManager.onLevelStart = (level) => {
  loadingLevelId = level.id;
  setLoadingText(`Loading ${level.title}…`, 'This scene is loaded on demand.');
  loadingCord.reset();
  if (loadingOverlay.classList.contains('finished')) showTimer = setTimeout(showOverlay, 150);
};
const mb = (bytes) => (bytes / 1e6).toFixed(1);
sceneManager.onLevelProgress = (level, loaded, total) => {
  loadingCord.progress(loaded, total);
  if (total > 0 && loaded >= total) loadDetail.textContent = 'Unpacking the scene…';
  else loadDetail.textContent = total > 0 ? `${mb(loaded)} of ${mb(total)} MB` : `${mb(loaded)} MB downloaded`;
};
// A failed load leaves the previous scene in place underneath, so besides
// trying again the visitor can simply go back to where they were.
sceneManager.onLevelError = (level) => {
  arrive(false);
  loadingCord.fail();
  showLoading(
    'This scene did not load.',
    'Check your connection and try again.',
    () => sceneManager.goTo(level.id),
    sceneManager.current ? hideOverlay : null
  );
};
sceneManager.onLevelChange = (level, spawn, lighting) => {
  returnButton.hidden = level.isHub;
  arrive();
  if (!renderer.xr.isPresenting) {
    const target = spawn.lookAt ?? spawn.position.clone().addScaledVector(spawn.forward, 6);
    fly.faceWorldPoint(target);
  }
  applyLevelLighting(lighting, level);
  // Already clear (a scene that loaded in a blink): nothing to lift.
  if (loadingOverlay.classList.contains('finished')) {
    clearTimeout(showTimer);
    return;
  }
  // Otherwise the cord is drawn to the last nail, which is tapped, and then
  // the frost lifts off the scene.
  loadDetail.textContent = '';
  const id = level.id;
  // On the main island the loading screen also waits for the swirling sky,
  // which the device draws itself (at most 25 s, then it lifts anyway).
  const hub = level.isHub ? sceneManager._activeEffects.find((e) => e?.waitForSky) : null;
  const skyReady = hub ? Promise.race([hub.waitForSky(), new Promise((r) => setTimeout(r, 25000))]) : Promise.resolve();
  if (hub) loadDetail.textContent = 'Drawing the sky…';
  skyReady.then(() => loadingCord.finish()).then(() => {
    if (loadingLevelId === id) hideOverlay();
  });
};

// Going through a portal on a screen (not in the headset, where the view
// belongs to the visitor's own head): the view pushes forward into a breath
// of frost, the scene changes behind it, and the view opens out onto the
// next one. For a scene that still has to download, the loading screen
// takes over from the frost.
const BASE_FOV = camera.fov;
const portalVeil = document.createElement('div');
portalVeil.id = 'portal-veil';
portalVeil.setAttribute('aria-hidden', 'true');
document.body.appendChild(portalVeil);
let fovTween = null;
let travelling = false;
const easeIn = (t) => t * t * t;
const easeOut = (t) => 1 - (1 - t) ** 3;

function tweenFov(to, duration, ease) {
  fovTween = { from: camera.fov, to, start: performance.now(), duration, ease };
}

function stepFov(now) {
  if (!fovTween || renderer.xr.isPresenting) return;
  const t = Math.min((now - fovTween.start) / fovTween.duration, 1);
  camera.fov = fovTween.from + (fovTween.to - fovTween.from) * fovTween.ease(t);
  camera.updateProjectionMatrix();
  if (t >= 1) fovTween = null;
}

// a level can send the visitor on (P6's white space leads out to the monument)
window.addEventListener('void-monument:travel', (event) => travelTo(event.detail));

function travelTo(id) {
  if (renderer.xr.isPresenting || reducedMotion || id === sceneManager.current) {
    sceneManager.goTo(id);
    return;
  }
  if (travelling) return;
  travelling = true;
  portalVeil.classList.add('on');
  tweenFov(BASE_FOV - 12, 170, easeIn);
  setTimeout(() => sceneManager.goTo(id), 170);
}

function arrive(opened = true) {
  if (!travelling) return;
  travelling = false;
  portalVeil.classList.remove('on');
  if (opened) {
    camera.fov = BASE_FOV + 10;
    camera.updateProjectionMatrix();
    tweenFov(BASE_FOV, 560, easeOut);
  } else {
    fovTween = null;
    camera.fov = BASE_FOV;
    camera.updateProjectionMatrix();
  }
}

const returnButton = buildReturnButton(sceneManager);
buildHints();
buildTouchPad();
buildCrosshair();

if (import.meta.env.DEV) {
  window.__debug = { scene, sceneManager, camera, playerRig, renderer, THREE, fly };
}

sceneManager.goTo('hub');

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const delta = clock.getDelta();
  stepFov(performance.now());
  updateRotators(delta);
  updateTeleportVisuals(xrState);
  updateGazeTarget(xrState);
  sceneManager.update(delta, raycaster, camera, gazeTarget);
  if (!renderer.xr.isPresenting) fly.update(delta);
  sceneManager.resolveCollisions(playerRig);
  renderer.render(scene, camera);
});

// Size the canvas off the container's actual box rather than a one-off
// window.innerWidth/innerHeight read: some embedded/preview browser panes
// report a 0x0 viewport at initial script execution and only settle to
// their real size afterwards without firing a 'resize' event.
function resizeToContainer() {
  const width = container.clientWidth || window.innerWidth;
  const height = container.clientHeight || window.innerHeight;
  if (width === 0 || height === 0) return;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
}

resizeToContainer();
window.addEventListener('resize', resizeToContainer);
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(resizeToContainer).observe(container);
}

// Scenes are reached only through their portals, as in the headset; there
// is no menu to jump between them. The one on-screen control is a way back
// to the monument, for anyone who can't find the return portal. It is
// hidden at the monument itself.
function buildReturnButton(manager) {
  const hub = manager.levels.find((level) => level.isHub);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'return-hub';
  btn.textContent = `Back to ${hub.title}`;
  btn.hidden = true;
  btn.addEventListener('click', () => travelTo(hub.id));
  document.body.appendChild(btn);
  return btn;
}

function buildHints() {
  const hint = document.createElement('div');
  hint.id = 'desktop-hint';
  hint.textContent =
    'Click the view to look around · WASD move · Space/Shift up-down · Aim at a glowing portal and click or press E to go through · Esc to release mouse';
  document.body.appendChild(hint);

  const touchHint = document.createElement('div');
  touchHint.id = 'touch-hint';
  touchHint.textContent = 'Drag to look · Arrows to move · Tap a glowing portal to go through';
  document.body.appendChild(touchHint);
}

// On-screen movement pad for touch screens (hidden by CSS elsewhere). Each
// button is held with pointer capture, so sliding a finger off it or a
// cancelled touch always releases the movement again.
function buildTouchPad() {
  const pad = document.createElement('div');
  pad.id = 'touch-pad';
  pad.setAttribute('role', 'group');
  pad.setAttribute('aria-label', 'Movement controls');
  for (const [direction, label, symbol] of [
    ['forward', 'Move forward', '↑'],
    ['left', 'Move left', '←'],
    ['backward', 'Move backward', '↓'],
    ['right', 'Move right', '→'],
    ['up', 'Move up', '＋'],
    ['down', 'Move down', '−'],
  ]) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `move-${direction}`;
    btn.setAttribute('aria-label', label);
    btn.textContent = symbol;
    let pointerId = null;
    btn.addEventListener('pointerdown', (event) => {
      if (pointerId !== null || renderer.xr.isPresenting) return;
      pointerId = event.pointerId;
      btn.setPointerCapture(pointerId);
      fly.setTouchMove(direction, true);
    });
    const release = (event) => {
      if (event.pointerId !== pointerId) return;
      pointerId = null;
      fly.setTouchMove(direction, false);
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(type, release);
    pad.appendChild(btn);
  }
  document.body.appendChild(pad);
}

function buildCrosshair() {
  const crosshair = document.createElement('div');
  crosshair.id = 'crosshair';
  document.body.appendChild(crosshair);
}
