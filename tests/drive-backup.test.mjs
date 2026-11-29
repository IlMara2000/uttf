import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

function load(file, mocks = {}) {
  const exports = {};
  new Function(
    "exports",
    "require",
    ts.transpileModule(
      fs.readFileSync(new URL("../" + file, import.meta.url), "utf8"),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          esModuleInterop: true,
          target: ts.ScriptTarget.ES2022,
        },
      },
    ).outputText,
  )(exports, (name) => (name in mocks ? mocks[name] : require(name)));
  return exports;
}

const { backupView } = load("src/lib/drive-backup.ts");

const base = {
  configured: true,
  volume: "/Volumes/Copia",
  mounted: true,
  pending: 0,
  lastCopyAt: "2026-11-29T09:00:00Z",
  lastScanAt: "2026-11-29T11:30:00Z",
  pendingSince: null,
  lastError: null,
  stallReason: null,
};

test("copia attiva: stato verde con il disco", () => {
  const view = backupView(base);
  assert.equal(view.label, "disco collegato");
  assert.match(view.detail, /Volumes\/Copia/);
  assert.match(view.dot, /emerald/);
});

test("senza disco di copia configurato", () => {
  const view = backupView({ ...base, configured: false });
  assert.equal(view.label, "non configurata");
  assert.match(view.dot, /zinc/);
});

test("disco non montato: avviso ambra, non rosso", () => {
  const view = backupView({ ...base, mounted: false });
  assert.equal(view.label, "disco non collegato");
  assert.match(view.dot, /amber/);
});

test("copia ferma: l'allarme riporta il motivo dell'agente", () => {
  const view = backupView({
    ...base,
    pending: 3,
    pendingSince: "2026-11-29T03:00:00Z",
    stallReason: "3 file in attesa di copia da 9 ore",
  });
  assert.equal(view.label, "copia ferma");
  assert.match(view.dot, /red/);
  assert.match(view.detail, /3 file in attesa di copia da 9 ore/);
});

test("errore senza fermo: resta 'copie ferme'", () => {
  const view = backupView({ ...base, lastError: "file troppo grande" });
  assert.equal(view.label, "copie ferme");
  assert.match(view.dot, /red/);
});

test("il fermo prevale sull'errore (il motivo è più preciso)", () => {
  const view = backupView({
    ...base,
    lastError: "file troppo grande",
    stallReason: "l’ultima copia continua a fallire da 8 ore (file troppo grande)",
  });
  assert.equal(view.label, "copia ferma");
  assert.match(view.detail, /continua a fallire/);
});
