import Link from "next/link";

const BTN =
  "inline-flex h-10 min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold leading-none transition-colors";

/**
 * 404 di un modulo staff: un indirizzo interno non valido resta nell'area staff
 * invece di rimandare alla home pubblica.
 */
export default function DashboardNotFound() {
  return (
    <div className="flex min-h-screen min-w-0 items-center justify-center bg-zinc-950 p-4 text-zinc-100 md:p-6">
      <div className="w-full max-w-lg rounded-2xl border border-zinc-800/80 bg-zinc-900/30 p-6 shadow-sm shadow-black/25 md:p-8">
        <p className="font-mono text-[11px] uppercase tracking-[0.3em] text-[#FF914D]">
          Errore 404
        </p>
        <h1 className="mt-2 text-xl font-black uppercase italic tracking-tight text-white">
          Modulo non trovato
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-zinc-400">
          Questo indirizzo non corrisponde a nessun modulo del gestionale.
          Torna alla dashboard e apri la sezione che ti serve.
        </p>
        <div className="mt-5">
          <Link
            href="/dashboard"
            className={`${BTN} bg-[#FF914D] text-zinc-950 shadow-sm shadow-[#FF914D]/15 hover:opacity-95`}
          >
            Torna alla dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
