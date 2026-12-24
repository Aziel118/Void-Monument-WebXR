import * as THREE from 'three';
import { createVortexSky, SKY_SMALL } from './hubSky.js';

let skyCache = null; // drawn once per visit to the site

// The opening view of the main island (draft): you stand lower and nearer,
// looking up at the Jade Void Monument against the light. The light comes
// from behind its top, so the monument reads as a darker shape with a bright
// rim, the sky behind it is the brightest thing in view, and a few soft
// shafts of light fall from the cloud behind it toward you. Small jade
// fragments drift around it, slowly.
//
// Nothing here is a new object in the world: only light, and fragments in
// the monument's own colour.

// One light, behind the monument as seen from where you arrive: the sky's
// opening (hubSky.js), the halo, the shafts and the sunlight all come from it.
export const EYE = new THREE.Vector3(-0.5, -1.9, 26); // eye height; below the monument and back from it, looking up at it whole
const SUN_EL = THREE.MathUtils.degToRad(40); // behind the monument's upper body
export const SUN_DIR = new THREE.Vector3(0, Math.sin(SUN_EL), Math.cos(SUN_EL));
const SOURCE = EYE.clone().addScaledVector(SUN_DIR, 120);

function featherTexture(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    grad.addColorStop(t, `rgba(255,255,255,${Math.exp(-t * t * 5) * (1 - t)})`);
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// one shaft of light: an open cone whose edges fade with the view angle
// (so it never shows a hard outline) and which fades out along its length
function makeShaftMaterial(color) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uStrength: { value: 0.0 },
      uTime: { value: 0 },
      uSeed: { value: Math.random() * 10 },
    },
    vertexShader: /* glsl */ `
      varying float vAlong;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        // ConeGeometry: tip at +h/2, base at -h/2 (uv.y 1 at the tip side)
        vAlong = uv.y;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vView = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uStrength;
      uniform float uTime;
      uniform float uSeed;
      varying float vAlong;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        float facing = abs(dot(normalize(vN), normalize(vView)));
        float edge = pow(facing, 2.2);                  // soft sides
        float len = smoothstep(0.0, 0.55, vAlong) * smoothstep(1.0, 0.86, vAlong); // fades out far, softly in near the source
        float breathe = 0.8 + 0.2 * sin(uTime * 0.35 + uSeed);
        float a = edge * len * uStrength * breathe;
        gl_FragColor = vec4(uColor * a, a);
      }`,
  });
}

// Jade lets light through: the monument glows from within where the light
// behind it comes through toward you, most at its thin edges, a little
// everywhere. (A cheap stand-in for real light through stone, so it costs
// almost nothing in the headset.)
const JADE_GLOW = new THREE.Color(0.62, 0.86, 0.84);
function makeTranslucent(mat) {
  if (mat.userData.translucent) return;
  mat.userData.translucent = true;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = { value: SUN_DIR };
    shader.uniforms.uJade = { value: JADE_GLOW };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSunDir;\nuniform vec3 uJade;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 Lv = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
          vec3 Vv = normalize(vViewPosition);            // toward the eye
          float through = pow(max(dot(-Vv, Lv), 0.0), 3.0); // looking toward the light
          float thin = 1.0 - abs(dot(normalize(normal), Vv)); // edges are thinner
          totalEmissiveRadiance += uJade * (0.04 + through * (0.12 + 0.5 * thin * thin * thin));
        }`);
  };
  mat.customProgramCacheKey = () => 'hub-jade-translucent';
  mat.needsUpdate = true;
}

export function createHubGodlight({ spawn, monumentCenter, root, scene }) {
  const group = new THREE.Group();
  group.name = 'hub-godlight';
  const disposables = [];
  const tex = featherTexture();
  disposables.push(tex);

  // the monument against the light: less of the sky's light on the side
  // facing you, so it reads as a darker jade shape with bright edges
  const touched = new Set();
  root?.traverse((o) => {
    if (!o.isMesh || !/^(New Material|Default-Material)$/.test(o.material?.name ?? '')) return;
    if (touched.has(o.material)) return;
    touched.add(o.material);
    o.material.envMapIntensity = 1.0; // its own jade, as it was
    makeTranslucent(o.material);
  });

  // --- the sky dome (its pictures come in afterEnvironment) ---
  // the base sky stays still; two cloud layers turn round the light at
  // different speeds, so the clouds drift and the nearer layer slides over
  // the farther one
  const domeMat = new THREE.ShaderMaterial({
    uniforms: {
      uBase: { value: null },
      uA: { value: null },
      uB: { value: null },
      uRotA: { value: new THREE.Matrix3() },
      uRotB: { value: new THREE.Matrix3() },
      uSun: { value: SUN_DIR.clone() },
      uFade: { value: 0 },
    },
    // drawn first among the see-through things; behind everything solid
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.BackSide,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uBase;
      uniform sampler2D uA;
      uniform sampler2D uB;
      uniform mat3 uRotA;
      uniform mat3 uRotB;
      uniform vec3 uSun;
      uniform float uFade;
      varying vec3 vDir;
      vec2 eq(vec3 d) {
        return vec2(atan(d.z, d.x) * 0.1591549 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.3183099 + 0.5);
      }
      void main() {
        vec3 d = normalize(vDir);
        vec4 col = texture2D(uBase, eq(d));
        float sky = smoothstep(-0.45, 0.12, d.y);   // the clouds thin out downward into the mist, no line
        vec4 a = texture2D(uA, eq(uRotA * d));
        col.rgb = mix(col.rgb, a.rgb, a.a * sky);
        vec4 b = texture2D(uB, eq(uRotB * d));
        col.rgb = mix(col.rgb, b.rgb, b.a * sky);
        // a veil of mist over the whole sky, thicker toward the horizon
        float mist = 0.16 + 0.3 * exp(-abs(d.y) * 4.0);
        col.rgb = mix(col.rgb, vec3(0.82, 0.86, 0.94), mist);
        // the light through the opening, over the clouds
        float ang = acos(clamp(dot(d, normalize(uSun)), -1.0, 1.0));
        col.rgb += vec3(0.8, 0.86, 1.0) * exp(-ang * ang * 26.0) * 0.6;
        gl_FragColor = vec4(col.rgb, uFade);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(400, 64, 32), domeMat);
  dome.visible = false;
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  dome.raycast = () => {};
  dome.onBeforeRender = (_r, _s, cam) => {
    cam.getWorldPosition(dome.position);
    dome.updateMatrixWorld();
  };
  group.add(dome);
  disposables.push(dome.geometry, domeMat);


  // --- clouds floating near you: round the monument's base and drifting
  //     past between you and it ---
  const puffs = [];
  const puffGroup = new THREE.Group();
  group.add(puffGroup);
  for (let i = 0; i < 34; i++) {
    const front = false; // none between you and the crystals: they washed them out
    const mat = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false, opacity: 0, toneMapped: false });
    const sp = new THREE.Sprite(mat);
    const size = front ? 9 + Math.random() * 10 : 14 + Math.random() * 22;
    sp.scale.set(size, size * 0.62, 1);
    sp.raycast = () => {};
    const ang = front ? (Math.random() - 0.5) * 2.2 - Math.PI / 2 : Math.PI / 2 + (Math.random() - 0.5) * 3.4; // the rest behind and beside it, not in front of the crystals
    puffs.push({
      sp,
      mat,
      r: front ? 14 + Math.random() * 8 : 12 + Math.random() * 16,
      a: ang,
      y: front ? -8 + Math.random() * 4 : -5 + Math.random() * 6,
      w: (Math.random() < 0.5 ? -1 : 1) * (0.008 + Math.random() * 0.01),
      bob: Math.random() * 6.28,
      o: front ? 0.4 + Math.random() * 0.2 : 0.5 + Math.random() * 0.25,
      tex: i % 4,
    });
    puffGroup.add(sp);
    disposables.push(mat);
  }

  // --- the light behind the top: a wide soft halo and a brighter core ---
  const haloMat = new THREE.SpriteMaterial({ map: tex, color: 0xf3f6ff, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const halo = new THREE.Sprite(haloMat);
  halo.scale.setScalar(150);
  halo.position.copy(SOURCE);
  const coreMat = new THREE.SpriteMaterial({ map: tex, color: 0xffffff, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const core = new THREE.Sprite(coreMat);
  core.scale.setScalar(30);
  core.position.copy(SOURCE);
  halo.renderOrder = core.renderOrder = -1;
  group.add(halo, core);
  disposables.push(haloMat, coreMat);

  // --- shafts of light from behind the monument, falling toward you ---
  const shafts = [];
  // they fall from the sun past the monument and down toward the sea in
  // front of it and to either side, so you see them from the side, as
  // streaks fanning out from behind the monument
  const ends = [
    // [x, y, z, radius at the far end, strength]
    [-30, -25, 52, 9, 0.5],
    [-17, -25, 44, 6, 0.6],
    [-6, -25, 40, 4.5, 0.55],
    [7, -25, 42, 5.5, 0.6],
    [19, -25, 47, 7, 0.55],
    [34, -25, 55, 10, 0.4],
    [-44, -10, 66, 8, 0.3],
    [46, -8, 70, 8, 0.3],
  ];
  ends.forEach(([x, y, z, r, k]) => {
    const end = new THREE.Vector3(x, y, z);
    const axis = end.clone().sub(SOURCE);
    const len = axis.length();
    const geo = new THREE.ConeGeometry(r, len, 32, 1, true);
    const mat = makeShaftMaterial(0xf6f7ff);
    mat.uniforms.uStrength.value = k;
    const cone = new THREE.Mesh(geo, mat);
    // cone tip (+y) at the source, opening away from it
    cone.position.copy(SOURCE).addScaledVector(axis, 0.5);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.clone().negate().normalize());
    cone.frustumCulled = false;
    cone.renderOrder = 2;
    cone.raycast = () => {};
    group.add(cone);
    shafts.push(mat);
    disposables.push(geo, mat);
  });

  // --- jade fragments drifting round the monument ---
  const FRAGS = 70;
  const fragGeo = new THREE.OctahedronGeometry(1, 0);
  fragGeo.scale(0.35, 1, 0.35);
  const fragMat = new THREE.MeshStandardMaterial({ color: 0xd6ece8, roughness: 0.18, metalness: 0.15, emissive: 0x2a4a48, emissiveIntensity: 0.35 });
  const frags = new THREE.InstancedMesh(fragGeo, fragMat, FRAGS);
  frags.raycast = () => {};
  frags.frustumCulled = false;
  const fragData = [];
  for (let i = 0; i < FRAGS; i++) {
    const near = i < 50;
    fragData.push({
      r: near ? 9 + Math.random() * 13 : 25 + Math.random() * 30,
      a: Math.random() * Math.PI * 2,
      y: monumentCenter.y + (Math.random() - 0.35) * (near ? 22 : 34),
      s: (near ? 0.25 : 0.4) + Math.pow(Math.random(), 3) * (near ? 1.1 : 1.8),
      w: (Math.random() < 0.5 ? -1 : 1) * (0.006 + Math.random() * 0.012),
      bob: Math.random() * Math.PI * 2,
      spin: new THREE.Vector3(Math.random(), Math.random(), Math.random()).normalize(),
      spinRate: 0.1 + Math.random() * 0.25,
      tilt: Math.random() * Math.PI,
    });
  }
  group.add(frags);
  disposables.push(fragGeo, fragMat);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const sc = new THREE.Vector3();
  let t = 0;
  let skyRenderer = null;
  let skyShown = 1; // 1: nothing to bring in
  const rotQ = new THREE.Quaternion();
  const rotM = new THREE.Matrix4();
  function placeFragments() {
    fragData.forEach((f, i) => {
      const a = f.a + t * f.w;
      p.set(monumentCenter.x + Math.cos(a) * f.r, f.y + Math.sin(t * 0.3 + f.bob) * 0.6, monumentCenter.z + Math.sin(a) * f.r);
      q.setFromAxisAngle(f.spin, f.tilt + t * f.spinRate);
      sc.setScalar(f.s);
      m.compose(p, q, sc);
      frags.setMatrixAt(i, m);
    });
    frags.instanceMatrix.needsUpdate = true;
  }
  placeFragments();

  let rush = false;
  const skyWaiters = [];
  return {
    object3D: group,
    // The loading screen waits on this, so the swirling sky is there when it
    // lifts (the old photo sky never shows on its own). Resolves at once
    // if the sky is already up.
    waitForSky() {
      if (skyShown >= 1 && dome.visible) return Promise.resolve();
      rush = true;
      return new Promise((r) => skyWaiters.push(r));
    },
    // after the level's own sky is applied: put the turning cloud sky in
    afterEnvironment(sc, renderer) {
      if (!renderer) return;
      if (!skyCache) skyCache = createVortexSky(renderer, SUN_DIR);
      skyRenderer = renderer;
      // until the sky is drawn the original photo stays as the background;
      // the drawn sky then fades in over it
      // shown on a dome round the eye, exactly as drawn (no tone mapping)
      // the monument keeps the light of the original sky photo (its own jade)
      domeMat.uniforms.uBase.value = skyCache.texture;
      domeMat.uniforms.uA.value = skyCache.layerA;
      domeMat.uniforms.uB.value = skyCache.layerB;
      skyShown = skyCache.ready ? 0.999 : 0;
    },
    update(delta) {
      t += delta;
      // the sky: drawn a little each frame, then faded in over the photo
      if (skyCache && skyRenderer && skyShown < 1) {
        // while the loading screen is still up nobody is looking, so draw
        // much faster (see waitForSky)
        if (!skyCache.ready) skyCache.step(skyRenderer, rush ? (SKY_SMALL ? 6 : 16) : undefined);
        else {
          if (!dome.visible) {
            dome.visible = true;
            puffs.forEach((p) => { p.mat.map = skyCache.puffs[p.tex]; p.mat.needsUpdate = true; });
          }
          skyShown = Math.min(1, skyShown + delta / (rush ? 0.4 : 1.5));
          if (skyShown >= 1) { rush = false; skyWaiters.splice(0).forEach((r) => r()); }
          domeMat.uniforms.uFade.value = skyShown;
          puffs.forEach((p) => { p.mat.opacity = p.o * skyShown; });
          if (skyShown >= 1 && scene) scene.background = null;
        }
      }
      // the two cloud layers turn round the light; the nearer one faster
      rotQ.setFromAxisAngle(SUN_DIR, t * 0.010);
      domeMat.uniforms.uRotA.value.setFromMatrix4(rotM.makeRotationFromQuaternion(rotQ));
      rotQ.setFromAxisAngle(SUN_DIR, t * 0.018 + 1.3);
      domeMat.uniforms.uRotB.value.setFromMatrix4(rotM.makeRotationFromQuaternion(rotQ));
      puffs.forEach((p) => {
        const a = p.a + t * p.w;
        p.sp.position.set(monumentCenter.x + Math.cos(a) * p.r, p.y + Math.sin(t * 0.2 + p.bob) * 0.8, monumentCenter.z + Math.sin(a) * p.r);
      });
      shafts.forEach((s) => { s.uniforms.uTime.value = t; });
      haloMat.opacity = 0.78 + Math.sin(t * 0.25) * 0.07;
      placeFragments();
    },
    dispose() {
      if (scene) {
        scene.backgroundRotation.set(0, 0, 0);
        scene.environmentRotation.set(0, 0, 0);
      }
      disposables.forEach((d) => d.dispose());
    },
  };
}

export const HUB_SOURCE = SOURCE;
