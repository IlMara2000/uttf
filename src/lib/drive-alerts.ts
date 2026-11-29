import 'server-only';
import { createClient } from '@supabase/supabase-js';

/**
 * Throttle degli allarmi email del Drive.
 *
 * Deve vivere fuori dal processo: su Vercel ogni istanza ha la sua memoria, e
 * un allarme che resta acceso (copia ferma, agente irraggiungibile) finirebbe
 * per arrivare allo staff una volta per istanza a ogni giro del cron. Lo stato
 * sta quindi in `drive_alert_state`, dove `claim_drive_alert` prenota l'invio
 * in modo atomico.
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
 * nelle ultime 23 ore (anche da un'altra istanza). */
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
