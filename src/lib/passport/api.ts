import "server-only";

import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";

export const NO_STORE = { "Cache-Control": "private, no-store" } as const;

export function fail(message: string, status = 400): NextResponse {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

export function ok(data: Record<string, unknown>, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: NO_STORE });
}

export function failWith(data: Record<string, unknown>, status = 400): NextResponse {
  return NextResponse.json(data, { status, headers: NO_STORE });
}

/**
 * Blocca le richieste cross-site sui moduli pubblici.
 * Si confronta con l’header Host: dietro proxy o con 127.0.0.1 la URL
 * ricostruita da Next può indicare un host diverso da quello del browser.
 */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwarded = request.headers.get("x-forwarded-host");
    const host = (
      forwarded ? forwarded.split(",")[0] : request.headers.get("host") ?? new URL(request.url).host
    )
      .trim()
      .toLowerCase();
    return Boolean(host) && originHost === host;
  } catch {
    return false;
  }
}

export async function rateTake(
  client: SupabaseClient,
  bucket: string,
  max: number,
  windowSeconds: number,
): Promise<boolean> {
  const { data, error } = await client.rpc("passport_rate_take", {
    p_bucket: bucket,
    p_max: max,
    p_window_seconds: windowSeconds,
  });
  if (error) throw error;
  return data === true;
}

/**
 * Vero quando il database non ha ancora la colonna indicata, cioè quando la
 * migrazione non è applicata. Serve a non bloccare registrazione ed export.
 */
export function missingColumn(error: unknown, column: string): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: string; message?: string };
  if (e.code === "42703") return true;
  return Boolean(e.message?.includes(column) && e.message.includes("does not exist"));
}

/** Avviso nei log quando la colonna di una migrazione non è ancora presente. */
export function warnMissingColumn(column: string): void {
  console.warn(
    `[passport] Colonna ${column} assente: la migrazione non è applicata. La data non viene salvata.`,
  );
}

export function errorResponse(error: unknown): Response {
  if (error instanceof Response) return error;
  console.error("PASSPORT_API_ERROR", error instanceof Error ? error.message : "unknown");
  return fail("Operazione non disponibile. Riprova.", 500);
}
