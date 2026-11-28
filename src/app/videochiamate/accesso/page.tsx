'use client';

import { useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { Loader2 } from 'lucide-react';
import { normalizeRoomCode } from '@/lib/videochiamate';

const GUEST_NAME_KEY = 'vc_guest_name';

/** Nessuna sottoscrizione: il contesto sicuro non cambia senza ricaricare la pagina. */
const subscribeNoop = () => () => {};

function isValidPersonName(value: string): boolean {
  const trimmed = value.trim();
  const parts = trimmed.split(/\s+/);
  if (parts.length < 2 || parts.length > 4) return false;
  const nameRe = /^[\p{L}'’\-]{2,30}$/u;
  for (const part of parts) {
    if (!nameRe.test(part)) return false;
    // rifiuta sequenze ripetute (es. "aaaa") e tastiere a caso
    if (/^(.)\1{2,}$/u.test(part)) return false;
    // ogni parola deve avere almeno una vocale: "Mario" sì, "sdfgh" no
    if (!/[aeiouàèéìòù]/iu.test(part)) return false;
  }
  const lowered = parts.map((p) => p.toLowerCase());
  if (new Set(lowered).size === 1) return false;
  return true;
}

function normalizeName(value: string): string {
  return value
    .trim()
    .split(/\s+/)
    .map((p) =>
      p
        .toLowerCase()
        // Maiuscola a inizio parola e dopo apostrofo o trattino: D'Amico, Anna-Maria.
        .replace(/(^|['’\-])(\p{L})/gu, (_, sep: string, letter: string) => sep + letter.toUpperCase()),
    )
    .join(' ');
}

export default function VideochiamateAccessoPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Solo nel browser (snapshot server = false): su un'origine http il browser non
  // concede camera e microfono. Niente setState in un effect, che causerebbe un render a cascata.
  const insecure = useSyncExternalStore(
    subscribeNoop,
    () => !window.isSecureContext,
    () => false,
  );

  const handleGuestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!isValidPersonName(trimmed)) {
      setError('Inserisci nome e cognome reali (solo lettere, almeno due parole).');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const normalized = normalizeName(trimmed);
      window.sessionStorage.setItem(GUEST_NAME_KEY, normalized);
      // Stanza richiesta prima dell'accesso: si entra direttamente lì.
      const room = normalizeRoomCode(new URLSearchParams(window.location.search).get('room'));
      router.push(room ? `/videochiamate?room=${encodeURIComponent(room)}` : '/videochiamate');
    } catch {
      setSubmitting(false);
      setError('Il browser blocca la memoria della scheda: abilita i cookie per questo sito e riprova.');
    }
  };

  return (
    <main className="staff-login">
      <section className="staff-login-intro">
        <Link href="/" aria-label="Under The Tower Factory, torna al sito">
          <Image src="/icons/homelogo.png" alt="Under The Tower Factory" width={150} height={150} />
        </Link>
        <span className="staff-kicker">Under The Tower Factory / Videochiamate</span>
        <h1>
          Entra in
          <br />
          chiamata.
          <br />
          <span>Senza account.</span>
        </h1>
        <p>Accesso rapido alle videochiamate della Factory.</p>
        <Link href="/" className="staff-back">
          Torna al sito
        </Link>
      </section>
      <section className="staff-login-panel" aria-labelledby="accesso-title">
        <span className="staff-kicker">Accesso</span>
        <h2 id="accesso-title">Videochiamate</h2>
        <p>Accedi come staff oppure entra come ospite con il tuo nome e cognome.</p>

        {insecure && (
          <p role="status" className="staff-login-note staff-guest-notice">
            Questa pagina non è servita in HTTPS: il browser non concederà camera e microfono. Apri
            il link che inizia con https:// per la videochiamata completa; da qui puoi comunque
            entrare e usare la chat.
          </p>
        )}

        <button
          type="button"
          className="staff-accesso-staff"
          onClick={() => router.push('/login?next=%2Fvideochiamate')}
        >
          Accesso staff
        </button>

        <form onSubmit={handleGuestSubmit} className="staff-guest-form">
          <label htmlFor="guest-name">Inserisci nome e cognome</label>
          <input
            id="guest-name"
            type="text"
            autoComplete="name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError('');
            }}
            placeholder="Mario Rossi"
            required
          />
          {error && <p className="staff-login-note staff-guest-error">{error}</p>}
          <button type="submit" disabled={submitting}>
            {submitting ? (
              <>
                <Loader2 className="animate-spin" size={18} /> Accesso in corso…
              </>
            ) : (
              'Entra come ospite'
            )}
          </button>
        </form>

        <p className="staff-login-note">
          L’accesso staff è riservato agli account autorizzati. Gli ospiti entrano solo con nome e
          cognome reali.
        </p>
      </section>
    </main>
  );
}
