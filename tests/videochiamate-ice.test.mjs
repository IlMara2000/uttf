import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load() {
  const exports = {};
  const code = ts.transpileModule(
    fs.readFileSync(new URL('../src/app/api/videochiamate/ice-servers/route.ts', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  const nextMock = { NextResponse: { json: (value, init) => Response.json(value, init) } };
  vm.runInNewContext(code, {
    exports,
    require: (name) => {
      if (name === 'next/server') return nextMock;
      throw new Error('Unexpected dependency: ' + name);
    },
    Request,
    Response,
    URL,
    AbortSignal,
    Date,
    Map,
    Promise,
    Error,
    encodeURIComponent,
    fetch: (...args) => globalThis.fetch(...args),
    process,
    console: { error() {} },
  });
  return exports;
}

const route = load();
const savedFetch = globalThis.fetch;

function request(ip = 'test-ip') {
  return new Request('https://local/api/videochiamate/ice-servers', {
    headers: { 'x-forwarded-for': ip },
  });
}

function setEnv(keyId, token) {
  if (keyId === undefined) delete process.env.CLOUDFLARE_TURN_KEY_ID;
  else process.env.CLOUDFLARE_TURN_KEY_ID = keyId;
  if (token === undefined) delete process.env.CLOUDFLARE_TURN_API_TOKEN;
  else process.env.CLOUDFLARE_TURN_API_TOKEN = token;
}

test.after(() => {
  globalThis.fetch = savedFetch;
  setEnv(undefined, undefined);
});

test('senza env Cloudflare restituisce solo STUN e turnConfigured=false', async () => {
  setEnv(undefined, undefined);
  globalThis.fetch = async () => {
    throw new Error('non deve chiamare Cloudflare');
  };
  const res = await route.GET(request('ip-no-env'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  assert.equal(body.turnConfigured, false);
  assert.ok(body.iceServers.some((s) => JSON.stringify(s.urls).includes('stun:')));
  assert.ok(!JSON.stringify(body).includes('credential'));
  assert.ok(!JSON.stringify(body).includes('CLOUDFLARE'));
});

test('con env Cloudflare chiede credenziali a scadenza e normalizza iceServers array', async () => {
  setEnv('key-id-test', 'secret-token-test');
  let calledUrl = '';
  let calledInit = null;
  globalThis.fetch = async (url, init) => {
    calledUrl = String(url);
    calledInit = init;
    return new Response(
      JSON.stringify({
        iceServers: [
          { urls: ['stun:stun.cloudflare.com:3478'] },
          {
            urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'],
            username: 'user-opaque',
            credential: 'cred-opaque',
          },
        ],
      }),
      { status: 201, headers: { 'Content-Type': 'application/json' } },
    );
  };
  const res = await route.GET(request('ip-cf-ok'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  assert.equal(body.turnConfigured, true);
  assert.equal(body.source, 'cloudflare');
  assert.deepEqual(body.iceServers.map((s) => typeof s), ['object', 'object']);
  assert.equal(body.iceServers[1].credential, 'cred-opaque');
  assert.ok(calledUrl.includes('/v1/turn/keys/key-id-test/credentials/generate-ice-servers'));
  assert.equal(calledInit.method, 'POST');
  assert.equal(calledInit.headers.Authorization, 'Bearer secret-token-test');
  const sent = JSON.parse(calledInit.body);
  assert.ok(sent.ttl > 0 && sent.ttl <= 86400);
  assert.ok(!JSON.stringify(body).includes('secret-token-test'));
});

test('forma vecchia iceServers oggetto singolo diventa array', async () => {
  setEnv('key-id-test', 'secret-token-test');
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        iceServers: {
          urls: 'turn:turn.cloudflare.com:3478?transport=udp',
          username: 'u',
          credential: 'c',
        },
      }),
      { status: 201, headers: { 'Content-Type': 'application/json' } },
    );
  const res = await route.GET(request('ip-cf-object'));
  const body = await res.json();
  assert.equal(body.turnConfigured, true);
  assert.equal(Array.isArray(body.iceServers), true);
  assert.deepEqual(body.iceServers[0].urls, ['turn:turn.cloudflare.com:3478?transport=udp']);
});

test('Cloudflare in errore torna sugli STUN senza segreti', async () => {
  setEnv('key-id-test', 'secret-token-test');
  globalThis.fetch = async () => new Response('errore', { status: 500 });
  const res = await route.GET(request('ip-cf-fail'));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.turnConfigured, false);
  assert.equal(body.source, 'stun_fallback');
  assert.ok(body.iceServers.every((s) => !s.credential));
});

test('rate limit per IP risponde 429 con STUN di riserva', async () => {
  setEnv(undefined, undefined);
  for (let i = 0; i < 60; i++) {
    const ok = await route.GET(request('ip-rate'));
    assert.equal(ok.status, 200);
  }
  const limited = await route.GET(request('ip-rate'));
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).turnConfigured, false);
});
