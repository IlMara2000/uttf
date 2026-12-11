#!/usr/bin/env node
/**
 * Applica la migrazione della conferma dell'età del passaporto e verifica la
 * colonna `age_confirmed_at`. Usa la Management API di Supabase con il token
 * personale, che deve stare nella variabile d'ambiente SUPABASE_ACCESS_TOKEN.
 *
 *   SUPABASE_ACCESS_TOKEN=... node scripts/apply-passport-age-migration.mjs
 *
 * Il progetto predefinito è oieqtrfeoyfabyjirrqa; si può cambiare con
 * SUPABASE_PROJECT_REF. Il token non va scritto nel file né nei log.
 */
import { readFileSync } from "node:fs";

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || "oieqtrfeoyfabyjirrqa";
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN || "";
const MIGRATION = new URL(
  "../supabase/migrations/20261211120000_passport_age_confirmed.sql",
  import.meta.url,
);
const API = `https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`;

if (!TOKEN) {
  console.error("Manca SUPABASE_ACCESS_TOKEN. Esporta il token e riprova.");
  process.exit(1);
}

async function runQuery(query) {
  const response = await fetch(API, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query }),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Management API: ${response.status} ${text.slice(0, 500)}`);
  }
  return text;
}

const sql = readFileSync(MIGRATION, "utf8");

try {
  console.log(`Migrazione su ${PROJECT_REF}…`);
  await runQuery(sql);
  console.log("Migrazione eseguita.");

  const check = await runQuery(
    "select column_name, data_type from information_schema.columns " +
      "where table_schema = 'public' and table_name = 'passport_users' " +
      "and column_name = 'age_confirmed_at'",
  );
  const rows = JSON.parse(check);
  if (!Array.isArray(rows) || rows.length === 0) {
    console.error("La colonna age_confirmed_at non esiste: migrazione non applicata.");
    process.exit(1);
  }
  console.log(`Colonna presente: ${rows[0].column_name} (${rows[0].data_type}).`);

  const kinds = await runQuery(
    "select pg_get_constraintdef(oid) as def from pg_constraint " +
      "where conname = 'passport_consent_events_kind_check' " +
      "and conrelid = 'public.passport_consent_events'::regclass",
  );
  const def = JSON.parse(kinds)?.[0]?.def || "";
  if (!def.includes("age_confirmed")) {
    console.error("Il vincolo dei consensi non accetta age_confirmed.");
    process.exit(1);
  }
  console.log("Vincolo dei consensi aggiornato.");
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
