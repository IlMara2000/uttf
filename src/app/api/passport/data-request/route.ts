import type { NextRequest } from "next/server";
import { errorResponse, fail, ok, sameOrigin } from "@/lib/passport/api";
import { passportAdmin } from "@/lib/passport/server";
import { readSession } from "@/lib/passport/session";

export const runtime = "nodejs";

/** Richiesta di cancellazione: la gestisce lo staff dal gestionale. */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return fail("Origine non valida.", 403);
  try {
    const session = readSession(request, "user");
    if (!session) return fail("Accedi al passaporto.", 401);

    // La richiesta dal passaporto non ha corpo: la nota è facoltativa.
    let note = "";
    const raw = await request.text().catch(() => "");
    if (raw.length > 2_000) return fail("Richiesta non valida.");
    if (raw.trim()) {
      try {
        const body = JSON.parse(raw) as Record<string, unknown>;
        if (body && typeof body.note === "string") note = body.note.slice(0, 1000);
      } catch {
        return fail("Richiesta non valida.");
      }
    }
    const client = passportAdmin();

    const { data: pending } = await client
      .from("passport_data_requests")
      .select("id")
      .eq("user_id", session.id)
      .eq("kind", "deletion")
      .eq("status", "pending")
      .maybeSingle();
    if (pending) return ok({ ok: true, alreadyRequested: true });

    const { error } = await client
      .from("passport_data_requests")
      .insert({ user_id: session.id, kind: "deletion", note });
    if (error) throw error;
    return ok({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
