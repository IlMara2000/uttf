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

function moduleWith({ rpc = null, rows = null, client = null } = {}) {
  const calls = [];
  const createClient = () => {
    if (!client && !rpc && !rows) throw new Error('client non atteso');
    return {
      rpc: async (name, args) => {
        calls.push({ name, args });
        return rpc ? rpc(name, args) : { data: null, error: { message: 'non usato' } };
      },
      from: () => ({
        select: () => ({
          order: () => ({
            limit: async () => ({ data: rows, error: null }),
          }),
        }),
      }),
    };
  };
  const mod = load(
    'src/lib/drive-alerts.ts',
    {
      'server-only': {},
      '@supabase/supabase-js': { createClient },
    },
    { process, Buffer, Response },
  );
  return { mod, calls };
}

function withEnv(values) {
  const previous = {};
  for (const key of Object.keys(values)) {
    previous[key] = process.env[key];
    if (values[key] === undefined) delete process.env[key];
    else process.env[key] = values[key];
  }
  return () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

test('nessun database configurato: ripiego in memoria, una volta per finestra', async () => {
  const restore = withEnv({
    NEXT_PUBLIC_SUPABASE_URL: undefined,
    SUPABASE_SERVICE_ROLE_KEY: undefined,
  });
  try {
    const { mod } = moduleWith();
    assert.equal(await mod.claimDriveAlert('agent-unreachable'), true);
    assert.equal(await mod.claimDriveAlert('agent-unreachable'), false);
    assert.equal(await mod.claimDriveAlert('mirror-stall:coda ferma'), true);
  } finally {
    restore();
  }
});

test('la finestra in memoria si riapre dopo 23 ore', () => {
  const { mod } = moduleWith();
  const now = Date.parse('2026-11-29T10:00:00Z');
  assert.equal(mod.claimInMemory('k', now), true);
  assert.equal(mod.claimInMemory('k', now + 22 * 60 * 60 * 1000 + 59 * 60 * 1000), false);
  assert.equal(mod.claimInMemory('k', now + 23 * 60 * 60 * 1000), true);
});

test('prenota l’allarme sul database condiviso', async () => {
  const restore = withEnv({
    NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
  });
  try {
    const { mod, calls } = moduleWith({ rpc: async () => ({ data: true, error: null }) });
    assert.equal(await mod.claimDriveAlert('agent-unreachable'), true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].name, 'claim_drive_alert');
    assert.equal(calls[0].args.p_key, 'agent-unreachable');
    assert.equal(calls[0].args.p_window_seconds, 23 * 60 * 60);
  } finally {
    restore();
  }
});

test('la finestra chiusa sul database non invia di nuovo', async () => {
  const restore = withEnv({
    NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
  });
  try {
    const { mod } = moduleWith({ rpc: async () => ({ data: false, error: null }) });
    assert.equal(await mod.claimDriveAlert('agent-unreachable'), false);
  } finally {
    restore();
  }
});

test('database in errore: si ripiega in memoria invece di bloccare l’invio', async () => {
  const restore = withEnv({
    NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
  });
  try {
    const { mod, calls } = moduleWith({
      rpc: async () => ({ data: null, error: { message: 'relation does not exist' } }),
    });
    assert.equal(await mod.claimDriveAlert('mirror-stall:errore'), true);
    assert.equal(await mod.claimDriveAlert('mirror-stall:errore'), false);
    assert.equal(calls.length, 2);
  } finally {
    restore();
  }
});

test('un invio riuscito chiude la finestra e registra l’esito', async () => {
  const restore = withEnv({
    NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
  });
  try {
    const { mod, calls } = moduleWith({ rpc: async () => ({ data: true, error: null }) });
    await mod.confirmDriveAlert('agent-unreachable', { sent: true });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].name, 'confirm_drive_alert');
    assert.equal(calls[0].args.p_key, 'agent-unreachable');
    assert.equal(calls[0].args.p_sent, true);
    assert.equal(calls[0].args.p_error, null);
  } finally {
    restore();
  }
});

test('un invio fallito registra l’errore e lascia la finestra aperta', async () => {
  const restore = withEnv({
    NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
  });
  try {
    const { mod, calls } = moduleWith({ rpc: async () => ({ data: true, error: null }) });
    await mod.confirmDriveAlert('agent-unreachable', { sent: false, error: 'HTTP 500' });
    assert.equal(calls[0].name, 'confirm_drive_alert');
    assert.equal(calls[0].args.p_sent, false);
    assert.equal(calls[0].args.p_error, 'HTTP 500');
  } finally {
    restore();
  }
});

test('senza database un invio fallito libera il ripiego in memoria', async () => {
  const restore = withEnv({
    NEXT_PUBLIC_SUPABASE_URL: undefined,
    SUPABASE_SERVICE_ROLE_KEY: undefined,
  });
  try {
    const { mod } = moduleWith();
    assert.equal(await mod.claimDriveAlert('agent-unreachable'), true);
    await mod.confirmDriveAlert('agent-unreachable', { sent: false, error: 'HTTP 500' });
    assert.equal(await mod.claimDriveAlert('agent-unreachable'), true);

    await mod.confirmDriveAlert('agent-unreachable', { sent: true });
    assert.equal(await mod.claimDriveAlert('agent-unreachable'), false);
  } finally {
    restore();
  }
});

test('legge l’ultimo allarme con motivo, ora ed esito', async () => {
  const restore = withEnv({
    NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
  });
  try {
    const { mod } = moduleWith({
      rows: [
        {
          key: 'mirror-stall:coda ferma da 9 ore',
          last_attempt_at: '2026-11-29T05:10:00.000Z',
          last_result: 'failed',
          last_error: 'HTTP 500',
        },
      ],
    });
    const alert = await mod.readDriveAlertState();
    assert.equal(alert.key, 'mirror-stall:coda ferma da 9 ore');
    assert.equal(alert.reason, 'Copia ferma: coda ferma da 9 ore');
    assert.equal(alert.attemptedAt, '2026-11-29T05:10:00.000Z');
    assert.equal(alert.outcome, 'failed');
    assert.equal(alert.error, 'HTTP 500');
  } finally {
    restore();
  }
});

test('un tentativo senza esito viene mostrato come in corso', async () => {
  const restore = withEnv({
    NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
  });
  try {
    const { mod } = moduleWith({
      rows: [
        {
          key: 'agent-unreachable',
          last_attempt_at: '2026-11-29T05:10:00.000Z',
          last_result: null,
          last_error: null,
        },
      ],
    });
    const alert = await mod.readDriveAlertState();
    assert.equal(alert.reason, 'Agente non raggiungibile');
    assert.equal(alert.outcome, 'pending');
    assert.equal(alert.error, null);
  } finally {
    restore();
  }
});
