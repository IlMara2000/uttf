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

const { receiptEmail, staffAlertEmail, shortReference } = load(
  "src/lib/email/messages.ts",
  {
    "@/lib/legal-entity": {
      LEGAL_ENTITY: { name: "Under The Tower Factory", email: "ass.uttf@gmail.com" },
    },
  },
);

const reference = "3f2a9c10-7b1e-4c2d-9a55-1d2e3f4a5b6c";

test("il riferimento breve sta nel formato atteso", () => {
  assert.equal(shortReference(reference), "3F2A9C10");
});

test("ricevuta: riferimento, attività e posto non confermato", () => {
  const mail = receiptEmail({
    to: "alex@example.com",
    firstName: "Alex",
    reference,
    labTitle: "Stampa 3D",
    schedule: "Ogni martedì, 18:00",
    location: "Via dei Biancospini 4, Rozzano",
    fee: "Quota associativa 10 €",
    minor: false,
    documentAttached: false,
    accepted: true,
  });
  assert.equal(mail.to, "alex@example.com");
  assert.match(mail.subject, /Stampa 3D/);
  assert.match(mail.subject, /3F2A9C10/);
  assert.match(mail.text, /Ciao Alex/);
  assert.match(mail.text, new RegExp(reference));
  assert.match(mail.text, /Ogni martedì, 18:00/);
  assert.match(mail.text, /Quota associativa 10 €/);
  assert.match(mail.text, /accettazione delle condizioni/);
  assert.match(mail.text, /non è ancora confermato/);
  assert.match(mail.text, /ass\.uttf@gmail\.com/);
});

test("ricevuta: con autorizzazione allegata lo dice, senza parlare di accettazione", () => {
  const mail = receiptEmail({
    to: "tutore@example.com",
    firstName: "Giulia",
    reference,
    labTitle: "Robotica",
    schedule: "",
    location: "",
    fee: "",
    minor: true,
    documentAttached: true,
    accepted: false,
  });
  assert.match(mail.text, /autorizzazione firmata/);
  assert.doesNotMatch(mail.text, /Quando:/);
  assert.doesNotMatch(mail.text, /Quota:/);
});

test("avviso staff: chi, come ricontattarlo e dove aprire l'archivio", () => {
  const mail = staffAlertEmail({
    to: "staff@uttf.example",
    participant: "Alex Rossi",
    email: "alex@example.com",
    phone: "+39 333 1234567",
    reference,
    labTitle: "Stampa 3D",
    createdAt: "2026-11-29T10:15:00Z",
    minor: false,
    documentAttached: false,
    accepted: true,
    archiveLink: "https://uttf.vercel.app/dashboard/iscrizioni",
  });
  assert.equal(mail.to, "staff@uttf.example");
  assert.match(mail.subject, /Alex Rossi/);
  assert.match(mail.subject, /Stampa 3D/);
  assert.match(mail.text, /\+39 333 1234567/);
  assert.match(mail.text, /adulto/);
  assert.match(mail.text, /non prevista per questa attività/);
  assert.match(mail.text, /Accettazione invio online: sì/);
  assert.match(mail.text, /dashboard\/iscrizioni/);
  assert.match(mail.text, /2026/);
});

test("avviso staff: un minore senza allegato è segnalato come mancante", () => {
  const mail = staffAlertEmail({
    to: "staff@uttf.example",
    participant: "Giulia Bianchi",
    email: "tutore@example.com",
    phone: "02 1234567",
    reference,
    labTitle: "Robotica",
    createdAt: "2026-11-29T10:15:00Z",
    minor: true,
    documentAttached: false,
    accepted: false,
    archiveLink: "https://uttf.vercel.app/dashboard/iscrizioni",
  });
  assert.match(mail.text, /minorenne/);
  assert.match(mail.text, /autorizzazione non allegata/);
  assert.match(mail.text, /Accettazione invio online: no/);
});
