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
const { missingColumn, withAgeConfirmedAt } = load("src/lib/passport/age-column.ts");

const errorColonna = {
  code: "42703",
  message: 'column "age_confirmed_at" of relation "passport_users" does not exist',
};

test("missingColumn riconosce la colonna assente", () => {
  assert.equal(missingColumn(errorColonna, "age_confirmed_at"), true);
  assert.equal(missingColumn({ code: "42703" }, "age_confirmed_at"), true);
  assert.equal(
    missingColumn({ message: 'column "age_confirmed_at" does not exist' }, "age_confirmed_at"),
    true,
  );
});

test("missingColumn ignora errori diversi", () => {
  assert.equal(missingColumn(null, "age_confirmed_at"), false);
  assert.equal(missingColumn(undefined, "age_confirmed_at"), false);
  assert.equal(missingColumn({ code: "23505", message: "duplicate key" }, "age_confirmed_at"), false);
  assert.equal(
    missingColumn({ message: 'column "altra_colonna" does not exist' }, "age_confirmed_at"),
    false,
  );
});

/** Client Supabase finto: fallisce con 42703 se la query usa age_confirmed_at. */
function fakeClient(hasColumn) {
  return {
    from() {
      return {
        insert(row) {
          return {
            select() {
              return {
                single: async () =>
                  "age_confirmed_at" in row && !hasColumn
                    ? { data: null, error: errorColonna }
                    : { data: { id: "u1" }, error: null },
              };
            },
          };
        },
        select(cols) {
          return {
            eq() {
              return {
                maybeSingle: async () =>
                  cols.includes("age_confirmed_at") && !hasColumn
                    ? { data: null, error: errorColonna }
                    : {
                        data: {
                          username: "mario.rossi",
                          ...(hasColumn ? { age_confirmed_at: "2026-12-11T10:00:00Z" } : {}),
                        },
                        error: null,
                      },
              };
            },
          };
        },
      };
    },
  };
}

function captureWarnings() {
  const warnings = [];
  const original = console.warn;
  console.warn = (...args) => warnings.push(args.join(" "));
  return { warnings, restore: () => (console.warn = original) };
}

test("registrazione: se age_confirmed_at manca salva senza la data e avvisa", async () => {
  const client = fakeClient(false);
  const spia = captureWarnings();
  try {
    const payload = { email: "mario.rossi@example.com", username: "mario.rossi" };
    const { data, error } = await withAgeConfirmedAt(
      () =>
        client
          .from("passport_users")
          .insert({ ...payload, age_confirmed_at: "2026-12-11T10:00:00Z" })
          .select("id")
          .single(),
      () => client.from("passport_users").insert(payload).select("id").single(),
    );
    assert.equal(error, null);
    assert.equal(data.id, "u1");
    assert.equal(spia.warnings.length, 1);
    assert.match(spia.warnings[0], /age_confirmed_at/);
    assert.match(spia.warnings[0], /migrazione non è applicata/);
  } finally {
    spia.restore();
  }
});

test("export: se age_confirmed_at manca restituisce i dati senza la data e avvisa", async () => {
  const client = fakeClient(false);
  const spia = captureWarnings();
  try {
    const { data, error } = await withAgeConfirmedAt(
      () =>
        client
          .from("passport_users")
          .select("username, age_confirmed_at")
          .eq("id", "u1")
          .maybeSingle(),
      () => client.from("passport_users").select("username").eq("id", "u1").maybeSingle(),
    );
    assert.equal(error, null);
    assert.equal(data.username, "mario.rossi");
    assert.equal("age_confirmed_at" in data, false);
    assert.equal(spia.warnings.length, 1);
  } finally {
    spia.restore();
  }
});

test("colonna presente: nessun fallback e nessun avviso", async () => {
  const client = fakeClient(true);
  const spia = captureWarnings();
  try {
    let fallbackChiamato = false;
    const { data, error } = await withAgeConfirmedAt(
      () =>
        client
          .from("passport_users")
          .select("username, age_confirmed_at")
          .eq("id", "u1")
          .maybeSingle(),
      async () => {
        fallbackChiamato = true;
        return { data: null, error: null };
      },
    );
    assert.equal(error, null);
    assert.equal(data.age_confirmed_at, "2026-12-11T10:00:00Z");
    assert.equal(fallbackChiamato, false);
    assert.equal(spia.warnings.length, 0);
  } finally {
    spia.restore();
  }
});

test("errore diverso: nessun fallback e l’errore resta", async () => {
  const spia = captureWarnings();
  try {
    let fallbackChiamato = false;
    const duplicate = { code: "23505", message: "duplicate key" };
    const { data, error } = await withAgeConfirmedAt(
      async () => ({ data: null, error: duplicate }),
      async () => {
        fallbackChiamato = true;
        return { data: null, error: null };
      },
    );
    assert.equal(data, null);
    assert.equal(error, duplicate);
    assert.equal(fallbackChiamato, false);
    assert.equal(spia.warnings.length, 0);
  } finally {
    spia.restore();
  }
});
