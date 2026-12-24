import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { SKY_SMALL } from './hubSky.js';

// A still mirror lake under the main island: you stand on the water, and
// the island, the crystals and the turning sky are mirrored in it, a little
// soft and blurred, more so farther off, with a slow shiver on the surface.
// Far off it meets the misty horizon, so there is no edge.
//
// The mirror is a second, small picture of the scene (512 px, 256 on a
// phone), blurred when it is shown. The lake follows you sideways so it never
// ends.

const lakeShader = {
  name: 'HubLake',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uTime: { value: 0 },
    uEye: { value: new THREE.Vector3() },
    uMist: { value: new THREE.Color(0.82, 0.86, 0.94) },
    uDeep: { value: new THREE.Color(0.52, 0.6, 0.72) },
    uBlur: { value: 1 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorld;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vec4 w = modelMatrix * vec4(position, 1.0);
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec3 uEye;
    uniform vec3 uMist;
    uniform vec3 uDeep;
    uniform float uBlur;
    varying vec4 vUv;
    varying vec3 vWorld;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
    }
    // the mirror picture can hold a stray infinite or broken value (a very
    // bright spot); keep each sample in range so it cannot blot the blur
    vec3 tap(vec2 uv) {
      vec3 c = texture2D(tDiffuse, uv).rgb;
      if (!(c.r == c.r && c.g == c.g && c.b == c.b)) return vec3(0.8, 0.84, 0.92);
      return clamp(c, 0.0, 3.0);
    }
    void main() {
      vec3 toEye = uEye - vWorld;
      float dist = length(toEye.xz);
      vec3 v = normalize(toEye);
      // a slow shiver on the water
      vec2 p = vWorld.xz * 0.18;
      vec2 wob = vec2(noise(p + uTime * 0.05), noise(p.yx - uTime * 0.04)) - 0.5;
      vec2 uv = vUv.xy / vUv.w + wob * 0.006;
      // soft: twelve samples round each point, wider farther off
      float r = (0.004 + 0.010 * smoothstep(4.0, 120.0, dist)) * uBlur;
      vec3 refl = tap(uv) * 0.2;
      for (int i = 0; i < 12; i++) {
        float a = float(i) * 2.39996;
        float k = sqrt((float(i) + 0.5) / 12.0);
        refl += tap(uv + vec2(cos(a), sin(a)) * r * k) * (0.8 / 12.0);
      }
      // straight down you see a little into the water; toward the
      // horizon it is all mirror
      float fres = 0.62 + 0.38 * pow(1.0 - clamp(v.y, 0.0, 1.0), 3.0);
      vec3 col = mix(uDeep, refl, fres);
      // far off a little mist over it; toward the horizon the mirror meets
      // the misty sky by itself, so there is no edge
      col = mix(col, uMist, smoothstep(40.0, 400.0, dist) * 0.35);
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`,
};

export function createHubLake({ y }) {
  const size = SKY_SMALL ? 256 : 512;
  const lake = new Reflector(new THREE.CircleGeometry(395, 128), {
    textureWidth: size,
    textureHeight: size,
    clipBias: 0.003,
    multisample: SKY_SMALL ? 0 : 4,
    shader: lakeShader,
  });
  lake.rotation.x = -Math.PI / 2;
  lake.position.y = y;
  lake.material.fog = false;
  lake.frustumCulled = false;
  lake.raycast = () => {};
  const u = lake.material.uniforms;

  // the mirror's own picture on a phone: every other frame is plenty
  const draw = lake.onBeforeRender;
  let frame = 0;
  lake.onBeforeRender = function (renderer, scene, camera) {
    frame++;
    if (SKY_SMALL && !renderer.xr.isPresenting && frame % 2) return;
    draw.call(this, renderer, scene, camera);
  };

  const eye = new THREE.Vector3();
  return {
    object3D: lake,
    update(_delta, _raycaster, camera) {
      u.uTime.value += _delta;
      if (camera) {
        camera.getWorldPosition(eye);
        u.uEye.value.copy(eye);
        lake.position.x = eye.x;
        lake.position.z = eye.z;
      }
    },
    // you stand on the water and cannot go under it
    resolveCollision(rig) {
      if (rig.position.y < y) rig.position.y = y;
    },
    dispose() {
      lake.geometry.dispose();
      lake.material.dispose();
      lake.dispose?.();
    },
  };
}
