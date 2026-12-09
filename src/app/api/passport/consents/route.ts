import type { NextRequest } from "next/server";
import { readJson } from "@/lib/request-json";
import { errorResponse, fail, ok, sameOrigin } from "@/lib/passport/api";
import { validateConsents } from "@/lib/passport/model";
import { passportAdmin } from "@/lib/passport/server";
import { readSession } from "@/lib/passport/session";

export const runtime = "nodejs";

/** Revoca o conferma i consensi facoltativi, con traccia storica. */
export async function PATCH(request: NextRequest) {
  if (!sameOrigin(request)) return fail("Origine non valida.", 403);
  try {
    const session = readSession(request, "user");
    if (!session) return fail("Accedi al passaporto.", 401);

    const flags = validateConsents(await readJson(request, 4_000));
    const client = passportAdmin();
    const { error } = await client
      .from("passport_users")
      .update({
        marketing_consent: flags.marketing,
        business_data_consent: flags.businessData,
        updated_at: new Date().toISOString(),
      })
      .eq("id", session.id);
    if (error) throw error;

    await client.from("passport_consent_events").insert([
      { user_id: session.id, kind: "marketing", granted: flags.marketing },
      { user_id: session.id, kind: "business_data", granted: flags.businessData },
    ]);

    return ok({ ok: true, consents: flags });
  } catch (error) {
    if (error instanceof Error && !(error instanceof Response)) return fail(error.message, 400);
    return errorResponse(error);
  }
}
