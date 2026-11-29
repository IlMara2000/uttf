#!/usr/bin/env node
/**
 * Controllo headless (CDP) dell'esito della nota di videochiamata mostrato in
 * lobby. Ripete i due casi reali: nota salvata e insert 500, poi verifica che
 * la lobby mostri il testo giusto. Nessuna scrittura su Supabase: auth,
 * storage e insert sono stubbati nel browser.
 *
 * Prerequisiti: un server Next raggiungibile (default http://127.0.0.1:3001) e
 * un Chrome/Chromium con CDP (default: Chrome for Testing di agent-browser).
 *
 *   node scripts/check-call-note-status.mjs
 *   node scripts/check-call-note-status.mjs --base-url=http://127.0.0.1:3001
 *   node scripts/check-call-note-status.mjs --chrome=/path/to/chrome
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const SCENARIOS = [
  {
    name: "nota salvata",
    notesOutcome: "ok",
    expected: "Ultima chiamata: nota salvata.",
  },
  {
    name: "insert 500",
    notesOutcome: "500",
    expected: "Ultima chiamata: la nota non è stata salvata.",
  },
];

function parseArgs(argv) {
  const out = {
    baseUrl: process.env.BASE_URL || "http://127.0.0.1:3001",
    chrome: process.env.CHROME || "",
    room: process.env.ROOM || "a1b2c3d4",
    timeout: Number(process.env.TIMEOUT_MS || 45000),
  };
  for (const arg of argv) {
    if (arg.startsWith("--base-url=")) out.baseUrl = arg.slice("--base-url=".length);
    else if (arg.startsWith("--chrome=")) out.chrome = arg.slice("--chrome=".length);
    else if (arg.startsWith("--room=")) out.room = arg.slice("--room=".length);
    else if (arg.startsWith("--timeout=")) out.timeout = Number(arg.slice("--timeout=".length));
    else if (arg === "--help" || arg === "-h") {
      console.log(`Uso: node scripts/check-call-note-status.mjs [--base-url=URL] [--chrome=PERCORSO] [--room=CODICE] [--timeout=MS]`);
      process.exit(0);
    } else {
      console.error(`Argomento sconosciuto: ${arg}`);
      process.exit(1);
    }
  }
  out.baseUrl = out.baseUrl.replace(/\/$/, "");
  return out;
}

function readSupabaseUrl() {
  for (const file of [".env.local", ".env.development.local", ".env.development", ".env"]) {
    if (!existsSync(file)) continue;
    const text = readFileSync(file, "utf8");
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*NEXT_PUBLIC_SUPABASE_URL\s*=\s*(.+)\s*$/);
      if (m) return m[1].trim().replace(/^['"]|['"]$/g, "");
    }
  }
  return process.env.NEXT_PUBLIC_SUPABASE_URL || "";
}

function projectRefFromUrl(url) {
  try {
    const host = new URL(url).hostname;
    const ref = host.split(".")[0];
    if (!ref) throw new Error("ref vuoto");
    return ref;
  } catch {
    throw new Error(
      `NEXT_PUBLIC_SUPABASE_URL non leggibile (${url || "mancante"}): serve per costruire il cookie di sessione.`,
    );
  }
}

function base64url(json) {
  return Buffer.from(json, "utf8").toString("base64url");
}

function makeSessionCookie(ref) {
  const now = Math.floor(Date.now() / 1000);
  const session = {
    access_token: "test-access-token",
    refresh_token: "test-refresh-token",
    expires_in: 3600,
    expires_at: now + 3600,
    token_type: "bearer",
    user: {
      id: "00000000-0000-0000-0000-000000000001",
      aud: "authenticated",
      role: "authenticated",
      email: "staff@example.test",
      email_confirmed_at: "2026-01-01T00:00:00Z",
      phone: "",
      app_metadata: { provider: "email", providers: ["email"] },
      user_metadata: {},
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
  };
  return {
    name: `sb-${ref}-auth-token`,
    value: `base64-${base64url(JSON.stringify(session))}`,
  };
}

function findChrome(explicit) {
  if (explicit) {
    if (existsSync(explicit)) return explicit;
    throw new Error(`Chrome non trovato: ${explicit}`);
  }
  const browsersDir = join(homedir(), ".agent-browser", "browsers");
  if (existsSync(browsersDir)) {
    const candidates = readdirSync(browsersDir)
      .filter((n) => n.startsWith("chrome-"))
      .sort()
      .reverse()
      .map((n) =>
        join(
          browsersDir,
          n,
          "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
        ),
      )
      .filter((p) => existsSync(p));
    if (candidates[0]) return candidates[0];
  }
  for (const p of [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
  ]) {
    if (existsSync(p)) return p;
  }
  throw new Error("Chrome non trovato. Passa --chrome=/percorso/al/binario.");
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on("error", reject);
  });
}

async function waitForDebugPort(port, child, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Chrome uscito con codice ${child.exitCode}`);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) return await res.json();
    } catch {}
    await delay(150);
  }
  throw new Error(`Chrome CDP non pronto sulla porta ${port}`);
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data));
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else p.resolve(msg.result);
      }
    };
    ws.onerror = (e) => {
      for (const p of this.pending.values()) p.reject(new Error(`WebSocket CDP: ${e.message || "errore"}`));
      this.pending.clear();
    };
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

function installStubScript(notesOutcome) {
  const outcome = JSON.stringify(notesOutcome);
  return `(() => {
  const OUTCOME = ${outcome};
  window.__TEST_USER__ = { id: "00000000-0000-0000-0000-000000000001", email: "staff@example.test", role: "authenticated", aud: "authenticated" };
  const orig = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = input instanceof URL ? input.href : (typeof input === "string" ? input : (input && input.url) || String(input));
    if (url.includes("/auth/v1/user")) {
      return new Response(JSON.stringify(window.__TEST_USER__), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.includes("/storage/v1/object/")) {
      return new Response(JSON.stringify({ Key: "ok" }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.includes("/rest/v1/notes")) {
      if (OUTCOME === "500") {
        return new Response(JSON.stringify({ message: "insert failed", code: "500", details: null, hint: null }), { status: 500, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify([]), { status: 201, headers: { "content-type": "application/json", "content-range": "0-0/*" } });
    }
    return orig(input, init);
  };
})();`;
}

async function waitFor(fn, { timeoutMs, label, intervalMs = 200 }) {  const deadline = Date.now() + timeoutMs;
  let lastErr;
  while (Date.now() < deadline) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      lastErr = e;
    }
    await delay(intervalMs);
  }
  throw new Error(`Timeout: ${label}${lastErr ? ` (${lastErr.message})` : ""}`);
}

/** Testo della pagina, per dire cosa c'era quando l'attesa è scaduta. */
async function pageSnippet(cdp, sessionId) {
  try {
    const { result } = await cdp.send(
      "Runtime.evaluate",
      { expression: "(document.body && document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 200)", returnByValue: true },
      sessionId,
    );
    return JSON.stringify(result.value || "");
  } catch {
    return "(non leggibile)";
  }
}

async function pageUrl(cdp, sessionId) {
  try {
    const { result } = await cdp.send("Runtime.evaluate", { expression: "location.href", returnByValue: true }, sessionId);
    return result.value || "(sconosciuto)";
  } catch {
    return "(sconosciuto)";
  }
}

async function runScenario(cdp, { baseUrl, room, cookie, scenario, timeoutMs }) {
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  try {
    await cdp.send("Runtime.enable", {}, sessionId);
    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Network.enable", {}, sessionId);

    // `url` invece di `domain`: su 127.0.0.1 il dominio è un IP e CDP lo rifiuta.
    const { success } = await cdp.send(
      "Network.setCookie",
      {
        name: cookie.name,
        value: cookie.value,
        url: baseUrl,
        path: "/",
        expires: Math.floor(Date.now() / 1000) + 3600,
        httpOnly: false,
        secure: baseUrl.startsWith("https:"),
        sameSite: "Lax",
      },
      sessionId,
    );
    if (!success) throw new Error(`Cookie di sessione non impostato su ${baseUrl}`);

    await cdp.send(
      "Page.addScriptToEvaluateOnNewDocument",
      { source: installStubScript(scenario.notesOutcome) },
      sessionId,
    );

    const roomUrl = `${baseUrl}/videochiamate?room=${encodeURIComponent(room)}`;
    await cdp.send("Page.navigate", { url: roomUrl }, sessionId);

    try {
      await waitFor(
        async () => {
          const { result } = await cdp.send(
            "Runtime.evaluate",
            { expression: "!!document.querySelector('button[aria-label=\"Chiudi chiamata\"]')", returnByValue: true },
            sessionId,
          );
          return result.value === true;
        },
        { timeoutMs, label: `stanza pronta (${scenario.name})` },
      );
    } catch (e) {
      throw new Error(`${e.message}; pagina: ${await pageSnippet(cdp, sessionId)}`);
    }

    await cdp.send(
      "Runtime.evaluate",
      { expression: "document.querySelector('button[aria-label=\"Chiudi chiamata\"]').click()" },
      sessionId,
    );

    const expected = scenario.expected;
    try {
      await waitFor(
        async () => {
          const { result } = await cdp.send(
            "Runtime.evaluate",
            {
              expression: `(() => {
                const inLobby = location.pathname === "/videochiamate" && !location.search.includes("room=");
                const text = document.body.innerText || "";
                return { inLobby, has: text.includes(${JSON.stringify(expected)}) };
              })()`,
              returnByValue: true,
            },
            sessionId,
          );
          const v = result.value;
          return Boolean(v && v.inLobby && v.has);
        },
        { timeoutMs, label: `testo lobby "${expected}" (${scenario.name})` },
      );
    } catch (e) {
      throw new Error(`${e.message}; URL: ${await pageUrl(cdp, sessionId)}; pagina: ${await pageSnippet(cdp, sessionId)}`);
    }

    return { ok: true };
  } finally {
    await cdp.send("Target.closeTarget", { targetId }).catch(() => {});
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const supabaseUrl = readSupabaseUrl();
  const ref = projectRefFromUrl(supabaseUrl);
  const cookie = makeSessionCookie(ref);
  const chromePath = findChrome(opts.chrome);
  const port = await freePort();
  const userDataDir = join(process.env.TMPDIR || "/tmp", `uttf-call-note-cdp-${Date.now()}`);

  const chromeArgs = [
    "--headless=new",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "about:blank",
  ];

  const child = spawn(chromePath, chromeArgs, { stdio: "ignore" });
  let killed = false;
  const killChrome = () => {
    if (killed) return;
    killed = true;
    try { child.kill("SIGTERM"); } catch {}
  };
  process.on("exit", killChrome);
  process.on("SIGINT", () => { killChrome(); process.exit(130); });
  process.on("SIGTERM", () => { killChrome(); process.exit(143); });

  let cdp;
  const failures = [];
  try {
    const version = await waitForDebugPort(port, child, 15000);
    const wsUrl = version.webSocketDebuggerUrl;
    if (!wsUrl) throw new Error("webSocketDebuggerUrl mancante da /json/version");

    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = (e) => reject(new Error(`Connessione CDP fallita: ${e.message || "errore"}`));
    });
    cdp = new Cdp(ws);

    // Preflight: il server deve rispondere.
    try {
      const res = await fetch(`${opts.baseUrl}/videochiamate`, { signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (e) {
      throw new Error(
        `Server non raggiungibile su ${opts.baseUrl} (${e.message}). Avvia "npm run dev" o passa --base-url.`,
      );
    }

    for (const scenario of SCENARIOS) {
      const started = Date.now();
      process.stdout.write(`- ${scenario.name}... `);
      try {
        await runScenario(cdp, {
          baseUrl: opts.baseUrl,
          room: opts.room,
          cookie,
          scenario,
          timeoutMs: opts.timeout,
        });
        console.log(`ok (${Date.now() - started} ms)`);
      } catch (e) {
        console.log("FALLITO");
        console.error(`  ${e.message}`);
        failures.push({ scenario: scenario.name, error: e.message });
      }
    }
  } finally {
    try { cdp?.close(); } catch {}
    killChrome();
  }

  if (failures.length > 0) {
    console.error(`\n${failures.length} scenario/i fallito/i.`);
    process.exit(1);
  }
  console.log("\nTutti gli scenari hanno mostrato il testo atteso in lobby.");
}

main().catch((e) => {
  console.error(e.stack || e.message || String(e));
  process.exit(1);
});
