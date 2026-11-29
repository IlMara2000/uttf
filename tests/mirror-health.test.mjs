import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { mirrorStallReason } = require("../drive-agent/mirror-health.cjs");

const now = Date.parse("2026-11-29T12:00:00Z");
const base = {
  configured: true,
  mounted: true,
  pending: 0,
  pendingSince: null,
  lastError: null,
  lastErrorAt: null,
  lastScanAt: "2026-11-29T11:30:00Z",
};

test("una settimana senza file nuovi non è un guasto", () => {
  // lastCopyAt vecchio ma la copia non ha niente da fare: nessun allarme.
  assert.equal(
    mirrorStallReason({ ...base, lastCopyAt: "2026-11-20T10:00:00Z" }, now),
    null,
  );
});

test("senza disco di copia configurato non si allarma", () => {
  assert.equal(mirrorStallReason({ ...base, configured: false }, now), null);
});

test("disco scollegato è sempre un motivo di allarme", () => {
  assert.match(
    String(mirrorStallReason({ ...base, mounted: false }, now)),
    /non è collegato/,
  );
});

test("coda ferma da più di 6 ore", () => {
  const reason = mirrorStallReason(
    { ...base, pending: 3, pendingSince: "2026-11-29T03:00:00Z" },
    now,
  );
  assert.match(String(reason), /3 file in attesa/);
  assert.match(String(reason), /9 ore/);
});

test("coda appena riempita non allarma", () => {
  assert.equal(
    mirrorStallReason(
      { ...base, pending: 3, pendingSince: "2026-11-29T11:00:00Z" },
      now,
    ),
    null,
  );
});

test("scansione ferma da più di 3 ore", () => {
  const reason = mirrorStallReason(
    { ...base, lastScanAt: "2026-11-29T06:00:00Z" },
    now,
  );
  assert.match(String(reason), /nessuna scansione/);
});

test("un agente che non manda lastScanAt non genera allarmi", () => {
  assert.equal(mirrorStallReason({ ...base, lastScanAt: null }, now), null);
});

test("errore persistente, con il dettaglio nel messaggio", () => {
  const reason = mirrorStallReason(
    { ...base, lastError: "disco pieno", lastErrorAt: "2026-11-29T04:00:00Z" },
    now,
  );
  assert.match(String(reason), /disco pieno/);
  assert.match(String(reason), /8 ore/);
});

test("errore appena avvenuto non allarma subito", () => {
  assert.equal(
    mirrorStallReason(
      { ...base, lastError: "errore", lastErrorAt: "2026-11-29T11:30:00Z" },
      now,
    ),
    null,
  );
});
