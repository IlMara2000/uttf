#!/usr/bin/env node
/**
 * Comprime le immagini che la piattaforma serve da `public/`.
 *
 * Perché serve: le foto caricate dal gestionale passano già dal compressore
 * (`src/lib/compress-media.ts`), ma gli asset statici del sito no. Questo
 * script li ricodifica in place con il metodo giusto per formato:
 *
 * - JPEG: qualità 78, progressivo, senza metadati.
 * - PNG: tavolozza a 8 bit (resta trasparente), che sui loghi taglia molto.
 * - WebP: qualità 78.
 *
 * Le immagini più larghe di 1600 px vengono ridimensionate. Gli originali
 * finiscono in `output/asset-backup-<data>/` (cartella già ignorata da git),
 * così la modifica si può annullare.
 *
 * Uso: `npm run compress-assets`  (oppure `npm run compress-assets -- --dry`)
 */
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = join(ROOT, 'public');
/** Cartelle che non toccare: le icone dell'app hanno misure fisse nel manifest. */
const SKIP_DIRS = new Set(['icons']);
const EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const MAX_EDGE = 1600;
const MIN_BYTES = 20 * 1024;
const DRY = process.argv.includes('--dry');

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      yield* walk(path);
    } else if (EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      yield path;
    }
  }
}

async function encode(input, path) {
  const pipeline = sharp(input, { failOn: 'error' })
    .rotate()
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true });
  const extension = extname(path).toLowerCase();
  if (extension === '.png') {
    return pipeline.png({ compressionLevel: 9, palette: true, quality: 88 }).toBuffer();
  }
  if (extension === '.webp') {
    return pipeline.webp({ quality: 78, effort: 5 }).toBuffer();
  }
  return pipeline.jpeg({ quality: 78, progressive: true, mozjpeg: true }).toBuffer();
}

const backupDir = join(ROOT, 'output', `asset-backup-${new Date().toISOString().slice(0, 10)}`);
let totalBefore = 0;
let totalAfter = 0;
let changed = 0;

for await (const path of walk(PUBLIC_DIR)) {
  const before = await stat(path);
  totalBefore += before.size;
  if (before.size < MIN_BYTES) {
    totalAfter += before.size;
    continue;
  }

  const original = await readFile(path);
  let encoded;
  try {
    encoded = await encode(original, path);
  } catch (error) {
    console.warn(`  salto ${relative(ROOT, path)}: ${error.message}`);
    totalAfter += before.size;
    continue;
  }

  if (encoded.length >= before.size * 0.95) {
    totalAfter += before.size;
    continue;
  }

  console.log(
    `  ${relative(ROOT, path).padEnd(42)} ${Math.round(before.size / 1024)
      .toString()
      .padStart(6)} KB -> ${Math.round(encoded.length / 1024)
      .toString()
      .padStart(6)} KB`,
  );
  totalAfter += encoded.length;
  changed += 1;
  if (DRY) continue;

  const backup = join(backupDir, relative(PUBLIC_DIR, path));
  await mkdir(dirname(backup), { recursive: true });
  await writeFile(backup, original);
  await writeFile(path, encoded);
}

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)} MB`;
console.log(
  `\n${changed} file compressi (${DRY ? 'prova, nulla scritto' : 'originali in ' + relative(ROOT, backupDir)})`,
);
console.log(`public/ immagini: ${mb(totalBefore)} -> ${mb(totalAfter)}`);
