import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
function load(file) {
  const exports = {};
  new Function(
    "exports",
    "require",
    ts.transpileModule(fs.readFileSync(new URL("../" + file, import.meta.url), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2022 },
    }).outputText,
  )(exports, (name) => require(name));
  return exports;
}
const { validateRegistration } = load("src/lib/passport/model.ts");

const base = {
  firstName: "Mario",
  lastName: "Rossi",
  phone: "+39 333 1234567",
  email: "mario.rossi@example.com",
  username: "mario.rossi",
  ageConfirmed: true,
  privacy: true,
  marketing: false,
  businessData: false,
};

test("validateRegistration accetta la richiesta con la conferma dell’età", () => {
  const input = validateRegistration(base);
  assert.equal(input.ageConfirmed, true);
  assert.equal(input.username, "mario.rossi");
  assert.equal(input.email, "mario.rossi@example.com");
});

test("validateRegistration rifiuta la richiesta senza la conferma dell’età", () => {
  const senzaConferma = { ...base };
  delete senzaConferma.ageConfirmed;
  assert.throws(() => validateRegistration(senzaConferma), /14 anni/);
  assert.throws(() => validateRegistration({ ...base, ageConfirmed: false }), /14 anni/);
});
