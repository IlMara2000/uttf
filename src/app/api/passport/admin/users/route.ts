import type { NextRequest } from "next/server";
import { readJson } from "@/lib/request-json";
import { errorResponse, fail, ok } from "@/lib/passport/api";
import { requirePassportStaff } from "@/lib/passport/server";
import { loadPassport } from "@/lib/passport/data";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Named = { first_name: string; last_name: string; username: string } | null;

export async function GET(request: NextRequest) {
  try {
    const { client } = await requirePassportStaff(request);
    const requestedId = new URL(request.url).searchParams.get("id") ?? "";
    if (requestedId) {
      if (!UUID.test(requestedId)) return fail("Passaporto non valido.");
      const passport = await loadPassport(client, requestedId);
      if (!passport) return fail("Passaporto non trovato.", 404);
      return ok({ passport });
    }
    const search = (new URL(request.url).searchParams.get("search") ?? "").trim().slice(0, 100);
    const pattern = `%${search.replace(/[,()%]/g, " ")}%`;

    let query = client
      .from("passport_users")
      .select(
        "id, first_name, last_name, username, email, phone, marketing_consent, business_data_consent, created_at, signup_event:passport_events(name), passport_stamps(count)",
      )
      .order("created_at", { ascending: false })
      .limit(300);
    if (search) {
      query = query.or(
        `first_name.ilike.${pattern},last_name.ilike.${pattern},username.ilike.${pattern},email.ilike.${pattern}`,
      );
    }

    const { data, error } = await query;
    if (error) throw error;

    const { data: requests, error: requestError } = await client
      .from("passport_data_requests")
      .select("id, user_id, kind, note, created_at, user:passport_users(first_name,last_name,username)")
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(100);
    if (requestError) throw requestError;

    return ok({
      users: (data ?? []).map((row) => {
        const counts = row.passport_stamps as { count: number }[] | null;
        return {
          id: row.id,
          firstName: row.first_name,
          lastName: row.last_name,
          username: row.username,
          email: row.email,
          phone: row.phone,
          marketingConsent: row.marketing_consent,
          businessDataConsent: row.business_data_consent,
          createdAt: row.created_at,
          signupEvent:
            (Array.isArray(row.signup_event)
              ? (row.signup_event as { name: string }[])[0]?.name
              : (row.signup_event as { name: string } | null)?.name) ?? null,
          stamps: Array.isArray(counts) ? counts[0]?.count ?? 0 : 0,
        };
      }),
      deletionRequests: (requests ?? []).map((row) => {
        const person = (Array.isArray(row.user) ? row.user[0] : row.user) as Named;
        return {
          id: row.id,
          userId: row.user_id,
          kind: row.kind,
          note: row.note,
          createdAt: row.created_at,
          user: person
            ? { firstName: person.first_name, lastName: person.last_name, username: person.username }
            : null,
        };
      }),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Chiude una richiesta di cancellazione senza eliminare l’account. */
export async function PATCH(request: NextRequest) {
  try {
    const { client, role } = await requirePassportStaff(request);
    if (role !== "admin") return fail("Solo l’amministrazione può chiudere le richieste.", 403);
    const body = (await readJson(request, 4_000)) as Record<string, unknown>;
    const requestId = typeof body.requestId === "string" ? body.requestId : "";
    if (!UUID.test(requestId)) return fail("Richiesta non valida.");
    const { error } = await client
      .from("passport_data_requests")
      .update({ status: "done", completed_at: new Date().toISOString() })
      .eq("id", requestId);
    if (error) throw error;
    return ok({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Cancellazione completa del passaporto (solo amministrazione). */
export async function DELETE(request: NextRequest) {
  try {
    const { client, role } = await requirePassportStaff(request);
    if (role !== "admin") return fail("Solo l’amministrazione può cancellare un passaporto.", 403);
    const id = new URL(request.url).searchParams.get("id") ?? "";
    if (!UUID.test(id)) return fail("Passaporto non valido.");
    const { error } = await client.from("passport_users").delete().eq("id", id);
    if (error) throw error;
    return ok({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
