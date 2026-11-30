"use client";

import { useEffect } from "react";
import Link from "next/link";
import * as Sentry from "@sentry/nextjs";
import { getErrorDigest } from "@/lib/errors";

const BTN =
  "inline-flex h-10 min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold leading-none transition-colors";

/**
 * Errore della dashboard: al posto della pagina compare un riquadro leggibile
 * con un modo per riprovare, senza perdere l'area staff né mostrare la pagina
 * di errore generica di Next.
 */
export default function DashboardError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
    // Gli errori dei server component arrivano qui già redatti, con `digest`:
    // il server li ha inviati a Sentry con il messaggio vero tramite
    // `onRequestError`, quindi catturarli di nuovo dal browser creerebbe un
    // secondo evento con il messaggio generico di React. I guasti nati nel
    // browser non hanno digest e vanno segnalati qui.
    if (!getErrorDigest(error)) {
      Sentry.captureException(error);
    }
  }, [error]);

  const digest = getErrorDigest(error);

  return (
    <div
      role="alert"
      className="flex min-h-screen min-w-0 items-center justify-center bg-zinc-950 p-4 text-zinc-100 md:p-6"
    >
      <div className="w-full max-w-lg rounded-2xl border border-zinc-800/80 bg-zinc-900/30 p-6 shadow-sm shadow-black/25 md:p-8">
        <p className="font-mono text-[11px] uppercase tracking-[0.3em] text-[#FF914D]">
          Area staff
        </p>
        <h1 className="mt-2 text-xl font-black uppercase italic tracking-tight text-white">
          La dashboard non si è caricata
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-zinc-400">
          I dati non sono arrivati in tempo o il server ha restituito un errore.
          Riprova: se il problema resta, apri un modulo dal menu e segnala il
          codice qui sotto.
        </p>
        {digest && (
          <p className="mt-3 text-xs text-zinc-500">
            Codice errore:{" "}
            <code className="font-mono text-zinc-400">{digest}</code>
          </p>
        )}
        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => retry()}
            className={`${BTN} bg-[#FF914D] text-zinc-950 shadow-sm shadow-[#FF914D]/15 hover:opacity-95`}
          >
            Riprova
          </button>
          <Link
            href="/dashboard"
            className={`${BTN} border border-zinc-700/80 bg-zinc-950/50 text-zinc-200 hover:border-zinc-600 hover:bg-zinc-800/50`}
          >
            Torna alla dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
