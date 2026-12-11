import type { NextRequest } from "next/server";
import { readJson } from "@/lib/request-json";
import {
  errorResponse,
  fail,
  failWith,
  missingColumn,
  ok,
  rateTake,
  sameOrigin,
  warnMissingColumn,
} from "@/lib/passport/api";
import { loadPassport } from "@/lib/passport/data";
import { usernameSuggestions, validateRegistration } from "@/lib/passport/model";
import { sendPassportWelcome } from "@/lib/passport/email";
import { ipKey, newQrToken, passportAdmin } from "@/lib/passport/server";
import { attachSession } from "@/lib/passport/session";

export const runtime = "nodejs";

/** Nome dell’evento collegato al link di registrazione. */
export async function GET(request: NextRequest) {
  try {
    const token = new URL(request.url).searchParams.get("e") ?? "";
    if (!token || token.length > 100) return ok({ event: null });
    const client = passportAdmin();
    const { data } = await client
      .from("passport_events")
      .select("name")
      .eq("registration_token", token)
      .eq("active", true)
      .maybeSingle();
    return ok({ event: data ? { name: data.name } : null });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return fail("Origine non valida.", 403);
  try {
    let raw: unknown;
    try {
      raw = await readJson(request, 20_000);
    } catch {
      return fail("Richiesta non valida.");
    }
    let input;
    try {
      input = validateRegistration(raw);
    } catch (e) {
      return fail(e instanceof Error ? e.message : "Dati non validi.");
    }
    const body = raw as Record<string, unknown>;
    const eventToken =
      typeof body.eventToken === "string" && body.eventToken.length <= 100 ? body.eventToken : "";

    const client = passportAdmin();
    if (!(await rateTake(client, `passport-register:${ipKey(request)}`, 10, 3600))) {
      return fail("Troppi tentativi. Riprova più tardi.", 429);
    }

    let signupEventId: string | null = null;
    if (eventToken) {
      const { data: event } = await client
        .from("passport_events")
        .select("id")
        .eq("registration_token", eventToken)
        .eq("active", true)
        .maybeSingle();
      if (!event) return fail("Il link di registrazione non è più valido.", 410);
      signupEventId = event.id as string;
    }

    const { data: byUsername } = await client
      .from("passport_users")
      .select("id")
      .eq("username", input.username)
      .maybeSingle();
    if (byUsername) {
      return failWith(
        {
          error: "Questo username è già in uso.",
          suggestions: usernameSuggestions(input.firstName, input.lastName),
        },
        409,
      );
    }

    const { data: byEmail } = await client
      .from("passport_users")
      .select("id")
      .eq("email", input.email)
      .maybeSingle();
    if (byEmail) return fail("Esiste già un passaporto con questa email.", 409);

    const now = new Date().toISOString();
    const payload = {
      first_name: input.firstName,
      last_name: input.lastName,
      phone: input.phone,
      email: input.email,
      username: input.username,
      qr_token: newQrToken(),
      privacy_accepted_at: now,
      marketing_consent: input.marketing,
      business_data_consent: input.businessData,
      signup_event_id: signupEventId,
    };
    let { data: created, error } = await client
      .from("passport_users")
      .insert({ ...payload, age_confirmed_at: now })
      .select("id")
      .single();
    // Finché la migrazione non è applicata la colonna manca: la registrazione
    // non deve fallire per questo.
    if (missingColumn(error, "age_confirmed_at")) {
      warnMissingColumn("age_confirmed_at");
      const retry = await client.from("passport_users").insert(payload).select("id").single();
      created = retry.data;
      error = retry.error;
    }
    if (error || !created) {
      if (error?.code === "23505") {
        return failWith(
          {
            error: "Username o email già registrati.",
            suggestions: usernameSuggestions(input.firstName, input.lastName),
          },
          409,
        );
      }
      throw error ?? new Error("Inserimento non riuscito.");
    }

    await client.from("passport_consent_events").insert([
      { user_id: created.id, kind: "privacy", granted: true },
      { user_id: created.id, kind: "marketing", granted: input.marketing },
      { user_id: created.id, kind: "business_data", granted: input.businessData },
    ]);
    // Traccia della dichiarazione: richiede il tipo age_confirmed, che arriva
    // con la migrazione. Se manca, gli altri consensi restano registrati.
    const { error: ageEventError } = await client
      .from("passport_consent_events")
      .insert({ user_id: created.id, kind: "age_confirmed", granted: true });
    if (ageEventError) {
      console.warn(
        `[passport] Evento di consenso age_confirmed non registrato: ${ageEventError.message}`,
      );
    }

    const response = ok({ passport: await loadPassport(client, created.id) }, 201);
    attachSession(response, "user", created.id);

    // Il benvenuto non deve far fallire la registrazione.
    await sendPassportWelcome({
      to: input.email,
      firstName: input.firstName,
      username: input.username,
    }).catch(() => undefined);

    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
