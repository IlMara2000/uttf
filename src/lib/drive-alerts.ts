import 'server-only';
import { createClient } from '@supabase/supabase-js';
import type { DriveAlertState, DriveAlertOutcome } from '@/lib/drive-model';

/**
 * Throttle e stato degli allarmi email del Drive.
 *
 * Deve vivere fuori dal processo: su Vercel ogni istanza ha la sua memoria, e
 * un allarme che resta acceso (copia ferma, agente irraggiungibile) finirebbe
 * per arrivare allo staff una volta per istanza a ogni giro del cron. Lo stato
 * sta quindi in `drive_alert_state`, dove `claim_drive_alert` prenota l'invio
 * in modo atomico.
 *
 * La finestra si chiude solo su un invio riuscito: se il provider risponde
 * male, `confirm_drive_alert` registra l'errore senza spostare `last_sent_at`,
 * così il controllo successivo può riprovare invece di aspettare un giorno.
 *
 * Se il database non è configurato o non risponde si ripiega sulla vecchia Map
 * in memoria: meglio un limite imperfetto che nessun limite, e l'invio non si
 * blocca per un problema dello store.
 */

// 23 ore, non 24: il cron giornaliero di Vercel può partire con quasi un'ora
// di scarto, e con una finestra di 24 ore un invio alle 05:40 seguito dal giro
// delle 05:05 verrebbe soppresso, saltando un giorno intero.
export const ALERT_WINDOW_SECONDS = 23 * 60 * 60;

const memory = new Map<string, number>();

/** Vecchio throttle per processo: usato solo come ripiego. */
export function claimInMemory(key: string, now = Date.now()) {
  const previous = memory.get(key) ?? 0;
  if (now - previous < ALERT_WINDOW_SECONDS * 1000) return false;
  memory.set(key, now);
  return true;
}

function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/** true se questo allarme può partire adesso; false se è già stato inviato
 * nelle ultime 23 ore (anche da un'altra istanza) o se un altro processo lo ha
 * prenotato nel frattempo. */
export async function claimDriveAlert(key: string): Promise<boolean> {
  const client = serviceClient();
  if (!client) return claimInMemory(key);

  try {
    const { data, error } = await client.rpc('claim_drive_alert', {
      p_key: key,
      p_window_seconds: ALERT_WINDOW_SECONDS,
    });
    if (error) throw new Error(error.message);
    return data === true;
  } catch (error) {
    // Tabella non migrata o Supabase irraggiungibile: si continua, e il
    // ripiego evita almeno i duplicati della stessa istanza.
    console.error(
      'throttle allarmi drive non disponibile:',
      error instanceof Error ? error.message : error,
    );
    return claimInMemory(key);
  }
}

/**
 * Registra l'esito del tentativo prenotato con `claimDriveAlert`. Con un invio
 * riuscito parte la finestra di 23 ore; con un errore `last_sent_at` resta
 * dov'era, così l'allarme non viene dato per inviato e il prossimo controllo
 * può riprovare.
 */
export async function confirmDriveAlert(
  key: string,
  result: { sent: boolean; error?: string | null },
): Promise<void> {
  const client = serviceClient();
  if (!client) {
    // Senza database l'unica traccia è la Map: un invio fallito la libera.
    if (!result.sent) memory.delete(key);
    return;
  }

  try {
    const { error } = await client.rpc('confirm_drive_alert', {
      p_key: key,
      p_sent: result.sent,
      p_error: result.sent ? null : (result.error ?? 'errore sconosciuto'),
    });
    if (error) throw new Error(error.message);
  } catch (error) {
    console.error(
      'esito allarme drive non registrato:',
      error instanceof Error ? error.message : error,
    );
    if (!result.sent) memory.delete(key);
  }
}

/**
 * Ultimo URL dell'agente che ha risposto. Null se non c'è ancora una riga o se
 * il database non risponde: in quel caso l'allarme non va filtrato.
 */
export async function readLastAgentUrl(): Promise<string | null> {
  const client = serviceClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('drive_agent_url')
      .select('url')
      .maybeSingle<{ url: string }>();
    if (error) throw new Error(error.message);
    return data?.url ?? null;
  } catch (error) {
    console.error(
      'ultimo URL dell’agente non leggibile:',
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/**
 * Ricorda l'URL che ha appena risposto. Serve a distinguere un agente spento
 * da un deploy che usa ancora il vecchio indirizzo del tunnel: nel secondo caso
 * l'allarme va saltato, perché il guasto si risolve da solo col deploy nuovo.
 */
export async function rememberAgentUrl(url: string): Promise<void> {
  const client = serviceClient();
  if (!client || !url) return;

  try {
    const { error } = await client
      .from('drive_agent_url')
      .upsert({ id: true, url, seen_at: new Date().toISOString() }, { onConflict: 'id' });
    if (error) throw new Error(error.message);
  } catch (error) {
    console.error(
      'ultimo URL dell’agente non registrato:',
      error instanceof Error ? error.message : error,
    );
  }
}

type AgentStateRow = {
  agent_url: string;
  health: unknown;
  fetched_at: string;
};

export type StoredAgentState = { url: string; health: unknown; fetchedAt: string };

/** Ultima risposta valida dell'agente, salvata dal controllo precedente.
 *
 * Su Vercel ogni istanza nuova ripartiva dal tunnel: un cambio pagina poteva
 * aspettare secondi solo per sapere se l'agente era acceso. Questo stato sta in
 * `drive_agent_state` e vale per tutte le istanze. Null se la tabella non è
 * ancora migrata o il database non risponde: in quel caso si chiama l'agente.
 */
export async function readStoredAgentState(): Promise<StoredAgentState | null> {
  const client = serviceClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('drive_agent_state')
      .select('agent_url, health, fetched_at')
      .maybeSingle<AgentStateRow>();
    if (error) throw new Error(error.message);
    if (!data?.agent_url || !data.health || !data.fetched_at) return null;
    return { url: data.agent_url, health: data.health, fetchedAt: data.fetched_at };
  } catch (error) {
    console.error(
      'stato agente del drive non leggibile:',
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/** Salva la risposta appena ricevuta dall'agente, con l'URL che l'ha data:
 * se il tunnel cambia, lo stato vecchio non va più usato. */
export async function saveStoredAgentState(url: string, health: unknown): Promise<void> {
  const client = serviceClient();
  if (!client || !url || !health) return;

  try {
    const { error } = await client.from('drive_agent_state').upsert(
      { id: true, agent_url: url, health, fetched_at: new Date().toISOString() },
      { onConflict: 'id' },
    );
    if (error) throw new Error(error.message);
  } catch (error) {
    console.error(
      'stato agente del drive non salvato:',
      error instanceof Error ? error.message : error,
    );
  }
}

/** Motivo leggibile a partire dalla chiave dell'allarme. */
export function driveAlertReason(key: string) {
  if (key === 'agent-unreachable') return 'Agente non raggiungibile';
  if (key.startsWith('mirror-stall:')) return `Copia ferma: ${key.slice('mirror-stall:'.length)}`;
  return key;
}

type AlertRow = {
  key: string;
  last_attempt_at: string | null;
  last_result: string | null;
  last_error: string | null;
};

function alertFromRow(row: AlertRow | null): DriveAlertState | null {
  if (!row?.key || !row.last_attempt_at) return null;
  const outcome: DriveAlertOutcome =
    row.last_result === 'sent' || row.last_result === 'failed' ? row.last_result : 'pending';
  return {
    key: row.key,
    reason: driveAlertReason(row.key),
    attemptedAt: row.last_attempt_at,
    outcome,
    error: outcome === 'failed' ? (row.last_error ?? null) : null,
  };
}

/** Ultimo allarme tentato, per il riepilogo in `/drive`. Null se non c'è
 * ancora uno stato o se il database non è raggiungibile: la pagina non deve
 * rompersi per una lettura accessoria. */
export async function readDriveAlertState(): Promise<DriveAlertState | null> {
  const client = serviceClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('drive_alert_state')
      .select('key, last_attempt_at, last_result, last_error')
      .order('last_attempt_at', { ascending: false })
      .limit(1);
    if (error) throw new Error(error.message);
    return alertFromRow((data?.[0] as AlertRow | undefined) ?? null);
  } catch (error) {
    console.error(
      'stato allarmi drive non disponibile:',
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}
