/** Tipi e normalizzazioni condivisi tra API e dashboard del drive.
 * Nessun import server: questo file gira anche nel browser. */

export type DriveKind = 'image' | 'video' | 'audio' | 'other';

export type DriveTag = {
  id: string;
  name: string;
  color: string;
};

export type DriveAsset = {
  id: string;
  name: string;
  folderPath: string;
  relPath: string;
  mime: string;
  kind: DriveKind;
  sizeBytes: number;
  sha256: string;
  duplicateOf: string | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  hasThumb: boolean;
  capturedAt: string;
  tags: DriveTag[];
  thumbUrl: string | null;
  fileUrl: string;
  /** URL firmato che punta all'agente/tunnel: null se l'accesso diretto è spento. */
  directFileUrl: string | null;
};

export type DriveFolderSummary = {
  path: string;
  name: string;
  assetCount: number;
  totalBytes: number;
};

/** Stato della copia di sicurezza, letto da /api/health dell'agente. */
export type DriveBackupStatus = {
  configured: boolean;
  volume: string | null;
  mounted: boolean;
  pending: number;
  lastCopyAt: string | null;
  /** Ultima scansione completa del disco (null con un agente vecchio). */
  lastScanAt: string | null;
  /** Da quando ci sono file in attesa: dice da quanto la coda è ferma. */
  pendingSince: string | null;
  lastError: string | null;
  /** Motivo per cui la copia è da considerare ferma, calcolato dall'agente. */
  stallReason: string | null;
};

export type DriveAgentStatus = {
  reachable: boolean;
  /** Agente raggiungibile solo da questo Mac (loopback): dal sito deployato no. */
  local: boolean;
  root: string | null;
  files: number | null;
  bytes: number | null;
  freeBytes: number | null;
  totalBytes: number | null;
  backup: DriveBackupStatus;
  error: string | null;
};

/** Esito dell'ultimo allarme email del Drive, mostrato in /drive. */
export type DriveAlertOutcome = 'sent' | 'failed' | 'pending';

export type DriveAlertState = {
  key: string;
  /** Motivo leggibile: «Agente non raggiungibile», «Copia ferma: …». */
  reason: string;
  /** ISO dell'ultimo tentativo di invio. */
  attemptedAt: string;
  outcome: DriveAlertOutcome;
  /** Errore del provider o configurazione mancante, con esito `failed`. */
  error: string | null;
};

/** Stato senza asset: gli URL firmati restano quelli già caricati dalla pagina. */
export type DriveStatusPayload = {
  folders: DriveFolderSummary[];
  totals: { assets: number; bytes: number };
  agent: DriveAgentStatus;
  syncedAt: string | null;
  alert: DriveAlertState | null;
};

export type DriveIndexPayload = DriveStatusPayload & {
  /** Una pagina di file: il resto dell'indice si chiede cambiando `page`. */
  assets: DriveAsset[];
  tags: DriveTag[];
  page: number;
  pageSize: number;
  /** File che corrispondono al filtro corrente (cartella, ricerca, "Tutti"). */
  filtered: number;
};

const MAX_TAG_LENGTH = 40;

/** Slug accettato dal check SQL di drive_tags.name. */
export function driveTagSlug(value: unknown) {
  if (typeof value !== 'string') return '';
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^a-z0-9 _-]/g, '')
    .replace(/^[- _]+|[- _]+$/g, '')
    .slice(0, MAX_TAG_LENGTH)
    .trim();
}

export function isDriveId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

export function driveKindFromMime(mime: string): DriveKind {
  const value = mime.toLowerCase();
  if (value.startsWith('image/')) return 'image';
  if (value.startsWith('video/')) return 'video';
  if (value.startsWith('audio/')) return 'audio';
  return 'other';
}

/** Numero non negativo arrivato da JSON o dal database, altrimenti null. */
export function driveNumberOrNull(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export function formatDriveBytes(bytes: number | null | undefined) {
  if (!bytes || bytes < 1) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}
