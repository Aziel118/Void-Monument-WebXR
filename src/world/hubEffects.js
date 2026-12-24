import * as THREE from 'three';

// The opening view of the main island (draft): you stand lower and nearer,
// looking up at the Jade Void Monument against the light. The light comes
// from behind its top, so the monument reads as a darker shape with a bright
// rim, the sky behind it is the brightest thing in view, and a few soft
// shafts of light fall from the cloud behind it toward you. Small jade
// fragments drift around it, slowly.
//
// Nothing here is a new object in the world: only light, and fragments in
// the monument's own colour.

// The sky photo's own sun sits about 30.5 deg up. The sky is turned so that
// sun is straight behind the monument as seen from where you arrive, and
// everything (the halo, the shafts, the sunlight) comes from that one sun.
export const SKY_TURN = -Math.PI / 6; // radians about Y, applied to the sky
export const EYE = new THREE.Vector3(-0.5, -1.4, 40); // eye height; you stand a little below the monument's base
const SUN_EL = THREE.MathUtils.degToRad(30.5);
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

  // the sky turned so its sun is behind the monument; a little dimmer, so
  // the light around the sun and the shafts read against it
  if (scene) {
    scene.backgroundRotation.set(0, SKY_TURN, 0);
    scene.environmentRotation.set(0, SKY_TURN, 0);
    scene.backgroundIntensity = 0.72;
  }
  // the monument against the light: less of the sky's light on the side
  // facing you, so it reads as a darker jade shape with bright edges
  const touched = new Set();
  root?.traverse((o) => {
    if (!o.isMesh || !/^(New Material|Default-Material)$/.test(o.material?.name ?? '')) return;
    if (touched.has(o.material)) return;
    touched.add(o.material);
    o.material.envMapIntensity = 0.3;
    o.material.color.lerp(new THREE.Color(0x4f6f7c), 0.3);
  });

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
    update(delta) {
      t += delta;
      shafts.forEach((s) => { s.uniforms.uTime.value = t; });
      haloMat.opacity = 0.78 + Math.sin(t * 0.25) * 0.07;
      placeFragments();
    },
    dispose() {
      if (scene) {
        scene.backgroundRotation.set(0, 0, 0);
        scene.environmentRotation.set(0, 0, 0);
        scene.backgroundIntensity = 1;
      }
      disposables.forEach((d) => d.dispose());
    },
  };
}

export const HUB_SOURCE = SOURCE;
