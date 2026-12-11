import { NextResponse } from 'next/server';
import { readJson } from '@/lib/request-json';
import { DriveError, driveErrorResponse, requireDriveStaff } from '@/lib/drive-server';
import { driveTagSlug, type DriveTag } from '@/lib/drive-model';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'private, no-store' };

type TagPayload = { relPath?: unknown; tag?: unknown; action?: unknown };

/** Percorso relativo all'indice: niente radice assoluta, niente `..`. */
function driveRelPath(value: unknown) {
  if (typeof value !== 'string') return '';
  const path = value.trim();
  if (!path || path.length > 1024) return '';
  if (path.startsWith('/') || path.includes('\\')) return '';
  if (path.split('/').some((part) => !part || part === '.' || part === '..')) return '';
  return path;
}

async function assetTags(client: Awaited<ReturnType<typeof requireDriveStaff>>['client'], relPath: string) {
  const { data, error } = await client
    .from('drive_asset_tags')
    .select('tag_id, drive_tags(id, name, color)')
    .eq('rel_path', relPath);
  if (error) throw error;
  return ((data ?? []) as { drive_tags?: DriveTag | DriveTag[] | null }[]).flatMap((row) => {
    const tag = row.drive_tags;
    return Array.isArray(tag) ? tag : tag ? [tag] : [];
  });
}

export async function POST(request: Request) {
  try {
    const { client } = await requireDriveStaff(request);

    let payload: TagPayload;
    try {
      payload = (await readJson(request)) as TagPayload;
    } catch {
      throw new DriveError('Richiesta non valida.', 400);
    }

    const relPath = driveRelPath(payload?.relPath);
    const action = payload?.action;
    const name = driveTagSlug(payload?.tag);

    if (!relPath) throw new DriveError('File non valido.', 400);
    if (action !== 'add' && action !== 'remove') throw new DriveError('Azione non valida.', 400);
    if (!name) {
      throw new DriveError('Tag non valido: usa lettere, numeri, spazi, trattini (max 40).', 400);
    }

    // Il tag vive sul percorso: se il file non è nell'indice la chiave esterna
    // lo rifiuterebbe, quindi lo diciamo prima con un messaggio leggibile.
    const { data: asset, error: assetError } = await client
      .from('drive_assets')
      .select('rel_path')
      .eq('rel_path', relPath)
      .maybeSingle();
    if (assetError) throw assetError;
    if (!asset) throw new DriveError('File non presente nell’indice.', 404);

    if (action === 'add') {
      const { data: tag, error: tagError } = await client
        .from('drive_tags')
        .upsert({ name }, { onConflict: 'name' })
        .select('id')
        .single();
      if (tagError) throw tagError;

      const { error: linkError } = await client
        .from('drive_asset_tags')
        .upsert({ rel_path: relPath, tag_id: (tag as { id: string }).id }, { onConflict: 'rel_path,tag_id' });
      if (linkError) throw linkError;
    } else {
      const { data: tag, error: tagError } = await client
        .from('drive_tags')
        .select('id')
        .eq('name', name)
        .maybeSingle();
      if (tagError) throw tagError;
      if (tag) {
        const { error: linkError } = await client
          .from('drive_asset_tags')
          .delete()
          .eq('rel_path', relPath)
          .eq('tag_id', (tag as { id: string }).id);
        if (linkError) throw linkError;
      }
    }

    return NextResponse.json({ relPath, tags: await assetTags(client, relPath) }, { headers });
  } catch (error) {
    return driveErrorResponse(error, 'DRIVE_TAG_ERROR');
  }
}
