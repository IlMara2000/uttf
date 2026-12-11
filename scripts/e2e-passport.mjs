#!/usr/bin/env node
/**
 * Controllo end-to-end del Passaporto Digitale.
 *
 * Crea staff, impresa, evento e utente temporanei, prova il flusso completo
 * (registrazione, QR, codici, timbri, consensi, admin, cancellazione) e rimuove
 * tutto quello che ha creato. Non tocca dati esistenti: usa solo email, nomi e
 * identificativi con il prefisso e2e/passport-e2e di questa esecuzione.
 *
 * Uso:
 *   npm run dev
 *   npm run test:e2e-passport
 *
 * Variabili: E2E_BASE_URL (default http://127.0.0.1:3001). Legge .env.local.
 * Serve NODE_ENV=development senza provider email, perché il login dell'utente
 * restituisce il codice monouso `devCode`.
 *
 * Blocco di sicurezza: lo script crea e cancella dati, quindi si ferma se il
 * server non è locale o se punta al progetto Supabase di produzione. Per forzare
 * serve un consenso esplicito: E2E_ALLOW_PRODUCTION=<ref del progetto>.
 */

import { createHmac, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

function loadEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!match || process.env[match[1]] !== undefined) continue;
    process.env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
  }
}

loadEnv(".env.local");

const BASE = (process.env.E2E_BASE_URL || "http://127.0.0.1:3001").replace(/\/$/, "");
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY) {
  console.error(
    "Mancano NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY o SUPABASE_SERVICE_ROLE_KEY in .env.local.",
  );
  process.exit(1);
}

// Blocco di sicurezza: nessun dato viene creato o cancellato prima di questo
// controllo. Il consenso esplicito è il ref del progetto di produzione come
// valore della variabile, così un `E2E_ALLOW_PRODUCTION=1` distratto non basta.
const PRODUCTION_REF = "oieqtrfeoyfabyjirrqa";
const projectRef = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/i.exec(SUPABASE_URL)?.[1] ?? null;
const localServer = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(BASE);
const touchesProduction = !localServer || projectRef === PRODUCTION_REF;

if (touchesProduction && process.env.E2E_ALLOW_PRODUCTION !== PRODUCTION_REF) {
  console.error(
    [
      "E2E bloccato: server o database non sono locali.",
      `  server: ${BASE}`,
      `  progetto Supabase: ${projectRef ?? "sconosciuto"}`,
      "Lo script crea e cancella dati. Contro la produzione serve un consenso esplicito:",
      `  E2E_ALLOW_PRODUCTION=${PRODUCTION_REF} npm run test:e2e-passport`,
    ].join("\n"),
  );
  process.exit(1);
}
if (touchesProduction) {
  console.warn(
    `ATTENZIONE: E2E sulla produzione (${projectRef ?? BASE}), consenso esplicito presente.`,
  );
}

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
// Il client staff è separato: signInWithPassword cambia il ruolo delle chiamate
// successive, che devono restare service-role.
const authClient = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const anon = createClient(SUPABASE_URL, ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const stamp = `${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;
const username = `e2e${stamp}`;
const userEmail = `utente-e2e-${stamp}@example.com`;
const businessEmail = `impresa-e2e-${stamp}@example.com`;
const businessPassword = `Impresa-${randomBytes(6).toString("hex")}!`;
const eventName = `E2E Evento ${stamp}`;
const staffEmail = `passport-e2e-${stamp}@example.com`;
const staffPassword = `Staff-${randomBytes(8).toString("hex")}!`;

// IP di test dedicato: i limiti anti-abuso non si accumulano tra le esecuzioni
// e non vengono toccati i bucket degli utenti reali.
const testIp = `198.51.100.${10 + Math.floor(Math.random() * 200)}`;
const ipHash = createHmac("sha256", SERVICE_KEY).update(testIp).digest("hex");
const fixedBuckets = [
  `passport-register:${ipHash}`,
  `passport-login-ip:${ipHash}`,
  `passport-verify:${ipHash}`,
  `passport-business-ip:${ipHash}`,
];

const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Rome",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());

let businessId = null;
let eventId = null;
let userId = null;
let authUserId = null;
let passed = 0;

async function call(path, options = {}) {
  const headers = { accept: "application/json", "x-forwarded-for": testIp };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.cookie) headers.cookie = options.cookie;
  if (options.staff) headers.authorization = `Bearer ${options.staff}`;
  if (options.origin) headers.origin = options.origin;

  let response;
  try {
    response = await fetch(`${BASE}${path}`, {
      method: options.method || "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw new Error(
      `Server non raggiungibile su ${BASE}. Avvia "npm run dev". (${error.message})`,
    );
  }

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { status: response.status, data, text, headers: response.headers };
}

function cookieFrom(response, name) {
  const raw =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [response.headers.get("set-cookie") || ""];
  for (const item of raw) {
    const match = item.match(new RegExp(`(?:^|,\\s*)${name}=([^;]+)`));
    if (match) return `${name}=${match[1]}`;
  }
  return null;
}

function check(name, condition, detail = "") {
  if (!condition) throw new Error(`${name}${detail ? `: ${detail}` : ""}`);
  passed += 1;
  console.log(`PASS ${name}`);
}

function expectStatus(name, response, status) {
  check(
    name,
    response.status === status,
    `atteso ${status}, ricevuto ${response.status}: ${response.text.slice(0, 300)}`,
  );
}

async function clearRates(extra = []) {
  const buckets = [...fixedBuckets, ...extra].filter(Boolean);
  if (buckets.length === 0) return;
  await admin.from("passport_rate_limits").delete().in("bucket", buckets);
}

async function cleanupStale() {
  await clearRates();
  await admin.from("passport_users").delete().like("email", "utente-e2e-%@example.com");
  await admin.from("passport_events").delete().like("name", "E2E Evento %");
  await admin.from("passport_businesses").delete().like("email", "impresa-e2e-%@example.com");
  await admin.from("authorized_users").delete().like("email", "passport-e2e-%@example.com");

  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) break;
    for (const user of data.users) {
      if (user.email?.startsWith("passport-e2e-")) {
        await admin.auth.admin.deleteUser(user.id);
      }
    }
    if (data.users.length < 200) break;
  }
}

async function cleanup() {
  const problems = [];
  const attempt = async (label, query) => {
    try {
      const result = await query;
      if (result?.error) problems.push(`${label}: ${result.error.message}`);
    } catch (error) {
      problems.push(`${label}: ${error.message}`);
    }
  };

  if (userId) await attempt("utente", admin.from("passport_users").delete().eq("id", userId));
  await attempt(
    "utente per email",
    admin.from("passport_users").delete().eq("email", userEmail),
  );
  if (eventId) await attempt("evento", admin.from("passport_events").delete().eq("id", eventId));
  if (businessId) {
    await attempt(
      "impresa",
      admin.from("passport_businesses").delete().eq("id", businessId),
    );
  }
  await attempt(
    "allowlist staff",
    admin.from("authorized_users").delete().eq("email", staffEmail),
  );
  if (authUserId) {
    await attempt("account staff", admin.auth.admin.deleteUser(authUserId));
  }
  await attempt("limiti", clearRates([`passport-business-email:${businessEmail}`]));

  for (const problem of problems) console.warn(`WARN pulizia: ${problem}`);
}

let failure = null;

try {
  console.log(`E2E passaporto su ${BASE}`);

  await cleanupStale();

  const anonRead = await anon.from("passport_users").select("id").limit(1);
  check("anon non legge passport_users", Boolean(anonRead.error), "lettura consentita");
  const anonRpc = await anon.rpc("passport_stamp", {
    p_user_id: "00000000-0000-4000-8000-000000000001",
    p_business_id: "00000000-0000-4000-8000-000000000002",
    p_event_id: "00000000-0000-4000-8000-000000000003",
  });
  check("anon non esegue passport_stamp", Boolean(anonRpc.error), "funzione eseguibile");

  const staffUser = await admin.auth.admin.createUser({
    email: staffEmail,
    password: staffPassword,
    email_confirm: true,
  });
  check("crea staff temporaneo", !staffUser.error && Boolean(staffUser.data.user), staffUser.error?.message);
  authUserId = staffUser.data.user.id;

  const allow = await admin.from("authorized_users").insert({ email: staffEmail, role: "admin" });
  check("autorizza staff temporaneo", !allow.error, allow.error?.message);

  const staffLogin = await authClient.auth.signInWithPassword({
    email: staffEmail,
    password: staffPassword,
  });
  check("login staff", !staffLogin.error && Boolean(staffLogin.data.session), staffLogin.error?.message);
  const staff = staffLogin.data.session.access_token;

  const business = await call("/api/passport/admin/businesses", {
    method: "POST",
    staff,
    body: {
      name: `E2E Impresa ${stamp}`,
      contactName: "Referente E2E",
      email: businessEmail,
      password: businessPassword,
      socialUrl: "",
    },
  });
  expectStatus("admin crea impresa", business, 201);
  businessId = business.data.business.id;

  const event = await call("/api/passport/admin/events", {
    method: "POST",
    staff,
    body: {
      name: eventName,
      description: "Test end-to-end",
      location: "Rozzano",
      startsOn: today,
      endsOn: today,
      active: true,
      duplicateRule: "business",
      businessIds: [businessId],
    },
  });
  expectStatus("admin crea evento", event, 201);
  eventId = event.data.event.id;
  const registrationToken = event.data.event.registrationToken;

  const link = await call(`/api/passport/register?e=${registrationToken}`);
  expectStatus("link pubblico risponde", link, 200);
  check("link pubblico mostra l'evento", link.data.event?.name === eventName, link.text);

  const registration = await call("/api/passport/register", {
    method: "POST",
    body: {
      firstName: "E2E",
      lastName: "Utente",
      phone: "+39 333 1234567",
      email: userEmail,
      username,
      ageConfirmed: true,
      privacy: true,
      marketing: false,
      businessData: false,
      eventToken: registrationToken,
    },
  });
  expectStatus("utente si registra", registration, 201);
  const passport = registration.data.passport;
  userId = passport.user.id;
  let userCookie = cookieFrom(registration, "uttf_passport");
  check("il passaporto ha la sessione", Boolean(userCookie), "cookie utente assente");
  check("il passaporto ha il QR", passport.qrSvg.includes("<svg"), "SVG assente");
  check("il nuovo passaporto ha zero timbri", passport.total === 0 && passport.stamps.length === 0);
  check("l'evento di iscrizione è registrato", passport.user.signupEvent === eventName, passport.user.signupEvent);

  const duplicate = await call("/api/passport/register", {
    method: "POST",
    body: {
      firstName: "E2E",
      lastName: "Utente",
      phone: "+39 333 1234567",
      email: `utente-e2e-dup-${stamp}@example.com`,
      username,
      ageConfirmed: true,
      privacy: true,
      marketing: false,
      businessData: false,
    },
  });
  expectStatus("username duplicato bloccato", duplicate, 409);
  check("suggerimenti per lo username", Array.isArray(duplicate.data.suggestions) && duplicate.data.suggestions.length === 3);

  const login = await call("/api/passport/login", {
    method: "POST",
    body: { identifier: username },
  });
  expectStatus("codice monouso richiesto", login, 200);
  check(
    "codice visibile in sviluppo",
    typeof login.data.devCode === "string" && /^\d{6}$/.test(login.data.devCode),
    "serve NODE_ENV=development senza provider email",
  );

  const verify = await call("/api/passport/verify", {
    method: "POST",
    body: { identifier: username, code: login.data.devCode },
  });
  expectStatus("codice monouso verificato", verify, 200);
  userCookie = cookieFrom(verify, "uttf_passport") || userCookie;
  check("la verifica rinnova la sessione", Boolean(cookieFrom(verify, "uttf_passport")), "cookie assente");

  const me = await call("/api/passport/me", { cookie: userCookie });
  expectStatus("utente legge il proprio passaporto", me, 200);
  check("il passaporto è quello dell'utente", me.data.passport.user.id === userId);

  const tokenRow = await admin.from("passport_users").select("qr_token").eq("id", userId).single();
  check("token QR leggibile dal server", !tokenRow.error && Boolean(tokenRow.data?.qr_token), tokenRow.error?.message);
  const qrToken = tokenRow.data.qr_token;

  const evil = await call("/api/impresa/login", {
    method: "POST",
    origin: "https://evil.example",
    body: { email: businessEmail, password: businessPassword },
  });
  expectStatus("origine esterna rifiutata", evil, 403);

  const businessLogin = await call("/api/impresa/login", {
    method: "POST",
    origin: BASE,
    body: { email: businessEmail, password: businessPassword },
  });
  expectStatus("impresa accede", businessLogin, 200);
  const businessCookie = cookieFrom(businessLogin, "uttf_impresa");
  check("l'impresa ha la sessione", Boolean(businessCookie), "cookie impresa assente");

  const session = await call("/api/impresa/session", { cookie: businessCookie });
  expectStatus("impresa legge la sessione", session, 200);
  const openEvent = session.data.events.find((row) => row.id === eventId);
  check("l'impresa vede l'evento aperto", Boolean(openEvent?.openToday), session.text);

  const scan = await call("/api/impresa/scan", {
    method: "POST",
    cookie: businessCookie,
    body: { token: qrToken, eventId },
  });
  expectStatus("impresa timbra il passaporto", scan, 201);
  check("contatti nascosti senza consenso", scan.data.user.email === null && scan.data.user.phone === null, scan.text);
  check("il timbro riporta impresa ed evento", Boolean(scan.data.stamp.businessName) && scan.data.stamp.eventName === eventName);

  const duplicateScan = await call("/api/impresa/scan", {
    method: "POST",
    cookie: businessCookie,
    body: { token: qrToken, eventId },
  });
  expectStatus("timbro duplicato bloccato", duplicateScan, 409);

  const businessStamps = await call(`/api/impresa/stamps?eventId=${eventId}`, {
    cookie: businessCookie,
  });
  expectStatus("impresa legge i timbri", businessStamps, 200);
  check("l'impresa ha un timbro", businessStamps.data.stamps.length === 1, businessStamps.text);
  check(
    "la lista impresa rispetta il consenso",
    businessStamps.data.stamps[0].contactShared === false && businessStamps.data.stamps[0].email === null,
  );

  const meAfter = await call("/api/passport/me", { cookie: userCookie });
  expectStatus("utente vede il timbro", meAfter, 200);
  check("l'utente ha un timbro", meAfter.data.passport.total === 1);
  const stampRow = meAfter.data.passport.stamps[0];
  check("il timbro mostra impresa, evento e data", Boolean(stampRow.businessName) && stampRow.eventName === eventName && /^\d{4}-\d{2}-\d{2}$/.test(stampRow.stampedOn));
  check("il timbro non contiene l'orario", !("createdAt" in stampRow) && !("time" in stampRow));

  const consent = await call("/api/passport/consents", {
    method: "PATCH",
    cookie: userCookie,
    body: { marketing: false, businessData: true },
  });
  expectStatus("utente concede i contatti", consent, 200);

  const sharedStamps = await call(`/api/impresa/stamps?eventId=${eventId}`, {
    cookie: businessCookie,
  });
  expectStatus("impresa rilegge i timbri", sharedStamps, 200);
  check(
    "i contatti compaiono dopo il consenso",
    sharedStamps.data.stamps[0].contactShared === true &&
      sharedStamps.data.stamps[0].email === userEmail &&
      Boolean(sharedStamps.data.stamps[0].phone),
    sharedStamps.text,
  );

  const adminUsers = await call(`/api/passport/admin/users?search=${username}`, { staff });
  expectStatus("admin cerca l'utente", adminUsers, 200);
  const adminUser = adminUsers.data.users.find((row) => row.id === userId);
  check("admin vede l'utente e il conteggio", Boolean(adminUser) && adminUser.stamps === 1, adminUsers.text);

  const adminDetail = await call(`/api/passport/admin/users?id=${userId}`, { staff });
  expectStatus("admin apre il passaporto", adminDetail, 200);
  check("admin vede il QR", adminDetail.data.passport.qrSvg.includes("<svg"));

  const adminStamps = await call(`/api/passport/admin/stamps?eventId=${eventId}`, { staff });
  expectStatus("admin filtra i timbri per evento", adminStamps, 200);
  check("il filtro admin trova il timbro", adminStamps.data.stamps.length === 1, adminStamps.text);

  const dataRequest = await call("/api/passport/data-request", {
    method: "POST",
    cookie: userCookie,
  });
  expectStatus("utente chiede la cancellazione", dataRequest, 200);

  const pending = await call(`/api/passport/admin/users?search=${username}`, { staff });
  expectStatus("admin rilegge le richieste", pending, 200);
  check(
    "admin vede la richiesta di cancellazione",
    pending.data.deletionRequests.some((row) => row.userId === userId),
    pending.text,
  );

  const deletedUserId = userId;
  const deletion = await call(`/api/passport/admin/users?id=${userId}`, {
    method: "DELETE",
    staff,
  });
  expectStatus("admin cancella il passaporto", deletion, 200);
  userId = null;

  const gone = await call("/api/passport/me", { cookie: userCookie });
  expectStatus("la vecchia sessione non vale più", gone, 401);

  const afterDelete = await call(`/api/passport/admin/stamps?eventId=${eventId}`, { staff });
  expectStatus("admin rilegge i timbri dopo la cancellazione", afterDelete, 200);
  check("i timbri spariscono con il passaporto", afterDelete.data.stamps.length === 0, afterDelete.text);

  const orphan = await admin
    .from("passport_stamps")
    .select("id", { count: "exact", head: true })
    .eq("user_id", deletedUserId);
  check("nessun timbro orfano", !orphan.error && orphan.count === 0, orphan.error?.message);

  const invalidExport = await call("/api/passport/export", {
    cookie: "uttf_passport=non-valido",
  });
  expectStatus("export senza sessione negato", invalidExport, 401);
} catch (error) {
  failure = error instanceof Error ? error.message : String(error);
} finally {
  await cleanup();
}

if (failure) {
  console.error(`E2E_RESULT=FAIL ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`E2E_RESULT=OK ${passed} controlli`);
}
