import { NextResponse } from 'next/server';
import { isMaintenanceAuthorized, maintenanceToken } from '@/lib/maintenance-auth';
import { readAgentStatus } from '@/lib/drive-status';

/**
 * Controllo orario della copia sul Drive.
 *
 * L'allarme della copia ferma non può partire dall'agente: se è bloccato non
 * manda né webhook né heartbeat. E la stessa email inviata da `/drive` arriva
 * solo se qualcuno apre la pagina. Questo job chiede lo stato all'agente a
 * intervalli regolari, così `readAgentStatus()` invia l'avviso allo staff
 * anche quando nessuno sta guardando il gestionale.
 *
 * Stessa autenticazione delle altre route di manutenzione
 * (`Authorization: Bearer` con `CRON_SECRET` o `RETENTION_TOKEN`), GET e POST.
 * Il throttle di 24 h per tipo di allarme resta in `readAgentStatus()` ed è
 * condiviso tra le istanze (tabella `drive_alert_state`).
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

  const agent = await readAgentStatus();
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
