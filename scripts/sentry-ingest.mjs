#!/usr/bin/env node
/**
 * Ingest Sentry locale per le prove in sviluppo.
 *
 * Il browser rifiutava gli invio a http://127.0.0.1:8931 perché la risposta non
 * aveva gli header CORS, quindi non si riusciva a contare gli eventi. Questo
 * server accetta gli envelope del SDK Sentry, risponde con CORS corretto per le
 * origini locali (Next su 3000/3001) e tiene il conto degli eventi per id, così
 * un doppione si vede subito.
 *
 *   node scripts/sentry-ingest.mjs
 *   SENTRY_INGEST_PORT=8931 node scripts/sentry-ingest.mjs
 *
 * Poi nel browser: http://127.0.0.1:8931/stats per il riepilogo JSON.
 * Il DSN da usare in .env.local è http://public@127.0.0.1:8931/1.
 */
import { createServer } from "node:http";

const HOST = process.env.SENTRY_INGEST_HOST ?? "127.0.0.1";
const PORT = Number(process.env.SENTRY_INGEST_PORT ?? 8931);
const MAX_RECENT = 100;
const MAX_BODY = 2 * 1024 * 1024;

const startedAt = new Date().toISOString();
const stats = { envelopes: 0, itemsByType: {}, events: [] };

/** Solo le origini locali di sviluppo: il resto resta senza header e il browser blocca. */
function isLocalOrigin(origin) {
  return /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(origin);
}

function corsHeaders(req) {
  const origin = req.headers.origin ?? "";
  const headers = {
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "content-type, x-sentry-auth",
    "access-control-max-age": "600",
    vary: "Origin",
  };
  if (!origin) {
    // Chiamate server-side (nessuna Origin): non passa dal browser, va bene tutto.
    headers["access-control-allow-origin"] = "*";
  } else if (isLocalOrigin(origin)) {
    headers["access-control-allow-origin"] = origin;
  }
  return headers;
}

function send(req, res, status, body, type = "application/json") {
  const payload = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "content-type": `${type}; charset=utf-8`,
    "cache-control": "no-store",
    ...corsHeaders(req),
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error("Corpo troppo grande."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/**
 * Un envelope è: riga header JSON, poi per ogni item una riga `{"type":…}` e il
 * payload JSON. Gli item possono anche essere accodati con `length`, quindi non
 * diamo per scontato che il payload sia esattamente una riga.
 */
function parseEnvelope(body) {
  const lines = body.split("\n");
  let header;
  try {
    header = JSON.parse(lines.shift() ?? "");
  } catch {
    return null;
  }

  const isItemHeader = (value) =>
    typeof value.type === "string" &&
    !("event_id" in value) &&
    !("sdk" in value) &&
    !("platform" in value) &&
    !("message" in value) &&
    !("exception" in value) &&
    !("logentry" in value);

  const items = [];
  let current = null;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (isItemHeader(parsed)) {
      current = { type: parsed.type, payload: null };
      items.push(current);
    } else if (current && !current.payload) {
      current.payload = parsed;
    }
  }

  return { header, items };
}

function describeItem(item) {
  const payload = item.payload ?? {};
  const message =
    payload.exception?.values?.[0]?.value ??
    payload.message ??
    payload.logentry?.message ??
    payload.transaction ??
    "";
  return {
    type: payload.type ?? item.type,
    eventId: payload.event_id ?? null,
    level: payload.level ?? null,
    message: String(message).slice(0, 200),
  };
}

function record(envelope) {
  stats.envelopes += 1;
  const described = envelope.items.map(describeItem);
  let eventId = envelope.header.event_id ?? null;

  for (const item of described) {
    stats.itemsByType[item.type] = (stats.itemsByType[item.type] ?? 0) + 1;
    if (!eventId && item.eventId) eventId = item.eventId;
    stats.events.push({
      receivedAt: new Date().toISOString(),
      envelope: stats.envelopes,
      type: item.type,
      eventId: item.eventId,
      level: item.level,
      message: item.message,
    });
  }
  if (stats.events.length > MAX_RECENT) stats.events.splice(0, stats.events.length - MAX_RECENT);

  const summary = described
    .map((item) => `${item.type}${item.level ? `/${item.level}` : ""}${item.message ? ` "${item.message}"` : ""}`)
    .join(", ");
  console.log(
    `[${new Date().toLocaleTimeString("it-IT")}] envelope #${stats.envelopes} id=${eventId ?? "?"} → ${summary || "senza item"}`
  );
  return eventId;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? `${HOST}:${PORT}`}`);

  if (req.method === "OPTIONS") {
    res.writeHead(204, corsHeaders(req));
    res.end();
    return;
  }

  if (req.method === "GET" && url.pathname === "/stats") {
    send(req, res, 200, {
      startedAt,
      envelopes: stats.envelopes,
      itemsByType: stats.itemsByType,
      events: stats.events,
    });
    return;
  }

  if (req.method === "GET" && url.pathname === "/") {
    send(
      req,
      res,
      200,
      `Sentry ingest locale attivo su http://${HOST}:${PORT}\nEnvelope ricevuti: ${stats.envelopes}\nRiepilogo: /stats\n`,
      "text/plain"
    );
    return;
  }

  const isIngest = url.pathname.includes("/envelope/") || url.pathname.includes("/store/");
  if (req.method !== "POST" || !isIngest) {
    send(req, res, 404, { error: "Solo POST /api/<progetto>/envelope/ e /store/, oppure GET /stats." });
    return;
  }

  let body;
  try {
    body = await readBody(req);
  } catch (error) {
    send(req, res, 413, { error: error instanceof Error ? error.message : "Corpo non leggibile." });
    return;
  }

  const envelope = parseEnvelope(body);
  if (!envelope) {
    send(req, res, 400, { error: "Envelope non valido: manca la riga header JSON." });
    return;
  }

  const eventId = record(envelope);
  send(req, res, 200, { id: eventId });
});

server.listen(PORT, HOST, () => {
  console.log(`Sentry ingest locale su http://${HOST}:${PORT} — riepilogo su /stats`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
