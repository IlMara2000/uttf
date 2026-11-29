'use strict';

/**
 * Quando la copia di sicurezza va considerata ferma.
 *
 * `lastCopyAt` da solo non basta: se non arrivano file nuovi la copia non ha
 * niente da fare e resterebbe "vecchia" per giorni. I segnali veri sono la coda
 * che non si svuota, la scansione che non gira e un errore che non si risolve.
 * Senza un motivo non si avvisa nessuno: un allarme sempre acceso non è un
 * allarme.
 */

const PENDING_STALL_MS = 6 * 60 * 60 * 1000;
const SCAN_STALL_MS = 3 * 60 * 60 * 1000;
const ERROR_STALL_MS = 6 * 60 * 60 * 1000;

/** Età di una data ISO, in millisecondi. Null se manca o non è una data. */
function ageMs(value, now) {
  const at = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(at) ? now - at : null;
}

function mirrorStallReason(state, now = Date.now()) {
  if (!state || !state.configured) return null;
  if (!state.mounted) return 'il disco di copia non è collegato';

  const errorAge = ageMs(state.lastErrorAt, now);
  if (state.lastError && errorAge !== null && errorAge > ERROR_STALL_MS) {
    return `l’ultima copia continua a fallire da ${Math.round(errorAge / 3_600_000)} ore (${state.lastError})`;
  }

  const pendingAge = ageMs(state.pendingSince, now);
  if (Number(state.pending) > 0 && pendingAge !== null && pendingAge > PENDING_STALL_MS) {
    return `${state.pending} file in attesa di copia da ${Math.round(pendingAge / 3_600_000)} ore`;
  }

  const scanAge = ageMs(state.lastScanAt, now);
  if (scanAge !== null && scanAge > SCAN_STALL_MS) {
    return `nessuna scansione del disco da ${Math.round(scanAge / 3_600_000)} ore`;
  }

  return null;
}

module.exports = { mirrorStallReason, PENDING_STALL_MS, SCAN_STALL_MS, ERROR_STALL_MS };
