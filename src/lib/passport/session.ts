import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";

/**
 * Sessioni delle due aree pubbliche, separate da quella staff di Supabase.
 * Il cookie contiene solo un identificativo opaco e una scadenza, firmati
 * con HMAC: niente dati personali nel browser.
 */

export type SessionKind = "user" | "business";

export const COOKIE_NAMES: Record<SessionKind, string> = {
  user: "uttf_passport",
  business: "uttf_impresa",
};

export const SESSION_TTL_SECONDS: Record<SessionKind, number> = {
  user: 60 * 60 * 24 * 180, // area personale: sessione lunga, rinnovata a ogni apertura
  business: 60 * 60 * 24, // area impresa: 24 ore, poi nuovo accesso
};

function secret(): string {
  return (
    process.env.PASSPORT_SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "uttf-passport-dev-secret"
  );
}

type Payload = { kind: SessionKind; id: string; exp: number };

function sign(data: string): string {
  return createHmac("sha256", secret()).update(data).digest("base64url");
}

export function issueSession(kind: SessionKind, id: string, ttlSeconds = SESSION_TTL_SECONDS[kind]): string {
  const payload: Payload = { kind, id, exp: Math.floor(Date.now() / 1000) + ttlSeconds };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `v1.${body}.${sign(body)}`;
}

export function readSession(request: NextRequest, kind: SessionKind): { id: string; exp: number } | null {
  const raw = request.cookies.get(COOKIE_NAMES[kind])?.value;
  if (!raw) return null;
  const [version, body, signature] = raw.split(".");
  if (version !== "v1" || !body || !signature) return null;

  const expected = sign(body);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as Payload;
    if (payload.kind !== kind || typeof payload.id !== "string") return null;
    if (!Number.isFinite(payload.exp) || payload.exp * 1000 <= Date.now()) return null;
    return { id: payload.id, exp: payload.exp };
  } catch {
    return null;
  }
}

export function attachSession(response: NextResponse, kind: SessionKind, id: string, ttlSeconds = SESSION_TTL_SECONDS[kind]): void {
  response.cookies.set(COOKIE_NAMES[kind], issueSession(kind, id, ttlSeconds), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: ttlSeconds,
  });
}

export function clearSession(response: NextResponse, kind: SessionKind): void {
  response.cookies.set(COOKIE_NAMES[kind], "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}
