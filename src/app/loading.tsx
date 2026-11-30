/**
 * Caricamento per le pagine pubbliche: la shell (header, footer, menu) resta
 * visibile mentre il server component della rotta arriva.
 */
export default function Loading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="mx-auto flex min-h-[50vh] w-full max-w-5xl flex-col items-center justify-center gap-4 px-4 py-20 text-zinc-300"
    >
      <span
        aria-hidden
        className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-700 border-t-[#FF914D]"
      />
      <p className="text-sm">Caricamento…</p>
    </div>
  );
}
