import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DriveError, driveAgentUrl, fetchAgent } from '@/lib/drive-server';
import {
  claimDriveAlert,
  confirmDriveAlert,
  readLastAgentUrl,
  rememberAgentUrl,
} from '@/lib/drive-alerts';
import {
  sendMirrorStallEmail,
  sendAgentUnreachableEmail,
  type SendResult,
} from '@/lib/email/server';
import {
  driveNumberOrNull,
  type DriveAgentStatus,
  type DriveBackupStatus,
  type DriveFolderSummary,
} from '@/lib/drive-model';

/** Tutto lo stato del drive che non dipende dalle firme degli URL.
 * Sta qui perché lo usano sia /api/drive sia /api/drive/status: la pagina può
 * aggiornare numeri e stato senza rigenerare le firme delle anteprime. */

const AGENT_TIMEOUT_MS = 8000;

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

/**
 * Consegna un allarme e registra l'esito della prenotazione. La pagina
 * `/drive` non aspetta l'email, per non rallentare su un provider lento; il
 * cron aspetta, perché Vercel congela la funzione appena risponde e l'invio
 * rimasto indietro si perderebbe.
 */
async function deliverAlert(key: string, job: Promise<SendResult>, wait: boolean) {
  const delivery = (async () => {
    try {
      const result = await job;
      await confirmDriveAlert(key, result);
      if (!result.sent) {
        console.error(
          `allarme drive non inviato (${key}):`,
          result.error ?? 'errore sconosciuto',
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'errore sconosciuto';
      await confirmDriveAlert(key, { sent: false, error: message });
      console.error(`allarme drive non inviato (${key}):`, message);
    }
  })();

  if (wait) await delivery;
  else void delivery;
}

/**
 * Dopo un riavvio del tunnel `DRIVE_AGENT_URL` cambia, ma per circa un minuto
 * Vercel serve ancora il deploy vecchio con l'indirizzo morto. Se l'URL
 * configurato non è quello che ha risposto l'ultima volta, il guasto è del
 * deploy e non dell'agente: l'allarme va saltato, perché il deploy nuovo lo
 * risolve da solo. Senza riga in tabella non si filtra nulla.
 */
async function agentUrlChanged() {
  const lastSeen = await readLastAgentUrl();
  return lastSeen !== null && lastSeen !== driveAgentUrl();
}

/** Prenota e invia l'allarme "agente non raggiungibile", salvo URL cambiato. */
async function reportAgentUnreachable(error: string, local: boolean, wait: boolean) {
  if (await agentUrlChanged()) {
    console.info(
      'allarme agente non raggiungibile saltato: l’URL configurato non è quello che ha risposto l’ultima volta',
    );
    return;
  }
  if (!(await claimDriveAlert('agent-unreachable'))) return;
  await deliverAlert('agent-unreachable', sendAgentUnreachableEmail({ error, local }), wait);
}

export type ReadAgentStatusOptions = {
  /** Attende la fine degli invii email prima di rispondere (per il cron). */
  awaitAlerts?: boolean;
};

export async function readAgentStatus(
  options: ReadAgentStatusOptions = {},
): Promise<DriveAgentStatus> {
  const wait = options.awaitAlerts === true;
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

  // Senza un indirizzo dell'agente questo ambiente non può proprio parlarci
  // (tipico su Vercel senza tunnel): non è un guasto della copia, quindi non
  // deve generare un'email di allarme ogni giorno.
  if (!driveAgentUrl()) return offline;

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
    await reportAgentUnreachable(offline.error ?? OFFLINE_LOCAL, offline.local, wait);
    return offline;
  }

  if (!response.ok) {
    await reportAgentUnreachable(`HTTP ${response.status}`, offline.local, wait);
    return { ...offline, error: `L’agente ha risposto ${response.status}.` };
  }

  const health = (await response.json().catch(() => null)) as AgentHealth | null;
  if (!health) {
    await reportAgentUnreachable('risposta non valida', local, wait);
    return offline;
  }

  // Ha risposto: questo è l'URL da confrontare al prossimo guasto.
  await rememberAgentUrl(driveAgentUrl());

  const backup = backupStatus(health);
  if (backup.stallReason && (await claimDriveAlert(`mirror-stall:${backup.stallReason}`))) {
    await deliverAlert(
      `mirror-stall:${backup.stallReason}`,
      sendMirrorStallEmail({
        reason: backup.stallReason,
        volume: backup.volume,
        pending: backup.pending,
        lastCopyAt: backup.lastCopyAt,
        lastScanAt: backup.lastScanAt,
        lastError: backup.lastError,
      }),
      wait,
    );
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
