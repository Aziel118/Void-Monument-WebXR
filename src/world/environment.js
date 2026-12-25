import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { assetUrl } from '../assetUrl.js';

const textureLoader = new THREE.TextureLoader();
const cubeLoader = new THREE.CubeTextureLoader();
const rgbeLoader = new RGBELoader();
const exrLoader = new EXRLoader();
const cache = new Map();

function cached(key, factory) {
  if (!cache.has(key)) cache.set(key, factory());
  return cache.get(key);
}

// A deterministic PRNG (not Math.random) so a level's generated sky looks
// the same on every load/reload instead of re-rolling its stars each time.
function mulberry32(seed) {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Hand-built sky for the one level whose real source texture turned out to
// be genuinely unusable (see loadEquirect below) - built entirely from
// gradients, soft radial glows and dots, so unlike that source image there
// is no hard edge anywhere in it at any wrap angle.
const SKY_PRESETS = {
  '/sky/p1.jpg': {
    // A dark void with a faint blood-red nebula and a starfield - P1's own
    // cone-of-eyes mood. P1's source image is a flat cloud-luminance mask
    // (grey wisps on pure black) with a hard rectangular boundary baked
    // directly into the pixels - confirmed by hiding all scene geometry and
    // still seeing the edge, and by the edge staying exactly as sharp with
    // or without a blur pass, so it's real image content, not a wrap or
    // filtering bug, and there's no fixing it without just replacing it.
    gradient: [
      [0, '#131327'],
      [0.45, '#0a0a16'],
      [1, '#020203'],
    ],
    blobColor: '140, 20, 30',
    blobAlpha: [0.16, 0.26],
    blobBand: [0.15, 0.7],
    blobCount: 5,
    stars: true,
  },
};

// P2's own source image, unlike P1's, is a genuine photographed sunset
// panorama - not broken content, just a real (if moderate) stitching
// mismatch where its left and right edges wrap together, visible as a
// vertical seam. Healed by shifting the image a half-turn so that seam
// lands in the middle of the canvas - away from both real edges, where an
// ordinary (non-wrapping) blur can actually reach across it - blending just
// a narrow band there, then shifting back. The rest of the image, away from
// that band, is untouched pixel-for-pixel.
function healEquirectSeam(ctx, img, width, height) {
  const half = Math.round(width / 2);
  const bandPx = Math.round(width * 0.05);

  const shifted = document.createElement('canvas');
  shifted.width = width;
  shifted.height = height;
  const sctx = shifted.getContext('2d');
  sctx.drawImage(img, half, 0, width - half, height, 0, 0, width - half, height);
  sctx.drawImage(img, 0, 0, half, height, width - half, 0, half, height);

  const blurred = document.createElement('canvas');
  blurred.width = width;
  blurred.height = height;
  const bctx = blurred.getContext('2d');
  bctx.filter = `blur(${Math.round(bandPx * 0.4)}px)`;
  bctx.drawImage(shifted, 0, 0);

  const mask = document.createElement('canvas');
  mask.width = width;
  mask.height = height;
  const mctx = mask.getContext('2d');
  const fadeIn = mctx.createLinearGradient(half - bandPx, 0, half, 0);
  fadeIn.addColorStop(0, 'rgba(255,255,255,0)');
  fadeIn.addColorStop(1, 'rgba(255,255,255,1)');
  mctx.fillStyle = fadeIn;
  mctx.fillRect(half - bandPx, 0, bandPx, height);
  const fadeOut = mctx.createLinearGradient(half, 0, half + bandPx, 0);
  fadeOut.addColorStop(0, 'rgba(255,255,255,1)');
  fadeOut.addColorStop(1, 'rgba(255,255,255,0)');
  mctx.fillStyle = fadeOut;
  mctx.fillRect(half, 0, bandPx, height);

  bctx.globalCompositeOperation = 'destination-in';
  bctx.drawImage(mask, 0, 0);

  sctx.drawImage(blurred, 0, 0);

  ctx.drawImage(shifted, half, 0, width - half, height, 0, 0, width - half, height);
  ctx.drawImage(shifted, 0, 0, half, height, width - half, 0, half, height);
}

function drawProceduralSky(ctx, width, height, seed, preset) {
  const rand = mulberry32(seed);

  const base = ctx.createLinearGradient(0, 0, 0, height);
  preset.gradient.forEach(([stop, color]) => base.addColorStop(stop, color));
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);

  // Soft, low-opacity glow blooms. A radial gradient is only seamless in
  // isolation - one centered near x=0 or x=width gets cut off at that
  // canvas edge with nothing matching it on the other side, which is
  // exactly the kind of hard edge this sky exists to avoid. Since the
  // texture wraps horizontally (wrapS = RepeatWrapping below), each blob is
  // also drawn a full width to either side, so anything straddling the seam
  // wraps around correctly instead of getting cut off.
  const [bandStart, bandEnd] = preset.blobBand;
  const [alphaMin, alphaMax] = preset.blobAlpha;
  for (let i = 0; i < preset.blobCount; i++) {
    const x = rand() * width;
    const y = height * (bandStart + rand() * (bandEnd - bandStart));
    const r = width * (0.08 + rand() * 0.1);
    const alpha = alphaMin + rand() * (alphaMax - alphaMin);
    [x - width, x, x + width].forEach((gx) => {
      const glow = ctx.createRadialGradient(gx, y, 0, gx, y, r);
      glow.addColorStop(0, `rgba(${preset.blobColor}, ${alpha})`);
      glow.addColorStop(1, `rgba(${preset.blobColor}, 0)`);
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);
    });
  }

  if (preset.stars) {
    // Small dots, denser near the top (zenith) and thinning toward the
    // horizon, sizes/opacities varied for depth. Individual points don't
    // need the same wraparound treatment as the gradients above - a star
    // simply not being mirrored across the seam isn't visible as an edge.
    const starCount = Math.round((width * height) / 2200);
    for (let i = 0; i < starCount; i++) {
      const x = rand() * width;
      const y = rand() * height * 0.85;
      const r = rand() * rand() * 1.6 + 0.25;
      const alpha = 0.25 + rand() * 0.65;
      ctx.beginPath();
      ctx.fillStyle = `rgba(255,255,255,${alpha.toFixed(2)})`;
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function loadEquirect(url) {
  return cached(url, () =>
    textureLoader.loadAsync(assetUrl(url)).then((raw) => {
      const img = raw.image;

      const preset = SKY_PRESETS[url];
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (preset) {
        canvas.width = 2048;
        canvas.height = 1024;
        let seed = 0;
        for (let i = 0; i < url.length; i++) seed = (seed * 31 + url.charCodeAt(i)) | 0;
        drawProceduralSky(ctx, canvas.width, canvas.height, seed, preset);
      } else {
        canvas.width = img.width;
        canvas.height = img.height;
        if (url === '/sky/p2.jpg') {
          healEquirectSeam(ctx, img, canvas.width, canvas.height);
        } else {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        }
      }

      const texture = new THREE.CanvasTexture(canvas);
      texture.mapping = THREE.EquirectangularReflectionMapping;
      texture.colorSpace = THREE.SRGBColorSpace;
      // The default ClampToEdge wrap can't blend the texture's left and
      // right edges into each other, so a panorama's seam (0/360 degrees)
      // shows as a hard visible line down the sky; RepeatWrapping lets the
      // GPU filter across that seam like the rest of the image.
      texture.wrapS = THREE.RepeatWrapping;
      return texture;
    })
  );
}

function loadCube(urls) {
  return cached(urls.join('|'), () =>
    cubeLoader.loadAsync(urls.map(assetUrl)).then((texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      // Mipmapping a cubemap blends texels across face boundaries with
      // texels that aren't actually adjacent in world space, which shows up
      // as visible seams at the cube's edges; a skybox is always viewed at
      // effectively one fixed "distance" (it never minifies), so disabling
      // mipmaps and using plain bilinear filtering removes that blending
      // without any visible cost.
      texture.generateMipmaps = false;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      return texture;
    })
  );
}

function loadHdrEquirect(url) {
  return cached(url, () => {
    const loader = url.toLowerCase().endsWith('.exr') ? exrLoader : rgbeLoader;
    return loader.loadAsync(assetUrl(url)).then((texture) => {
      texture.mapping = THREE.EquirectangularReflectionMapping;
      texture.wrapS = THREE.RepeatWrapping;
      return texture;
    });
  });
}

// Applies a level's real Unity skybox (traced from each scene's
// RenderSettings.m_SkyboxMaterial -> its texture asset) as the background,
// plus an optional separate HDR used for reflections on that scene's shiny
// materials (glass/water), matching how it's actually wired in Unity rather
// than assuming the skybox and the reflection source are the same texture.
export async function applyEnvironment(scene, level) {
  let backgroundApplied = false;
  try {
    if (level.sky?.type === 'cube') {
      scene.background = await loadCube(level.sky.urls);
      backgroundApplied = true;
    } else if (level.sky?.type === 'equirect') {
      scene.background = await loadEquirect(level.sky.url);
      backgroundApplied = true;
    } else if (level.sky?.type === 'color') {
      scene.background = new THREE.Color(level.sky.color);
      backgroundApplied = true;
    }
  } catch (err) {
    console.warn(`[environment] Failed to load sky for ${level.id}, falling back to plain color`, err);
  }

  if (!backgroundApplied) {
    // Levels without a custom Skybox material in Unity fall back to its
    // default procedural (blue) sky.
    scene.background = new THREE.Color(0x8ec7f2);
  }

  scene.environment = null;
  if (level.envHdr) {
    try {
      scene.environment = await loadHdrEquirect(level.envHdr);
    } catch (err) {
      console.warn(`[environment] Failed to load reflection HDR for ${level.id}`, err);
    }
  } else if (level.sky?.envUrl) {
    // a sky shown as the background, with the light on things still taken
    // from another picture (P2: the participant confirmed the colours of the
    // hands and rock under the old sky, so they keep that light)
    try {
      scene.environment = await loadEquirect(level.sky.envUrl);
    } catch (err) {
      console.warn(`[environment] Failed to load reflection sky for ${level.id}`, err);
    }
  } else if (backgroundApplied && level.sky.type === 'equirect') {
    scene.environment = scene.background;
  }
}
