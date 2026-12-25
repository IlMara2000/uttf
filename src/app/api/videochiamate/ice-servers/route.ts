import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Server ICE per le videochiamate.
 *
 * Il client chiede qui gli `iceServers` prima di aprire le RTCPeerConnection.
 * Con `CLOUDFLARE_TURN_KEY_ID` e `CLOUDFLARE_TURN_API_TOKEN` (solo lato server)
 * si chiedono a Cloudflare Realtime credenziali TURN a scadenza; senza env o se
 * Cloudflare non risponde si torna ai soli STUN. I token non escono mai.
 */

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

const STUN_FALLBACK: RTCIceServer[] = [
  {
    urls: [
      'stun:stun.l.google.com:19302',
      'stun:stun1.l.google.com:19302',
      'stun:stun.cloudflare.com:3478',
    ],
  },
];

/** Vita delle credenziali TURN: più lunga di una chiamata normale, non infinita. */
const TURN_TTL_SECONDS = 3600;
const UPSTREAM_TIMEOUT_MS = 3000;
const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60_000;
const rateHits = new Map<string, { count: number; resetAt: number }>();

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = rateHits.get(ip);
  if (!entry || entry.resetAt <= now) {
    if (rateHits.size > 5000) rateHits.clear();
    rateHits.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_LIMIT;
}

/**
 * La risposta Cloudflare può avere `iceServers` come array (endpoint attuale
 * `generate-ice-servers`) oppure come singolo oggetto (endpoint vecchio): qui
 * diventa sempre un array di RTCIceServer validi.
 */
export function normalizeIceServers(raw: unknown): RTCIceServer[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [];
  const out: RTCIceServer[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const { urls, username, credential } = item as Record<string, unknown>;
    const validUrls = (Array.isArray(urls) ? urls : [urls]).filter(
      (u): u is string => typeof u === 'string' && u.length > 0,
    );
    if (validUrls.length === 0) continue;
    const server: RTCIceServer = { urls: validUrls };
    if (typeof username === 'string' && username) server.username = username;
    if (typeof credential === 'string' && credential) server.credential = credential;
    out.push(server);
  }
  return out;
}

function stunBody(source: string) {
  return { iceServers: STUN_FALLBACK, turnConfigured: false, source };
}

export async function GET(request: Request) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (rateLimited(ip)) {
    return NextResponse.json(stunBody('rate_limited'), { status: 429, headers: NO_STORE });
  }

  const keyId = process.env.CLOUDFLARE_TURN_KEY_ID;
  const token = process.env.CLOUDFLARE_TURN_API_TOKEN;
  if (!keyId || !token) {
    return NextResponse.json(stunBody('stun'), { headers: NO_STORE });
  }

  try {
    const res = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ttl: TURN_TTL_SECONDS }),
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        cache: 'no-store',
      },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { iceServers?: unknown };
    const iceServers = normalizeIceServers(data?.iceServers);
    if (!iceServers.some((s) => s.username && s.credential)) {
      throw new Error('Nessun server TURN nella risposta');
    }
    return NextResponse.json(
      { iceServers, turnConfigured: true, source: 'cloudflare', ttlSeconds: TURN_TTL_SECONDS },
      { headers: NO_STORE },
    );
  } catch (e) {
    // Solo il motivo breve, mai token o credenziali.
    console.error(
      '[videochiamate/ice-servers] Cloudflare TURN non disponibile:',
      e instanceof Error ? e.message : 'errore',
    );
    return NextResponse.json(stunBody('stun_fallback'), { headers: NO_STORE });
  }
}
