export function getErrorMessage(error: unknown, fallback = 'Errore sconosciuto') {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return fallback;
}

/**
 * Identificativo che Next assegna agli errori dei server component: il messaggio
 * che arriva al browser è generico, il digest è la chiave per ritrovare la
 * traccia nei log del server.
 */
export function getErrorDigest(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const digest = (error as { digest?: unknown }).digest;
  return typeof digest === 'string' && digest.length > 0 ? digest : null;
}
