import type { NextRequest } from "next/server";
import { errorResponse, fail, ok } from "@/lib/passport/api";
import { passportAdmin } from "@/lib/passport/server";
import { clearSession, readSession } from "@/lib/passport/session";

export const runtime = "nodejs";

function todayInRome(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** Impresa loggata, eventi assegnati e stato di apertura di oggi. */
export async function GET(request: NextRequest) {
  try {
    const session = readSession(request, "business");
    if (!session) return fail("Accedi al portale impresa.", 401);

    const client = passportAdmin();
    const { data: business } = await client
      .from("passport_businesses")
      .select("id, name, contact_name, email, social_url, active")
      .eq("id", session.id)
      .maybeSingle();
    if (!business || !business.active) {
      const response = fail("Account impresa non attivo.", 401);
      clearSession(response, "business");
      return response;
    }

    const { data: links } = await client
      .from("passport_event_businesses")
      .select("event_id")
      .eq("business_id", business.id)
      .eq("active", true);
    const eventIds = (links ?? []).map((row) => row.event_id as string);

    let events: Record<string, unknown>[] = [];
    if (eventIds.length > 0) {
      const { data: rows } = await client
        .from("passport_events")
        .select("id, name, location, starts_on, ends_on, active")
        .in("id", eventIds)
        .eq("active", true)
        .order("starts_on", { ascending: false });
      const today = todayInRome();
      events = (rows ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        location: row.location,
        startsOn: row.starts_on,
        endsOn: row.ends_on,
        openToday: today >= row.starts_on && today <= row.ends_on,
      }));
    }

    return ok({
      business: {
        id: business.id,
        name: business.name,
        contactName: business.contact_name,
        email: business.email,
        socialUrl: business.social_url,
      },
      events,
      today: todayInRome(),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE() {
  const response = ok({ ok: true });
  clearSession(response, "business");
  return response;
}
