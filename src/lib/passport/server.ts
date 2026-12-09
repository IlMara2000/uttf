import "server-only";

import { createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getStaffRole } from "@/lib/staff-access";

/** Client server del passaporto: service role, nessuna sessione persistente. */
export function passportAdmin(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Configurazione server non disponibile.");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Solo staff autorizzato: il token Supabase arriva come Bearer dal gestionale.
 * La service role resta sul server.
 */
export async function requirePassportStaff(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw new Response("Accesso staff richiesto.", { status: 401 });
  const client = passportAdmin();
  const {
    data: { user },
    error,
  } = await client.auth.getUser(token);
  if (error || !user) throw new Response("Sessione scaduta.", { status: 401 });
  const role = await getStaffRole(client, user);
  if (!role) throw new Response("Accesso staff richiesto.", { status: 403 });
  return { client, role, user };
}

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Token del QR: 100 bit, nessun dato personale. */
export function newQrToken(): string {
  const bytes = randomBytes(20);
  let out = "";
  for (const byte of bytes) out += BASE32[byte % 32];
  return `UTTF-${out}`;
}

export function newLoginCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function hashCode(userId: string, code: string): string {
  return createHmac("sha256", process.env.PASSPORT_SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "uttf-passport-dev-secret")
    .update(`${userId}:${code}`)
    .digest("hex");
}

export function sameCodeHash(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Password impresa: scrypt con sale casuale, formato autosufficiente. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const [scheme, n, r, p, saltHex, hashHex] = stored.split("$");
    if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
    const expected = Buffer.from(hashHex, "hex");
    const actual = scryptSync(password, Buffer.from(saltHex, "hex"), expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
    });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** Hash dell’IP per i limiti anti-abuso: l’IP in chiaro non si salva. */
export function ipKey(request: Request): string {
  const ip =
    request.headers.get("x-vercel-forwarded-for") ||
    request.headers.get("x-forwarded-for") ||
    "local";
  return createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY || "uttf-passport-dev-secret")
    .update(ip.split(",")[0].trim())
    .digest("hex");
}
