'use client';

import { Suspense, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2, Video } from 'lucide-react';
import VideoCallRoom from '@/components/VideoCallRoom';
import { makeRoomCode, normalizeRoomCode, randomId } from '@/lib/videochiamate';
import { CALL_NOTE_MESSAGES, useCallNoteStatus } from '@/lib/call-note-status';

/** Chiavi condivise con /videochiamate/accesso: l'ospite non ha una sessione Supabase. */
const GUEST_NAME_KEY = 'vc_guest_name';
const GUEST_ID_KEY = 'vc_guest_id';

type Viewer = { id: string; email: string | null; name: string | null };

/** Storage bloccato (Safari privato, cookie di terze parti negati): l'ospite non è leggibile, non un crash. */
function readGuest(): Viewer | null {
  try {
    const storage = window.sessionStorage;
    const name = storage.getItem(GUEST_NAME_KEY);
    if (!name) return null;

    let id = storage.getItem(GUEST_ID_KEY);
    if (!id) {
      // randomId() non lancia nemmeno su http:// non sicuro, così l'ospite
      // non rimbalza tra le due pagine.
      id = `guest-${randomId()}`;
      storage.setItem(GUEST_ID_KEY, id);
    }
    return { id, email: null, name };
  } catch {
    return null;
  }
}

function VideochiamateInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const roomParam = searchParams.get('room');
  /** Codice normalizzato: accetta anche il link incollato per intero. */
  const roomId = normalizeRoomCode(roomParam);

  // Esito dell'ultima chiamata: scritto da VideoCallRoom prima di tornare qui.
  const noteStatus = useCallNoteStatus();
  const [loading, setLoading] = useState(true);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [roomIdInput, setRoomIdInput] = useState('');
  const [roomError, setRoomError] = useState(() =>
    roomParam && !roomId ? 'Il codice stanza nel link non è valido: controlla il link ricevuto.' : '',
  );

  useEffect(() => {
    let alive = true;
    const goToAccesso = () => {
      if (!alive) return;
      const next = roomId
        ? `/videochiamate/accesso?room=${encodeURIComponent(roomId)}`
        : '/videochiamate/accesso';
      router.replace(next);
    };
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        // Ospite già identificato in questa scheda: entra senza account.
        const guest = readGuest();
        if (guest) {
          if (alive) {
            setViewer(guest);
            setLoading(false);
          }
          return;
        }

        goToAccesso();
        return;
      }
      const { data: { user: u } } = await supabase.auth.getUser(session.access_token);
      if (!u) {
        goToAccesso();
        return;
      }
      if (alive) {
        setViewer({ id: u.id, email: u.email ?? null, name: null });
        setLoading(false);
      }
    })().catch(() => {
      // Storage o rete non disponibili: si riparte dall'accesso invece di restare sullo spinner.
      goToAccesso();
    });
    return () => { alive = false; };
  }, [router, roomId]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950 text-zinc-100">
        <Loader2 className="h-8 w-8 animate-spin text-[#FF914D]" />
      </div>
    );
  }

  if (!viewer) return null;

  if (roomId) {
    return (
      <VideoCallRoom
        roomId={roomId}
        userId={viewer.id}
        userEmail={viewer.email}
        userName={viewer.name}
      />
    );
  }

  // lobby
  const createRoom = () => {
    router.push(`/videochiamate?room=${makeRoomCode()}`);
  };
  const joinRoom = () => {
    const id = normalizeRoomCode(roomIdInput);
    if (!id) {
      setRoomError('Codice stanza non valido: incolla il link ricevuto oppure il codice di 8 caratteri.');
      return;
    }
    setRoomError('');
    router.push(`/videochiamate?room=${id}`);
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-white p-6">
      <div className="max-w-xl mx-auto space-y-6">
        <div className="flex items-center gap-3">
          <Video size={28} className="text-[#FF914D]" />
          <h1 className="text-2xl font-bold">Videochiamate</h1>
        </div>
        <p className="text-sm text-zinc-400">
          {viewer.name
            ? `Ciao ${viewer.name}. Chiama lo staff direttamente dal browser, anche su mobile.`
            : 'Chiama lo staff direttamente dal browser, anche su mobile. Nessuna app da installare.'}
        </p>

        {noteStatus && (
          <p
            role="status"
            className={`rounded-lg border px-3 py-2 text-xs ${noteStatus === 'failed' ? 'border-amber-400/40 bg-amber-400/10 text-amber-200' : 'border-zinc-800 bg-zinc-900/40 text-zinc-300'}`}
          >
            {CALL_NOTE_MESSAGES[noteStatus]}
          </p>
        )}

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 space-y-3">
          <h2 className="text-sm font-semibold">Nuova chiamata</h2>
          <button onClick={createRoom} className="w-full rounded-lg bg-[#FF914D] py-2 text-sm font-semibold text-black">Crea stanza e avvia</button>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 space-y-3">
          <h2 className="text-sm font-semibold">Entra in una stanza</h2>
          <input
            value={roomIdInput}
            onChange={(e) => {
              setRoomIdInput(e.target.value);
              if (roomError) setRoomError('');
            }}
            placeholder="Codice stanza o link"
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
          />
          {roomError && (
            <p role="alert" className="text-xs text-amber-300">{roomError}</p>
          )}
          <button onClick={joinRoom} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 py-2 text-sm font-semibold">Entra</button>
        </div>

        <a href="/videochiamate/accesso" className="inline-block text-xs text-zinc-500 hover:text-zinc-300">← Cambia accesso</a>
        {!viewer.name && (
          <a href="/dashboard" className="inline-block text-xs text-zinc-500 hover:text-zinc-300">← Torna al gestionale</a>
        )}
      </div>
    </div>
  );
}

export default function VideochiamatePage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-zinc-950 text-zinc-100"><Loader2 className="h-8 w-8 animate-spin text-[#FF914D]" /></div>}>
      <VideochiamateInner />
    </Suspense>
  );
}
