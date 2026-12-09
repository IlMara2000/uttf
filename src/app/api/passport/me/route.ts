import type { NextRequest } from "next/server";
import { errorResponse, fail, ok } from "@/lib/passport/api";
import { loadPassport } from "@/lib/passport/data";
import { passportAdmin } from "@/lib/passport/server";
import { attachSession, clearSession, readSession } from "@/lib/passport/session";

export const runtime = "nodejs";

/** Passaporto dell’utente loggato. Rinnova la sessione a ogni apertura. */
export async function GET(request: NextRequest) {
  try {
    const session = readSession(request, "user");
    if (!session) return fail("Accedi con username e codice.", 401);

    const client = passportAdmin();
    const passport = await loadPassport(client, session.id);
    if (!passport) {
      const response = fail("Passaporto non trovato.", 401);
      clearSession(response, "user");
      return response;
    }

    const response = ok({ passport });
    attachSession(response, "user", session.id);
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE() {
  const response = ok({ ok: true });
  clearSession(response, "user");
  return response;
}
