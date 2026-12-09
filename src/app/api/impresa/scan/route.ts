import type { NextRequest } from "next/server";
import { readJson } from "@/lib/request-json";
import { errorResponse, fail, failWith, ok, sameOrigin } from "@/lib/passport/api";
import { passportAdmin } from "@/lib/passport/server";
import { readSession } from "@/lib/passport/session";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TOKEN = /^UTTF-[A-Z2-7]{20}$/;

function reason(message: string): string {
  if (message.includes("DUPLICATE_STAMP")) return "Questo utente ha già questo timbro per l’evento.";
  if (message.includes("EVENT_NOT_OPEN")) return "L’evento non è attivo oggi.";
  if (message.includes("BUSINESS_NOT_AUTHORIZED")) {
    return "La tua impresa non è autorizzata per questo evento.";
  }
  if (message.includes("USER_NOT_FOUND")) return "QR non riconosciuto.";
  return "Timbro non registrato. Riprova.";
}

/** Timbratura: il QR contiene solo il token, l’impresa non vede altri dati. */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return fail("Origine non valida.", 403);
  try {
    const session = readSession(request, "business");
    if (!session) return fail("Accedi al portale impresa.", 401);

    const body = (await readJson(request, 4_000)) as Record<string, unknown>;
    const token = typeof body.token === "string" ? body.token.trim().toUpperCase() : "";
    const eventId = typeof body.eventId === "string" ? body.eventId : "";
    if (!TOKEN.test(token)) return fail("Questo QR non è un passaporto UTTF.", 400);
    if (!UUID.test(eventId)) return fail("Scegli l’evento prima di scansionare.", 400);

    const client = passportAdmin();
    const { data: business } = await client
      .from("passport_businesses")
      .select("id, name, active")
      .eq("id", session.id)
      .maybeSingle();
    if (!business || !business.active) return fail("Account impresa non attivo.", 401);

    const { data: user } = await client
      .from("passport_users")
      .select("id, first_name, last_name, username, email, phone, business_data_consent")
      .eq("qr_token", token)
      .maybeSingle();
    if (!user) return fail("QR non riconosciuto.", 404);

    const { data: stampRows, error } = await client.rpc("passport_stamp", {
      p_user_id: user.id,
      p_business_id: business.id,
      p_event_id: eventId,
    });
    if (error) return failWith({ error: reason(error.message) }, 409);

    const stamp = Array.isArray(stampRows) ? stampRows[0] : stampRows;
    const { data: event } = await client
      .from("passport_events")
      .select("name")
      .eq("id", eventId)
      .maybeSingle();

    return ok(
      {
        stamp: {
          id: stamp?.id,
          stampedOn: stamp?.stamped_on,
          eventName: event?.name ?? "",
          businessName: business.name,
        },
        user: {
          firstName: user.first_name,
          lastName: user.last_name,
          username: user.username,
          email: user.business_data_consent ? user.email : null,
          phone: user.business_data_consent ? user.phone : null,
        },
      },
      201,
    );
  } catch (error) {
    return errorResponse(error);
  }
}
