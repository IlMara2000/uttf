import type { NextRequest } from "next/server";
import { readJson } from "@/lib/request-json";
import { errorResponse, fail, ok, rateTake, sameOrigin } from "@/lib/passport/api";
import { sendPassportCode, emailConfigured } from "@/lib/passport/email";
import { hashCode, ipKey, newLoginCode, passportAdmin } from "@/lib/passport/server";

export const runtime = "nodejs";

const CODE_MINUTES = 10;

/** Passo 1: username (o email) e invio di un codice monouso. */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return fail("Origine non valida.", 403);
  try {
    const body = (await readJson(request, 4_000)) as Record<string, unknown>;
    const identifier =
      typeof body.identifier === "string" ? body.identifier.trim().toLowerCase().slice(0, 254) : "";
    if (identifier.length < 3) return fail("Indica lo username o l’email.");

    const client = passportAdmin();
    if (!(await rateTake(client, `passport-login-ip:${ipKey(request)}`, 12, 1800))) {
      return fail("Troppi tentativi. Aspetta qualche minuto e riprova.", 429);
    }

    const query = client
      .from("passport_users")
      .select("id, first_name, username, email");
    const { data: user } = identifier.includes("@")
      ? await query.eq("email", identifier).maybeSingle()
      : await query.eq("username", identifier).maybeSingle();

    // Risposta identica anche se l’account non esiste.
    if (!user) return ok({ ok: true, emailConfigured: emailConfigured() });

    if (!(await rateTake(client, `passport-login-user:${user.id}`, 6, 1800))) {
      return fail("Hai richiesto troppi codici. Aspetta qualche minuto.", 429);
    }

    const code = newLoginCode();
    const expiresAt = new Date(Date.now() + CODE_MINUTES * 60_000).toISOString();
    await client.from("passport_login_codes").delete().eq("user_id", user.id);
    const { error } = await client.from("passport_login_codes").insert({
      user_id: user.id,
      code_hash: hashCode(user.id, code),
      expires_at: expiresAt,
    });
    if (error) throw error;

    const result = await sendPassportCode({
      to: user.email,
      firstName: user.first_name,
      username: user.username,
      code,
      minutes: CODE_MINUTES,
    });

    if (!result.sent) {
      if (process.env.NODE_ENV === "production") {
        return fail(
          "L’invio del codice non è disponibile. Contatta lo staff Under The Tower.",
          503,
        );
      }
      // Solo in sviluppo: senza provider email il codice resta visibile.
      return ok({ ok: true, emailConfigured: false, devCode: code });
    }

    return ok({ ok: true, emailConfigured: true });
  } catch (error) {
    return errorResponse(error);
  }
}
