/**
 * Esito del salvataggio della nota di una videochiamata.
 *
 * `hangUp` torna in lobby prima di scrivere la nota, quindi l'esito arriva
 * spesso dopo il mount della lobby: questo store in memoria avvisa chi è già
 * montato. La navigazione è client-side, quindi stanza e lobby condividono il
 * modulo; un reload dimentica il messaggio, che è appena stato letto.
 */

import { useSyncExternalStore } from "react";

export type CallNoteStatus = "saved" | "failed" | "no-session";

/** Testo mostrato in lobby. */
export const CALL_NOTE_MESSAGES: Record<CallNoteStatus, string> = {
  saved: "Ultima chiamata: nota salvata.",
  failed: "Ultima chiamata: la nota non è stata salvata.",
  "no-session": "Ultima chiamata senza account: la nota non viene salvata.",
};

let current: CallNoteStatus | null = null;
const listeners = new Set<() => void>();

/** Scrive l'esito per la lobby, sostituendo quello di una chiamata precedente. */
export function setCallNoteStatus(status: CallNoteStatus) {
  current = status;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCallNoteStatus(): CallNoteStatus | null {
  return useSyncExternalStore(subscribe, () => current, () => null);
}
