import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { qrSvg } from "@/lib/passport/qr";

export type PassportStamp = {
  id: string;
  businessName: string;
  eventName: string;
  stampedOn: string;
};

export type PassportUser = {
  id: string;
  firstName: string;
  lastName: string;
  username: string;
  email: string;
  phone: string;
  marketingConsent: boolean;
  businessDataConsent: boolean;
  memberSince: string;
  signupEvent: string | null;
};

type Named = { name: string } | { name: string }[] | null;

function relationName(value: Named): string | null {
  if (!value) return null;
  return Array.isArray(value) ? value[0]?.name ?? null : value.name;
}

/** Passaporto completo per l’utente: dati, QR e storico senza orari. */
export async function loadPassport(client: SupabaseClient, userId: string) {
  const { data: user, error } = await client
    .from("passport_users")
    .select(
      "id, first_name, last_name, username, email, phone, qr_token, marketing_consent, business_data_consent, created_at, signup_event:passport_events(name)",
    )
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!user) return null;

  const { data: stamps, count, error: stampError } = await client
    .from("passport_stamps")
    .select("id, stamped_on, business:passport_businesses(name), event:passport_events(name)", {
      count: "exact",
    })
    .eq("user_id", userId)
    .order("stamped_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(500);
  if (stampError) throw stampError;

  return {
    user: {
      id: user.id,
      firstName: user.first_name,
      lastName: user.last_name,
      username: user.username,
      email: user.email,
      phone: user.phone,
      marketingConsent: user.marketing_consent,
      businessDataConsent: user.business_data_consent,
      memberSince: user.created_at,
      signupEvent: relationName(user.signup_event as Named),
    } satisfies PassportUser,
    qrSvg: qrSvg(user.qr_token),
    total: count ?? stamps?.length ?? 0,
    stamps: (stamps ?? []).map(
      (row) =>
        ({
          id: row.id,
          businessName: relationName(row.business as Named) ?? "—",
          eventName: relationName(row.event as Named) ?? "—",
          stampedOn: row.stamped_on,
        }) satisfies PassportStamp,
    ),
  };
}
