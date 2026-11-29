import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DriveError, driveAgentUrl, fetchAgent } from '@/lib/drive-server';
import {
  sendMirrorStallEmail,
  sendAgentUnreachableEmail,
} from '@/lib/email/server';
import {
  driveNumberOrNull,
  type DriveAgentStatus,
  type DriveBackupStatus,
  type DriveFolderSummary,
} from '@/lib/drive-model';

/** Tutto lo stato del drive che non dipende dalle firme degli URL.
 * Sta qui perche' lo usano sia /api/drive sia /api/drive/status: la pagina puo'
 * aggiornare numeri e stato senza rigenerare le firme delle anteprime. */

const AGENT_TIMEOUT_MS = 8000;

// Allarmi via email: al massimo uno ogni 24 h per tipo, per non intasare lo staff.
const ALERT_THROTTLE_MS = 24 * 60 * 60 * 1000;
const lastAlertAt = new Map<string, number>();
function canAlert(key: string) {
  const now = Date.now();
  const previous = lastAlertAt.get(key) ?? 0;
  if (now - previous < ALERT_THROTTLE_MS) return false;
  lastAlertAt.set(key, now);
  return true;
}

type AgentMirror = {
  configured?: unknown;
  volume?: unknown;
  mounted?: unknown;
  pending?: unknown;
  lastCopyAt?: unknown;
  lastScanAt?: unknown;
  pendingSince?: unknown;
  lastError?: unknown;
  stallReason?: unknown;
};

type AgentHealth = {
  files?: unknown;
  bytes?: unknown;
  root?: unknown;
  disk?: { free?: unknown; total?: unknown } | null;
  mirror?: AgentMirror | null;
};

type FolderRow = {
  path: string;
  name: string;
  asset_count: number | string | null;
  total_bytes: number | string | null;
};

function textOrNull(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : null;
}

const backupOffline: DriveBackupStatus = {
  configured: false,
  volume: null,
  mounted: false,
  pending: 0,
  lastCopyAt: null,
  lastScanAt: null,
  pendingSince: null,
  lastError: null,
  stallReason: null,
};

function backupStatus(health: AgentHealth | null): DriveBackupStatus {
  const mirror = health?.mirror;
  if (!mirror) return backupOffline;
  return {
    configured: mirror.configured === true,
    volume: textOrNull(mirror.volume),
    mounted: mirror.mounted === true,
    pending: driveNumberOrNull(mirror.pending) ?? 0,
    lastCopyAt: textOrNull(mirror.lastCopyAt),
    lastScanAt: textOrNull(mirror.lastScanAt),
    pendingSince: textOrNull(mirror.pendingSince),
    lastError: textOrNull(mirror.lastError),
    stallReason: textOrNull(mirror.stallReason),
  };
}

/** Su Vercel (o con un URL non locale) l'agente non è raggiungibile da qui:
 * il messaggio deve dirlo, non suggerire comandi launchctl sul Mac. */
function agentIsLocal() {
  if (process.env.VERCEL) return false;
  return /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(driveAgentUrl());
}

const OFFLINE_LOCAL =
  'Agente del drive non raggiungibile: i file restano sul disco, ma anteprime e originali non sono disponibili.';
const OFFLINE_REMOTE =
  'Il Drive non è configurato su questo ambiente: i file restano sul disco del Mac, ma anteprime e originali non sono disponibili.';

export async function readAgentStatus(): Promise<DriveAgentStatus> {
  const local = agentIsLocal();
  const offline: DriveAgentStatus = {
    reachable: false,
    local,
    root: null,
    files: null,
    bytes: null,
    freeBytes: null,
    totalBytes: null,
    backup: backupOffline,
    error: local ? OFFLINE_LOCAL : OFFLINE_REMOTE,
  };

  // Il Quick Tunnel ogni tanto perde una richiesta: un secondo tentativo evita
  // di mostrare "agente non raggiungibile" per un singolo intoppo.
  let response: Response | null = null;
  for (let attempt = 0; attempt < 2 && !response; attempt += 1) {
    try {
      response = await fetchAgent('/api/health', {}, AGENT_TIMEOUT_MS);
    } catch {
      response = null;
    }
  }
  if (!response) {
    if (canAlert('agent-unreachable')) {
      void sendAgentUnreachableEmail({ error: offline.error, local: offline.local });
    }
    return offline;
  }

  if (!response.ok) {
    if (canAlert('agent-unreachable')) {
      void sendAgentUnreachableEmail({ error: `HTTP ${response.status}`, local: offline.local });
    }
    return { ...offline, error: `L'agente ha risposto ${response.status}.` };
  }

  const health = (await response.json().catch(() => null)) as AgentHealth | null;
  if (!health) {
    if (canAlert('agent-unreachable')) {
      void sendAgentUnreachableEmail({ error: 'risposta non valida', local });
    }
    return offline;
  }

  const backup = backupStatus(health);
  if (backup.stallReason && canAlert(`mirror-stall:${backup.stallReason}`)) {
    void sendMirrorStallEmail({
      reason: backup.stallReason,
      volume: backup.volume,
      pending: backup.pending,
      lastCopyAt: backup.lastCopyAt,
      lastScanAt: backup.lastScanAt,
      lastError: backup.lastError,
    });
  }

  return {
    reachable: true,
    local,
    root: typeof health.root === 'string' ? health.root : null,
    files: driveNumberOrNull(health.files),
    bytes: driveNumberOrNull(health.bytes),
    freeBytes: driveNumberOrNull(health.disk?.free),
    totalBytes: driveNumberOrNull(health.disk?.total),
    backup,
    error: null,
  };
}

/** Cartelle reali sul disco (anche vuote): l'indice conosce solo quelle con file. */
async function readDiskFolders(): Promise<string[]> {
  try {
    const response = await fetchAgent('/api/folders', {}, AGENT_TIMEOUT_MS);
    if (!response.ok) return [];
    const body = (await response.json().catch(() => null)) as { folders?: unknown } | null;
    if (!Array.isArray(body?.folders)) return [];
    return body.folders.filter(
      (folder): folder is string => typeof folder === 'string' && folder.length > 0,
    );
  } catch {
    return [];
  }
}

export async function readFolders(client: SupabaseClient): Promise<DriveFolderSummary[]> {
  const [foldersResult, diskFolders] = await Promise.all([
    client
      .from('drive_folder_overview')
      .select('path, name, asset_count, total_bytes')
      .order('path'),
    readDiskFolders(),
  ]);

  if (foldersResult.error) {
    throw new DriveError('Lettura delle cartelle non riuscita. Hai applicato la migrazione SQL?', 500);
  }

  const folders: DriveFolderSummary[] = ((foldersResult.data ?? []) as FolderRow[]).map((row) => ({
    path: row.path,
    name: row.name,
    assetCount: Number(row.asset_count) || 0,
    totalBytes: Number(row.total_bytes) || 0,
  }));

  // Le cartelle vuote esistono solo sul disco: senza questo l'utente non le vedrebbe.
  const known = new Set(folders.map((folder) => folder.path));
  for (const folderPath of diskFolders) {
    if (known.has(folderPath)) continue;
    folders.push({
      path: folderPath,
      name: folderPath.split('/').pop() ?? folderPath,
      assetCount: 0,
      totalBytes: 0,
    });
    known.add(folderPath);
  }
  folders.sort((a, b) => a.path.localeCompare(b.path));

  return folders;
}

/** Totali e ultima scrittura in una riga sola: la vista aggrega in SQL, cosi'
 * non si scaricano tutte le righe dell'indice (che PostgREST troncherebbe). */
export async function readIndexSummary(client: SupabaseClient) {
  const { data, error } = await client
    .from('drive_totals')
    .select('asset_count, total_bytes, last_updated_at')
    .maybeSingle<{
      asset_count: number | string | null;
      total_bytes: number | string | null;
      last_updated_at: string | null;
    }>();

  if (error) {
    throw new DriveError('Lettura dell’indice non riuscita. Hai applicato la migrazione SQL?', 500);
  }

  return {
    totals: {
      assets: driveNumberOrNull(data?.asset_count) ?? 0,
      bytes: driveNumberOrNull(data?.total_bytes) ?? 0,
    },
    syncedAt: data?.last_updated_at ?? null,
  };
}
