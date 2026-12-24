import * as THREE from 'three';
import { makeFeatherTexture } from './portal.js';

// P6, changed after the 8 Dec feedback session:
//  - the light at the end is no longer a round, moon-coloured ball: a small
//    point inside a wide, blurred glare with no edge, like light straight
//    into a camera, the same size on screen however far away it is, so the
//    tunnel has no readable end;
//  - the blue panels were matte; now lacquered and reflective like the
//    black ones;
//  - denser: more large panels, so it is close and airless, yet with gaps
//    to the outside ("hope and no hope at once");
//  - longer;
//  - inside the tunnel, left/right turn you round the tunnel's axis
//    (clockwise / anticlockwise) instead of stepping out of it; outside it
//    the controls are as usual;
//  - walking into the light: a short white passage, then an endless,
//    empty white space on a glossy white floor, nothing in it. Walk on and
//    you come out at the monument.

const AXIS = new THREE.Vector2(26, -3.0); // tunnel axis (x, y); it runs along +z
const START_Z = 56;
const SEG = 10;
const EXTRA_SEGMENTS = 3;
const END_Z = 106 + EXTRA_SEGMENTS * SEG;
const VOID_AT = new THREE.Vector3(26, 420, 0); // the white space, far out of sight

export function createP6Changes(root, spawn) {
  root.updateMatrixWorld(true);
  const group = new THREE.Group();
  group.name = 'p6-changes';
  const disposables = [];

  // --- lacquered blue panels ---
  let blue = null;
  let black = null;
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (o.material?.name === 'New Material') blue = o.material;
    if (o.material?.name === 'grant') black = o.material;
  });
  if (blue) {
    blue.roughness = 0.07;
    blue.metalness = 0.45;
    blue.envMapIntensity = 1.8;
    blue.needsUpdate = true;
  }

  // --- longer: repeat the last section three more times ---
  const lastPair = [];
  root.traverse((o) => { if (o.isMesh && /^loop003/.test(o.name)) lastPair.push(o); });
  for (let k = 1; k <= EXTRA_SEGMENTS; k++) {
    lastPair.forEach((src) => {
      const copy = src.clone();
      const world = src.getWorldPosition(new THREE.Vector3());
      world.z += k * SEG;
      copy.position.copy(src.parent.worldToLocal(world));
      src.parent.add(copy);
    });
  }
  // the key (Unity's return trigger) moves to the new end
  const key = root.getObjectByName('MasterKey');
  if (key) key.visible = false; // the old ball: its light is now the glare below

  // --- denser: large panels filling the outer ring, gaps left between ---
  const rand = (a, b) => a + Math.random() * (b - a);
  const panelGeo = new THREE.BoxGeometry(1, 0.03, 1);
  disposables.push(panelGeo);
  const PANELS = 360;
  const darkPanels = new THREE.InstancedMesh(panelGeo, black ?? new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.28, metalness: 0.58 }), PANELS);
  const bluePanels = new THREE.InstancedMesh(panelGeo, blue ?? new THREE.MeshStandardMaterial({ color: 0x55678a, roughness: 0.07, metalness: 0.45 }), Math.round(PANELS * 0.35));
  let nd = 0;
  let nb = 0;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (let i = 0; i < PANELS + bluePanels.count; i++) {
    const a = rand(0, Math.PI * 2);
    const r = rand(2.05, 2.95);
    const z = rand(START_Z, END_Z);
    const w = rand(1.0, 1.9);
    const len = rand(1.6, 3.6);
    e.set(rand(-0.06, 0.06), rand(-0.06, 0.06), a - Math.PI / 2);
    q.setFromEuler(e);
    m.compose(new THREE.Vector3(AXIS.x + Math.cos(a) * r, AXIS.y + Math.sin(a) * r, z), q, new THREE.Vector3(w, 1, len));
    if (nb < bluePanels.count && Math.random() < 0.26) bluePanels.setMatrixAt(nb++, m);
    else if (nd < PANELS) darkPanels.setMatrixAt(nd++, m);
  }
  darkPanels.count = nd;
  bluePanels.count = nb;
  [darkPanels, bluePanels].forEach((im) => { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); group.add(im); });

  // --- the light at the end: no ball, a blurred glare with no edge ---
  const glareMat = new THREE.SpriteMaterial({ map: makeFeatherTexture(), color: 0xf4f8ff, transparent: true, opacity: 0.95, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false });
  const hazeMat = new THREE.SpriteMaterial({ map: makeFeatherTexture(), color: 0xc9d6ea, transparent: true, opacity: 0.35, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false });
  const coreMat = new THREE.SpriteMaterial({ map: makeFeatherTexture(), color: 0xffffff, transparent: true, opacity: 1, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false });
  disposables.push(glareMat, hazeMat, coreMat);
  const lightPos = new THREE.Vector3(AXIS.x, AXIS.y, END_Z - 0.5);
  const glare = new THREE.Sprite(glareMat);
  const haze = new THREE.Sprite(hazeMat);
  const core = new THREE.Sprite(coreMat);
  [haze, glare, core].forEach((s, i) => { s.position.copy(lightPos); s.renderOrder = 50 + i; group.add(s); });
  // the same size on screen at any distance: you cannot tell how far it is
  const eye = new THREE.Vector3();
  const keepSize = (sprite, k) => {
    sprite.onBeforeRender = (_r, _s, cam) => {
      cam.getWorldPosition(eye);
      sprite.scale.setScalar(Math.max(0.5, eye.distanceTo(lightPos)) * k);
      sprite.updateMatrixWorld();
      sprite.modelViewMatrix.multiplyMatrices(cam.matrixWorldInverse, sprite.matrixWorld);
    };
  };
  keepSize(haze, 1.6);
  keepSize(glare, 0.55);
  keepSize(core, 0.08);
  // and it lights the lacquer of the tunnel
  const endLight = new THREE.PointLight(0xe9f0ff, 30, 45, 1.6);
  endLight.position.copy(lightPos);
  group.add(endLight);

  // --- the white space ---
  // First a short passage of white panels (the same kind as the tunnel's,
  // lacquered white), then a wide square platform of glossy white whose
  // edges dissolve into the white all round: no visible boundary anywhere,
  // nothing in it. Soft white, not glaring.
  const SOFT_WHITE = new THREE.Color(0xe2e1dd);
  const voidGroup = new THREE.Group();
  voidGroup.visible = false;
  const whiteLacquer = new THREE.MeshStandardMaterial({ color: 0xf4f3f0, roughness: 0.12, metalness: 0.1, envMapIntensity: 0 });
  disposables.push(whiteLacquer);
  const PASSAGE = 14;
  const passage = new THREE.InstancedMesh(panelGeo, whiteLacquer, 150);
  for (let i = 0; i < passage.count; i++) {
    const a = rand(0, Math.PI * 2);
    const r = rand(1.5, 2.4);
    const z = VOID_AT.z + rand(0, PASSAGE);
    e.set(rand(-0.05, 0.05), rand(-0.05, 0.05), a - Math.PI / 2);
    q.setFromEuler(e);
    // thinning out toward the platform: the passage opens rather than ends
    const thin = (z - VOID_AT.z) / PASSAGE;
    const sc = Math.random() < thin * 0.8 ? 0.0001 : 1;
    m.compose(new THREE.Vector3(VOID_AT.x + Math.cos(a) * r, VOID_AT.y + 1.6 + Math.sin(a) * r, z), q, new THREE.Vector3(rand(0.8, 1.6) * sc, 1, rand(1.2, 3) * sc));
    passage.setMatrixAt(i, m);
  }
  passage.instanceMatrix.needsUpdate = true;
  passage.computeBoundingSphere();
  // the platform: square, its edges fading into the white
  const edge = document.createElement('canvas');
  edge.width = edge.height = 256;
  {
    const c = edge.getContext('2d');
    const img = c.createImageData(256, 256);
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const d = Math.max(Math.abs(x - 127.5), Math.abs(y - 127.5)) / 127.5; // square distance
        const a = 1 - Math.min(1, Math.max(0, (d - 0.55) / 0.45));
        const v = Math.round(255 * a * a * (3 - 2 * a));
        const k = (y * 256 + x) * 4;
        img.data[k] = img.data[k + 1] = img.data[k + 2] = v;
        img.data[k + 3] = 255;
      }
    }
    c.putImageData(img, 0, 0);
  }
  const edgeTex = new THREE.CanvasTexture(edge);
  const floorMat = new THREE.MeshStandardMaterial({ color: 0xfcfbf9, roughness: 0.14, metalness: 0.05, envMapIntensity: 0, transparent: true, alphaMap: edgeTex, depthWrite: false });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(VOID_AT.x, VOID_AT.y, VOID_AT.z + PASSAGE + 40);
  floor.name = 'p6-white-floor';
  // under the passage, the same white
  const passFloor = new THREE.Mesh(new THREE.PlaneGeometry(6, PASSAGE + 6), floorMat);
  passFloor.rotation.x = -Math.PI / 2;
  passFloor.position.set(VOID_AT.x, VOID_AT.y, VOID_AT.z + PASSAGE / 2);
  // a soft glint on the glossy floor that travels with you
  const glint = new THREE.PointLight(0xffffff, 10, 14, 1.4);
  const voidLight = new THREE.HemisphereLight(0xffffff, 0xeeeeee, 1.4);
  voidGroup.add(passage, floor, passFloor, glint, voidLight);
  group.add(voidGroup);
  disposables.push(floor.geometry, passFloor.geometry, floorMat, edgeTex);

  // --- no visible edge outside the tunnel either: the dark lacquered floor
  //     runs on into the night far past sight, with an unseen limit ---
  const groundY = -5.9;
  const outerFloor = new THREE.Mesh(new THREE.CircleGeometry(320, 96), black ?? new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.28, metalness: 0.58 }));
  outerFloor.rotation.x = -Math.PI / 2;
  outerFloor.position.set(AXIS.x, groundY - 0.03, (START_Z + END_Z) / 2);
  group.add(outerFloor);
  disposables.push(outerFloor.geometry);
  const LIMIT = 70;
  const LIMIT_C = new THREE.Vector2(AXIS.x, (START_Z + END_Z) / 2);

  // --- a white veil in front of the eyes for the passage (works in the headset too) ---
  const veilMat = new THREE.MeshBasicMaterial({ color: 0xe8e7e3, transparent: true, opacity: 0, side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false });
  const veil = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), veilMat);
  veil.renderOrder = 999;
  veil.frustumCulled = false;
  disposables.push(veil.geometry, veilMat);

  const DIM = new THREE.Color(0xb7b8b8);
  let roll = 0;
  let stage = 'tunnel'; // tunnel -> toWhite -> white -> toMonument
  let stageT = 0;
  let voidStart = null;
  let scene = null;
  let camera = null;
  const head = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const Z = new THREE.Vector3(0, 0, 1);

  const inTunnel = (p) => p.z > START_Z - 0.5 && p.z < END_Z + 1 && Math.hypot(p.x - AXIS.x, p.y - AXIS.y) < 2.2;

  function enterWhite(rig) {
    stage = 'white';
    stageT = 0;
    roll = 0;
    rig.rotation.z = 0;
    rig.position.set(VOID_AT.x, VOID_AT.y, VOID_AT.z);
    voidStart = rig.position.clone();
    voidGroup.visible = true;
    if (scene) {
      scene.background = DIM.clone();
      scene.environment = null;
      scene.fog = new THREE.FogExp2(DIM.getHex(), 0.03);
    }
  }

  return {
    object3D: group,
    update(delta, _raycaster, cam) {
      stageT += delta;
      if (!camera && cam) {
        camera = cam;
        camera.add(veil);
      }
      if (!scene) { let p = group; while (p.parent) p = p.parent; scene = p; }
      // a slight breathing of the glare
      glareMat.opacity = 0.85 + Math.sin(stageT * 0.9) * 0.1;
      if (stage === 'toWhite') veilMat.opacity = Math.min(1, stageT / 2.2);
      else if (stage === 'white') {
        // a slow, kind opening: the veil lifts over 4 s while the white
        // itself brightens from a soft grey over 8 s, never glaring
        veilMat.opacity = Math.max(0, 1 - stageT / 4.0);
        if (scene?.background?.isColor) {
          const k = Math.min(1, stageT / 8);
          scene.background.copy(DIM).lerp(SOFT_WHITE, k);
          if (scene.fog) scene.fog.color.copy(scene.background);
          voidLight.intensity = 0.8 + k * 0.6;
        }
      }
      else if (stage === 'toMonument') veilMat.opacity = Math.min(1, stageT / 1.8);
      else veilMat.opacity = 0;
      if (stage === 'white' && camera) {
        camera.getWorldPosition(head);
        glint.position.set(head.x, VOID_AT.y + 3, head.z - 4);
      }
    },
    resolveCollision(rig) {
      if (!camera) return;
      camera.getWorldPosition(head);
      if (stage === 'tunnel') {
        if (head.z >= END_Z - 2.5 && inTunnel(head)) {
          // the light reached: the passage into white
          stage = 'toWhite';
          stageT = 0;
          return;
        }
        const presenting = !!camera.parent && rig.userData.xrPresenting === true;
        if (inTunnel(head)) {
          const dx = head.x - AXIS.x;
          const dy = head.y - AXIS.y;
          if (!presenting) {
            // a step sideways inside the tunnel turns you round its axis
            // instead (left: anticlockwise, right: clockwise)
            const side = dx * Math.cos(roll) + dy * Math.sin(roll);
            roll -= side / 1.1;
            rig.rotation.z = roll;
            // and the eye stays on the axis: the tunnel's walls hold you
            offset.copy(camera.position).applyAxisAngle(Z, roll);
            rig.position.x = AXIS.x - offset.x;
            rig.position.y = AXIS.y - offset.y;
          } else if (Math.hypot(dx, dy) > 0.6) {
            // in the headset: no turning of the world (it would make people
            // sick), just the walls holding you in
            const k = 0.6 / Math.hypot(dx, dy);
            rig.position.x -= dx * (1 - k);
            rig.position.y -= dy * (1 - k);
          }
        } else {
          const ox = rig.position.x - LIMIT_C.x;
          const oz = rig.position.z - LIMIT_C.y;
          const od = Math.hypot(ox, oz);
          if (od > LIMIT) {
            rig.position.x = LIMIT_C.x + (ox / od) * LIMIT;
            rig.position.z = LIMIT_C.y + (oz / od) * LIMIT;
          }
        }
        if (!inTunnel(head) && roll !== 0) {
          // outside the tunnel: level again
          roll *= 0.9;
          if (Math.abs(roll) < 0.002) roll = 0;
          rig.rotation.z = roll;
        }
      } else if (stage === 'toWhite') {
        if (stageT > 2.3) enterWhite(rig);
      } else if (stage === 'white') {
        // the white floor; nothing here. Walk on, and you come out at the monument
        rig.position.y = VOID_AT.y;
        if (voidStart && Math.hypot(rig.position.x - voidStart.x, rig.position.z - voidStart.z) > PASSAGE + 30) {
          stage = 'toMonument';
          stageT = 0;
        }
      } else if (stage === 'toMonument') {
        rig.position.y = VOID_AT.y;
        if (stageT > 1.9) {
          stage = 'done';
          window.dispatchEvent(new CustomEvent('void-monument:travel', { detail: 'hub' }));
        }
      }
    },
    dispose() {
      veil.removeFromParent();
      disposables.forEach((d) => d.dispose());
    },
  };
}
