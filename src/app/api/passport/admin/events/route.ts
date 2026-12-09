import type { NextRequest } from "next/server";
import { readJson } from "@/lib/request-json";
import { errorResponse, fail, ok } from "@/lib/passport/api";
import { isDuplicateRule, validDate } from "@/lib/passport/model";
import { requirePassportStaff } from "@/lib/passport/server";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type EventRow = {
  id: string;
  name: string;
  description: string;
  location: string;
  starts_on: string;
  ends_on: string;
  active: boolean;
  duplicate_rule: string;
  registration_token: string;
  created_at: string;
};

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function parseBody(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Dati evento non validi.");
  }
  const v = value as Record<string, unknown>;
  const name = text(v.name, 120);
  const startsOn = v.startsOn;
  const endsOn = v.endsOn;
  if (!name) throw new Error("Indica il nome dell’evento.");
  if (!validDate(startsOn) || !validDate(endsOn)) throw new Error("Controlla le date dell’evento.");
  if (endsOn < startsOn) throw new Error("La data di fine precede quella di inizio.");
  if (!isDuplicateRule(v.duplicateRule)) throw new Error("Scegli una regola anti-duplicato valida.");
  const businessIds = Array.isArray(v.businessIds)
    ? [...new Set(v.businessIds.filter((id): id is string => typeof id === "string" && UUID.test(id)))]
    : [];
  return {
    name,
    description: text(v.description, 4000),
    location: text(v.location, 240),
    startsOn,
    endsOn,
    active: v.active !== false,
    duplicateRule: v.duplicateRule,
    businessIds: businessIds.slice(0, 200),
  };
}

async function syncBusinesses(client: Awaited<ReturnType<typeof requirePassportStaff>>["client"], eventId: string, ids: string[]) {
  await client.from("passport_event_businesses").delete().eq("event_id", eventId);
  if (ids.length === 0) return;
  const { error } = await client
    .from("passport_event_businesses")
    .insert(ids.map((businessId) => ({ event_id: eventId, business_id: businessId })));
  if (error) throw error;
}

export async function GET(request: NextRequest) {
  try {
    const { client } = await requirePassportStaff(request);
    const { data, error } = await client
      .from("passport_events")
      .select("*")
      .order("starts_on", { ascending: false });
    if (error) throw error;
    const { data: links, error: linkError } = await client
      .from("passport_event_businesses")
      .select("event_id, business_id");
    if (linkError) throw linkError;

    const origin = new URL(request.url).origin;
    return ok({
      events: ((data ?? []) as EventRow[]).map((event) => ({
        id: event.id,
        name: event.name,
        description: event.description,
        location: event.location,
        startsOn: event.starts_on,
        endsOn: event.ends_on,
        active: event.active,
        duplicateRule: event.duplicate_rule,
        registrationToken: event.registration_token,
        registrationUrl: `${origin}/passaporto/registrazione?e=${event.registration_token}`,
        businessIds: (links ?? [])
          .filter((link) => link.event_id === event.id)
          .map((link) => link.business_id),
        createdAt: event.created_at,
      })),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { client, role } = await requirePassportStaff(request);
    if (role !== "admin") return fail("Solo l’amministrazione può creare eventi.", 403);
    const input = parseBody(await readJson(request, 30_000));

    const { data, error } = await client
      .from("passport_events")
      .insert({
        name: input.name,
        description: input.description,
        location: input.location,
        starts_on: input.startsOn,
        ends_on: input.endsOn,
        active: input.active,
        duplicate_rule: input.duplicateRule,
      })
      .select("id, registration_token")
      .single();
    if (error || !data) throw error ?? new Error("Creazione non riuscita.");
    await syncBusinesses(client, data.id, input.businessIds);

    return ok(
      {
        event: {
          ...input,
          id: data.id,
          registrationToken: data.registration_token,
          registrationUrl: `${new URL(request.url).origin}/passaporto/registrazione?e=${data.registration_token}`,
        },
      },
      201,
    );
  } catch (error) {
    if (error instanceof Error && !(error instanceof Response)) return fail(error.message, 400);
    return errorResponse(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { client, role } = await requirePassportStaff(request);
    if (role !== "admin") return fail("Solo l’amministrazione può modificare gli eventi.", 403);
    const raw = (await readJson(request, 30_000)) as Record<string, unknown>;
    const id = typeof raw.id === "string" ? raw.id : "";
    if (!UUID.test(id)) return fail("Evento non valido.");
    const input = parseBody(raw);

    const { error } = await client
      .from("passport_events")
      .update({
        name: input.name,
        description: input.description,
        location: input.location,
        starts_on: input.startsOn,
        ends_on: input.endsOn,
        active: input.active,
        duplicate_rule: input.duplicateRule,
      })
      .eq("id", id);
    if (error) throw error;
    await syncBusinesses(client, id, input.businessIds);
    return ok({ ok: true });
  } catch (error) {
    if (error instanceof Error && !(error instanceof Response)) return fail(error.message, 400);
    return errorResponse(error);
  }
}
