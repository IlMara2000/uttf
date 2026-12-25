'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/errors';
import { randomId } from '@/lib/videochiamate';
import { setCallNoteStatus } from '@/lib/call-note-status';
import { extensionFor, prepareUpload } from '@/lib/compress-media';
import {
  Mic,
  MicOff,
  Video as VideoIcon,
  VideoOff,
  MessageSquare,
  Settings,
  UserPlus,
  PhoneOff,
  X,
  Check,
} from 'lucide-react';

type Peer = {
  id: string;
  name: string;
  pc: RTCPeerConnection;
  stream: MediaStream | null;
  state: RTCPeerConnectionState;
  iceState: RTCIceConnectionState;
  createdAt: number;
  restarts: number;
  lastRestartAt: number;
  localOfferAt: number;
  lastRemoteOfferSdp: string | null;
  lastAnswerSdp: string | null;
};

type PeerDiag = {
  id: string;
  name: string;
  connection: string;
  ice: string;
  signaling: string;
  pair: string;
  sentAudio: number;
  sentVideo: number;
  recvAudio: number;
  recvVideo: number;
  tracks: string;
  video: string;
};

function fmtBytes(n: number): string {
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)}MB`;
  if (n >= 1024) return `${Math.round(n / 1024)}KB`;
  return `${n}B`;
}

type ChatMsg = { id: string; from: string; name: string; text: string; ts: number };

type SignalPayload =
  | { type: 'offer' | 'answer'; from: string; to: string; name?: string; sdp: RTCSessionDescriptionInit }
  | { type: 'ice'; from: string; to: string; name?: string; candidate: RTCIceCandidateInit };

type Props = {
  roomId: string;
  userId: string;
  userEmail: string | null;
  /** Nome scelto in /videochiamate/accesso (ospiti senza account). */
  userName?: string | null;
};

// STUN basta quando le due reti si vedono; dietro NAT simmetrici (reti mobili,
// aziendali) serve il relay TURN. Gli iceServers arrivano da
// /api/videochiamate/ice-servers (Cloudflare TURN a scadenza lato server);
// NEXT_PUBLIC_TURN_URL/USERNAME/CREDENTIAL restano compatibili se già impostate.
const STUN_SERVERS: RTCIceServer[] = [
  {
    urls: [
      'stun:stun.l.google.com:19302',
      'stun:stun1.l.google.com:19302',
      'stun:stun.cloudflare.com:3478',
    ],
  },
];

const TURN_URLS = (process.env.NEXT_PUBLIC_TURN_URL ?? '')
  .split(',')
  .map((u) => u.trim())
  .filter(Boolean);

const ENV_TURN: RTCIceServer | null = TURN_URLS.length
  ? {
      urls: TURN_URLS,
      username: process.env.NEXT_PUBLIC_TURN_USERNAME,
      credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL,
    }
  : null;

type IceConfig = { iceServers: RTCIceServer[]; turnConfigured: boolean };
type IceResponse = { iceServers?: RTCIceServer[]; turnConfigured?: boolean };

const ICE_FETCH_TIMEOUT_MS = 3000;
const ICE_CACHE_MS = 5 * 60 * 1000;
let iceCache: { at: number; value: IceConfig } | null = null;
let iceInflight: Promise<IceConfig> | null = null;

function withEnvTurn(iceServers: RTCIceServer[]): RTCIceServer[] {
  return ENV_TURN ? [...iceServers, ENV_TURN] : iceServers;
}

function abortAfter(ms: number): AbortSignal {
  const controller = new AbortController();
  window.setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

/** ICE dal server, con cache e STUN di riserva entro 3 secondi. */
function fetchIceConfig(): Promise<IceConfig> {
  if (iceCache && Date.now() - iceCache.at < ICE_CACHE_MS) return Promise.resolve(iceCache.value);
  if (iceInflight) return iceInflight;
  iceInflight = (async () => {
    try {
      const res = await fetch('/api/videochiamate/ice-servers', {
        cache: 'no-store',
        signal: abortAfter(ICE_FETCH_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as IceResponse;
      const servers = Array.isArray(data.iceServers) && data.iceServers.length > 0 ? data.iceServers : STUN_SERVERS;
      const value: IceConfig = {
        iceServers: withEnvTurn(servers),
        turnConfigured: Boolean(data.turnConfigured) || Boolean(ENV_TURN),
      };
      iceCache = { at: Date.now(), value };
      return value;
    } catch {
      // Endpoint lento o giù: si chiama lo stesso, con i soli STUN.
      const value: IceConfig = { iceServers: withEnvTurn(STUN_SERVERS), turnConfigured: Boolean(ENV_TURN) };
      iceCache = { at: Date.now() - ICE_CACHE_MS + 30_000, value };
      return value;
    } finally {
      iceInflight = null;
    }
  })();
  return iceInflight;
}

/** Nel primo periodo di ICE (rete mobile lenta) non si riavvia: solo dopo, con attesa crescente. */
const ICE_START_GRACE_MS = 25000;
const WATCHDOG_BASE_MS = 8000;
const WATCHDOG_MAX_MS = 60000;
/** Su rete mobile l'ICE passa spesso da `disconnected`: si aspetta prima dell'ICE restart. */
const DISCONNECT_RESTART_MS = 8000;
/** Offerta locale senza risposta: solo dopo questo tempo si ritira. */
const OFFER_STALE_MS = 12000;

/** Riquadri video: 16:9, distanziati uguali, mai più larghi di così. */
const TILE_GAP = 8;
const MAX_TILE_W = 960;

/**
 * Dispone `count` riquadri 16:9 dentro lo spazio disponibile: prova le varie
 * colonne e tiene quella che dà il riquadro più grande, centrato e senza uscire.
 */
function tileLayout(count: number, w: number, h: number) {
  let best = { cols: 1, tileW: 0, tileH: 0 };
  if (count <= 0 || w <= 0 || h <= 0) return best;
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const maxW = (w - (cols - 1) * TILE_GAP) / cols;
    const maxH = (h - (rows - 1) * TILE_GAP) / rows;
    const tileW = Math.max(0, Math.min(maxW, (maxH * 16) / 9, MAX_TILE_W));
    if (tileW > best.tileW) best = { cols, tileW, tileH: (tileW * 9) / 16 };
  }
  return best;
}

/** Copia negli appunti con fallback per i contesti non sicuri (http). */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

/** Messaggio utile per il permesso negato, invece del solo errore tecnico del browser. */
function mediaErrorMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Permesso camera e microfono negato. Concedilo dal lucchetto accanto all’indirizzo e premi Riprova: nel frattempo resti in chiamata e puoi scrivere in chat.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Nessuna camera o microfono trovati. Collega un dispositivo e premi Riprova: nel frattempo puoi usare la chat.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Camera o microfono occupati da un’altra app. Chiudi l’altra app e premi Riprova.';
  }
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return 'Il dispositivo scelto non è disponibile. Scegli «Predefinito» nelle Impostazioni o premi Riprova.';
  }
  return `${getErrorMessage(error)} — puoi riprovare o restare in chiamata usando la chat.`;
}

/**
 * Chiede audio e video insieme. Se una delle due periferiche manca o è occupata,
 * ripiega su quella che funziona invece di lasciare la chiamata senza nulla.
 * Il permesso negato non si ripiega: l'utente ha detto no a entrambi.
 */
async function requestMedia(constraints: MediaStreamConstraints): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia(constraints);
  } catch (e) {
    const name = e instanceof DOMException ? e.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'AbortError') throw e;
    const fallback = new MediaStream();
    for (const kind of ['audio', 'video'] as const) {
      const c: MediaStreamConstraints = kind === 'audio'
        ? { audio: constraints.audio ?? true }
        : { video: constraints.video ?? true };
      try {
        const partial = await navigator.mediaDevices.getUserMedia(c);
        partial.getTracks().forEach((t) => fallback.addTrack(t));
      } catch {}
    }
    if (fallback.getTracks().length > 0) return fallback;
    throw e;
  }
}

/** Lo stop del MediaRecorder non emette sempre `stop`: oltre questo limite si esce senza allegato. */
const STOP_RECORDING_TIMEOUT_MS = 3000;

/**
 * Video remoti che il browser tiene in pausa: senza un gesto nella scheda
 * l'autoplay di un media con audio viene rifiutato e il riquadro resta fermo
 * (nessun problema visibile, ma l'altro lato non si vede né si sente).
 * Si riprova al primo tocco o tasto della scheda.
 */
const blockedVideos = new Set<HTMLVideoElement>();
let retryBound = false;
let retryBlockedVideosBound = false;
/** I listener stanno su `document` perché il gesto può arrivare ovunque nella
 *  pagina, non solo sul riquadro del video. */
function retryBlockedVideos() {
  blockedVideos.forEach((v) => {
    if (!v.isConnected) {
      blockedVideos.delete(v);
      return;
    }
    void v.play().then(() => blockedVideos.delete(v)).catch(() => {});
  });
}

function playWhenAllowed(v: HTMLVideoElement) {
  void v.play().catch(() => {
    blockedVideos.add(v);
    if (retryBound) return;
    retryBound = true;
    if (retryBlockedVideosBound) return;
    retryBlockedVideosBound = true;
    document.addEventListener('pointerdown', retryBlockedVideos, true);
    document.addEventListener('keydown', retryBlockedVideos, true);
  });
}

/** Toglie il retry autoplay dei video remoti: chiamato allo smontaggio della
 *  stanza e riarmato al montaggio di una successiva. */
export function detachRetryBlockedVideos() {
  if (!retryBlockedVideosBound) return;
  document.removeEventListener('pointerdown', retryBlockedVideos, true);
  document.removeEventListener('keydown', retryBlockedVideos, true);
  retryBlockedVideosBound = false;
}

export function attachRetryBlockedVideos() {
  if (retryBound) {
    document.addEventListener('pointerdown', retryBlockedVideos, true);
    document.addEventListener('keydown', retryBlockedVideos, true);
    retryBlockedVideosBound = true;
  }
}

export default function VideoCallRoom({ roomId, userId, userEmail, userName = null }: Props) {
  const router = useRouter();
  const myName0 = userName || (userEmail ? userEmail.split('@')[0] : 'Utente');
  /**
   * Identità di rete di questa scheda/dispositivo. Non è `userId`: due schede
   * dello stesso account condividono la sessione Supabase, quindi con la chiave
   * `userId` la presence collide e le due schede si scartano a vicenda (nessun
   * peer, nessun audio/video). Un id per scheda fa funzionare anche quel caso.
   */
  const [selfId] = useState(() => `${userId.slice(0, 8)}-${Math.random().toString(36).slice(2, 8)}`);
  const [displayName, setDisplayName] = useState(myName0);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [peers, setPeers] = useState<Peer[]>([]);
  const peersRef = useRef<Map<string, Peer>>(new Map());
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatWidth, setChatWidth] = useState(320);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [devices, setDevices] = useState<{ audio: MediaDeviceInfo[]; video: MediaDeviceInfo[] }>({ audio: [], video: [] });
  const [selectedMic, setSelectedMic] = useState('');
  const [selectedCam, setSelectedCam] = useState('');
  const [micVolume, setMicVolume] = useState(1);
  const [callVolume, setCallVolume] = useState(1);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [copyNotice, setCopyNotice] = useState('');
  const [manualLink, setManualLink] = useState('');
  const copyTimerRef = useRef<number | null>(null);
  const [status, setStatus] = useState('Connessione…');
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaRequesting, setMediaRequesting] = useState(false);
  const mediaRequestRef = useRef(false);
  const [recording, setRecording] = useState(false);
  const [saving, setSaving] = useState(false);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rawAudioTrackRef = useRef<MediaStreamTrack | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordedMimeRef = useRef<string>('video/webm');
  const compositeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const iceQueuesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  /** Stream remoto per peer: uno solo per peer, così audio e video non si sovrascrivono. */
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  /** Peer con una rinegoziazione in coda: evita offerte doppie mentre si aspetta. */
  const pendingOffersRef = useRef<Set<string>>(new Set());
  /** Riprova del gain al primo gesto, quando l'AudioContext è rimasto sospeso. */
  const micRetryRef = useRef<(() => void) | null>(null);
  const [micRetryTick, setMicRetryTick] = useState(0);
  /** `micOn` in un ref: al momento del rebuild lo stato React può essere già più avanti. */
  const micOnRef = useRef(true);
  const camOnRef = useRef(true);
  /** Timer di watchdog per peer: offerta persa o ICE da riavviare. */
  const connectTimersRef = useRef<Map<string, number>>(new Map());
  /** AudioContext dedicato alla registrazione, separato da quello del gain del microfono. */
  const recCtxRef = useRef<AudioContext | null>(null);
  /** Area video: se cambia misura (chat, banner, rotazione) i riquadri si ridimensionano. */
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  /** ICE scaricati dal server prima di aprire i peer. */
  const iceConfigRef = useRef<IceConfig>({ iceServers: withEnvTurn(STUN_SERVERS), turnConfigured: Boolean(ENV_TURN) });
  const [turnConfigured, setTurnConfigured] = useState(Boolean(ENV_TURN));
  /** Autoplay con audio bloccato (iOS): mostra il bottone sul tile. */
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const [diag, setDiag] = useState<PeerDiag[]>([]);

  // store displayName in ref for channel track
  const nameRef = useRef(displayName);
  useEffect(() => { nameRef.current = displayName; }, [displayName]);

  const sendSignal = useCallback((payload: SignalPayload) => {
    const channel = channelRef.current;
    if (!channel) return;
    try {
      void Promise.resolve(channel.send({ type: 'broadcast', event: 'signal', payload })).catch((e) => {
        console.warn('Invio segnale fallito', e);
      });
    } catch (e) {
      console.warn('Invio segnale fallito', e);
    }
  }, []);

  /** Prova a togliere il muto; se il browser lo rifiuta (autoplay iOS) resta muto e mostra il bottone. */
  const attemptUnmute = useCallback((v: HTMLVideoElement) => {
    if (!v.isConnected) return;
    v.muted = false;
    const p = v.play();
    if (!p) { setAudioBlocked(false); return; }
    void p.then(() => {
      const anyMuted = Array.from(remoteVideoRefs.current.values()).some((x) => x.isConnected && x.muted);
      setAudioBlocked(anyMuted);
    }).catch(() => {
      v.muted = true;
      playWhenAllowed(v);
      setAudioBlocked(true);
    });
  }, []);

  /** Aggancia lo stream remoto: parte muto per mostrare subito i frame, poi tenta l'audio. */
  const attachRemoteVideo = useCallback((v: HTMLVideoElement, stream: MediaStream) => {
    if (v.srcObject !== stream) {
      v.srcObject = stream;
      v.muted = true;
      v.dataset.audioTried = '';
      playWhenAllowed(v);
      // Tracce remote: al primo sblocco si riprova l'audio.
      stream.getTracks().forEach((t) => {
        if (t.kind !== 'audio') return;
        t.onunmute = () => {
          v.dataset.audioTried = '1';
          if (v.isConnected) attemptUnmute(v);
        };
        t.onmute = () => {};
      });
    }
    // Il primo tentativo parte solo quando il video è nel DOM (prima isConnected è falso).
    if (!v.isConnected || v.dataset.audioTried === '1') return;
    v.dataset.audioTried = '1';
    attemptUnmute(v);
  }, [attemptUnmute]);

  /** Gesto utente: play e unmute di tutti i video remoti. */
  const activateAudio = useCallback(() => {
    const vids = Array.from(remoteVideoRefs.current.values()).filter((v) => v.isConnected);
    if (vids.length === 0) { setAudioBlocked(false); return; }
    let remaining = vids.length;
    let blocked = false;
    vids.forEach((v) => {
      v.muted = false;
      void v.play().then(() => {
        remaining -= 1;
        if (remaining === 0) setAudioBlocked(blocked);
      }).catch(() => {
        remaining -= 1;
        v.muted = true;
        blocked = true;
        playWhenAllowed(v);
        if (remaining === 0) setAudioBlocked(true);
      });
    });
  }, []);

  const handleRemoteStream = useCallback((peerId: string, stream: MediaStream) => {
    const peer = peersRef.current.get(peerId);
    if (peer) {
      peer.stream = stream;
      peersRef.current.set(peerId, peer);
      setPeers(Array.from(peersRef.current.values()));
    }
    const v = remoteVideoRefs.current.get(peerId);
    if (v) attachRemoteVideo(v, stream);
  }, [attachRemoteVideo]);

  /**
   * Manda un'offerta di rinegoziazione: subito se la connessione è stabile,
   * altrimenti al primo `stable` utile, perché un'offerta creata durante
   * un'altra trattativa verrebbe rifiutata e persa. Una sola offerta per peer
   * alla volta: due rinegoziazioni si incrociano con la risposta dell'altro lato.
   */
  const renegotiate = useCallback((peer: Peer, iceRestart = false) => {
    const pc = peer.pc;
    if (pc.signalingState === 'closed') return;
    if (pendingOffersRef.current.has(peer.id)) return;
    pendingOffersRef.current.add(peer.id);

    const sendOffer = async () => {
      try {
        const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
        await pc.setLocalDescription(offer);
        peer.localOfferAt = Date.now();
        sendSignal({ type: 'offer', from: selfId, to: peer.id, sdp: offer, name: nameRef.current });
      } catch (e) {
        console.warn('Rinegoziazione delle tracce locali fallita', e);
      } finally {
        pendingOffersRef.current.delete(peer.id);
      }
    };

    if (pc.signalingState === 'stable') {
      void sendOffer();
      return;
    }
    const flush = () => {
      if (pc.signalingState !== 'stable') return;
      pc.removeEventListener('signalingstatechange', flush);
      void sendOffer();
    };
    pc.addEventListener('signalingstatechange', flush);
  }, [selfId, sendSignal]);

  const clearConnectTimer = useCallback((peerId: string) => {
    const t = connectTimersRef.current.get(peerId);
    if (t !== undefined) {
      window.clearTimeout(t);
      connectTimersRef.current.delete(peerId);
    }
  }, []);

  /**
   * Watchdog con attesa crescente. Nei primi 25s non fa ICE restart (su rete
   * mobile il checking può essere lento): riavvia solo su failed o disconnected
   * prolungato, e solo il lato con id più alto.
   */
  const scheduleConnectWatchdog = useCallback((peerId: string) => {
    const schedule = () => {
      clearConnectTimer(peerId);
      const peer = peersRef.current.get(peerId);
      if (!peer) return;
      const age = Date.now() - peer.createdAt;
      const backoff = Math.min(WATCHDOG_MAX_MS, WATCHDOG_BASE_MS * 2 ** Math.min(peer.restarts, 4));
      const wait = age < ICE_START_GRACE_MS ? Math.min(backoff, ICE_START_GRACE_MS - age + 1000) : backoff;
      const timer = window.setTimeout(async () => {
        connectTimersRef.current.delete(peerId);
        const p = peersRef.current.get(peerId);
        if (!p) return;
        const pc = p.pc;
        if (pc.connectionState === 'closed') return;
        if (pc.connectionState === 'connected' && pc.signalingState === 'stable') return;
        const now = Date.now();
        // Offerta rimasta senza risposta: si ritira solo se è vecchia, poi si rimanda.
        if (pc.signalingState === 'have-local-offer') {
          if (p.localOfferAt > 0 && now - p.localOfferAt > OFFER_STALE_MS) {
            try { await pc.setLocalDescription({ type: 'rollback' } as RTCSessionDescriptionInit); } catch {}
            p.localOfferAt = 0;
            const after = pc.signalingState as RTCSignalingState;
            if (after === 'stable' && selfId > peerId) {
              renegotiate(p, Boolean(pc.remoteDescription) && p.restarts > 0);
            }
          }
          schedule();
          return;
        }
        if (pc.signalingState !== 'stable') { schedule(); return; }
        // Niente restart nel primo periodo, né dal lato con id più basso.
        if (selfId > peerId && now - p.lastRestartAt >= ICE_START_GRACE_MS) {
          const stuck = pc.connectionState === 'failed'
            || pc.connectionState === 'disconnected'
            || pc.iceConnectionState === 'failed'
            || pc.iceConnectionState === 'disconnected'
            // Checking/new fermi oltre il doppio del periodo: la connessione non è
            // mai partita, si tenta un restart (con attesa crescente).
            || ((pc.iceConnectionState === 'checking' || pc.iceConnectionState === 'new')
              && now - p.createdAt > ICE_START_GRACE_MS * 2);
          if (stuck) {
            p.restarts += 1;
            p.lastRestartAt = now;
            p.localOfferAt = 0;
            pc.restartIce();
            renegotiate(p, true);
          }
        }
        schedule();
      }, wait);
      connectTimersRef.current.set(peerId, timer);
    };
    schedule();
  }, [selfId, clearConnectTimer, renegotiate]);

  const createPeerConnection = useCallback(async (peerId: string, peerName: string) => {
    // Configurazione ICE (con TURN a scadenza) scaricata prima di aprire il peer.
    let cfg = iceConfigRef.current;
    try {
      cfg = await fetchIceConfig();
      iceConfigRef.current = cfg;
      setTurnConfigured(cfg.turnConfigured);
    } catch {}
    const existing = peersRef.current.get(peerId);
    if (existing) return existing.pc;
    const pc = new RTCPeerConnection({ iceServers: cfg.iceServers });
    const now = Date.now();
    const peer: Peer = {
      id: peerId,
      name: peerName,
      pc,
      stream: null,
      state: pc.connectionState,
      iceState: pc.iceConnectionState,
      createdAt: now,
      restarts: 0,
      lastRestartAt: now,
      localOfferAt: 0,
      lastRemoteOfferSdp: null,
      lastAnswerSdp: null,
    };
    peersRef.current.set(peerId, peer);

    pc.onicecandidate = (e) => {
      if (e.candidate) sendSignal({ type: 'ice', from: selfId, to: peerId, candidate: e.candidate });
    };
    pc.oniceconnectionstatechange = () => {
      const current = peersRef.current.get(peerId);
      if (!current || current.pc !== pc) return;
      current.iceState = pc.iceConnectionState;
    };
    pc.ontrack = (e) => {
      // Le tracce rinegoziate dopo un permesso concesso possono arrivare in
      // eventi separati e senza stream id condiviso. Se sostituissimo ogni
      // volta lo stream, l'ultima traccia (di solito il video) cancellerebbe
      // l'audio dall'elemento <video>. Teniamo quindi uno stream per peer e
      // ci aggiungiamo le tracce man mano.
      // Lo stream vive in un ref per peer: se lo leggessimo da `peer.stream`,
      // una ricostruzione del peer (o due eventi nello stesso giro) ripartirebbe
      // da uno stream nuovo e la traccia arrivata prima sparirebbe dall'elemento.
      let stream = remoteStreamsRef.current.get(peerId);
      if (!stream) {
        stream = e.streams[0] ?? new MediaStream();
        remoteStreamsRef.current.set(peerId, stream);
      }
      const sameKind = stream.getTracks().find((t) => t.kind === e.track.kind && t.id !== e.track.id);
      if (sameKind) stream.removeTrack(sameKind);
      if (!stream.getTracks().some((t) => t.id === e.track.id)) stream.addTrack(e.track);
      handleRemoteStream(peerId, stream);
    };
    const onState = () => {
      const current = peersRef.current.get(peerId);
      if (!current || current.pc !== pc) return;
      current.state = pc.connectionState;
      current.iceState = pc.iceConnectionState;
      setPeers(Array.from(peersRef.current.values()));
      if (pc.connectionState === 'connected') {
        clearConnectTimer(peerId);
        return;
      }
      if (pc.connectionState !== 'failed' && pc.connectionState !== 'disconnected') return;
      // Solo il lato con id più alto rilancia, così le due offerte non si incrociano.
      if (selfId <= peerId) return;
      if (pc.signalingState !== 'stable') return;
      clearConnectTimer(peerId);
      // Si aspetta la fine del periodo di grazia più il tempo di disconnected:
      // un ICE restart durante checking/new farebbe ripartire la trattativa da zero.
      const graceLeft = Math.max(0, ICE_START_GRACE_MS - (Date.now() - current.lastRestartAt));
      const timer = window.setTimeout(() => {
        connectTimersRef.current.delete(peerId);
        const p = peersRef.current.get(peerId);
        if (!p || p.pc !== pc) return;
        if (pc.connectionState !== 'disconnected' && pc.connectionState !== 'failed') return;
        if (pc.signalingState !== 'stable' || Date.now() - p.lastRestartAt < ICE_START_GRACE_MS) {
          scheduleConnectWatchdog(peerId);
          return;
        }
        p.restarts += 1;
        p.lastRestartAt = Date.now();
        p.localOfferAt = 0;
        pc.restartIce();
        renegotiate(p, true);
        // Se anche questa offerta si perde, il watchdog riprova.
        scheduleConnectWatchdog(peerId);
      }, graceLeft + DISCONNECT_RESTART_MS);
      connectTimersRef.current.set(peerId, timer);
    };
    pc.onconnectionstatechange = onState;

    // add local tracks
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => pc.addTrack(t, localStreamRef.current!));
    } else {
      // Nessun permesso (o nessun dispositivo): le m-line audio/video vengono
      // negoziate lo stesso, così quando l'ospite concede il permesso basta
      // agganciare le tracce senza ricostruire la stanza.
      pc.addTransceiver('audio', { direction: 'sendrecv' });
      pc.addTransceiver('video', { direction: 'sendrecv' });
    }

    scheduleConnectWatchdog(peerId);
    return pc;
  }, [selfId, handleRemoteStream, sendSignal, renegotiate, clearConnectTimer, scheduleConnectWatchdog]);

  const handleSignal = useCallback(async (payload: SignalPayload) => {
    if (payload.to !== selfId) return;
    const from = payload.from;
    const peerName = payload.name || 'Utente';

    try {
    if (payload.type === 'offer') {
      let peer = peersRef.current.get(from);
      if (!peer) {
        await createPeerConnection(from, peerName);
        peer = peersRef.current.get(from);
        if (!peer) return;
      } else if (payload.name) {
        peer.name = payload.name;
      }
      const pc = peer.pc;
      const offerSdp = payload.sdp?.sdp ?? '';
      // Offerta identica a quella già applicata (la nostra risposta si è persa):
      // si rimanda l'ultima risposta senza rifare la trattativa.
      if (offerSdp && peer.lastRemoteOfferSdp === offerSdp && peer.lastAnswerSdp && pc.signalingState === 'stable') {
        sendSignal({ type: 'answer', from: selfId, to: from, sdp: { type: 'answer', sdp: peer.lastAnswerSdp }, name: nameRef.current });
        return;
      }
      // Glare / stato instabile: se ho un'offerta locale in corso, la ritiro
      // prima di applicare l'offerta remota, così setRemoteDescription non fallisce.
      if (pc.signalingState === 'have-local-offer') {
        try { await pc.setLocalDescription({ type: 'rollback' } as RTCSessionDescriptionInit); } catch {}
      }
      await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      // drain queued ICE candidates
      const q = iceQueuesRef.current.get(from) || [];
      for (const c of q) { try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch {} }
      iceQueuesRef.current.set(from, []);
      if (localStreamRef.current && pc.getSenders().length === 0) {
        localStreamRef.current.getTracks().forEach((t) => pc.addTrack(t, localStreamRef.current!));
      }
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      peer.lastRemoteOfferSdp = offerSdp || null;
      peer.lastAnswerSdp = answer.sdp ?? null;
      peer.localOfferAt = 0;
      sendSignal({ type: 'answer', from: selfId, to: from, sdp: answer, name: nameRef.current });
      setPeers(Array.from(peersRef.current.values()));
    } else if (payload.type === 'answer') {
      const peer = peersRef.current.get(from);
      if (peer) {
        const pc = peer.pc;
        if (payload.name) { peer.name = payload.name; }
        if (pc.signalingState === 'have-local-offer') {
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          peer.localOfferAt = 0;
          const q = iceQueuesRef.current.get(from) || [];
          for (const c of q) { try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch {} }
          iceQueuesRef.current.set(from, []);
        }
        setPeers(Array.from(peersRef.current.values()));
      }
    } else if (payload.type === 'ice') {
      if (!payload.candidate) return;
      const peer = peersRef.current.get(from);
      // I candidati possono arrivare prima dell'offerta: si mettono in coda,
      // altrimenti alcuni collegamenti non partono mai (audio/video assenti).
      if (peer && peer.pc.remoteDescription) {
        try { await peer.pc.addIceCandidate(new RTCIceCandidate(payload.candidate)); } catch {}
      } else {
        const q = iceQueuesRef.current.get(from) || [];
        q.push(payload.candidate);
        iceQueuesRef.current.set(from, q);
      }
    }
    } catch (e) {
      console.warn('Gestione segnale fallita', e);
    }
  }, [selfId, createPeerConnection, sendSignal]);

  /** Tracce concesse dopo il collegamento: agganciale ai peer già presenti e rinegozia. */
  const attachLocalTracks = useCallback(async (stream: MediaStream) => {
    for (const peer of Array.from(peersRef.current.values())) {
      const pc = peer.pc;
      let needsOffer = false;
      for (const track of stream.getTracks()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === track.kind);
        if (sender) {
          await sender.replaceTrack(track).catch(() => {});
          continue;
        }
        const transceiver = pc
          .getTransceivers()
          .find((t) => t.receiver?.track?.kind === track.kind && !t.sender.track);
        if (transceiver) {
          await transceiver.sender.replaceTrack(track).catch(() => {});
          try { transceiver.direction = 'sendrecv'; } catch {}
          needsOffer = true;
        } else {
          pc.addTrack(track, stream);
          needsOffer = true;
        }
      }
      if (needsOffer) {
        renegotiate(peer);
        // Anche se a offrire è il lato con id più basso, se l'offerta si perde
        // il watchdog la rimanda.
        scheduleConnectWatchdog(peer.id);
      }
    }
  }, [renegotiate, scheduleConnectWatchdog]);

  /** Chiede camera e microfono; richiamabile con «Riprova» dopo un permesso negato. */
  const requestLocalMedia = useCallback(async () => {
    if (mediaRequestRef.current) return;
    if (!window.isSecureContext) {
      setMediaError('Questa pagina non è in HTTPS: il browser non concede camera e microfono. Apri il link che inizia con https:// e premi Riprova. Nel frattempo resti in chiamata e puoi usare la chat.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError('Questo browser non concede camera e microfono a questa pagina. Puoi restare in chiamata e usare la chat.');
      return;
    }
    mediaRequestRef.current = true;
    setMediaRequesting(true);
    setMediaError(null);
    try {
      const stream = await requestMedia({ audio: true, video: true });
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = stream;
      rawAudioTrackRef.current = stream.getAudioTracks()[0] ?? null;
      setLocalStream(stream);
      micOnRef.current = true;
      setMicOn(true);
      camOnRef.current = true;
      setCamOn(true);
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      // devices
      try {
        const devs = await navigator.mediaDevices.enumerateDevices();
        setDevices({
          audio: devs.filter((d) => d.kind === 'audioinput'),
          video: devs.filter((d) => d.kind === 'videoinput'),
        });
      } catch {}
      await attachLocalTracks(stream);
    } catch (e) {
      setMediaError(mediaErrorMessage(e));
    } finally {
      mediaRequestRef.current = false;
      setMediaRequesting(false);
    }
  }, [attachLocalTracks]);

  // Camera e microfono non bloccano più l'ingresso in stanza: senza permesso si
  // resta in chiamata (chat e presence) e si riprova dal banner in alto.
  useEffect(() => {
    const timer = setTimeout(() => void requestLocalMedia(), 0);
    return () => {
      clearTimeout(timer);
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // setup channel
  useEffect(() => {
    const channel = supabase.channel(`call:${roomId}`, { config: { presence: { key: selfId } } });
    channelRef.current = channel;

    channel.on('presence', { event: 'sync' }, async () => {
      const state = channel.presenceState() as Record<string, { id?: string; name?: string }[]>;
      const presentIds = new Set(Object.keys(state));
      // remove left
      for (const [pid] of peersRef.current) {
        if (!presentIds.has(pid)) {
          const p = peersRef.current.get(pid);
          p?.pc.close();
          peersRef.current.delete(pid);
          remoteStreamsRef.current.delete(pid);
          remoteVideoRefs.current.delete(pid);
          pendingOffersRef.current.delete(pid);
          iceQueuesRef.current.delete(pid);
          clearConnectTimer(pid);
          setPeers(Array.from(peersRef.current.values()));
        }
      }
      // for each present peer
      for (const pid of presentIds) {
        if (pid === selfId) continue;
        const info = state[pid]?.[0];
        const pname = info?.name || 'Utente';
        if (!peersRef.current.has(pid)) {
          // I am the higher id -> I offer
          if (selfId > pid) {
            await createPeerConnection(pid, pname);
            if (channelRef.current !== channel) return;
            const created = peersRef.current.get(pid);
            if (created && created.pc.signalingState === 'stable' && !created.pc.localDescription) {
              renegotiate(created);
            }
          }
          // else wait for their offer
        } else {
          // update name
          const p = peersRef.current.get(pid)!;
          p.name = pname;
          peersRef.current.set(pid, p);
          setPeers(Array.from(peersRef.current.values()));
        }
      }
    });

    channel.on('broadcast', { event: 'signal' }, ({ payload }) => {
      handleSignal(payload);
    });

    channel.on('broadcast', { event: 'chat' }, ({ payload }) => {
      if (payload.from === selfId) return;
      setMessages((prev) => [...prev, payload as ChatMsg]);
    });

    channel.subscribe(async (s) => {
      if (s === 'SUBSCRIBED') {
        await channel.track({ id: selfId, name: nameRef.current });
        setStatus('In chiamata');
      } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') {
        setStatus('Riconnessione…');
      }
    });

    return () => {
      channel.unsubscribe();
      channelRef.current = null;
    };
  }, [roomId, selfId, createPeerConnection, handleSignal, sendSignal, renegotiate, clearConnectTimer]);

  // local video element
  useEffect(() => {
    if (localVideoRef.current && localStream) localVideoRef.current.srcObject = localStream;
  }, [localStream]);

  // remote video elements attach
  useEffect(() => {
    peers.forEach((p) => {
      const v = remoteVideoRefs.current.get(p.id);
      if (v && p.stream) attachRemoteVideo(v, p.stream);
    });
  }, [peers, attachRemoteVideo]);

  // misura dell'area video per disporre i riquadri dentro lo spazio
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = (width: number, height: number) =>
      setStage((prev) => (prev.w === width && prev.h === height ? prev : { w: width, h: height }));
    const rect = el.getBoundingClientRect();
    measure(Math.round(rect.width), Math.round(rect.height));
    const ro = new ResizeObserver(([entry]) => {
      measure(Math.round(entry.contentRect.width), Math.round(entry.contentRect.height));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ICE dal server: scaricati subito, così i peer nascono già con TURN a scadenza.
  useEffect(() => {
    let alive = true;
    void fetchIceConfig().then((cfg) => {
      if (!alive) return;
      iceConfigRef.current = cfg;
      setTurnConfigured(cfg.turnConfigured);
    });
    return () => { alive = false; };
  }, []);

  // Diagnostica in stanza: aggiornata ogni secondo mentre il pannello è aperto.
  useEffect(() => {
    if (!diagOpen) return;
    let cancelled = false;
    const tick = async () => {
      const rows: PeerDiag[] = [];
      for (const p of Array.from(peersRef.current.values())) {
        const pc = p.pc;
        let pair = '—';
        let sentAudio = 0;
        let sentVideo = 0;
        let recvAudio = 0;
        let recvVideo = 0;
        try {
          const stats = await pc.getStats();
          const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
          let selectedId: string | null = null;
          const candidates = new Map<string, Record<string, unknown>>();
          const pairs: Record<string, unknown>[] = [];
          stats.forEach((report) => {
            const s = report as unknown as Record<string, unknown>;
            const type = String(s.type ?? '');
            if (type === 'transport' && typeof s.selectedCandidatePairId === 'string') {
              selectedId = s.selectedCandidatePairId;
            }
            if (type === 'candidate-pair') pairs.push(s);
            if (type === 'local-candidate' || type === 'remote-candidate') {
              candidates.set(String(s.id ?? ''), s);
            }
            const kind = s.kind ?? s.mediaType;
            if (type === 'outbound-rtp') {
              if (kind === 'audio') sentAudio += num(s.bytesSent);
              else if (kind === 'video') sentVideo += num(s.bytesSent);
            }
            if (type === 'inbound-rtp') {
              if (kind === 'audio') recvAudio += num(s.bytesReceived);
              else if (kind === 'video') recvVideo += num(s.bytesReceived);
            }
          });
          const selected = selectedId
            ? pairs.find((x) => x.id === selectedId)
            : pairs.find((x) => x.selected === true || (x.nominated === true && x.state === 'succeeded'));
          if (selected) {
            const local = candidates.get(String(selected.localCandidateId ?? ''));
            const remote = candidates.get(String(selected.remoteCandidateId ?? ''));
            pair = `${String(local?.candidateType ?? '?')}/${String(remote?.candidateType ?? '?')}`;
          }
        } catch {}
        const v = remoteVideoRefs.current.get(p.id);
        const tracks = p.stream
          ? p.stream.getTracks().map((t) => `${t.kind === 'audio' ? 'a' : 'v'}:${t.muted ? 'muto' : 'ok'}`).join(' ')
          : 'nessuna';
        rows.push({
          id: p.id,
          name: p.name,
          connection: pc.connectionState,
          ice: pc.iceConnectionState,
          signaling: pc.signalingState,
          pair,
          sentAudio,
          sentVideo,
          recvAudio,
          recvVideo,
          tracks,
          video: v
            ? `${v.paused ? 'pausa' : 'play'} rs=${v.readyState}${v.muted ? ' muto' : ''}`
            : 'nessun elemento',
        });
      }
      if (!cancelled) setDiag(rows);
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 1000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [diagOpen]);

  // mic/cam toggle
  const toggleMic = () => {
    const t = localStreamRef.current?.getAudioTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    micOnRef.current = t.enabled;
    setMicOn(t.enabled);
  };
  const toggleCam = () => {
    const t = localStreamRef.current?.getVideoTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    camOnRef.current = t.enabled;
    setCamOn(t.enabled);
  };

  /** Toglie il retry del gain, se è armato. */
  const clearMicRetry = useCallback(() => {
    const retry = micRetryRef.current;
    if (!retry) return;
    document.removeEventListener('pointerdown', retry, true);
    document.removeEventListener('keydown', retry, true);
    micRetryRef.current = null;
  }, []);

  /** Catena gain del microfono: una sola implementazione per volume e cambio dispositivo. */
  const rebuildMicTrack = useCallback((gainValue: number) => {
    const raw = rawAudioTrackRef.current;
    const ls = localStreamRef.current;
    if (!raw || !ls) return;
    /** Mette `track` al posto dell'audio corrente, in locale e verso i peer. */
    const swapMicTrack = (track: MediaStreamTrack) => {
      // `raw` resta vivo (fuori dallo stream) per poter ricostruire la catena;
      // le altre tracce audio si fermano, così non ne restano due in parallelo.
      ls.getAudioTracks().forEach((t) => { if (t !== raw) t.stop(); ls.removeTrack(t); });
      ls.addTrack(track);
      // Il mute vive sulla traccia inviata: se restasse spenta anche `raw`, ogni
      // ricostruzione successiva ripartirebbe da una sorgente muta.
      if (track !== raw) raw.enabled = true;
      track.enabled = micOnRef.current;
      peersRef.current.forEach((p) => {
        p.pc.getSenders().forEach((s) => {
          if (s.track?.kind === 'audio') void s.replaceTrack(track);
        });
      });
      setLocalStream(new MediaStream(ls.getTracks()));
      if (localVideoRef.current) localVideoRef.current.srcObject = ls;
    };
    try {
      // A volume 100% la traccia grezza esce direttamente verso i peer: niente
      // AudioContext, che su iOS parte sospeso e manderebbe silenzio.
      if (gainValue >= 0.999) {
        swapMicTrack(raw);
        clearMicRetry();
        setMediaError((prev) => (prev && prev.includes('sospeso') ? null : prev));
        return;
      }
      if (!audioCtxRef.current) audioCtxRef.current = new AudioContext();
      const ctx = audioCtxRef.current;
      // L'AudioContext può restare sospeso senza attivazione utente: in quel
      // caso la traccia dest è "live" ma non produce audio. Provo a riprenderlo,
      // senza aspettare la promise: senza un gesto `resume()` può restare appesa
      // e il controllo qui sotto non arriverebbe mai a fare da rete di sicurezza.
      if (ctx.state === 'suspended') {
        // `resume()` si risolve solo dopo un gesto: quando succede, ricostruisco
        // da qui, altrimenti il primo tocco arriverebbe prima dell'AudioContext
        // e il banner resterebbe lì fino al tocco successivo.
        void ctx.resume().then(() => setMicRetryTick((n) => n + 1)).catch(() => {});
      }
      if (ctx.state !== 'running') {
        // La traccia grezza esce lo stesso, senza regolazione del volume: meglio
        // così che mandare in chiamata un silenzio. Riprovo al primo gesto, che
        // è l'unica cosa che può sbloccare l'AudioContext.
        swapMicTrack(raw);
        setMediaError('Il browser tiene l’audio sospeso: il microfono esce senza regolazione del volume. Tocca la pagina o muovi il cursore del volume nelle Impostazioni per riattivarlo.');
        if (!micRetryRef.current) {
          const retry = () => {
            clearMicRetry();
            setMicRetryTick((n) => n + 1);
          };
          micRetryRef.current = retry;
          document.addEventListener('pointerdown', retry, true);
          document.addEventListener('keydown', retry, true);
        }
        return;
      }
      const src = ctx.createMediaStreamSource(new MediaStream([raw]));
      const gain = ctx.createGain();
      gain.gain.value = gainValue;
      const dest = ctx.createMediaStreamDestination();
      src.connect(gain).connect(dest);
      swapMicTrack(dest.stream.getAudioTracks()[0]);
      clearMicRetry();
      setMediaError(null);
    } catch (e) {
      console.warn('mic gain failed', e);
    }
  }, [clearMicRetry]);

  // apply device selection
  const applyDevices = async () => {
    try {
      const constraints: MediaStreamConstraints = {
        audio: selectedMic ? { deviceId: { exact: selectedMic } } : true,
        video: selectedCam ? { deviceId: { exact: selectedCam } } : true,
      };
      const newStream = await requestMedia(constraints);
      const oldStream = localStreamRef.current;
      const newAudio = newStream.getAudioTracks()[0] ?? null;
      const newVideo = newStream.getVideoTracks()[0] ?? null;
      // Il mute e la camera spenta scelti prima restano tali anche dopo il cambio.
      if (newAudio) newAudio.enabled = micOnRef.current;
      if (newVideo) newVideo.enabled = camOnRef.current;
      localStreamRef.current = newStream;
      rawAudioTrackRef.current = newAudio;
      setLocalStream(newStream);
      setMicOn(!newAudio || newAudio.enabled);
      setCamOn(!newVideo || newVideo.enabled);
      if (localVideoRef.current) localVideoRef.current.srcObject = newStream;
      // Aggancia le tracce nuove (anche ai peer nati senza permesso) prima di
      // fermare le vecchie: la trasmissione non ha un buco.
      await attachLocalTracks(newStream);
      rebuildMicTrack(micVolume);
      oldStream?.getTracks().forEach((t) => t.stop());
      setSettingsOpen(false);
    } catch (e) {
      setMediaError(mediaErrorMessage(e));
      setSettingsOpen(false);
    }
  };

  useEffect(() => {
    if (!localStream) return;
    // Fuori dal corpo dell'effetto: la ricostruzione aggiorna stati React.
    const timer = setTimeout(() => rebuildMicTrack(micVolume), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [micVolume, micRetryTick]);

  // Fuori dalla chiamata il retry non serve più: niente listener appeso.
  useEffect(() => clearMicRetry, [clearMicRetry]);

  // Retry autoplay dei video remoti: agganciato alla stanza, smontato allo
  // smontaggio e riarmato al montaggio della prossima.
  useEffect(() => attachRetryBlockedVideos, []);

  // output volume
  useEffect(() => {
    remoteVideoRefs.current.forEach((v) => { v.volume = callVolume; });
  }, [callVolume, peers]);

  // chat send
  const sendChat = () => {
    if (!chatInput.trim()) return;
    const msg: ChatMsg = { id: randomId(), from: selfId, name: displayName, text: chatInput.trim(), ts: Date.now() };
    setMessages((prev) => [...prev, msg]);
    channelRef.current?.send({ type: 'broadcast', event: 'chat', payload: msg });
    setChatInput('');
  };

  // invite
  const invite = async () => {
    const url = `${window.location.origin}/videochiamate?room=${roomId}`;
    const ok = await copyText(url);
    setCopied(ok);
    setManualLink(ok ? '' : url);
    setCopyNotice(ok ? 'Link copiato negli appunti' : 'Copia automatica non riuscita: copia il link dalla finestra');
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopyNotice('');
      setCopied(false);
    }, 2600);
  };

  useEffect(() => () => {
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
  }, []);

  // recording helpers
  const startRecording = () => {
    if (!localStream) return;
    recordedChunksRef.current = [];
    // composite canvas
    const canvas = document.createElement('canvas');
    canvas.width = 1280; canvas.height = 720;
    compositeCanvasRef.current = canvas;
    const ctx = canvas.getContext('2d')!;
    const draw = () => {
      ctx.fillStyle = '#000'; ctx.fillRect(0,0,canvas.width,canvas.height);
      const vids = [localVideoRef.current, ...Array.from(remoteVideoRefs.current.values())].filter(Boolean) as HTMLVideoElement[];
      const n = vids.length || 1;
      const cols = Math.ceil(Math.sqrt(n));
      const rows = Math.ceil(n / cols);
      const w = canvas.width / cols;
      const h = canvas.height / rows;
      vids.forEach((v, i) => {
        const c = i % cols; const r = Math.floor(i / cols);
        try { ctx.drawImage(v, c*w, r*h, w, h); } catch {}
      });
      rafRef.current = requestAnimationFrame(draw);
    };
    draw();
    const canvasStream = canvas.captureStream(24);
    // audio mix: contesto separato da quello del gain del microfono, altrimenti
    // la registrazione lo chiude o lo sostituisce a metà chiamata.
    recCtxRef.current?.close().catch(() => {});
    const actx = new AudioContext();
    recCtxRef.current = actx;
    const dest = actx.createMediaStreamDestination();
    audioDestRef.current = dest;
    const addAudio = (stream: MediaStream | null) => {
      if (!stream) return;
      const track = stream.getAudioTracks()[0];
      if (!track) return;
      const ms = new MediaStream([track]);
      const src = actx.createMediaStreamSource(ms);
      src.connect(dest);
    };
    addAudio(localStream);
    peersRef.current.forEach((p) => addAudio(p.stream));
    dest.stream.getAudioTracks().forEach(t => canvasStream.addTrack(t));

    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
      ? 'video/webm;codecs=vp9,opus'
      : MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
      ? 'video/webm;codecs=vp8,opus'
      : MediaRecorder.isTypeSupported('video/mp4')
      ? 'video/mp4'
      : 'video/webm';
    recordedMimeRef.current = mime;
    const mr = new MediaRecorder(canvasStream, { mimeType: mime });
    mr.ondataavailable = (e) => { if (e.data.size > 0) recordedChunksRef.current.push(e.data); };
    mr.start(1000);
    recorderRef.current = mr;
    setRecording(true);
  };

  const stopRecording = (): Promise<Blob | null> => {
    return new Promise((resolve) => {
      const mr = recorderRef.current;
      if (!mr) { resolve(null); return; }
      mr.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: recordedMimeRef.current });
        recordedChunksRef.current = [];
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        compositeCanvasRef.current = null;
        audioDestRef.current = null;
        recCtxRef.current?.close().catch(() => {});
        recCtxRef.current = null;
        resolve(blob);
      };
      mr.stop();
      recorderRef.current = null;
      setRecording(false);
    });
  };

  // Uscita dalla stanza per navigazione (back del browser, link, smontaggio):
  // chiude tutto quello che hangUp chiude quando si preme il pulsante rosso.
  useEffect(() => {
    const timers = connectTimersRef.current;
    const peersMap = peersRef.current;
    const remoteStreams = remoteStreamsRef.current;
    const remoteVideos = remoteVideoRefs.current;
    const iceQueues = iceQueuesRef.current;
    const pendingOffers = pendingOffersRef.current;
    return () => {
      detachRetryBlockedVideos();
      clearMicRetry();
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      const mr = recorderRef.current;
      if (mr) {
        recorderRef.current = null;
        mr.onstop = null;
        mr.ondataavailable = null;
        try { if (mr.state !== 'inactive') mr.stop(); } catch {}
        recordedChunksRef.current = [];
      }
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      peersMap.forEach((p) => {
        try { p.pc.close(); } catch {}
      });
      peersMap.clear();
      remoteStreams.clear();
      remoteVideos.forEach((v) => {
        try { v.srcObject = null; } catch {}
      });
      remoteVideos.clear();
      iceQueues.clear();
      pendingOffers.clear();
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
      // L'AudioContext del gain creato durante la chiamata non esce con il componente: va chiuso a mano,
      // altrimenti un visitatore che va e viene tra stanze accumula contesti AudioContext nel singolo isolato.
      if (audioCtxRef.current) {
        void audioCtxRef.current.suspend().catch(() => {});
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      if (recCtxRef.current) {
        recCtxRef.current.close().catch(() => {});
        recCtxRef.current = null;
      }
    };
  }, [clearMicRetry]);

  const hangUp = async () => {
    // Ferma la registrazione e chiude i peer; l'overlay "Chiusura chiamata…"
    // copre solo l'attesa dello stop, poi si esce dalla stanza.
    setSaving(true);
    let blob: Blob | null = null;

    // Stop della registrazione e chiusura dei peer: se uno dei due fallisce
    // l'uscita dalla stanza deve avvenire lo stesso, altrimenti il pulsante
    // resta disabilitato e l'utente rimane bloccato nella chiamata.
    try {
      if (recorderRef.current) {
        // Uno stop che non emette `stop` non deve tenere l'utente nella stanza:
        // scaduto il timeout si esce lo stesso, senza allegato video.
        blob = await Promise.race([
          stopRecording(),
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), STOP_RECORDING_TIMEOUT_MS)),
        ]);
      }
      // stop media
      localStreamRef.current?.getTracks().forEach(t => t.stop());
      peersRef.current.forEach((p) => p.pc.close());
      peersRef.current.clear();
      // close() non emette `signalingstatechange` (verificato in Chromium): le
      // offerte rimaste in coda si liberano qui, altrimenti quel peer resta
      // bloccato senza rinegoziare per tutta la chiamata.
      pendingOffersRef.current.clear();
      setPeers([]);
    } catch (e) {
      console.error('Stop call media failed', e);
    } finally {
      channelRef.current?.unsubscribe();
      channelRef.current = null;
      setSaving(false);
      // Uscita immediata: la lobby non deve aspettare né il lock di
      // `supabase.auth` né il salvataggio della nota, che prosegue qui sotto
      // senza bloccare la navigazione (è client-side, il fetch resta vivo).
      router.push('/videochiamate');
    }

    // Nota (chat + eventuale video) salvata dopo l'uscita: la lobby mostra
    // l'esito quando la scrittura finisce.
    let noteUser: { id: string } | null = null;
    try {
      const { data, error } = await supabase.auth.getUser();
      // `getUser` può fallire per rete o per il lock di gotrue: è una sessione
      // non verificabile, non una nota persa, e in lobby va detto così.
      if (error) console.error('Save call note failed', error);
      noteUser = data.user;
    } catch (e) {
      console.error('Save call note failed', e);
    }

    // Ospite senza account (o sessione non verificabile): la nota non si scrive.
    if (!noteUser) {
      setCallNoteStatus('no-session');
      return;
    }

    try {
      let videoPath: string | null = null;
      if (blob && blob.size > 0) {
        // La registrazione passa dal compressore come ogni altro allegato.
        const prepared = await prepareUpload(blob, 'note');
        const fileName = `${randomId()}_chiamata.${extensionFor(prepared)}`;
        const { error: upErr } = await supabase.storage.from('factory-assets').upload(`notes/${fileName}`, prepared);
        if (!upErr) videoPath = `notes/${fileName}`;
      }
      const transcript = messages.map(m => `[${new Date(m.ts).toLocaleTimeString('it-IT')}] ${m.name}: ${m.text}`).join('\n');
      const { error: noteErr } = await supabase.from('notes').insert([{
        title: `Videochiamata ${new Date().toLocaleString('it-IT')}`,
        content: transcript || '(nessun messaggio)',
        attachments: videoPath ? [videoPath] : [],
        user_id: noteUser.id,
        updated_at: new Date().toISOString(),
      }]);
      // PostgREST non lancia sugli errori di scrittura: senza questo controllo
      // un insert rifiutato passerebbe per salvato.
      if (noteErr) throw noteErr;
      setCallNoteStatus('saved');
    } catch (e) {
      console.error('Save call note failed', e);
      setCallNoteStatus('failed');
    }
  };

  // enumerate devices on settings open
  useEffect(() => {
    if (!settingsOpen) return;
    navigator.mediaDevices.enumerateDevices().then((devs) => {
      setDevices({
        audio: devs.filter(d => d.kind === 'audioinput'),
        video: devs.filter(d => d.kind === 'videoinput'),
      });
    });
  }, [settingsOpen]);

  const peerList = peers;
  const layout = tileLayout(Math.max(1, peerList.length), stage.w, stage.h);
  const tileSize = layout.tileW > 0 ? { width: layout.tileW, height: layout.tileH } : undefined;

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-zinc-950 text-white" style={{ height: '100dvh' }}>
      {/* top bar */}
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-4 py-2">
        <div className="min-w-0 truncate text-sm font-semibold">Stanza: {roomId} · {peerList.length + 1} partecipanti</div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-xs text-zinc-400">{status}</span>
          <button
            type="button"
            onClick={() => setDiagOpen((v) => !v)}
            aria-label="Diagnostica"
            aria-pressed={diagOpen}
            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${diagOpen ? 'border-[#FF914D] text-[#FF914D]' : 'border-zinc-700 text-zinc-300'}`}
          >
            Diag
          </button>
        </div>
      </div>

      {mediaError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-center gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-100"
        >
          <span className="min-w-0">{mediaError}</span>
          <button
            type="button"
            onClick={() => void requestLocalMedia()}
            disabled={mediaRequesting}
            className="rounded-full border border-amber-400/60 px-3 py-1 font-semibold hover:bg-amber-500/20 disabled:opacity-60"
          >
            {mediaRequesting ? 'Richiesta in corso…' : 'Riprova'}
          </button>
        </div>
      )}

      {/* main */}
      <div className="flex flex-1 min-h-0">
        {/* video area */}
        <div className="flex flex-1 flex-col min-w-0">
          <div ref={stageRef} className="relative flex flex-1 min-h-0 items-center justify-center overflow-hidden p-2">
            {peerList.length === 0 ? (
              <div
                className="flex aspect-video max-h-full max-w-full items-center justify-center rounded-xl bg-zinc-900 px-4 text-center text-xs text-zinc-400"
                style={tileSize}
              >
                In attesa di partecipanti…
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-center" style={{ gap: TILE_GAP }}>
                {peerList.map((p) => (
                  <div key={p.id} className="relative overflow-hidden rounded-xl bg-zinc-900" style={tileSize}>
                    <video
                      ref={(el) => {
                        if (!el) return;
                        remoteVideoRefs.current.set(p.id, el);
                        // Muto solo finché non c'è lo stream: non va rimesso a ogni render,
                        // altrimenti l'unmute riuscito verrebbe annullato.
                        if (p.stream) attachRemoteVideo(el, p.stream);
                        else if (!el.srcObject) el.muted = true;
                      }}
                      autoPlay
                      playsInline
                      className="h-full w-full object-cover"
                    />
                    <span className="absolute bottom-2 left-2 rounded bg-black/60 px-2 py-0.5 text-xs">{p.name}</span>
                    {audioBlocked && p.stream && (
                      <button
                        type="button"
                        onClick={activateAudio}
                        className="absolute left-1/2 top-2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/75 px-3 py-1.5 text-xs font-semibold text-white ring-1 ring-white/30"
                      >
                        Tocca per attivare audio
                      </button>
                    )}
                    {!p.stream && (
                      <div className="absolute inset-0 flex items-center justify-center bg-zinc-900 text-xs text-zinc-400">
                        {p.state === 'failed' || p.state === 'disconnected' ? 'Riconnessione…' : 'Connessione…'}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {diagOpen && (
              <div className="absolute left-2 top-2 z-20 max-h-[75%] w-[min(92%,420px)] overflow-auto rounded-lg bg-black/80 p-2 font-mono text-[10px] leading-snug text-zinc-100">
                <div className="mb-1">TURN: {turnConfigured ? 'attivo' : 'assente'}</div>
                {diag.length === 0 && <div>Nessun peer</div>}
                {diag.map((d) => (
                  <div key={d.id} className="mb-1 border-b border-white/10 pb-1 last:border-0">
                    <div className="font-semibold">{d.name}</div>
                    <div>conn {d.connection} · ice {d.ice} · sig {d.signaling}</div>
                    <div>coppia {d.pair}</div>
                    <div>tx a {fmtBytes(d.sentAudio)} v {fmtBytes(d.sentVideo)} · rx a {fmtBytes(d.recvAudio)} v {fmtBytes(d.recvVideo)}</div>
                    <div>traccia {d.tracks} · video {d.video}</div>
                  </div>
                ))}
              </div>
            )}

            {/* anteprima locale: riquadro piccolo in basso a destra, specchiato */}
            <div className="absolute bottom-3 right-3 z-10 aspect-video w-28 overflow-hidden rounded-lg bg-zinc-900 ring-1 ring-black/50 sm:w-44">
              <video ref={localVideoRef} autoPlay muted playsInline className="h-full w-full object-cover" style={{ transform: 'scaleX(-1)' }} />
              <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] leading-none">{displayName} (tu)</span>
              {!localStream ? (
                <div className="absolute inset-0 flex items-center justify-center bg-zinc-900 px-1 text-center text-[10px] text-zinc-400">Camera non disponibile</div>
              ) : (
                !camOn && <div className="absolute inset-0 flex items-center justify-center bg-zinc-900 text-[10px] text-zinc-500">Camera off</div>
              )}
            </div>
          </div>

          {/* controls */}
          <div className="flex flex-wrap items-center justify-center gap-2 border-t border-zinc-800 p-3">
            <button onClick={toggleMic} disabled={!localStream} className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40" aria-label="Microfono">
              {micOn ? <Mic size={18} /> : <MicOff size={18} className="text-red-400" />}
            </button>
            <button onClick={toggleCam} disabled={!localStream} className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40" aria-label="Camera">
              {camOn ? <VideoIcon size={18} /> : <VideoOff size={18} className="text-red-400" />}
            </button>
            <button onClick={() => setChatOpen((v) => !v)} className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900 hover:bg-zinc-800" aria-label="Chat">
              <MessageSquare size={18} />
            </button>
            <button onClick={() => setSettingsOpen(true)} className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900 hover:bg-zinc-800" aria-label="Impostazioni">
              <Settings size={18} />
            </button>
            <button onClick={invite} className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900 hover:bg-zinc-800" aria-label="Invita">
              {copied ? <Check size={18} className="text-green-400" /> : <UserPlus size={18} />}
            </button>
            <button
              onClick={() => (recording ? stopRecording().then(() => {}) : startRecording())}
              className={`inline-flex h-11 items-center justify-center rounded-full px-4 text-xs font-semibold ${recording ? 'bg-red-600' : 'border border-zinc-700 bg-zinc-900'}`}
            >
              {recording ? 'Stop rec' : 'Rec'}
            </button>
            <button onClick={hangUp} disabled={saving} className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-red-600 hover:bg-red-700" aria-label="Chiudi chiamata">
              <PhoneOff size={18} />
            </button>
          </div>
        </div>

        {/* chat sidebar */}
        {chatOpen && (
          <div
            className="flex flex-col border-l border-zinc-800 bg-zinc-900 max-md:fixed max-md:inset-0 max-md:z-40 max-md:!w-full max-md:border-l-0 md:relative md:w-auto"
            style={{ width: chatWidth }}
          >
            {/* resize handle */}
            <div
              className="absolute left-0 top-0 h-full w-1 cursor-col-resize bg-zinc-700 hover:bg-[#FF914D] hidden md:block"
              onMouseDown={(e) => {
                e.preventDefault();
                const startX = e.clientX;
                const startW = chatWidth;
                const onMove = (ev: MouseEvent) => {
                  const newW = Math.max(200, Math.min(600, startW + (startX - ev.clientX)));
                  setChatWidth(newW);
                };
                const onUp = () => {
                  window.removeEventListener('mousemove', onMove);
                  window.removeEventListener('mouseup', onUp);
                };
                window.addEventListener('mousemove', onMove);
                window.addEventListener('mouseup', onUp);
              }}
            />
            <div className="flex items-center justify-between border-b border-zinc-800 p-2">
              <span className="text-sm font-semibold">Chat</span>
              <button onClick={() => setChatOpen(false)} className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-zinc-800" aria-label="Chiudi chat">
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-2">
              {messages.map((m) => (
                <div key={m.id} className="rounded-lg bg-zinc-800 p-2 text-xs">
                  <div className="font-semibold text-[#FF914D]">{m.name}</div>
                  <div>{m.text}</div>
                </div>
              ))}
            </div>
            <div className="flex gap-2 border-t border-zinc-800 p-2">
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') sendChat(); }}
                placeholder="Messaggio…"
                className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs"
              />
              <button onClick={sendChat} className="rounded-lg bg-[#FF914D] px-3 py-1 text-xs font-semibold text-black">Invia</button>
            </div>
          </div>
        )}
      </div>

      {/* settings modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Impostazioni</h2>
              <button onClick={() => setSettingsOpen(false)} className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-zinc-800"><X size={16} /></button>
            </div>
            <div className="space-y-3">
              <label className="block text-xs">
                Nome visualizzato
                <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-sm" />
              </label>
              <label className="block text-xs">
                Microfono
                <select value={selectedMic} onChange={(e) => setSelectedMic(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-sm">
                  <option value="">Predefinito</option>
                  {devices.audio.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || d.deviceId}</option>)}
                </select>
              </label>
              <label className="block text-xs">
                Camera
                <select value={selectedCam} onChange={(e) => setSelectedCam(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-sm">
                  <option value="">Predefinita</option>
                  {devices.video.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || d.deviceId}</option>)}
                </select>
              </label>
              <label className="block text-xs">
                Volume microfono (input): {Math.round(micVolume * 100)}%
                <input type="range" min={0} max={1} step={0.01} value={micVolume} onChange={(e) => setMicVolume(Number(e.target.value))} className="mt-1 w-full" />
              </label>
              <label className="block text-xs">
                Volume audio chiamata: {Math.round(callVolume * 100)}%
                <input type="range" min={0} max={1} step={0.01} value={callVolume} onChange={(e) => setCallVolume(Number(e.target.value))} className="mt-1 w-full" />
              </label>
              <button onClick={applyDevices} className="w-full rounded-lg bg-[#FF914D] py-2 text-sm font-semibold text-black">Applica dispositivi</button>
            </div>
          </div>
        </div>
      )}

      {copyNotice && (
        <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center px-4">
          <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-full bg-zinc-800 px-4 py-2 text-sm text-white shadow-lg">
            {copied && <Check size={16} className="text-emerald-400" />}
            <span>{copyNotice}</span>
          </div>
        </div>
      )}

      {manualLink && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-5">
            <h2 className="text-sm font-semibold">Link della stanza</h2>
            <p className="mt-1 text-xs text-zinc-400">Copia il link e incollalo a chi vuoi invitare.</p>
            <input
              readOnly
              value={manualLink}
              onFocus={(e) => e.currentTarget.select()}
              onClick={(e) => e.currentTarget.select()}
              className="mt-3 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-2 text-xs"
            />
            <button onClick={() => setManualLink('')} className="mt-3 w-full rounded-lg bg-[#FF914D] py-2 text-sm font-semibold text-black">Chiudi</button>
          </div>
        </div>
      )}

      {saving && (
        <div role="status" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70">
          <div className="rounded-xl bg-zinc-900 px-6 py-4 text-sm">Chiusura chiamata…</div>
        </div>
      )}
    </div>
  );
}
