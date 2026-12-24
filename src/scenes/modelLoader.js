import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { assetUrl } from '../assetUrl.js';
import MODEL_PARTS from './modelParts.json';
// Lighter versions of the heaviest models (fewer points, smaller textures),
// kept with the site itself under /models-lite/ rather than in a release.
// Where a model has one, it is used instead of the full one.
import MODEL_PARTS_LITE from './modelPartsLite.json';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const sceneCache = new Map();

// The published site can't hold the raw .glb exports (P2 and P7 are each
// well over GitHub's 100 MB file limit), so for the website every model is
// meshopt-compressed, gzipped and cut into ~18 MB parts (see
// tools/pack-models.mjs). Those parts are listed in modelParts.json and are
// streamed back together and un-gzipped here. In `npm run dev` the raw .glb
// files in public/models are loaded directly instead, so a fresh Unity
// export shows up locally without packing anything.
const USE_PARTS = !import.meta.env.DEV;

async function loadFromParts(glbPath, onProgress) {
  const name = glbPath.split('/').at(-1);
  const lite = MODEL_PARTS_LITE[name];
  const parts = lite ?? MODEL_PARTS[name];
  const folder = lite ? '/models-lite/' : '/models/';
  if (!parts) throw new Error(`Missing model manifest entry for ${name}`);

  const abort = new AbortController();
  // Each part's size comes from its Content-Length; once every part has
  // answered, the total is known and progress can be reported as a share.
  const sizes = new Array(parts.length).fill(null);
  const readers = parts.map((part, i) =>
    fetch(assetUrl(folder + part), { signal: abort.signal })
      .then((res) => {
        if (!res.ok || !res.body) throw new Error(`${part}: HTTP ${res.status}`);
        sizes[i] = Number(res.headers.get('content-length')) || 0;
        return { reader: res.body.getReader() };
      })
      .catch((error) => ({ error }))
  );
  const knownTotal = () => (sizes.every((size) => size > 0) ? sizes.reduce((a, b) => a + b, 0) : 0);

  let index = 0;
  let loaded = 0;
  let lastReport = 0;
  const joined = new ReadableStream({
    async pull(controller) {
      while (index < readers.length) {
        const { reader, error } = await readers[index];
        if (error) {
          abort.abort();
          controller.error(error);
          return;
        }
        try {
          const { done, value } = await reader.read();
          if (!done) {
            loaded += value.byteLength;
            const now = performance.now();
            if (onProgress && now - lastReport > 100) {
              lastReport = now;
              onProgress(loaded, knownTotal());
            }
            controller.enqueue(value);
            return;
          }
          reader.releaseLock();
        } catch (err) {
          abort.abort();
          controller.error(err);
          return;
        }
        index++;
      }
      controller.close();
    },
    cancel() {
      abort.abort();
    },
  });

  let buffer;
  if (typeof DecompressionStream === 'function') {
    buffer = await new Response(joined.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  } else {
    const { gunzipSync } = await import('fflate');
    buffer = gunzipSync(new Uint8Array(await new Response(joined).arrayBuffer())).buffer;
  }
  const gltf = await loader.parseAsync(buffer, new URL(assetUrl('/models/'), document.baseURI).href);
  return gltf.scene;
}

function loadOriginal(glbPath, onProgress) {
  if (USE_PARTS) return loadFromParts(glbPath, onProgress);
  return loader
    .loadAsync(assetUrl(glbPath), (event) => onProgress?.(event.loaded, event.lengthComputable ? event.total : 0))
    .then((gltf) => gltf.scene);
}

// Each level's scene is loaded once and cloned on every visit. A failed load
// is dropped from the cache so "Try again" really tries again.
export async function loadLevelRoot(glbPath, onProgress) {
  if (!sceneCache.has(glbPath)) {
    sceneCache.set(
      glbPath,
      loadOriginal(glbPath, onProgress).catch((err) => {
        sceneCache.delete(glbPath);
        throw err;
      })
    );
  }
  const original = await sceneCache.get(glbPath);
  return original.clone(true);
}
