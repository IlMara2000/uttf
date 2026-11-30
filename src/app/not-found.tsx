import Link from "next/link";

const BTN =
  "inline-flex h-10 min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold leading-none transition-colors";

/** 404 delle rotte pubbliche e dei link non più validi. */
export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60vh] w-full max-w-2xl flex-col items-center justify-center gap-5 px-4 py-20 text-center">
      <p className="font-mono text-[11px] uppercase tracking-[0.35em] text-[#FF914D]">
        Errore 404
      </p>
      <h1 className="text-2xl font-black uppercase italic tracking-tight text-white sm:text-3xl">
        Pagina non trovata
      </h1>
      <p className="max-w-md text-sm leading-relaxed text-zinc-400">
        Il link è cambiato o non esiste più. Riparti dalla home, oppure guarda
        cosa è successo di recente nel diario.
      </p>
      <div className="mt-1 flex flex-col gap-3 sm:flex-row">
        <Link
          href="/"
          className={`${BTN} bg-[#FF914D] text-zinc-950 shadow-sm shadow-[#FF914D]/15 hover:opacity-95`}
        >
          Torna alla home
        </Link>
        <Link
          href="/feed"
          className={`${BTN} border border-zinc-700/80 bg-zinc-950/50 text-zinc-200 hover:border-zinc-600 hover:bg-zinc-800/50`}
        >
          Vai al diario
        </Link>
      </div>
    </div>
  );
}
