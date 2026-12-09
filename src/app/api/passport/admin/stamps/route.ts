import type { NextRequest } from "next/server";
import { errorResponse, fail, ok } from "@/lib/passport/api";
import { requirePassportStaff } from "@/lib/passport/server";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Named = { name: string } | { name: string }[] | null;
type PersonRow = { first_name: string; last_name: string; username: string };
type Person = PersonRow | PersonRow[] | null;

function nameOf(value: Named): string {
  if (!value) return "—";
  return Array.isArray(value) ? value[0]?.name ?? "—" : value.name;
}

function personOf(value: Person) {
  const person = Array.isArray(value) ? value[0] : value;
  if (!person) return { firstName: "—", lastName: "", username: "" };
  return {
    firstName: person.first_name,
    lastName: person.last_name,
    username: person.username,
  };
}

/** Tutti i timbri, filtrabili per evento e impresa. */
export async function GET(request: NextRequest) {
  try {
    const { client } = await requirePassportStaff(request);
    const params = new URL(request.url).searchParams;
    const eventId = params.get("eventId") ?? "";
    const businessId = params.get("businessId") ?? "";
    if (eventId && !UUID.test(eventId)) return fail("Evento non valido.");
    if (businessId && !UUID.test(businessId)) return fail("Impresa non valida.");

    let query = client
      .from("passport_stamps")
      .select(
        "id, stamped_on, created_at, user:passport_users(first_name,last_name,username), business:passport_businesses(name), event:passport_events(name)",
      )
      .order("stamped_on", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(500);
    if (eventId) query = query.eq("event_id", eventId);
    if (businessId) query = query.eq("business_id", businessId);

    const { data, error } = await query;
    if (error) throw error;

    return ok({
      stamps: (data ?? []).map((row) => ({
        id: row.id,
        stampedOn: row.stamped_on,
        createdAt: row.created_at,
        eventName: nameOf(row.event as Named),
        businessName: nameOf(row.business as Named),
        ...personOf(row.user as Person),
      })),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
