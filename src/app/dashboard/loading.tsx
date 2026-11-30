/**
 * Caricamento dell'area staff: riproduce la struttura della dashboard (header,
 * colonna moduli, pannelli) così il passaggio al contenuto reale non sposta
 * nulla. Volutamente statico, senza animazioni.
 */
export default function Loading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-screen min-w-0 flex-col bg-zinc-950 text-zinc-100"
    >
      <span className="sr-only">Caricamento area staff…</span>

      <div className="border-b border-zinc-800/80 bg-zinc-950/80">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 md:h-16 md:px-6">
          <div className="min-w-0 space-y-2">
            <div className="h-4 w-32 rounded bg-zinc-800/80" />
            <div className="h-3 w-44 max-w-full rounded bg-zinc-800/50" />
          </div>
          <div className="flex shrink-0 gap-2">
            <div className="h-10 w-10 rounded-lg border border-zinc-800/80 bg-zinc-900/50" />
            <div className="h-10 w-10 rounded-lg border border-zinc-800/80 bg-zinc-900/50" />
          </div>
        </div>
      </div>

      <div className="mx-auto grid w-full min-w-0 max-w-7xl gap-6 p-4 pb-10 md:p-6 md:pb-12 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-8">
        <div className="h-64 rounded-2xl border border-zinc-800/80 bg-zinc-900/30" />

        <div className="min-w-0 space-y-6">
          <div className="h-32 rounded-2xl border border-zinc-800/80 bg-zinc-900/25" />
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className="h-24 rounded-2xl border border-zinc-800/80 bg-zinc-900/20"
              />
            ))}
          </div>
          <div className="h-72 rounded-2xl border border-zinc-800/80 bg-zinc-900/20" />
        </div>
      </div>
    </div>
  );
}
