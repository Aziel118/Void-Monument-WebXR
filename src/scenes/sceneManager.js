import * as THREE from 'three';
import { LEVELS } from './levelConfig.js';
import { loadLevelRoot } from './modelLoader.js';
import { registerRotator, clearRotators } from '../behaviors/rotateSelfY.js';
import { createPortal, makeFeatherTexture } from '../world/portal.js';
import { createP4Enclosure } from '../world/p4Effects.js';
import { createHubLake } from '../world/hubLake.js';
import { createHubGodlight, EYE as HUB_EYE } from '../world/hubEffects.js';
import { createP6Changes } from '../world/p6Effects.js';
import { applyEnvironment } from '../world/environment.js';
import { applyP7Overrides, createBubbleField, setupTreeDissolve, createRain } from '../world/p7Effects.js';
import {
  classifyShards,
  replaceConeShardsWithEyeballs,
  createGroundRingTumble,
  applyBloodSurface,
  createWatchedRoom,
  batchStillDuplicates,
} from '../world/p1Effects.js';
import { createFingerThreads, createSunAtmosphere, createHandForest } from '../world/p2Effects.js';
import { createStarDome, createTerrainCollision } from '../world/p3Effects.js';
import { createIslandsOfLight } from '../world/p3Islands.js';


// Every exported scene carries Unity's XR Interaction Toolkit rig (XR Origin,
// controllers, locomotion system, teleport area, event system, ...) because
// the export-time filter only checked *scene-root* object names, while in
// practice all of that lives nested under one "XR Interaction Setup" node.
// Strip it out at load time instead of re-exporting.
const RIG_NAME_PATTERNS = [
  'xr interaction setup',
  'xr origin',
  'xr rig',
  'camera offset',
  'locomotion system',
  'main camera',
  'eventsystem',
  'event system',
  'input action manager',
  'xr interaction manager',
  'tunnelingvignette',
  'teleportation environment',
  'gaze interactor',
  'gaze stabilized',
  'left controller',
  'right controller',
  'teleport area',
];

function normalizeName(name) {
  // GLTFLoader sanitizes node names (spaces become underscores, etc.), so
  // compare on letters/digits only rather than the raw Unity object name.
  return (name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isRigNode(name) {
  const normalized = normalizeName(name);
  return RIG_NAME_PATTERNS.some((pattern) => normalized.includes(pattern.replace(/[^a-z0-9]/g, '')));
}

// Every exported scene still carries Unity's "XR Origin (XR Rig)" transform
// (it only gets stripped visually by pruneRigObjects, below) - and that node
// is exactly where the scene's original author stood the player in Unity.
// levelConfig.js used to hardcode the same guessed spawn point for every
// level, which only lined up with each scene's real geometry by accident:
// the actual exported content in most P-areas sits tens to a hundred-plus
// units away from world origin (verified against each .glb's own mesh
// bounds), so a fixed guess left the player staring at empty space with
// only the (also fixed-position) return portal nearby - which read as "WASD
// only moves the portal ring" even though the rig was moving correctly.
// Reading the real transform fixes spawn position *and* facing for every
// level in one shot, instead of hand-tuning eight magic-number spawn points.
function findSpawnTransform(root) {
  let originNode = null;
  root.traverse((obj) => {
    if (!originNode && normalizeName(obj.name).includes('xrorigin')) originNode = obj;
  });
  if (!originNode) return null;

  originNode.updateWorldMatrix(true, false);
  const position = originNode.getWorldPosition(new THREE.Vector3());

  // Object3D.getWorldDirection() reports the node's local +Z axis in world
  // space, which is also where this glTF export puts Unity's own "forward"
  // (verified empirically: for every hub/P1/P4 screenshot, negating this
  // pointed the desktop camera at the *empty* side of the spawn room, away
  // from the actual modeled content - so, unlike THREE.Camera, do NOT negate
  // it here).
  const forward = originNode.getWorldDirection(new THREE.Vector3());

  return { position, forward };
}

// Every exported scene carries its own real Unity "Directional Light" - the
// .glb embeds it via the KHR_lights_punctual extension (color + intensity +
// direction), which GLTFLoader turns into a real THREE.DirectionalLight -
// but until now nothing read it: the app lit every level with one identical
// hardcoded white sun, so P3's actual warm/dim lighting (or any other
// level's) was masked by a generic light pointing the wrong way. Pull the
// real light's data out and remove the light node itself (leaving one
// caller-managed sun to drive, rather than double-lighting the scene with
// both the real light and the fixed global one).
function extractPrimaryLight(root) {
  let light = null;
  root.traverse((obj) => {
    if (!light && obj.isDirectionalLight) light = obj;
  });
  if (!light) return null;

  root.updateMatrixWorld(true);
  const position = light.getWorldPosition(new THREE.Vector3());
  const targetPosition = light.target
    ? light.target.getWorldPosition(new THREE.Vector3())
    : position.clone().add(new THREE.Vector3(0, -1, 0));
  const direction = targetPosition.sub(position);
  if (direction.lengthSq() < 1e-8) direction.set(0, -1, 0);
  direction.normalize();

  const color = light.color.clone();
  const intensity = light.intensity;

  light.parent && light.parent.remove(light);
  if (light.target && light.target.parent) light.target.parent.remove(light.target);

  return { direction, color, intensity };
}

function pruneRigObjects(root) {
  const toRemove = [];
  const visit = (object) => {
    if (isRigNode(object.name)) {
      toRemove.push(object);
      return; // whole subtree goes with it, no need to descend further
    }
    [...object.children].forEach(visit);
  };
  [...root.children].forEach(visit);
  toRemove.forEach((obj) => obj.parent && obj.parent.remove(obj));
}

// In the hub scene, 7 crystal props named exactly "p1".."p7" are scattered
// around the static jade monument ("VR monument") - each one individually
// spins in the original Unity scene (RotateSelfY.cs on each crystal), not
// the monument itself and not the whole scene.
const CRYSTAL_NAME = /^p[1-7]$/i;

function findCrystalNodes(root) {
  const found = [];
  root.traverse((obj) => {
    if (CRYSTAL_NAME.test(obj.name)) found.push(obj);
  });
  return found;
}

// The real Unity-authored return-trigger object for each non-hub, non-P7
// level - traced (per scene) via its actual SceneSwitcher.SwitchScene event
// wiring back to the exact GameObject that fires it, not a guessed offset
// from spawn:
//   p1 - the small red platonic-solid ball the artist explicitly named
//        "center" (the visual focal point of the crystal field); the actual
//        SwitchScene collider is a separate, unrelated tiny Default-Material
//        placeholder cube nearby with no visual role of its own, so that one
//        is just hidden rather than used as the marker's position
//   p2 - the node literally named "太阳" (the golden sun prop)
//   p3 - the one light-grey rock among the rock cluster (Material.003)
//   p4 - the game-controller prop ("Controller.001_Controller_0")
//   p5 - an empty, mesh-less transform (genuinely invisible in-world)
//   p6 - the "MasterKey" prop
// p1/p4/p5/p6 use the sanitized names GLTFLoader produces (spaces/dots
// stripped), not the raw Unity object names.
const RETURN_TRIGGER_RULES = {
  p1: {
    match: (o) => o.isMesh && o.name === 'center',
    hideMatch: (o) => o.isMesh && o.name === '立方体_317',
    radius: 0.3,
  },
  p2: { match: (o) => o.name === '太阳', radius: 0.6 },
  p3: { match: (o) => o.name === 'Aset_rock_rough_S_ue2kefzfa_LOD2', radius: 2.0 },
  p4: { match: (o) => o.name === 'Controller001_Controller_0', radius: 1.3 },
  p5: { match: (o) => o.name === 'Cube' && !o.isMesh, radius: 0.5 },
  p6: { match: (o) => o.name === 'MasterKey', radius: 1.0 },
};

function findReturnTrigger(levelId, root) {
  const rule = RETURN_TRIGGER_RULES[levelId];
  if (!rule) return null;
  let found = null;
  let toHide = null;
  root.traverse((obj) => {
    if (!found && rule.match(obj)) found = obj;
    if (!toHide && rule.hideMatch && rule.hideMatch(obj)) toHide = obj;
  });
  if (!found) return null;
  if (toHide) toHide.visible = false;
  return { position: found.getWorldPosition(new THREE.Vector3()), radius: rule.radius };
}

// Each hub crystal's glow, matched by eye to how the crystal actually looks
// in the hub (its texture under the hub's light, P3 after its deep-blue
// recolour). P6's crystal is near black, so its halo is a dark smoke.
const CRYSTAL_GLOW = {
  p1: { color: 0xf0487e }, // red crystal, pink-red
  p2: { color: 0xd9a032 }, // amber, between its brown and yellow
  p3: { color: 0x3d63e6 }, // deep blue
  p4: { color: 0xf03cc4 }, // magenta
  p5: { color: 0xa98be0 }, // lavender amethyst
  p6: { color: 0x1c1d21, dark: true }, // black
  p7: { color: 0x2ec48f }, // emerald
};

export class SceneManager {
  constructor({ scene, playerRig, renderer }) {
    this.scene = scene;
    this.renderer = renderer;
    this.playerRig = playerRig;
    this.levels = LEVELS;
    this.current = null;

    this.content = new THREE.Group();
    this.content.name = 'level-content';
    scene.add(this.content);

    this.portals = new THREE.Group();
    this.portals.name = 'portals';
    scene.add(this.portals);

    this._loadToken = 0;
    this.onLevelChange = null; // optional callback(level, spawn, lighting)
    // Optional loading callbacks for the overlay: onLevelStart(level),
    // onLevelProgress(level, bytesLoaded, bytesTotal or 0 if unknown),
    // onLevelError(level, error).
    this.onLevelStart = null;
    this.onLevelProgress = null;
    this.onLevelError = null;
    this._activeEffects = []; // per-level effect controllers (fog, tree dissolve, ...) needing per-frame updates
  }

  getLevel(id) {
    return this.levels.find((l) => l.id === id);
  }

  async goTo(id) {
    const level = this.getLevel(id);
    if (!level) return;
    const token = ++this._loadToken;
    this.onLevelStart?.(level);

    // The current level stays on screen while the next one downloads; it is
    // only cleared once the new one is ready, and kept if the download fails.
    let root;
    try {
      // A level built entirely in code (P3 now) has no model to download.
      root = level.glb
        ? await loadLevelRoot(level.glb, (loaded, total) => {
            if (token === this._loadToken) this.onLevelProgress?.(level, loaded, total);
          })
        : new THREE.Group();
    } catch (err) {
      console.error(`[SceneManager] Failed to load ${level.glb}`, err);
      if (token === this._loadToken) this.onLevelError?.(level, err);
      return;
    }
    if (token !== this._loadToken) return; // a newer navigation superseded this one

    this._clear();

    const spawnTransform = findSpawnTransform(root);

    if (level.id === 'p1') {
      // Scale the whole level up around the player's own spawn point (not
      // world origin) so the player's standing position doesn't move, but
      // everything else grows and recedes proportionally to its distance
      // from them - the "everything here is just bigger than you" read the
      // space is going for, rather than a uniform origin-centered blow-up
      // that would also drag the player's start point off to one side.
      const GIANT_SCALE = 1.5;
      const pivot = spawnTransform ? spawnTransform.position : new THREE.Vector3();
      root.scale.setScalar(GIANT_SCALE);
      root.position.copy(pivot).multiplyScalar(1 - GIANT_SCALE);
      root.updateMatrixWorld(true);
    }

    pruneRigObjects(root);

    root.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    this.content.add(root);

    const primaryLight = extractPrimaryLight(root);
    const bbox = new THREE.Box3().setFromObject(root);
    const bboxInfo = bbox.isEmpty()
      ? { center: spawnTransform ? spawnTransform.position.clone() : new THREE.Vector3(), radius: 20 }
      : { center: bbox.getCenter(new THREE.Vector3()), radius: bbox.getSize(new THREE.Vector3()).length() / 2 };

    let spawn = spawnTransform || {
      position: new THREE.Vector3(level.spawn[0], level.spawn[1], level.spawn[2]),
      forward: new THREE.Vector3(0, 0, -1),
    };
    if (!spawnTransform && level.glb) {
      console.warn(`[SceneManager] No "XR Origin" node found in ${level.glb}, falling back to configured spawn.`);
    }

    let returnPortalOverride = null;
    if (level.id === 'p7') {
      const { volumeMeshes, groundY, returnMarkerPosition } = applyP7Overrides(root, spawn.position);
      if (returnMarkerPosition) {
        returnPortalOverride = { position: returnMarkerPosition, color: 0x39ff8a, emissiveIntensity: 0.9, opacity: 0.28 };
      }
      const bubbles = createBubbleField(volumeMeshes, groundY);
      if (bubbles) {
        this.content.add(bubbles.object3D);
        this._activeEffects.push(bubbles);
      }
      const dissolve = setupTreeDissolve(root, () => this.getPointerRays?.() ?? []);
      if (dissolve) {
        this.content.add(dissolve.object3D);
        this._activeEffects.push(dissolve);
      }
      const rain = createRain();
      this.content.add(rain.object3D);
      this._activeEffects.push(rain);
    } else if (!level.isHub) {
      const trigger = findReturnTrigger(level.id, root);
      if (trigger) {
        returnPortalOverride = {
          position: trigger.position,
          color: level.color,
          radius: trigger.radius,
          emissiveIntensity: 0.5,
          opacity: 0.3,
        };
      }
      if (level.id === 'p4') {
        const closed = createP4Enclosure(root);
        if (closed) {
          this.content.add(closed.object3D);
          this._activeEffects.push(closed);
        }
      }
      if (level.id === 'p6') {
        const p6 = createP6Changes(root, spawn, () => this.getXrStick?.() ?? { x: 0, y: 0 });
        this.content.add(p6.object3D);
        this._activeEffects.push(p6);
      }
      if (level.id === 'p1') {
        const classified = classifyShards(root);
        const eyeballs = replaceConeShardsWithEyeballs(root, classified);
        if (eyeballs) {
          this.content.add(eyeballs.object3D);
          this._activeEffects.push(eyeballs);
        }
        const tumble = createGroundRingTumble(root, classified);
        if (tumble) this._activeEffects.push(tumble);
        const blood = applyBloodSurface(root);
        if (blood) {
          this.content.add(blood.object3D);
          this._activeEffects.push(blood);
        }
        this._activeEffects.push(batchStillDuplicates(root));
        const watched = createWatchedRoom(root, classified, spawn.position, eyeballs?.object3D ?? null);
        if (watched) {
          this.content.add(watched.object3D);
          this._activeEffects.push(watched);
        }
      }
      if (level.id === 'p2') {
        const threads = createFingerThreads(root);
        if (threads) this.content.add(threads);

        // her feedback: no wall at the hands; a forest of hands and threads
        // under a net that closes over the whole world; feet on the ground
        const forest = createHandForest(root, spawn.position, () => this.getHandAnchors?.() ?? []);
        this.content.add(forest.object3D);
        this._activeEffects.push(forest);
        // arriving, look straight ahead over the sand (the default aims at the
        // ground 6 m off, which from the raised eye shows mostly sand)
        spawn.lookAt = spawn.position.clone().addScaledVector(spawn.forward, 14).setY(spawn.position.y + 2.1);

        let sun = null;
        root.traverse((obj) => {
          if (!sun && obj.name === '太阳') sun = obj.getWorldPosition(new THREE.Vector3());
        });
        if (sun) {
          const atmosphere = createSunAtmosphere(sun);
          this.content.add(atmosphere.object3D);
          this._activeEffects.push(atmosphere);
        }
      }
      if (level.id === 'p3') {
        // Her islands at night, and the sequence on top of them (see
        // p3Islands.js), under the existing twinkling stars.
        const stars = createStarDome();
        this.content.add(stars.object3D);
        this._activeEffects.push(stars);

        const islands = createIslandsOfLight({
          scene: this.scene,
          portals: this.portals,
          spawn: spawn.position,
          root,
          getHand: () => this.getHandAnchor?.(),
        });
        if (islands) {
          const look = islands.faceTarget.clone().sub(spawn.position).setY(0).normalize();
          spawn = { position: spawn.position, forward: look };
          this.content.add(islands.object3D);
          this._activeEffects.push(islands);
          // the way back: a quiet glass bead on her island, riding up with it
          returnPortalOverride = {
            position: islands.portalPosition,
            color: 0xd9dde6,
            radius: 0.2,
            emissiveIntensity: 0.12,
            opacity: 0.14,
            glowOpacity: 0.12,
          };
        }

        const collision = createTerrainCollision(root);
        if (collision) this._activeEffects.push(collision);
      }
    }

    // Warm, hazy fog for P2's dusty backlit mood. Darker than the sky's own
    // bright tan, on purpose - distant things fade toward this color, and a
    // bright fog color would have just washed everything out instead of
    // letting it fall into shadow the way the point light near the sun
    // (p2Effects.js) is meant to contrast against. Explicitly reset to null
    // for every other level (rather than only ever setting it) so it can't
    // leak into a scene that never asked for it.
    this.scene.fog = level.id === 'p2' ? new THREE.FogExp2(0x241506, 0.022)
      // P1: the grey mist from the participant's account (it breathes; see createWatchedRoom)
      : level.id === 'p1' ? new THREE.FogExp2(0x464a50, 0.05)
      // the hub: a light mist, so the far crystals and fragments soften
      : level.isHub ? new THREE.FogExp2(0xcfd8e8, 0.008)
      : null;

    const crystalPositions = new Map();
    const crystalBounds = new Map();
    const crystalColours = new Map();
    const crystalNodes = new Map();
    if (level.isHub) {
      const crystals = findCrystalNodes(root);
      if (crystals.length > 0) {
        // Three crystals were placed in each other's spots. Each crystal keeps
        // its own look and its own space; they move round one place so the
        // numbers run in order round the monument: the black one (black box,
        // tunnel) to the P4 spot, the pink one (the room with the game
        // controllers) to the P5 spot, the white one (the queue) to the P6
        // spot. Their titles are in levelConfig.js.
        const byName = (n) => crystals.find((c) => c.name.toLowerCase() === n);
        const [c4, c5, c6] = ['p4', 'p5', 'p6'].map(byName);
        if (c4 && c5 && c6) {
          const [w4, w5, w6] = [c4, c5, c6].map((c) => c.getWorldPosition(new THREE.Vector3()));
          const place = (c, w) => {
            c.position.copy(c.parent ? c.parent.worldToLocal(w.clone()) : w);
            c.updateMatrixWorld(true);
          };
          place(c6, w4); // black → the P4 spot
          place(c4, w5); // pink → the P5 spot
          place(c5, w6); // white → the P6 spot
        }
        crystals.forEach((crystal) => {
          registerRotator(crystal, { speed: 25, clockwise: true });
          crystalPositions.set(crystal.name.toLowerCase(), crystal.getWorldPosition(new THREE.Vector3()));
          crystalNodes.set(crystal.name.toLowerCase(), crystal);
          // the whole crystal, so a click anywhere on it travels (it spins,
          // so a sphere around it covers every turn)
          crystalBounds.set(crystal.name.toLowerCase(), new THREE.Box3().setFromObject(crystal).getBoundingSphere(new THREE.Sphere()));
        });

        // P3's crystal takes the deep blue of her night sea.
        root.getObjectByName('p3_1')?.traverse?.((o) => {
          if (!o.isMesh) return;
          o.material = o.material.clone();
          o.material.color.setHex(0x1a3576);
          o.material.emissive.setHex(0x050f30);
        });
        // P2's crystal: a clear gem shading from brown through amber to
        // yellow along its length, glowing at its edges
        crystals.filter((c) => /^p2(_\d+)?$/i.test(c.name)).forEach((crystal) => {
          crystal.traverse((o) => {
            if (!o.isMesh) return;
            o.geometry.computeBoundingBox();
            const size = o.geometry.boundingBox.getSize(new THREE.Vector3());
            const axis = size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2;
            const lo = o.geometry.boundingBox.min.getComponent(axis);
            const hi = o.geometry.boundingBox.max.getComponent(axis);
            const m = o.material.clone();
            m.color.setHex(0xffffff);
            m.emissive.setHex(0x2a1a00);
            // a clear gem: see-through, glossy, catching the sky
            m.transparent = true;
            m.opacity = 0.84;
            m.roughness = 0.04;
            m.metalness = 0.55;          // reflections take the gem's own yellow
            m.envMapIntensity = 1.8;
            m.onBeforeCompile = (shader) => {
              shader.uniforms.uRange = { value: new THREE.Vector2(lo, hi) };
              shader.vertexShader = shader.vertexShader
                .replace('#include <common>', '#include <common>\nuniform vec2 uRange;\nvarying float vAlong;')
                .replace('#include <begin_vertex>', `#include <begin_vertex>\nvAlong = (position[${axis}] - uRange.x) / (uRange.y - uRange.x);`);
              shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', '#include <common>\nvarying float vAlong;')
                .replace('#include <map_fragment>', `#include <map_fragment>
                  {
                    // P2's sky: deep amber, gold at the horizon, pale sand below
                    // brown at one end, through amber, to clear yellow
                    vec3 c0 = vec3(0.28, 0.11, 0.03);
                    vec3 c1 = vec3(0.86, 0.50, 0.08);
                    vec3 c2 = vec3(1.00, 0.86, 0.24);
                    float t = smoothstep(0.2, 0.8, vAlong);
                    vec3 g = t < 0.5 ? mix(c2, c1, t * 2.0) : mix(c1, c0, (t - 0.5) * 2.0);
                    float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
                    diffuseColor.rgb = g * (0.3 + 1.2 * lum * lum);   // deeper inside, bright facets
                    p2Glow = g;
                  }`)
                .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n{ float rim = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition))); totalEmissiveRadiance += p2Glow * vec3(1.0, 0.75, 0.3) * (0.3 + 0.7 * rim * rim); }')
                .replace('void main() {', 'void main() {\nvec3 p2Glow = vec3(0.0);');
            };
            m.customProgramCacheKey = () => `p2-amber-${axis}`;
            o.material = m;
          });
        });
        // each crystal's glow takes the colour the crystal itself shows
        crystals.forEach((crystal) => {
          const id = crystal.name.toLowerCase().replace(/_\d+$/, '');
          if (CRYSTAL_GLOW[id]) crystalColours.set(crystal.name.toLowerCase(), CRYSTAL_GLOW[id]);
        });
      } else {
        console.warn('[SceneManager] No p1..p7 crystal nodes found in hub scene, skipping rotation.');
      }
    }

    if (level.isHub) {
      // the opening view: stand lower and nearer, looking up at the monument
      // against the light behind it
      const monumentCenter = new THREE.Vector3(-1, 11, 58);
      const pos = new THREE.Vector3(HUB_EYE.x, HUB_EYE.y - 1.6, HUB_EYE.z);
      spawn = { position: pos, forward: monumentCenter.clone().sub(pos).setY(0).normalize(), lookAt: new THREE.Vector3(-1, 16, 58) };
      const godlight = createHubGodlight({ spawn: pos.clone().setY(pos.y + 1.6), monumentCenter, root, scene: this.scene });
      this.content.add(godlight.object3D);
      this._activeEffects.push(godlight);
      // a still mirror lake at your feet (world/hubLake.js)
      const lake = createHubLake({ y: pos.y });
      this.content.add(lake.object3D);
      this._activeEffects.push(lake);
    }

    this.playerRig.position.copy(spawn.position);
    this.playerRig.rotation.set(0, 0, 0);

    await applyEnvironment(this.scene, level);
    if (token !== this._loadToken) return;
    this._activeEffects.forEach((e) => e.afterEnvironment?.(this.scene, this.renderer));

    this._buildPortals(level, spawn, crystalPositions, returnPortalOverride, crystalBounds, crystalColours, crystalNodes);
    if (level.id === 'p2') {
      // the sun is drawn as a sun now (p2Effects.js); its old prop and the
      // marker ball go, the way back stays: a tap anywhere on the sun's
      // bright core (a larger unseen target than the ball was)
      root.getObjectByName('太阳')?.traverse((o) => { if (o.isMesh) o.visible = false; });
      this.portals.children.forEach((p) => {
        if (p.userData.targetLevelId !== 'hub') return;
        p.traverse((o) => { if (o !== p) { o.visible = false; if (o.isSprite) o.raycast = () => {}; } });
        const hit = new THREE.Mesh(new THREE.SphereGeometry(1.8, 12, 8), new THREE.MeshBasicMaterial());
        hit.visible = false;
        p.add(hit);
      });
    }
    if (level.id === 'p6') {
      // P6 has no ball to click: the way out is walking into the light
      this.portals.children.forEach((p) => { p.visible = false; p.userData.targetLevelId = null; });
    }
    this.current = level.id;
    if (this.onLevelChange) this.onLevelChange(level, spawn, { light: primaryLight, bbox: bboxInfo });
  }

  _clear() {
    clearRotators();
    this._activeEffects.forEach((effect) => effect.dispose && effect.dispose());
    this._activeEffects = [];
    while (this.content.children.length) this.content.remove(this.content.children[0]);
    while (this.portals.children.length) this.portals.remove(this.portals.children[0]);
  }

  // Per-frame hook for level effects that need it (fog drift, tree-dissolve
  // crosshair raycasting, P1's eyes watching the player via gazeTarget...)
  // - a no-op on levels without any.
  update(delta, raycaster, camera, gazeTarget) {
    this._activeEffects.forEach((effect) => effect.update(delta, raycaster, camera, gazeTarget));
  }

  // Second per-frame hook, called *after* movement has been applied: lets a
  // level's effects (e.g. P7's climbable bubbles/floor) clamp the player
  // rig's height so it can't sink through them. There's no general physics
  // engine here, so this is deliberately just a "rest on the highest
  // surface under your feet" correction, not full collision.
  resolveCollisions(playerRig) {
    this._activeEffects.forEach((effect) => effect.resolveCollision && effect.resolveCollision(playerRig));
  }

  // Portals used to sit at hardcoded world coordinates on the assumption
  // that every scene's content was exported near world origin - not true
  // (see findSpawnTransform above), so they're now placed relative to the
  // level's real spawn point instead. In the hub specifically, each P-area
  // already has its own real entrance in Unity - the matching "p1".."p7"
  // crystal prop (Ruby for P1, Orange Citrine for P2, ...) - so the portal
  // marker wraps that crystal in place instead of laying portals out on a
  // synthetic circle.
  _buildPortals(level, spawn, crystalPositions = new Map(), returnPortalOverride = null, crystalBounds = new Map(), crystalColours = new Map(), crystalNodes = new Map()) {
    const eyeHeight = spawn.position.y + 1.2;
    if (level.isHub) {
      const others = this.levels.filter((l) => !l.isHub);
      const radius = 4.5;
      others.forEach((target, i) => {
        const crystalPos = crystalPositions.get(target.id);
        let x, y, z;
        if (crystalPos) {
          ({ x, y, z } = crystalPos);
        } else {
          const angle = (i / others.length) * Math.PI * 2;
          x = spawn.position.x + Math.sin(angle) * radius;
          y = eyeHeight;
          z = spawn.position.z - Math.cos(angle) * radius;
        }
        const shown = crystalColours.get(target.id);
        const portal = createPortal(target.title, shown?.color ?? target.color, 0.4, shown?.dark ? { smoke: true, glowOpacity: 0.55, emissiveIntensity: 0 } : {});
        portal.position.set(x, y, z);
        portal.lookAt(new THREE.Vector3(spawn.position.x, y, spawn.position.z));
        portal.userData.targetLevelId = target.id;
        // An invisible hit volume over the whole crystal, not just the small
        // glowing marker at its centre: participants found the marker hard
        // to click. Never drawn, only hit by the click / controller ray.
        const bounds = crystalBounds.get(target.id);
        if (bounds) {
          const hit = new THREE.Mesh(
            new THREE.SphereGeometry(Math.max(bounds.radius * 1.08, 0.6), 20, 14),
            new THREE.MeshBasicMaterial({ visible: false })
          );
          hit.name = `portal-hit-${target.id}`;
          hit.userData.isPortalPart = true;
          portal.add(hit);
          portal.updateMatrixWorld(true);
          hit.position.copy(portal.worldToLocal(bounds.center.clone()));

          // No glass ball: a soft, feathered radiance spread over the whole
          // crystal in its own colour, so each one looks lit from within.
          const [ball, glow] = portal.children;
          ball.visible = false;
          glow.material.map = makeFeatherTexture();
          // tinted light, not added light: added light vanishes against the
          // bright sky, a tint reads on sky and cloud alike
          glow.material.blending = THREE.NormalBlending;
          glow.material.opacity = shown?.dark ? 0.55 : 0.62;
          glow.material.needsUpdate = true;
          glow.scale.setScalar(bounds.radius * 2.1);
          // the halo sits just behind the crystal as seen from the viewer,
          // so it glows around the crystal without veiling it
          const centreLocal = hit.position.clone();
          const centreWorld = bounds.center.clone();
          const toViewer = new THREE.Vector3();
          const viewerPos = new THREE.Vector3();
          glow.onBeforeRender = (_r, _s, camera) => {
            camera.getWorldPosition(viewerPos);
            toViewer.subVectors(viewerPos, centreWorld).normalize();
            glow.position.copy(centreLocal).addScaledVector(portal.worldToLocal(centreWorld.clone().addScaledVector(toViewer, -bounds.radius * 0.7)).sub(centreLocal), 1);
            glow.updateMatrixWorld();
            glow.modelViewMatrix.multiplyMatrices(camera.matrixWorldInverse, glow.matrixWorld);
          };
          // and a faint inner light on the crystal itself
          if (shown && !shown.dark) {
            const crystal = crystalNodes.get(target.id);
            crystal?.traverse((o) => {
              if (!o.isMesh || !o.material?.emissive) return;
              const prev = o.material;
              o.material = prev.clone();
              // a clone loses any shader change made earlier (P2's gradient): keep it
              o.material.onBeforeCompile = prev.onBeforeCompile;
              o.material.customProgramCacheKey = prev.customProgramCacheKey;
              o.material.emissive.lerp(new THREE.Color(shown.color), 0.45);
            });
          }
        }
        this.portals.add(portal);
      });
    } else {
      const hub = this.getLevel('hub');
      let portal;
      if (returnPortalOverride) {
        // The level has its own real Unity-authored return marker - use its
        // exact position, sized to the real trigger object, instead of
        // guessing an offset from spawn.
        const { position, color, radius, emissiveIntensity, opacity, glowOpacity } = returnPortalOverride;
        portal = createPortal(`Back to ${hub.title}`, color ?? hub.color, radius ?? 0.5, { emissiveIntensity, opacity, glowOpacity });
        portal.position.copy(position);
      } else {
        const flatForward = new THREE.Vector3(spawn.forward.x, 0, spawn.forward.z);
        if (flatForward.lengthSq() < 1e-6) flatForward.set(0, 0, -1);
        flatForward.normalize();

        portal = createPortal(`Back to ${hub.title}`, hub.color);
        portal.position.copy(spawn.position).addScaledVector(flatForward, 2.5);
        portal.position.y = eyeHeight;
      }
      portal.lookAt(spawn.position.x, eyeHeight, spawn.position.z);
      portal.userData.targetLevelId = 'hub';
      this.portals.add(portal);
    }
  }

  getSelectableObjects() {
    return this.portals.children;
  }

  // a click / tap / trigger that did not land on a portal: offer it to the
  // level's own things (P1's eyes and cameras). True if something took it.
  trySelect(ray) {
    return this._activeEffects.some((e) => e.onSelect?.(ray) === true);
  }
}
