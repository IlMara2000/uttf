/**
 * Esito del salvataggio della nota di una videochiamata.
 *
 * `hangUp` torna in lobby prima di scrivere la nota: quando il salvataggio
 * fallisce (o la sessione non c'è) l'utente è già fuori dalla stanza. L'esito
 * viaggia quindi in `sessionStorage` e la lobby lo mostra con `role="status"`,
 * aggiornandosi anche se il valore arriva dopo il mount (la scrittura è
 * successiva alla navigazione). Vale per questa scheda: niente lascia il browser.
 */

import { useSyncExternalStore } from "react";

const STORAGE_KEY = "uttf-call-note-status-v1";

export type CallNoteStatus = "saved" | "failed" | "no-session";

/** Testo mostrato in lobby. */
export const CALL_NOTE_MESSAGES: Record<CallNoteStatus, string> = {
  saved: "Ultima chiamata: nota salvata.",
  failed: "Ultima chiamata: la nota non è stata salvata.",
  "no-session": "Ultima chiamata senza account: la nota non viene salvata.",
};

const listeners = new Set<() => void>();

/** Valore corrente: la lobby legge da qui, così non dipende dai tempi dello storage. */
let current: CallNoteStatus | null = null;
/** `true` quando la lobby ha già idratato: da lì in poi lo storage non serve più. */
let hydrated = false;

function parse(raw: string | null): CallNoteStatus | null {
  return raw === "saved" || raw === "failed" || raw === "no-session" ? raw : null;
}

function notify() {
  listeners.forEach((listener) => listener());
}

/** Scrive l'esito per la lobby, sostituendo quello di una chiamata precedente. */
export function setCallNoteStatus(status: CallNoteStatus) {
  if (typeof window === "undefined") return;
  current = status;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, status);
  } catch {
    // Storage bloccato (Safari privato): il messaggio resta comunque in memoria.
  }
  notify();
}

export function readCallNoteStatus(): CallNoteStatus | null {
  if (typeof window === "undefined") return null;
  if (!hydrated) {
    hydrated = true;
    try {
      current = parse(window.sessionStorage.getItem(STORAGE_KEY)) ?? current;
    } catch {
      // Storage inaccessibile: si resta sul valore in memoria.
    }
  }
  return current;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCallNoteStatus(): CallNoteStatus | null {
  return useSyncExternalStore(subscribe, readCallNoteStatus, () => null);
}
