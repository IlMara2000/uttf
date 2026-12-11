import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DriveError,
  driveErrorResponse,
  drivePublicUrl,
  requireDriveStaff,
  signAgentFile,
  signDriveMedia,
} from '@/lib/drive-server';
import { readAgentStatus, readFolders, readIndexSummary } from '@/lib/drive-status';
import { readDriveAlertState } from '@/lib/drive-alerts';
import {
  driveNumberOrNull,
  type DriveAsset,
  type DriveIndexPayload,
  type DriveKind,
  type DriveTag,
} from '@/lib/drive-model';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'private, no-store' };

/** Una pagina di file per richiesta: l'indice cresce (migliaia di file) e la
 * pagina non deve scaricare tutto per mostrarne una schermata. */
const DEFAULT_PAGE_SIZE = 120;
const MAX_PAGE_SIZE = 200;
const MAX_SEARCH_LENGTH = 80;
/** I percorsi dei file con un tag che corrisponde alla ricerca: pochi, il resto
 * della ricerca va su nome e percorso. */
const MAX_TAG_SEARCH_PATHS = 100;

type AssetRow = {
  remote_id: string;
  name: string;
  folder_path: string;
  rel_path: string;
  mime: string;
  kind: DriveKind;
  size_bytes: number | string;
  sha256: string;
  duplicate_of: string | null;
  width: number | null;
  height: number | null;
  duration_seconds: number | string | null;
  has_thumb: boolean;
  captured_at: string;
  drive_asset_tags?: { drive_tags?: DriveTag | DriveTag[] | null }[] | null;
};

const ASSET_COLUMNS =
  'remote_id, name, folder_path, rel_path, mime, kind, size_bytes, sha256, duplicate_of, width, height, duration_seconds, has_thumb, captured_at, updated_at, drive_asset_tags(drive_tags(id, name, color))';

function tagsOf(row: AssetRow): DriveTag[] {
  return (row.drive_asset_tags ?? [])
    .flatMap((link) => {
      const tag = link?.drive_tags;
      return Array.isArray(tag) ? tag : tag ? [tag] : [];
    })
    .filter((tag): tag is DriveTag => Boolean(tag?.id && tag?.name));
}

/** Percorso relativo della cartella aperta: niente radice assoluta, niente `..`.
 * null = parametro non valido. */
function driveFolderParam(value: string | null) {
  const path = (value ?? '').trim();
  if (!path) return '';
  if (path.length > 1024 || path.startsWith('/') || path.includes('\\')) return null;
  if (path.split('/').some((part) => !part || part === '.' || part === '..')) return null;
  return path;
}

/** Il testo finisce dentro un filtro PostgREST (`or`, `ilike`): i caratteri che
 * ne cambiano la sintassi si tolgono invece di provare a isolarli. Il trattino
 * basso resta: è nei nomi veri (`IMG_6198.mov`) e per `like` vale come un solo
 * carattere qualsiasi, quindi la ricerca trova anche i nomi con un altro segno. */
function driveSearchTerm(value: string | null) {
  return (value ?? '')
    .replace(/[*%(),"\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_SEARCH_LENGTH);
}

function positiveInteger(value: string | null, fallback: number, max: number) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number) || number < 1) return fallback;
  return Math.min(number, max);
}

/** File che hanno un tag il cui nome contiene il testo cercato. */
async function taggedPaths(client: SupabaseClient, term: string, folder: string) {
  const { data: tags, error } = await client
    .from('drive_tags')
    .select('id')
    .ilike('name', `%${term}%`)
    .limit(20);
  if (error || !tags?.length) return [];

  const { data: links } = await client
    .from('drive_asset_tags')
    .select('rel_path')
    .in(
      'tag_id',
      tags.map((tag) => (tag as { id: string }).id),
    )
    .order('rel_path')
    .limit(MAX_TAG_SEARCH_PATHS * 5);
  if (!links?.length) return [];

  const prefix = folder ? `${folder}/` : '';
  const paths: string[] = [];
  for (const link of links as { rel_path: string }[]) {
    const path = link.rel_path;
    if (prefix && !path.startsWith(prefix)) continue;
    // Le virgolette spezzerebbero la lista `in.(...)` del filtro.
    if (path.includes('"')) continue;
    paths.push(path);
    if (paths.length >= MAX_TAG_SEARCH_PATHS) break;
  }
  return paths;
}

/** Nome o percorso, più i file che hanno un tag con quel nome. */
function searchOrClause(term: string, tagged: string[]) {
  const clauses = [`rel_path.ilike.*${term}*`];
  if (tagged.length > 0) {
    clauses.push(`rel_path.in.(${tagged.map((path) => `"${path}"`).join(',')})`);
  }
  return clauses.join(',');
}

export async function GET(request: Request) {
  try {
    const { client } = await requireDriveStaff(request);
    const url = new URL(request.url);

    const folder = driveFolderParam(url.searchParams.get('folder'));
    if (folder === null) throw new DriveError('Cartella non valida.', 400);

    const term = driveSearchTerm(url.searchParams.get('q'));
    const showAll = url.searchParams.get('all') === '1';
    const pageSize = positiveInteger(url.searchParams.get('pageSize'), DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
    const page = positiveInteger(url.searchParams.get('page'), 1, 1_000_000);

    const tagged = term ? await taggedPaths(client, term, folder) : [];

    const countQuery = client.from('drive_assets').select('rel_path', {
      count: 'exact',
      head: true,
    });
    // Il conteggio del filtro serve ai numeri "1–120 di 5722": viaggia insieme
    // alla pagina invece di attenderla, così il cambio pagina costa un giro solo.
    const filteredQuery = term
      ? // Dentro la cartella aperta: il percorso relativo la contiene già.
        (folder ? countQuery.like('rel_path', `${folder}/%`) : countQuery).or(
          searchOrClause(term, tagged),
        )
      : // Come nel Finder: solo i file direttamente dentro la cartella aperta.
        showAll
        ? countQuery
        : countQuery.eq('folder_path', folder);

    const pageQuery = (targetPage: number) => {
      let query = client.from('drive_assets').select(ASSET_COLUMNS);
      if (term) {
        if (folder) query = query.like('rel_path', `${folder}/%`);
        query = query.or(searchOrClause(term, tagged));
      } else if (!showAll) {
        query = query.eq('folder_path', folder);
      }
      const start = (targetPage - 1) * pageSize;
      return query
        .order('captured_at', { ascending: false })
        .order('rel_path', { ascending: true })
        .range(start, start + pageSize - 1);
    };

    const [firstPage, counted, tagsResult, agent, folders, index, alert] = await Promise.all([
      pageQuery(page),
      filteredQuery,
      client.from('drive_tags').select('id, name, color').order('name'),
      readAgentStatus(),
      readFolders(client),
      readIndexSummary(client),
      readDriveAlertState(),
    ]);

    if (counted.error) {
      throw new DriveError(
        'Lettura dei file indicizzati non riuscita. Hai applicato la migrazione SQL?',
        500,
      );
    }
    const filtered = counted.count ?? 0;
    const lastPage = Math.max(1, Math.ceil(filtered / pageSize));
    const safePage = Math.min(page, lastPage);
    // Solo quando la pagina scritta nell'indirizzo non esiste più (file tolti)
    // si rilegge l'ultima: PostgREST rifiuta una posizione oltre la fine.
    const assetsResult = safePage === page ? firstPage : await pageQuery(safePage);

    if (assetsResult.error) {
      throw new DriveError(
        'Lettura dei file indicizzati non riuscita. Hai applicato la migrazione SQL?',
        500,
      );
    }
    if (tagsResult.error) {
      throw new DriveError('Lettura dei tag non riuscita. Hai applicato la migrazione SQL?', 500);
    }

    const publicUrl = drivePublicUrl();

    const assets: DriveAsset[] = ((assetsResult.data ?? []) as AssetRow[]).map((row) => {
      const id = row.remote_id;
      const signedFile = signAgentFile(id);
      return {
        id,
        name: row.name,
        folderPath: row.folder_path ?? '',
        relPath: row.rel_path,
        mime: row.mime,
        kind: row.kind,
        sizeBytes: Number(row.size_bytes) || 0,
        sha256: row.sha256,
        duplicateOf: row.duplicate_of,
        width: row.width,
        height: row.height,
        durationSeconds: driveNumberOrNull(row.duration_seconds),
        hasThumb: Boolean(row.has_thumb),
        capturedAt: row.captured_at,
        tags: tagsOf(row),
        thumbUrl: row.has_thumb
          ? `/api/drive/thumb/${id}?s=${encodeURIComponent(signDriveMedia(id, 'thumb'))}`
          : null,
        fileUrl: `/api/drive/file/${id}?s=${encodeURIComponent(signDriveMedia(id, 'file'))}`,
        // Con il tunnel configurato il browser apre il file direttamente:
        // niente timeout della funzione Vercel sui video lunghi.
        directFileUrl: publicUrl && signedFile ? `${publicUrl}/file/${id}?${signedFile}` : null,
      };
    });

    const payload: DriveIndexPayload = {
      folders,
      assets,
      tags: (tagsResult.data ?? []) as DriveTag[],
      totals: index.totals,
      agent,
      syncedAt: index.syncedAt,
      alert,
      page: safePage,
      pageSize,
      filtered,
    };

    return NextResponse.json(payload, { headers });
  } catch (error) {
    return driveErrorResponse(error, 'DRIVE_INDEX_ERROR');
  }
}
