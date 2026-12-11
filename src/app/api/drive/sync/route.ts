import { NextResponse } from 'next/server';
import { driveAdminClient, driveErrorResponse, fetchAgentIndex, requireDriveStaff } from '@/lib/drive-server';
import { isMaintenanceAuthorized, maintenanceToken } from '@/lib/maintenance-auth';
import { forgetDriveFolders } from '@/lib/drive-status';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const headers = { 'Cache-Control': 'private, no-store' };
const UPSERT_CHUNK = 200;

function chunk<T>(items: T[], size: number) {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

function folderRowsFor(assets: { folderPath: string }[]) {
  const paths = new Set<string>();
  for (const asset of assets) {
    if (!asset.folderPath) continue;
    paths.add(asset.folderPath);
    const segments = asset.folderPath.split('/');
    for (let depth = 1; depth < segments.length; depth += 1) {
      paths.add(segments.slice(0, depth).join('/'));
    }
  }
  return Array.from(paths).map((path) => ({
    path,
    name: path.split('/').pop() || path,
  }));
}

export async function handle(request: Request) {
  try {
    // Il pulsante "Sincronizza hard disk" manda la sessione staff; il cron di
    // Vercel manda il token di manutenzione e usa il service role. Senza questo
    // secondo ingresso l'indice resta fermo finché nessuno apre la pagina.
    const expected = maintenanceToken();
    const client =
      expected && isMaintenanceAuthorized(request, expected)
        ? driveAdminClient()
        : (await requireDriveStaff(request)).client;
    const { root, assets } = await fetchAgentIndex();
    const now = new Date().toISOString();

    const folders = folderRowsFor(assets);
    for (const group of chunk(folders, UPSERT_CHUNK)) {
      const { error } = await client
        .from('drive_folders')
        .upsert(group.map((folder) => ({ ...folder, synced_at: now })), { onConflict: 'path' });
      if (error) throw error;
    }

    // Cartelle che non hanno più file (cancellate o svuotate) escono dall'indice.
    const keepFolders = new Set(folders.map((folder) => folder.path));
    const { data: existingFolders, error: existingFoldersError } = await client
      .from('drive_folders')
      .select('path');
    if (existingFoldersError) throw existingFoldersError;
    const staleFolders = (existingFolders ?? [])
      .map((row: { path: string }) => row.path)
      .filter((path) => !keepFolders.has(path));
    for (const group of chunk(staleFolders, UPSERT_CHUNK)) {
      const { error } = await client.from('drive_folders').delete().in('path', group);
      if (error) throw error;
    }

    const rows = assets.map((asset) => ({
      remote_id: asset.remoteId,
      folder_path: asset.folderPath,
      name: asset.name,
      rel_path: asset.relPath,
      mime: asset.mime,
      kind: asset.kind,
      size_bytes: asset.sizeBytes,
      sha256: asset.sha256,
      duplicate_of: asset.duplicateOf,
      width: asset.width,
      height: asset.height,
      duration_seconds: asset.durationSeconds,
      has_thumb: asset.hasThumb,
      captured_at: asset.capturedAt,
      updated_at: now,
    }));

    // L'indice dell'agente può contenere due voci per lo stesso percorso (file
    // rinominato due volte di seguito). Se ne tiene una: Postgres rifiuta un
    // upsert che nella stessa query tocca due volte la stessa riga.
    const nodes = new Map<string, (typeof rows)[number]>();
    for (const row of rows) nodes.set(row.rel_path, row);
    const unique = [...nodes.values()];

    // Il disco è la fonte di verità: la riga si riconosce dal percorso, non dal
    // remote_id, perché l'agente ne assegna uno nuovo ogni volta che rianalizza
    // lo stesso file. PostgREST tronca a 1000 righe per default: si scorre a
    // pagine per non lasciare orfani oltre il limite.
    const existing: { remote_id: string; rel_path: string }[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error: existingError } = await client
        .from('drive_assets')
        .select('remote_id, rel_path')
        .range(from, from + 999);
      if (existingError) throw existingError;
      if (!data || data.length === 0) break;
      existing.push(...(data as { remote_id: string; rel_path: string }[]));
      if (data.length < 1000) break;
    }

    // Il sito comanda: la sincronizzazione non toglie mai righe.
    // Toglie solo le righe che hanno lo stesso remote_id di un file presente ora
    // ma un percorso diverso: senza questo passo l'inserimento collide sulla
    // chiave primaria.
    const incoming = new Map(unique.map((row) => [row.remote_id, row.rel_path]));
    const stale = existing
      .filter((row) => incoming.has(row.remote_id) && incoming.get(row.remote_id) !== row.rel_path)
      .map((row) => row.remote_id);

    // Cancellazioni a gruppi in parallelo: dopo un grosso svuotamento del disco
    // sono migliaia di righe e in serie sforano il tempo massimo della funzione.
    const staleGroups = chunk(stale, UPSERT_CHUNK);
    for (let index = 0; index < staleGroups.length; index += 6) {
      const results = await Promise.all(
        staleGroups
          .slice(index, index + 6)
          .map((group) => client.from('drive_assets').delete().in('remote_id', group)),
      );
      for (const { error } of results) {
        if (error) throw error;
      }
    }

    // Conflitto su rel_path (il percorso è unico): è la chiave che riconosce il file.
    for (const group of chunk(unique, UPSERT_CHUNK)) {
      const { error } = await client.from('drive_assets').upsert(group, { onConflict: 'rel_path' });
      if (error) throw error;
    }

    // L'indice è appena stato riletto dal disco: la cache delle cartelle è vecchia.
    forgetDriveFolders();

    return NextResponse.json(
      {
        root,
        synced: unique.length,
        removed: stale.length,
        folders: folders.length,
        syncedAt: now,
      },
      { headers },
    );
  } catch (error) {
    return driveErrorResponse(error, 'DRIVE_SYNC_ERROR');
  }
}

export const GET = handle;
export const POST = handle;
