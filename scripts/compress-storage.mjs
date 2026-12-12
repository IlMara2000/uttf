#!/usr/bin/env node
/**
 * Comprime le foto e i video già presenti nei bucket Supabase, senza cambiare
 * percorso né tipo: i link salvati nel database continuano a funzionare.
 *
 * Metodo per tipo:
 * - JPEG: qualità 78, progressivo.
 * - PNG: tavolozza a 8 bit (resta trasparente), qualità 90.
 * - WebP: qualità 78.
 * - MP4: H.264 CRF 25, lato massimo 1280 px, audio AAC 96 kbps.
 *
 * Non tocca PDF, DOCX, audio, file `.p7m` e i chunk delle registrazioni.
 * Un file viene sostituito solo se il risultato fa risparmiare almeno il 20%
 * e resta fedele all'originale (PSNR ≥ 32 dB): il PNG a tavolozza su una foto
 * può risparmiare molto e rovinare l'immagine, e quel caso viene scartato.
 * Gli originali si scaricano in `output/storage-backup-<data>/<bucket>/`.
 *
 * Uso:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/compress-storage.mjs --dry
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/compress-storage.mjs
 */
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';

const run = promisify(execFile);

const BUCKETS = ['site-photos', 'lab-photos', 'factory-assets', 'registration-files'];
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const VIDEO_TYPES = new Set(['video/mp4']);
const SKIP_PATH = /\/chunks\/|(^|\/)chunks\//;
const MAX_EDGE = 1600;
const MAX_VIDEO_EDGE = 1280;
const MAX_VIDEO_SECONDS = 600;
/** Sotto il 20% di risparmio non vale la perdita di qualità. */
const MIN_SAVING = 0.8;
/** Sotto 32 dB la differenza si vede: in quel caso resta l'originale. */
const MIN_PSNR = 32;

const DRY = process.argv.includes('--dry');
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Servono SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY nell’ambiente.');
  process.exit(1);
}

const headers = { apikey: key, Authorization: `Bearer ${key}` };
const backupDir = join(
  'output',
  `storage-backup-${new Date().toISOString().slice(0, 10)}`,
);

async function api(path, init = {}) {
  const response = await fetch(`${url}${path}`, {
    ...init,
    headers: { ...headers, ...(init.headers || {}) },
  });
  if (!response.ok) {
    throw new Error(`${init.method || 'GET'} ${path}: ${response.status} ${await response.text()}`);
  }
  return response;
}

async function listBucket(bucket) {
  const found = [];
  async function walk(prefix) {
    let offset = 0;
    for (;;) {
      const response = await api(`/storage/v1/object/list/${bucket}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefix, limit: 100, offset }),
      });
      const items = await response.json();
      if (!items.length) break;
      for (const item of items) {
        const path = prefix ? `${prefix}/${item.name}` : item.name;
        if (!item.id || !item.metadata) await walk(path);
        else found.push({ path, size: Number(item.metadata.size), mime: item.metadata.mimetype });
      }
      offset += items.length;
      if (items.length < 100) break;
    }
  }
  await walk('');
  return found;
}

async function download(bucket, path) {
  const response = await api(
    `/storage/v1/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`,
  );
  return Buffer.from(await response.arrayBuffer());
}

async function upload(bucket, path, bytes, mime) {
  await api(`/storage/v1/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`, {
    method: 'PUT',
    headers: { 'Content-Type': mime, 'x-upsert': 'true', 'cache-control': '3600' },
    body: bytes,
  });
}

async function compressImage(bytes, mime) {
  const pipeline = sharp(bytes, { failOn: 'error' })
    .rotate()
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true });
  if (mime === 'image/png') return pipeline.png({ compressionLevel: 9, palette: true, quality: 90 }).toBuffer();
  if (mime === 'image/webp') return pipeline.webp({ quality: 78, effort: 5 }).toBuffer();
  return pipeline.jpeg({ quality: 78, progressive: true, mozjpeg: true }).toBuffer();
}

/**
 * Somiglianza fra originale e compresso (PSNR in dB): confronta i pixel
 * dell'originale ridimensionato con quelli del risultato. Restituisce `null`
 * se non si riesce a misurare.
 */
async function psnr(original, encoded) {
  try {
    const meta = await sharp(encoded).metadata();
    if (!meta.width || !meta.height) return null;
    // La compressione applica la rotazione EXIF: l'originale va ruotato allo
    // stesso modo, altrimenti il confronto misura un'immagine capovolta.
    const a = await sharp(original)
      .rotate()
      .resize(meta.width, meta.height, { fit: 'fill' })
      .removeAlpha()
      .raw()
      .toBuffer();
    const b = await sharp(encoded).removeAlpha().raw().toBuffer();
    if (a.length !== b.length || a.length === 0) return null;
    let mse = 0;
    for (let i = 0; i < a.length; i += 1) {
      const delta = a[i] - b[i];
      mse += delta * delta;
    }
    mse /= a.length;
    if (mse === 0) return 99;
    return 10 * Math.log10((255 * 255) / mse);
  } catch {
    return null;
  }
}

async function compressVideo(bytes) {
  const tmp = join('/tmp', `uttf-video-${Date.now()}.mp4`);
  const out = tmp.replace('.mp4', '-out.mp4');
  await writeFile(tmp, bytes);
  const { stdout } = await run('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', tmp,
  ]);
  const duration = Number(stdout.trim());
  if (!Number.isFinite(duration) || duration > MAX_VIDEO_SECONDS) return null;
  await run('ffmpeg', [
    '-y', '-loglevel', 'error', '-i', tmp,
    '-vf', `scale='min(${MAX_VIDEO_EDGE},iw)':-2`,
    '-c:v', 'libx264', '-crf', '25', '-preset', 'veryfast',
    '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', out,
  ]);
  return readFile(out);
}

const kb = (bytes) => `${Math.round(bytes / 1024)} KB`;

let totalBefore = 0;
let totalAfter = 0;
const rows = [];

for (const bucket of BUCKETS) {
  let objects;
  try {
    objects = await listBucket(bucket);
  } catch (error) {
    console.warn(`bucket ${bucket}: ${error.message}`);
    continue;
  }
  for (const object of objects) {
    totalBefore += object.size;
    const compressible =
      !SKIP_PATH.test(object.path) &&
      (IMAGE_TYPES.has(object.mime) || VIDEO_TYPES.has(object.mime));
    if (!compressible) {
      totalAfter += object.size;
      continue;
    }
    const original = await download(bucket, object.path);
    let encoded = null;
    try {
      encoded = IMAGE_TYPES.has(object.mime)
        ? await compressImage(original, object.mime)
        : await compressVideo(original);
    } catch (error) {
      console.warn(`  ${bucket}/${object.path}: ${error.message}`);
    }
    if (!encoded || encoded.length > original.length * MIN_SAVING) {
      totalAfter += object.size;
      rows.push({ bucket, path: object.path, before: object.size, after: object.size, skipped: true });
      continue;
    }
    if (IMAGE_TYPES.has(object.mime)) {
      const score = await psnr(original, encoded);
      // Senza misura non ci fidiamo: il file resta com'è.
      if (score === null || score < MIN_PSNR) {
        console.log(
          `  ${bucket}/${object.path}: ${score === null ? 'qualità non misurabile' : `PSNR ${score.toFixed(1)} dB`}, lascio l'originale`,
        );
        totalAfter += object.size;
        rows.push({ bucket, path: object.path, before: object.size, after: object.size, skipped: true, score });
        continue;
      }
      rows.push({ bucket, path: object.path, before: object.size, after: encoded.length, skipped: false, score });
    } else {
      rows.push({ bucket, path: object.path, before: object.size, after: encoded.length, skipped: false });
    }

    if (!DRY) {
      const backup = join(backupDir, bucket, object.path);
      await mkdir(dirname(backup), { recursive: true });
      await writeFile(backup, original);
      await upload(bucket, object.path, encoded, object.mime);
      const check = await api(
        `/storage/v1/object/${bucket}/${object.path.split('/').map(encodeURIComponent).join('/')}`,
        { method: 'HEAD' },
      );
      const size = Number(check.headers.get('content-length'));
      if (size !== encoded.length) throw new Error(`${object.path}: ricaricato ${size} byte invece di ${encoded.length}`);
    }
    totalAfter += encoded.length;
  }
}

rows.sort((a, b) => b.before - a.before);
for (const row of rows) {
  const label = `${row.bucket}/${row.path}`;
  console.log(
    `${label.padEnd(70).slice(0, 70)} ${kb(row.before).padStart(9)} -> ${kb(row.after).padStart(9)}${row.score ? `  ${row.score.toFixed(0)} dB` : ''}${row.skipped ? '  (lasciato)' : ''}`,
  );
}
console.log(
  `\n${DRY ? 'PROVA, nulla scritto' : `originali in ${backupDir}`} — totale ${(totalBefore / 1048576).toFixed(2)} MB -> ${(totalAfter / 1048576).toFixed(2)} MB`,
);
