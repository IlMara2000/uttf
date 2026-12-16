import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';

const nodeRequire = createRequire(import.meta.url);

function load(file, mocks = {}, globals = {}) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    require: name => {
      if (name in mocks) return mocks[name];
      return nodeRequire(name);
    },
    Date,
    Error,
    Array,
    String,
    JSON,
    Promise,
    Number,
    console: { error() {}, info() {} },
    ...globals,
  });
  return exports;
}

const auth = load('src/lib/maintenance-auth.ts', {}, { process, Buffer });

function route({ status = null } = {}) {
  const calls = [];
  const api = load(
    'src/app/api/maintenance/drive-alert/route.ts',
    {
      'next/server': {
        NextResponse: { json: (body, init) => Response.json(body, init) },
      },
      '@/lib/maintenance-auth': auth,
      '@/lib/drive-status': {
        readAgentStatus: async options => {
          calls.push(options);
          return (
            status ?? {
              reachable: true,
              local: false,
              root: '/disco',
              files: 1,
              bytes: 1,
              freeBytes: 1,
              totalBytes: 2,
              backup: {
                configured: true,
                volume: '/Volumes/Copia',
                mounted: true,
                pending: 3,
                lastCopyAt: null,
                lastScanAt: null,
                pendingSince: '2026-11-29T00:00:00Z',
                lastError: null,
                stallReason: 'coda ferma da 9 ore',
              },
              error: null,
            }
          );
        },
      },
    },
    { process, Buffer, Response },
  );
  return { api, calls };
}

function cronRequest(token = 'segreto') {
  return new Request('https://local/api/maintenance/drive-alert', {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}

test('Drive alert: senza token condiviso il job non parte', async () => {
  const previous = process.env.CRON_SECRET;
  delete process.env.CRON_SECRET;
  delete process.env.RETENTION_TOKEN;
  try {
    const { api, calls } = route();
    const res = await api.GET(cronRequest());
    assert.equal(res.status, 503);
    assert.equal(calls.length, 0);
  } finally {
    if (previous !== undefined) process.env.CRON_SECRET = previous;
  }
});

test('Drive alert: un token sbagliato non raggiunge l’agente', async () => {
  process.env.CRON_SECRET = 'segreto';
  const { api, calls } = route();
  const res = await api.GET(cronRequest('altro'));
  assert.equal(res.status, 401);
  assert.equal(res.headers.get('www-authenticate'), 'Bearer');
  assert.equal(calls.length, 0);
});

test('Drive alert: il cron chiede lo stato e riporta la copia ferma', async () => {
  process.env.CRON_SECRET = 'segreto';
  const { api, calls } = route();
  const res = await api.POST(cronRequest());
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].awaitAlerts, true);
  assert.equal(body.reachable, true);
  assert.equal(body.stallReason, 'coda ferma da 9 ore');
});

test('Drive alert: agente irraggiungibile riporta l’errore', async () => {
  process.env.CRON_SECRET = 'segreto';
  const { api } = route({
    status: {
      reachable: false,
      local: false,
      root: null,
      files: null,
      bytes: null,
      freeBytes: null,
      totalBytes: null,
      backup: {
        configured: false,
        volume: null,
        mounted: false,
        pending: 0,
        lastCopyAt: null,
        lastScanAt: null,
        pendingSince: null,
        lastError: null,
        stallReason: null,
      },
      error: 'Il Drive non è configurato su questo ambiente.',
    },
  });
  const res = await api.GET(cronRequest());
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.equal(body.reachable, false);
  assert.equal(body.error, 'Il Drive non è configurato su questo ambiente.');
});

/** Carica `drive-status` con agente irraggiungibile e invio email controllato
 * dal test, per vedere se lo stato aspetta o no la fine dell'invio. */
function statusModule(send, options = {}) {
  const confirms = [];
  const claims = [];
  const remembered = [];
  const saved = [];
  const agentUrl = options.agentUrl ?? 'http://127.0.0.1:7777';
  const api = load(
    'src/lib/drive-status.ts',
    {
      'server-only': {},
      '@/lib/drive-server': {
        DriveError: class DriveError extends Error {},
        driveAgentUrl: () => agentUrl,
        fetchAgent: options.fetchAgent ?? (async () => null),
      },
      '@/lib/drive-alerts': {
        claimDriveAlert: async key => {
          claims.push(key);
          return true;
        },
        confirmDriveAlert: async (key, result) => confirms.push({ key, ...result }),
        readLastAgentUrl: async () => options.lastUrl ?? null,
        rememberAgentUrl: async url => remembered.push(url),
        readStoredAgentState: async () => options.stored ?? null,
        saveStoredAgentState: async (url, health) => saved.push({ url, health }),
      },
      '@/lib/email/server': {
        sendAgentUnreachableEmail: send,
        sendMirrorStallEmail: send,
      },
      '@/lib/drive-model': {
        driveNumberOrNull: value => (typeof value === 'number' ? value : null),
      },
    },
    { process, Promise, Date },
  );
  return { api, confirms, claims, remembered, saved };
}

test('Drive alert: il cron aspetta la fine dell’email prima di rispondere', async () => {
  const order = [];
  let release;
  const pending = new Promise(resolve => {
    release = resolve;
  });
  const { api } = statusModule(async () => {
    order.push('email');
    await pending;
    order.push('email-fine');
    return { sent: true };
  });

  const status = api.readAgentStatus({ awaitAlerts: true }).then(() => order.push('stato'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(order, ['email']);

  release();
  await status;
  assert.deepEqual(order, ['email', 'email-fine', 'stato']);
});

test('Drive alert: /drive non aspetta l’email e non rallenta la pagina', async () => {
  const order = [];
  let release;
  const pending = new Promise(resolve => {
    release = resolve;
  });
  const { api } = statusModule(async () => {
    order.push('email');
    await pending;
    order.push('email-fine');
    return { sent: true };
  });

  await api.readAgentStatus();
  assert.deepEqual(order, ['email']);

  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(order, ['email', 'email-fine']);
});

test('Drive alert: un invio fallito viene registrato senza chiudere la finestra', async () => {
  const { api, confirms } = statusModule(async () => ({ sent: false, error: 'HTTP 500' }));

  await api.readAgentStatus({ awaitAlerts: true });

  assert.equal(confirms.length, 1);
  assert.equal(confirms[0].key, 'agent-unreachable');
  assert.equal(confirms[0].sent, false);
  assert.equal(confirms[0].error, 'HTTP 500');
});

/** Un deploy che usa ancora il vecchio URL del tunnel chiama un hostname morto
 * per circa un minuto: l'allarme non deve partire per un falso positivo. */
test('Drive alert: URL cambiato, agente irraggiungibile non manda l’email', async () => {
  let emails = 0;
  const { api, confirms, claims } = statusModule(
    async () => {
      emails += 1;
      return { sent: true };
    },
    { agentUrl: 'https://nuovo.example', lastUrl: 'https://vecchio.example' },
  );

  const status = await api.readAgentStatus({ awaitAlerts: true });

  assert.equal(status.reachable, false);
  assert.equal(emails, 0);
  assert.equal(claims.length, 0);
  assert.equal(confirms.length, 0);
});

/** Con lo stesso URL il guasto è vero: l'allarme parte come prima. */
test('Drive alert: stesso URL, l’agente irraggiungibile manda l’email', async () => {
  let emails = 0;
  const { api, confirms, claims } = statusModule(
    async () => {
      emails += 1;
      return { sent: true };
    },
    { agentUrl: 'https://stesso.example', lastUrl: 'https://stesso.example' },
  );

  await api.readAgentStatus({ awaitAlerts: true });

  assert.equal(emails, 1);
  assert.deepEqual(claims, ['agent-unreachable']);
  assert.equal(confirms.length, 1);
  assert.equal(confirms[0].sent, true);
});

/** Senza riga in tabella non c'è niente da confrontare: l'allarme resta attivo. */
test('Drive alert: nessun URL registrato, l’allarme non viene filtrato', async () => {
  let emails = 0;
  const { api, claims } = statusModule(
    async () => {
      emails += 1;
      return { sent: true };
    },
    { agentUrl: 'https://primo.example', lastUrl: null },
  );

  await api.readAgentStatus({ awaitAlerts: true });

  assert.equal(emails, 1);
  assert.deepEqual(claims, ['agent-unreachable']);
});

/** L'URL che risponde viene ricordato: è il termine di confronto del prossimo
 * guasto. */
test('Drive alert: un contatto riuscito ricorda l’URL dell’agente e lo stato', async () => {
  const { api, remembered, saved } = statusModule(async () => ({ sent: true }), {
    agentUrl: 'https://risponde.example',
    fetchAgent: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ files: 2, bytes: 10, root: '/disco', disk: { free: 1, total: 2 }, mirror: null }),
    }),
  });

  const status = await api.readAgentStatus({ awaitAlerts: true });

  assert.equal(status.reachable, true);
  assert.deepEqual(remembered, ['https://risponde.example']);
  assert.deepEqual(
    saved.map(entry => entry.url),
    ['https://risponde.example'],
  );
  assert.equal(saved[0].health.files, 2);
});

/** Istanza nuova: lo stato salvato risponde subito, il tunnel non è nel giro. */
test('Drive alert: lo stato salvato risponde senza chiamare l’agente', async () => {
  const { api } = statusModule(async () => ({ sent: true }), {
    agentUrl: 'https://risponde.example',
    stored: {
      url: 'https://risponde.example',
      health: {
        files: 7,
        bytes: 70,
        root: '/disco',
        disk: { free: 1, total: 2 },
        mirror: null,
      },
      fetchedAt: new Date().toISOString(),
    },
    fetchAgent: async () => null,
  });

  const status = await api.readAgentStatus();

  assert.equal(status.reachable, true);
  assert.equal(status.files, 7);
});

/** Stato vecchio o di un altro tunnel: si richiama l'agente. */
test('Drive alert: lo stato salvato di un altro URL non viene usato', async () => {
  const { api } = statusModule(async () => ({ sent: true }), {
    agentUrl: 'https://nuovo.example',
    stored: {
      url: 'https://vecchio.example',
      health: { files: 7 },
      fetchedAt: new Date().toISOString(),
    },
    fetchAgent: async () => null,
  });

  const status = await api.readAgentStatus();

  assert.equal(status.reachable, false);
});
