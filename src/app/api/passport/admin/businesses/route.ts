import type { NextRequest } from "next/server";
import { readJson } from "@/lib/request-json";
import { errorResponse, fail, ok } from "@/lib/passport/api";
import { EMAIL_PATTERN } from "@/lib/passport/model";
import { hashPassword, requirePassportStaff } from "@/lib/passport/server";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function GET(request: NextRequest) {
  try {
    const { client } = await requirePassportStaff(request);
    const { data, error } = await client
      .from("passport_businesses")
      .select("id, name, contact_name, email, social_url, active, created_at, last_login_at")
      .order("name", { ascending: true });
    if (error) throw error;
    return ok({
      businesses: (data ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        contactName: row.contact_name,
        email: row.email,
        socialUrl: row.social_url,
        active: row.active,
        createdAt: row.created_at,
        lastLoginAt: row.last_login_at,
      })),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Solo l’amministrazione crea gli account delle imprese. */
export async function POST(request: NextRequest) {
  try {
    const { client, role } = await requirePassportStaff(request);
    if (role !== "admin") return fail("Solo l’amministrazione può creare account impresa.", 403);
    const body = (await readJson(request, 8_000)) as Record<string, unknown>;
    const name = text(body.name, 120);
    const contactName = text(body.contactName, 120);
    const email = text(body.email, 254).toLowerCase();
    const password = typeof body.password === "string" ? body.password : "";
    const socialUrl = text(body.socialUrl, 300);

    if (!name || !contactName) return fail("Indica attività e referente.");
    if (!EMAIL_PATTERN.test(email)) return fail("Controlla l’email dell’impresa.");
    if (password.length < 10) return fail("La password deve avere almeno 10 caratteri.");

    const { data: existing } = await client
      .from("passport_businesses")
      .select("id")
      .eq("email", email)
      .maybeSingle();
    if (existing) return fail("Esiste già un account con questa email.", 409);

    const { data, error } = await client
      .from("passport_businesses")
      .insert({
        name,
        contact_name: contactName,
        email,
        password_hash: hashPassword(password),
        social_url: socialUrl,
      })
      .select("id")
      .single();
    if (error || !data) throw error ?? new Error("Creazione non riuscita.");
    return ok({ business: { id: data.id, name, contactName, email, socialUrl, active: true } }, 201);
  } catch (error) {
    if (error instanceof Error && !(error instanceof Response)) return fail(error.message, 400);
    return errorResponse(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { client, role } = await requirePassportStaff(request);
    if (role !== "admin") return fail("Solo l’amministrazione può modificare gli account impresa.", 403);
    const body = (await readJson(request, 8_000)) as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    if (!UUID.test(id)) return fail("Account non valido.");

    const patch: Record<string, unknown> = {};
    if (typeof body.name === "string") patch.name = text(body.name, 120);
    if (typeof body.contactName === "string") patch.contact_name = text(body.contactName, 120);
    if (typeof body.email === "string") {
      const email = text(body.email, 254).toLowerCase();
      if (!EMAIL_PATTERN.test(email)) return fail("Controlla l’email dell’impresa.");
      patch.email = email;
    }
    if (typeof body.socialUrl === "string") patch.social_url = text(body.socialUrl, 300);
    if (typeof body.active === "boolean") patch.active = body.active;
    if (typeof body.password === "string" && body.password.length > 0) {
      if (body.password.length < 10) return fail("La password deve avere almeno 10 caratteri.");
      patch.password_hash = hashPassword(body.password);
    }
    if (Object.keys(patch).length === 0) return fail("Nessuna modifica indicata.");

    const { error } = await client.from("passport_businesses").update(patch).eq("id", id);
    if (error) throw error;
    return ok({ ok: true });
  } catch (error) {
    if (error instanceof Error && !(error instanceof Response)) return fail(error.message, 400);
    return errorResponse(error);
  }
}
