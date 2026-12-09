import type { NextRequest } from "next/server";
import { readJson } from "@/lib/request-json";
import { errorResponse, fail, ok, rateTake, sameOrigin } from "@/lib/passport/api";
import { hashCode, ipKey, passportAdmin, sameCodeHash } from "@/lib/passport/server";
import { attachSession } from "@/lib/passport/session";

export const runtime = "nodejs";

/** Passo 2: codice monouso e apertura della sessione personale. */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return fail("Origine non valida.", 403);
  try {
    const body = (await readJson(request, 4_000)) as Record<string, unknown>;
    const identifier =
      typeof body.identifier === "string" ? body.identifier.trim().toLowerCase().slice(0, 254) : "";
    const code = typeof body.code === "string" ? body.code.replace(/\D/g, "").slice(0, 6) : "";
    if (identifier.length < 3 || code.length !== 6) {
      return fail("Inserisci username e codice di 6 cifre.");
    }

    const client = passportAdmin();
    if (!(await rateTake(client, `passport-verify:${ipKey(request)}`, 20, 900))) {
      return fail("Troppi tentativi. Aspetta qualche minuto.", 429);
    }

    const query = client.from("passport_users").select("id, username, email");
    const { data: user } = identifier.includes("@")
      ? await query.eq("email", identifier).maybeSingle()
      : await query.eq("username", identifier).maybeSingle();

    if (!user) return fail("Codice non valido o scaduto.", 401);

    const { data: row } = await client
      .from("passport_login_codes")
      .select("id, code_hash, expires_at, attempts")
      .eq("user_id", user.id)
      .is("consumed_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!row || row.attempts >= 5) {
      return fail("Codice non valido o scaduto. Richiedine uno nuovo.", 401);
    }

    if (!sameCodeHash(row.code_hash, hashCode(user.id, code))) {
      await client
        .from("passport_login_codes")
        .update({ attempts: row.attempts + 1 })
        .eq("id", row.id);
      return fail("Codice non valido. Controlla l’email e riprova.", 401);
    }

    await client
      .from("passport_login_codes")
      .update({ consumed_at: new Date().toISOString() })
      .eq("id", row.id);

    const response = ok({ ok: true });
    attachSession(response, "user", user.id);
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
