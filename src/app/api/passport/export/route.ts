import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { errorResponse, fail, missingColumn, NO_STORE, warnMissingColumn } from "@/lib/passport/api";
import { passportAdmin } from "@/lib/passport/server";
import { readSession } from "@/lib/passport/session";

export const runtime = "nodejs";

/** Copia dei dati dell’utente, in JSON. */
export async function GET(request: NextRequest) {
  try {
    const session = readSession(request, "user");
    if (!session) return fail("Accedi al passaporto.", 401);

    const client = passportAdmin();
    const baseColumns =
      "first_name, last_name, username, email, phone, privacy_accepted_at, marketing_consent, business_data_consent, created_at";
    const withAge = await client
      .from("passport_users")
      .select(`${baseColumns}, age_confirmed_at`)
      .eq("id", session.id)
      .maybeSingle();
    let user = withAge.data as (Record<string, unknown> & { username: string }) | null;
    // Finché la migrazione non è applicata la colonna manca: l’export resta
    // disponibile, senza la data della conferma.
    if (missingColumn(withAge.error, "age_confirmed_at")) {
      warnMissingColumn("age_confirmed_at");
      const retry = await client
        .from("passport_users")
        .select(baseColumns)
        .eq("id", session.id)
        .maybeSingle();
      user = retry.data as (Record<string, unknown> & { username: string }) | null;
    }
    if (!user) return fail("Passaporto non trovato.", 401);

    const { data: stamps } = await client
      .from("passport_stamps")
      .select("stamped_on, business:passport_businesses(name), event:passport_events(name)")
      .eq("user_id", session.id)
      .order("stamped_on", { ascending: false });

    const { data: requests } = await client
      .from("passport_data_requests")
      .select("kind, status, note, created_at, completed_at")
      .eq("user_id", session.id)
      .order("created_at", { ascending: false });

    const body = JSON.stringify(
      { exportedAt: new Date().toISOString(), passportUser: user, stamps, dataRequests: requests },
      null,
      2,
    );
    return new NextResponse(body, {
      headers: {
        ...NO_STORE,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="passaporto-${user.username}.json"`,
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
