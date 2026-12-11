/**
 * Regole pure del Passaporto Digitale: validazione dei campi, username e
 * regole anti-duplicato. Nessun accesso al database, così si leggono e si
 * riusano anche nel browser.
 */

export const USERNAME_PATTERN = /^[a-z0-9](?:[a-z0-9._-]{1,22}[a-z0-9])$/;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_PATTERN = /^[+\d ()./-]{6,40}$/;

export const duplicateRules = {
  event: "Un timbro per utente in tutto l’evento",
  business: "Un timbro per utente e per impresa nell’evento",
  day: "Un timbro per utente, impresa e giorno",
} as const;

export type DuplicateRule = keyof typeof duplicateRules;

export type RegistrationInput = {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  username: string;
  ageConfirmed: true;
  privacy: true;
  marketing: boolean;
  businessData: boolean;
};

export type ConsentFlags = {
  marketing: boolean;
  businessData: boolean;
};

function text(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
}

export function normalizeEmail(value: unknown): string {
  return text(value, 254).toLowerCase();
}

export function normalizeUsername(value: unknown): string {
  return text(value, 40).toLowerCase().replace(/\s+/g, "");
}

/** Base leggibile da nome e cognome: "mario.rossi". */
export function usernameBase(firstName: unknown, lastName: unknown): string {
  const raw = `${text(firstName, 80)}.${text(lastName, 80)}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 20);
  return raw.length >= 3 ? raw : "utente";
}

/** Tre proposte: base, base2, base + numero casuale. */
export function usernameSuggestions(firstName: unknown, lastName: unknown): string[] {
  const base = usernameBase(firstName, lastName)
    .replace(/^[^a-z0-9]+/, "")
    .replace(/[^a-z0-9]+$/, "");
  const safe = base.length >= 3 ? base : "utente";
  const short = safe.slice(0, 18).replace(/[^a-z0-9]+$/, "") || "utente";
  return [
    short,
    `${short}2`.slice(0, 24),
    `${short}${Math.floor(10 + Math.random() * 90)}`.slice(0, 24),
  ];
}

export function validateRegistration(value: unknown): RegistrationInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Richiesta non valida.");
  }
  const v = value as Record<string, unknown>;
  const firstName = text(v.firstName, 80);
  const lastName = text(v.lastName, 80);
  const phone = text(v.phone, 40);
  const email = normalizeEmail(v.email);
  const username = normalizeUsername(v.username);

  if (firstName.length < 1) throw new Error("Indica il nome.");
  if (lastName.length < 1) throw new Error("Indica il cognome.");
  if (!PHONE_PATTERN.test(phone)) throw new Error("Controlla il numero di telefono.");
  if (!EMAIL_PATTERN.test(email)) throw new Error("Controlla l’indirizzo email.");
  if (!USERNAME_PATTERN.test(username)) {
    throw new Error(
      "Lo username deve avere da 3 a 24 caratteri: lettere minuscole, numeri, punto, trattino o underscore.",
    );
  }
  if (v.ageConfirmed !== true) {
    throw new Error(
      "Il passaporto online si crea a partire dai 14 anni. Per chi ha meno di 14 anni il passaporto si attiva scrivendo al titolare.",
    );
  }
  if (v.privacy !== true) {
    throw new Error("Leggi l’informativa privacy e accetta per continuare.");
  }

  return {
    firstName,
    lastName,
    phone,
    email,
    username,
    ageConfirmed: true,
    privacy: true,
    marketing: v.marketing === true,
    businessData: v.businessData === true,
  };
}

export function validateConsents(value: unknown): ConsentFlags {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Richiesta non valida.");
  }
  const v = value as Record<string, unknown>;
  return { marketing: v.marketing === true, businessData: v.businessData === true };
}

/** Data nel formato italiano, senza ora. */
export function italianDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(`${value}T12:00:00`);
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleDateString("it-IT", { day: "2-digit", month: "long", year: "numeric" });
}

/** Input date dell’admin: accetta solo YYYY-MM-DD reali. */
export function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isDuplicateRule(value: unknown): value is DuplicateRule {
  return value === "event" || value === "business" || value === "day";
}
