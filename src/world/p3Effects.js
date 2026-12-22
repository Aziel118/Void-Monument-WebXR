import * as THREE from 'three';

// A twinkling star layer added on top of P3's existing cube sky (which
// didn't need replacing, unlike P1/P2's) - a large sphere of points well
// outside the real scene content, so they read as sitting behind the
// terrain/rocks via ordinary depth testing rather than painted over them.
// Each star's brightness pulses on its own phase/speed (set per-vertex, via
// a tiny custom shader - PointsMaterial alone can't vary opacity per point)
// so they twinkle independently instead of in lockstep.
const STAR_COUNT = 500;
const STAR_RADIUS = 260;

const twinkleVertexShader = `
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aSize;
  uniform float uTime;
  varying float vTwinkle;
  void main() {
    vTwinkle = 0.4 + 0.6 * (0.5 + 0.5 * sin(uTime * aSpeed + aPhase));
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (300.0 / -mvPosition.z);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const twinkleFragmentShader = `
  varying float vTwinkle;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    float alpha = (1.0 - d * 2.0) * vTwinkle;
    gl_FragColor = vec4(1.0, 1.0, 0.98, alpha);
  }
`;

export function createStarDome() {
  const positions = new Float32Array(STAR_COUNT * 3);
  const phases = new Float32Array(STAR_COUNT);
  const speeds = new Float32Array(STAR_COUNT);
  const sizes = new Float32Array(STAR_COUNT);

  for (let i = 0; i < STAR_COUNT; i++) {
    // Bias toward the upper hemisphere (a real sky's stars aren't visible
    // below the horizon/terrain anyway), spread with a proper spherical
    // distribution rather than clustering at the poles.
    const u = Math.random();
    const v = Math.random() * 0.65 + 0.35;
    const theta = u * Math.PI * 2;
    const phi = Math.acos(1 - 2 * v);
    const r = STAR_RADIUS * (0.85 + Math.random() * 0.15);
    positions[i * 3 + 0] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    phases[i] = Math.random() * Math.PI * 2;
    speeds[i] = 0.5 + Math.random() * 2.2;
    sizes[i] = 1.2 + Math.random() * 2.2;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

  const uniforms = { uTime: { value: 0 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: twinkleVertexShader,
    fragmentShader: twinkleFragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geometry, material);
  points.name = 'p3-star-dome';
  points.frustumCulled = false;

  return {
    object3D: points,
    update(delta) {
      uniforms.uTime.value += delta;
    },
  };
}

// P3's rock formations have no collision at all (nothing in this project
// does terrain collision outside P7's specialized bubble/ground handling),
// so walking into one of the large rock assemblies just walks straight
// through it. This pushes the player back out of any solid mesh it's
// overlapping, checked in a ring of horizontal directions each frame - a
// lightweight sphere-vs-mesh approximation via raycasting, not full
// physics, but enough to stop the obvious clip-through-a-mountain case.
const SOLID_NAME = /^Aset_rock|^Plane001$/;
const PLAYER_RADIUS = 0.45;
const RAY_COUNT = 10;
const RAY_DIRECTIONS = Array.from({ length: RAY_COUNT }, (_, i) => {
  const a = (i / RAY_COUNT) * Math.PI * 2;
  return new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
});

export function createTerrainCollision(root) {
  const solids = [];
  root.traverse((obj) => {
    if (obj.isMesh && SOLID_NAME.test(obj.name)) solids.push(obj);
  });
  if (solids.length === 0) return null;

  const raycaster = new THREE.Raycaster();
  const origin = new THREE.Vector3();

  return {
    update() {},
    resolveCollision(playerRig) {
      origin.copy(playerRig.position);
      origin.y += 1.0;
      RAY_DIRECTIONS.forEach((dir) => {
        raycaster.set(origin, dir);
        raycaster.far = PLAYER_RADIUS;
        raycaster.near = 0;
        const hits = raycaster.intersectObjects(solids, false);
        if (hits.length > 0 && hits[0].distance < PLAYER_RADIUS) {
          const penetration = PLAYER_RADIUS - hits[0].distance;
          playerRig.position.addScaledVector(dir, -penetration);
        }
      });
    },
  };
}
