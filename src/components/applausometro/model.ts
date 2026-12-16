export const APPLAUSOMETRO_DURATIONS = [5, 10, 15, 30] as const;
export type ApplausometroDuration = (typeof APPLAUSOMETRO_DURATIONS)[number];

/** Intervallo dBFS mostrato sulla scala 0-100 dell'ago. */
export const APPLAUSOMETRO_DB_FLOOR = -60;
export const APPLAUSOMETRO_DB_CEIL = 0;

/** Il punteggio pesa 70% la media energetica e 30% il picco. */
export const APPLAUSOMETRO_AVG_WEIGHT = 0.7;
export const APPLAUSOMETRO_PEAK_WEIGHT = 0.3;

export const APPLAUSOMETRO_RESULT_EVENT = 'applausometro:result';
export const APPLAUSOMETRO_RANKING_EVENT = 'applausometro:ranking';
export const APPLAUSOMETRO_STORAGE_KEY = 'applausometro:ranking:v1';

export type ApplausometroResult = {
  id: string;
  name: string;
  /** Punteggio 0-100: 70% media energetica + 30% picco. */
  score: number;
  /** Media dei livelli 0-1 misurati durante la sessione. */
  averageLevel: number;
  /** Picco del livello 0-1 misurato durante la sessione. */
  peakLevel: number;
  /** Media dei dB calibrati. */
  averageDb: number;
  /** Picco dei dB calibrati. */
  peakDb: number;
  durationSec: number;
  measuredSec: number;
  demo: boolean;
  createdAt: string;
};

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function rmsToDb(rms: number) {
  if (!Number.isFinite(rms) || rms <= 0) return -100;
  return clamp(20 * Math.log10(rms), -100, 0);
}

/** dBFS + offset di calibrazione, mappati sulla scala 0-1 dell'ago. */
export function dbToLevel(db: number, offsetDb = 0) {
  const calibrated = clamp(db + offsetDb, APPLAUSOMETRO_DB_FLOOR, APPLAUSOMETRO_DB_CEIL);
  return clamp(
    (calibrated - APPLAUSOMETRO_DB_FLOOR) / (APPLAUSOMETRO_DB_CEIL - APPLAUSOMETRO_DB_FLOOR),
    0,
    1,
  );
}

export function calibratedDb(db: number, offsetDb = 0) {
  return clamp(db + offsetDb, -100, APPLAUSOMETRO_DB_CEIL);
}

export function computeScore(averageLevel: number, peakLevel: number) {
  const weighted =
    APPLAUSOMETRO_AVG_WEIGHT * clamp(averageLevel, 0, 1) +
    APPLAUSOMETRO_PEAK_WEIGHT * clamp(peakLevel, 0, 1);
  return Math.round(clamp(weighted, 0, 1) * 100);
}

export function sortRanking(results: ApplausometroResult[]) {
  return [...results].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return Date.parse(a.createdAt) - Date.parse(b.createdAt);
  });
}

export function formatDb(value: number | null) {
  if (value === null || !Number.isFinite(value)) return '--';
  return `${value.toFixed(1)} dB`;
}

export function formatSeconds(ms: number) {
  const seconds = Math.max(0, ms) / 1000;
  return seconds >= 10 ? seconds.toFixed(0) : seconds.toFixed(1);
}

function isResult(value: unknown): value is ApplausometroResult {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<ApplausometroResult>;
  return (
    typeof item.id === 'string' &&
    typeof item.name === 'string' &&
    typeof item.score === 'number' &&
    Number.isFinite(item.score) &&
    typeof item.averageLevel === 'number' &&
    typeof item.peakLevel === 'number' &&
    typeof item.averageDb === 'number' &&
    typeof item.peakDb === 'number' &&
    typeof item.durationSec === 'number' &&
    typeof item.measuredSec === 'number' &&
    typeof item.demo === 'boolean' &&
    typeof item.createdAt === 'string'
  );
}

export function parseRanking(raw: string | null): ApplausometroResult[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return sortRanking(parsed.filter(isResult));
  } catch {
    return [];
  }
}

function csvCell(value: string | number) {
  let text = String(value ?? '');
  if (/^[\s\u0000-\u001f]*[=+@-]/u.test(text) || /^[\t\r\n]/u.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

export function rankingCsv(results: ApplausometroResult[]) {
  const headers = [
    'Posizione',
    'Nome',
    'Punteggio',
    'Media dB',
    'Picco dB',
    'Durata s',
    'Secondi misurati',
    'Demo',
    'Data',
  ];
  const rows = sortRanking(results).map((result, index) => [
    index + 1,
    result.name,
    result.score,
    result.averageDb.toFixed(1),
    result.peakDb.toFixed(1),
    result.durationSec,
    result.measuredSec.toFixed(1),
    result.demo ? 'sì' : 'no',
    new Date(result.createdAt).toLocaleString('it-IT'),
  ]);
  return [headers, ...rows].map((row) => row.map(csvCell).join(';')).join('\n');
}

export function rankingText(results: ApplausometroResult[]) {
  if (results.length === 0) return 'Classifica applausometro: nessun risultato.';
  return sortRanking(results)
    .map(
      (result, index) =>
        `${index + 1}. ${result.name} — ${result.score}/100 (media ${result.averageDb.toFixed(1)} dB, picco ${result.peakDb.toFixed(1)} dB${result.demo ? ', demo' : ''})`,
    )
    .join('\n');
}

/** Livello sintetico 0-1 per la modalità demo, senza microfono. */
export function demoLevel(elapsedSec: number, durationSec: number) {
  const progress = clamp(elapsedSec / Math.max(0.1, durationSec), 0, 1);
  const attack = clamp(progress / 0.12, 0, 1);
  const release = clamp((1 - progress) / 0.16, 0, 1);
  const envelope = Math.max(0.12, Math.min(attack, release));
  const wave =
    0.5 +
    0.28 * Math.sin(elapsedSec * 7.3) +
    0.16 * Math.sin(elapsedSec * 13.7 + 1.1);
  const flutter = Math.random() * 0.22;
  return clamp(envelope * (0.42 + wave * 0.38 + flutter), 0, 1);
}

export function demoDb(elapsedSec: number, durationSec: number) {
  const level = demoLevel(elapsedSec, durationSec);
  return APPLAUSOMETRO_DB_FLOOR + level * (APPLAUSOMETRO_DB_CEIL - APPLAUSOMETRO_DB_FLOOR);
}
