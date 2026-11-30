"use client";

import { useEffect } from "react";
import Link from "next/link";
import * as Sentry from "@sentry/nextjs";
import { getErrorDigest } from "@/lib/errors";

const BTN =
  "inline-flex h-10 min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold leading-none transition-colors";

/**
 * Errore di una rotta pubblica: header, footer e menu restano al loro posto,
 * cambia solo il contenuto della pagina.
 */
export default function Error({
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
      className="mx-auto flex min-h-[60vh] w-full max-w-2xl flex-col items-center justify-center gap-5 px-4 py-20 text-center"
    >
      <p className="font-mono text-[11px] uppercase tracking-[0.35em] text-[#FF914D]">
        Errore imprevisto
      </p>
      <h1 className="text-2xl font-black uppercase italic tracking-tight text-white sm:text-3xl">
        Questa pagina non si è caricata
      </h1>
      <p className="max-w-md text-sm leading-relaxed text-zinc-400">
        Riprova tra un istante. Se l&apos;errore resta, torna alla home oppure
        scrivici a{" "}
        <a
          href="mailto:ass.uttf@gmail.com"
          className="text-[#FF914D] underline underline-offset-4"
        >
          ass.uttf@gmail.com
        </a>
        .
      </p>
      {digest && (
        <p className="text-xs text-zinc-500">
          Codice errore: <code className="font-mono text-zinc-400">{digest}</code>
        </p>
      )}
      <div className="mt-1 flex flex-col gap-3 sm:flex-row">
        <button
          type="button"
          onClick={() => retry()}
          className={`${BTN} bg-[#FF914D] text-zinc-950 shadow-sm shadow-[#FF914D]/15 hover:opacity-95`}
        >
          Riprova
        </button>
        <Link
          href="/"
          className={`${BTN} border border-zinc-700/80 bg-zinc-950/50 text-zinc-200 hover:border-zinc-600 hover:bg-zinc-800/50`}
        >
          Torna alla home
        </Link>
      </div>
    </div>
  );
}
