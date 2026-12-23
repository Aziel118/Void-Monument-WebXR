import * as THREE from 'three';

let glowTexture = null;
export function makeGlowTexture() {
  if (glowTexture) return glowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,255,255,0.9)');
  gradient.addColorStop(0.5, 'rgba(255,255,255,0.25)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  glowTexture = new THREE.CanvasTexture(canvas);
  return glowTexture;
}

// A teleport "portal" marker: a soft, borderless glass sphere wrapped around
// whatever is actually there (the hub's own crystal prop, or a level's real
// content) instead of a separate high-contrast ring - just enough presence
// to signal "interactive" without competing with the scene it's marking.
export function createPortal(label, color = 0xffffff, radius = 0.55, options = {}) {
  // smoke: for a dark crystal, a light glow would not match it, so the
  // halo is a soft dark haze drawn over the scene instead of added light
  const { emissiveIntensity = 0.35, opacity = 0.3, glowOpacity = 0.5, smoke = false } = options;
  const group = new THREE.Group();
  group.name = `portal-${label}`;

  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 32, 24),
    new THREE.MeshPhysicalMaterial({
      color,
      emissive: color,
      emissiveIntensity,
      transparent: true,
      opacity,
      roughness: 0.05,
      metalness: 0,
      transmission: 0.7,
      thickness: radius,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  group.add(sphere);

  // A soft, edgeless glow (radial-gradient sprite, always faces the camera)
  // so the marker still reads from a distance without the glass sphere's
  // silhouette acting as a hard "ring" of its own.
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: makeGlowTexture(),
      color,
      transparent: true,
      opacity: glowOpacity,
      depthWrite: false,
      blending: smoke ? THREE.NormalBlending : THREE.AdditiveBlending,
    })
  );
  glow.scale.setScalar(radius * 3.2);
  group.add(glow);

  group.traverse((obj) => {
    obj.userData.isPortalPart = true;
  });

  return group;
}

export function findPortalRoot(object) {
  let current = object;
  while (current) {
    if (current.userData && current.userData.targetLevelId) return current;
    current = current.parent;
  }
  return null;
}
