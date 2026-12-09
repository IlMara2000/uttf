import type { NextRequest } from "next/server";
import { errorResponse, fail, ok } from "@/lib/passport/api";
import { passportAdmin } from "@/lib/passport/server";
import { readSession } from "@/lib/passport/session";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Named = { name: string } | { name: string }[] | null;
type PersonRow = {
  first_name: string;
  last_name: string;
  username: string;
  email: string;
  phone: string;
  business_data_consent: boolean;
};

function nameOf(value: Named): string {
  if (!value) return "—";
  return Array.isArray(value) ? value[0]?.name ?? "—" : value.name;
}

/** Timbrature dell’impresa, con contatti solo se l’utente li ha concessi. */
export async function GET(request: NextRequest) {
  try {
    const session = readSession(request, "business");
    if (!session) return fail("Accedi al portale impresa.", 401);

    const params = new URL(request.url).searchParams;
    const eventId = params.get("eventId") ?? "";
    if (eventId && !UUID.test(eventId)) return fail("Evento non valido.");

    const client = passportAdmin();
    let query = client
      .from("passport_stamps")
      .select(
        "id, stamped_on, event:passport_events(name), user:passport_users(first_name,last_name,username,email,phone,business_data_consent)",
      )
      .eq("business_id", session.id)
      .order("stamped_on", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(300);
    if (eventId) query = query.eq("event_id", eventId);

    const { data, error } = await query;
    if (error) throw error;

    return ok({
      stamps: (data ?? []).map((row) => {
        const person = (Array.isArray(row.user) ? row.user[0] : row.user) as PersonRow | null;
        const shared = person?.business_data_consent === true;
        return {
          id: row.id,
          stampedOn: row.stamped_on,
          eventName: nameOf(row.event as Named),
          firstName: person?.first_name ?? "—",
          lastName: person?.last_name ?? "",
          username: person?.username ?? "",
          email: shared ? person?.email ?? null : null,
          phone: shared ? person?.phone ?? null : null,
          contactShared: shared,
        };
      }),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
