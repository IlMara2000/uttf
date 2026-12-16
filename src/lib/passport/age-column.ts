/**
 * Gestione della colonna `age_confirmed_at` finché la migrazione non è
 * applicata. Il codice è puro e si può provare con un client finto.
 */

export type QueryError = { code?: string; message?: string } | null;

export type QueryResult<T> = { data: T | null; error: QueryError };

/**
 * Vero quando il database non ha ancora la colonna indicata, cioè quando la
 * migrazione non è applicata. Serve a non bloccare registrazione ed export.
 */
export function missingColumn(error: unknown, column: string): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: string; message?: string };
  if (e.code === "42703") return true;
  return Boolean(e.message?.includes(column) && e.message.includes("does not exist"));
}

/** Avviso nei log quando la colonna di una migrazione non è ancora presente. */
export function warnMissingColumn(column: string): void {
  console.warn(
    `[passport] Colonna ${column} assente: la migrazione non è applicata. La data non viene salvata.`,
  );
}

/**
 * Prova la query con la colonna della conferma dell’età. Se la colonna manca,
 * scrive l’avviso e ripete la query senza quella colonna.
 */
export async function withAgeConfirmedAt<T>(
  attempt: () => PromiseLike<QueryResult<T>>,
  fallback: () => PromiseLike<QueryResult<T>>,
  column = "age_confirmed_at",
): Promise<QueryResult<T>> {
  const first = await attempt();
  if (!missingColumn(first.error, column)) return first;
  warnMissingColumn(column);
  return fallback();
}
