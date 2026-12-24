// Packs raw Unity .glb exports for the website.
//
//   npm run pack-models -- P2.glb            (one model)
//   npm run pack-models -- P2.glb P7.glb     (several)
//   npm run pack-models                      (every .glb in public/models)
//
// Each model is meshopt-compressed, gzipped and cut into parts under 18 MB
// (GitHub release files and Pages both cope badly with single huge files).
// The parts are written to packed-models/ and src/scenes/modelParts.json is
// updated to point at them. Part names carry a short content hash, so a new
// export never collides with, or is cached as, an older one.
//
// To publish: upload everything in packed-models/ to a new GitHub release
// whose tag starts with "models-" (for example models-2027-01-10), then
// commit and push modelParts.json. The site build picks the parts up from
// every models-* release.

import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, reorder } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const SOURCE_DIR = join(ROOT, 'public', 'models');
const OUT_DIR = join(ROOT, 'packed-models');
const MANIFEST = join(ROOT, 'src', 'scenes', 'modelParts.json');
const PART_SIZE = 18 * 1024 * 1024;

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const requested = process.argv.slice(2).map((name) => basename(name));
const names = requested.length
  ? requested
  : (await readdir(SOURCE_DIR)).filter((name) => name.toLowerCase().endsWith('.glb'));
if (names.length === 0) {
  console.error(`No .glb files found in ${SOURCE_DIR}`);
  process.exit(1);
}

await mkdir(OUT_DIR, { recursive: true });
const manifest = JSON.parse(await readFile(MANIFEST, 'utf8'));

for (const name of names) {
  const sourcePath = join(SOURCE_DIR, name);
  console.log(`Packing ${name}…`);
  const doc = await io.read(sourcePath);
  // No quantize(): the scene effects read vertex positions directly, and
  // quantized (integer, rescaled) positions break them. Empty nodes and
  // material names are kept because the code looks some of them up by name.
  await doc.transform(dedup({ keepUniqueNames: true }), prune({ keepLeaves: true }), reorder({ encoder: MeshoptEncoder }));
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  const glb = await io.writeBinary(doc);
  const gz = gzipSync(glb, { level: 9 });
  const hash = createHash('sha256').update(gz).digest('hex').slice(0, 8);

  const parts = [];
  for (let offset = 0, i = 0; offset < gz.length; offset += PART_SIZE, i++) {
    const partName = `${name}-${hash}-p${String(i).padStart(2, '0')}.bin`;
    await writeFile(join(OUT_DIR, partName), gz.subarray(offset, offset + PART_SIZE));
    parts.push(partName);
  }
  manifest[name] = parts;
  const mb = (n) => (n / 1e6).toFixed(1) + ' MB';
  console.log(`  ${mb((await readFile(sourcePath)).length)} → ${mb(gz.length)} in ${parts.length} part(s)`);
}

await writeFile(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
console.log(`\nParts are in packed-models/. Upload them to a GitHub release tagged models-…,`);
console.log(`then commit and push src/scenes/modelParts.json.`);
