import type { NextRequest } from "next/server";
import { readJson } from "@/lib/request-json";
import { errorResponse, fail, ok, rateTake, sameOrigin } from "@/lib/passport/api";
import { passportAdmin, verifyPassword, ipKey } from "@/lib/passport/server";
import { attachSession } from "@/lib/passport/session";

export const runtime = "nodejs";

/** Accesso dell’impresa: email, password e sessione di 24 ore. */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return fail("Origine non valida.", 403);
  try {
    const body = (await readJson(request, 4_000)) as Record<string, unknown>;
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase().slice(0, 254) : "";
    const password = typeof body.password === "string" ? body.password.slice(0, 200) : "";
    if (!email || !password) return fail("Inserisci email e password.");

    const client = passportAdmin();
    if (!(await rateTake(client, `passport-business-ip:${ipKey(request)}`, 20, 900))) {
      return fail("Troppi tentativi. Aspetta qualche minuto.", 429);
    }
    if (!(await rateTake(client, `passport-business-email:${email}`, 8, 900))) {
      return fail("Troppi tentativi su questo account. Aspetta qualche minuto.", 429);
    }

    const { data: business } = await client
      .from("passport_businesses")
      .select("id, name, contact_name, email, social_url, password_hash, active")
      .eq("email", email)
      .maybeSingle();

    if (!business || !business.active || !verifyPassword(password, business.password_hash)) {
      return fail("Email o password non corretti.", 401);
    }

    await client
      .from("passport_businesses")
      .update({ last_login_at: new Date().toISOString() })
      .eq("id", business.id);

    const response = ok({
      business: {
        id: business.id,
        name: business.name,
        contactName: business.contact_name,
        email: business.email,
        socialUrl: business.social_url,
      },
    });
    attachSession(response, "business", business.id);
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
