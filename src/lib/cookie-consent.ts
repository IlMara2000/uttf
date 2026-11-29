/**
 * Preferenze sui contenuti di terze parti.
 *
 * Il sito non installa cookie non tecnici, quindi non serve un banner: il consenso
 * serve solo per i due embed (mappa Google e player YouTube), che restano spenti
 * finché la persona non li carica. Qui salviamo quella scelta sul dispositivo, così
 * la richiesta non si ripete a ogni visita e la si può rivedere o revocare.
 *
 * Tutto resta in localStorage del browser: nessun valore viene inviato ai server.
 */

import { useSyncExternalStore } from "react";

export type ConsentChoice = "granted" | "denied";
export type ConsentCategory = "maps" | "video";
export type CookiePreferences = Partial<Record<ConsentCategory, ConsentChoice>>;

const STORAGE_KEY = "uttf-cookie-preferences-v1";
const EMPTY: CookiePreferences = {};
const listeners = new Set<() => void>();

let cache: { raw: string | null; value: CookiePreferences } | null = null;

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function parse(raw: string | null): CookiePreferences {
  if (!raw) return EMPTY;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const value = (input: unknown): ConsentChoice | undefined =>
      input === "granted" || input === "denied" ? input : undefined;
    const preferences: CookiePreferences = {
      maps: value(parsed.maps),
      video: value(parsed.video),
    };
    return preferences.maps || preferences.video ? preferences : EMPTY;
  } catch {
    return EMPTY;
  }
}

/** Snapshot stabile: stessa identità finché lo storage non cambia. */
export function readCookiePreferences(): CookiePreferences {
  if (typeof window === "undefined") return EMPTY;
  const raw = readRaw();
  if (cache && cache.raw === raw) return cache.value;
  const value = parse(raw);
  cache = { raw, value };
  return value;
}

function notify() {
  cache = null;
  listeners.forEach((listener) => listener());
}

/** Sovrascrive solo la categoria indicata, lasciando intatte le altre. */
export function writeConsent(category: ConsentCategory, choice: ConsentChoice) {
  if (typeof window === "undefined") return;
  const next = { ...readCookiePreferences(), [category]: choice };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Safari in navigazione privata: la scelta vale per questa visita.
  }
  notify();
}

/** Riporta il sito allo stato iniziale: si torna a chiedere prima di caricare gli embed. */
export function clearConsent() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Niente da fare: lo storage è già inaccessibile.
  }
  notify();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) notify();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useCookiePreferences(): CookiePreferences {
  return useSyncExternalStore(subscribe, readCookiePreferences, () => EMPTY);
}
