import * as THREE from 'three';
import { createVortexSky } from './hubSky.js';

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
export const EYE = new THREE.Vector3(-0.5, -1.4, 40); // eye height; you stand a little below the monument's base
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
    o.material.envMapIntensity = 1.0;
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
      uRings: { value: null },
      uTime: { value: 0 },
    },
    depthWrite: false,
    depthTest: false,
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
      varying vec3 vDir;
      vec2 eq(vec3 d) {
        return vec2(atan(d.z, d.x) * 0.1591549 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.3183099 + 0.5);
      }
      uniform sampler2D uRings;
      uniform float uTime;
      void main() {
        vec3 d = normalize(vDir);
        vec3 S = normalize(uSun);
        vec4 col = texture2D(uBase, eq(d));
        float ang = acos(clamp(dot(d, S), -1.0, 1.0));
        vec3 b1 = normalize(cross(S, vec3(0.0, 1.0, 0.0)));
        vec3 b2 = cross(b1, S);
        float az = atan(dot(d, b2), dot(d, b1)) * 0.1591549 + 0.5; // 0..1, matches the atlas
        float aboveSea = smoothstep(-0.04, 0.06, d.y);

        // far off, away from the light: ordinary soft cloud drifting by
        vec4 a = texture2D(uA, eq(uRotA * d));
        float far = smoothstep(1.7, 2.4, ang) * aboveSea;
        col.rgb = mix(col.rgb, mix(vec3(0.82, 0.86, 0.94), vec3(0.52, 0.59, 0.74), a.r), a.a * far);

        // rings of cloud round the light, from the farthest (innermost,
        // pale and soft) to the nearest (outermost, deeper in tone, firmer)
        for (int i = 0; i < 8; i++) {
          float k = float(i);
          float t = k / 7.0;
          float a0 = 0.16 + 0.17 * k + 0.012 * k * k;   // where the band starts
          float w = 0.32 + 0.06 * k;                       // how wide it is
          float v = (ang - a0) / w;
          if (v <= 0.0 || v >= 1.0) continue;
          float spin = (0.006 - 0.0011 * k) * uTime * (mod(k, 2.0) < 1.0 ? 1.0 : -0.7); // each ring turns slowly, its own way
          vec4 r = texture2D(uRings, vec2(az + spin + v * 0.06 + k * 0.02, (k + clamp(v, 0.02, 0.98)) / 8.0));
          // one side of the sky deeper (slate), the other paler with a little lilac
          t = smoothstep(0.22, 1.05, ang);   // tone by how far from the light, so the dark comes in within view
          float sideK = dot(normalize(d - S * dot(d, S)), b1);
          vec3 lit = mix(vec3(0.90, 0.93, 1.0), vec3(0.62, 0.69, 0.86), t);
          vec3 shadow = mix(vec3(0.50, 0.58, 0.78), vec3(0.17, 0.22, 0.38), t);
          shadow = mix(shadow, shadow * vec3(0.78, 0.8, 0.9), smoothstep(-0.2, 0.9, sideK) * t);
          lit = mix(lit, vec3(0.82, 0.78, 0.90), smoothstep(0.1, -0.9, sideK) * t * 0.45);
          vec3 c = mix(lit, shadow, clamp(r.r * 1.15 + t * 0.4, 0.0, 1.0)) + vec3(1.0, 0.99, 0.97) * r.g * (0.5 - 0.25 * t);
          float alpha = r.a * mix(0.6, 0.97, t) * mix(1.0, aboveSea, step(0.9, a0)) * (1.0 - smoothstep(1.9, 2.5, ang));
          col.rgb = mix(col.rgb, c, alpha);
        }
        // a soft brightness at the very centre, over the far rings
        col.rgb += vec3(0.9, 0.94, 1.0) * exp(-ang * ang * 30.0) * 0.35;
        gl_FragColor = vec4(min(col.rgb, vec3(1.0)), 1.0);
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
  for (let i = 0; i < 14; i++) {
    const front = i < 8;
    const mat = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false, opacity: 0, toneMapped: false });
    const sp = new THREE.Sprite(mat);
    const size = front ? 9 + Math.random() * 10 : 14 + Math.random() * 22;
    sp.scale.set(size, size * 0.62, 1);
    sp.raycast = () => {};
    const ang = front ? (Math.random() - 0.5) * 2.2 - Math.PI / 2 : Math.random() * Math.PI * 2;
    puffs.push({
      sp,
      mat,
      r: front ? 14 + Math.random() * 8 : 20 + Math.random() * 40,
      a: ang,
      y: front ? -6 + Math.random() * 8 : -6 + Math.random() * 20,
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
  const ends = []; // the rays are drawn in the sky itself now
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
  const rotQ = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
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

  return {
    object3D: group,
    // after the level's own sky is applied: put the turning cloud sky in
    afterEnvironment(sc, renderer) {
      if (!renderer) return;
      if (!skyCache) skyCache = createVortexSky(renderer, SUN_DIR);
      // shown on a dome round the eye, exactly as drawn (no tone mapping)
      sc.background = null;
      // the monument keeps the light of the original sky photo, its own jade
      domeMat.uniforms.uBase.value = skyCache.texture;
      domeMat.uniforms.uA.value = skyCache.layerA;
      domeMat.uniforms.uB.value = skyCache.layerB;
      domeMat.uniforms.uRings.value = skyCache.rings;
      dome.visible = true;
      puffs.forEach((p) => { p.mat.map = skyCache.puffs[p.tex]; p.mat.opacity = p.o; p.mat.needsUpdate = true; });
    },
    update(delta) {
      t += delta;
      domeMat.uniforms.uTime.value = t;
      // the two cloud layers drift slowly sideways; the higher one a little faster
      rotQ.setFromAxisAngle(UP, t * 0.006);
      domeMat.uniforms.uRotA.value.setFromMatrix4(rotM.makeRotationFromQuaternion(rotQ));
      rotQ.setFromAxisAngle(UP, t * 0.010 + 1.3);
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
