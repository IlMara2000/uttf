/** Codici stanza: minuscole, cifre e trattini. */
const ROOM_CODE_PATTERN = /^[a-z0-9-]{3,64}$/;

export const ROOM_CODE_LENGTH = 8;

/** crypto.randomUUID non esiste su http non sicuro (IP di rete, non localhost). */
function safeUuid(): string | null {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : null;
}

/** Id casuale che non lancia mai, nemmeno su un'origine non sicura. */
export function randomId(): string {
  return safeUuid() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Codice stanza breve, generato anche senza crypto.randomUUID. */
export function makeRoomCode(): string {
  const hex = safeUuid()?.replace(/-/g, '');
  if (hex) return hex.slice(0, ROOM_CODE_LENGTH);
  let code = '';
  while (code.length < ROOM_CODE_LENGTH) code += Math.random().toString(36).slice(2);
  return code.slice(0, ROOM_CODE_LENGTH);
}

/**
 * Accetta il codice oppure il link incollato per intero
 * (https://…/videochiamate?room=abc12345) e restituisce il codice normalizzato.
 * null = codice non valido: meglio un errore che una stanza fantasma.
 */
export function normalizeRoomCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (!value) return null;

  if (/room=/i.test(value) || /^https?:\/\//i.test(value)) {
    try {
      value = new URL(value, 'http://localhost').searchParams.get('room') ?? '';
    } catch {
      return null;
    }
  }

  value = value.trim().toLowerCase();
  return ROOM_CODE_PATTERN.test(value) ? value : null;
}
