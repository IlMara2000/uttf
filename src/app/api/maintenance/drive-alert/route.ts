import { NextResponse } from 'next/server';
import { isMaintenanceAuthorized, maintenanceToken } from '@/lib/maintenance-auth';
import { readAgentStatus } from '@/lib/drive-status';

/**
 * Controllo giornaliero della copia sul Drive.
 *
 * L'allarme della copia ferma non può partire dall'agente: se è bloccato non
 * manda né webhook né heartbeat. E la stessa email inviata da `/drive` arriva
 * solo se qualcuno apre la pagina. Questo job chiede lo stato all'agente una
 * volta al giorno, così `readAgentStatus()` invia l'avviso allo staff anche
 * quando nessuno sta guardando il gestionale.
 *
 * Il cron di Vercel può girare una volta al giorno su Hobby: un orario farebbe
 * fallire il deploy. Il job resta separato dalla retention perché il numero di
 * cron per progetto (100 su ogni piano) non è più un limite.
 *
 * Stessa autenticazione delle altre route di manutenzione
 * (`Authorization: Bearer` con `CRON_SECRET` o `RETENTION_TOKEN`), GET e POST.
 * Il throttle di 23 h per tipo di allarme resta in `readAgentStatus()` ed è
 * condiviso tra le istanze (tabella `drive_alert_state`).
 * `awaitAlerts` fa finire l'invio prima della risposta: Vercel congela la
 * funzione appena risponde, e un invio lasciato indietro andrebbe perso.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const headers = { 'Cache-Control': 'no-store' };

async function handle(request: Request) {
  const expected = maintenanceToken();
  if (!expected) {
    return NextResponse.json(
      { error: 'Job non configurato: imposta CRON_SECRET o RETENTION_TOKEN.' },
      { status: 503, headers },
    );
  }
  if (!isMaintenanceAuthorized(request, expected)) {
    return NextResponse.json(
      { error: 'Non autorizzato.' },
      { status: 401, headers: { ...headers, 'WWW-Authenticate': 'Bearer' } },
    );
  }

  const agent = await readAgentStatus({ awaitAlerts: true, fresh: true });
  const payload = {
    reachable: agent.reachable,
    stallReason: agent.backup.stallReason,
    error: agent.error,
  };

  console.info(
    `[drive-alert] agente ${agent.reachable ? 'raggiungibile' : 'non raggiungibile'}${
      agent.backup.stallReason ? `, copia ferma: ${agent.backup.stallReason}` : ''
    }`,
  );

  return NextResponse.json(payload, { headers });
}

export const GET = handle;
export const POST = handle;
