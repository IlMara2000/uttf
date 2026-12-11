-- Stato dell'agente del Drive, condiviso tra le istanze di Vercel.
--
-- `/api/drive` chiedeva lo stato all'agente a ogni istanza nuova. La chiamata
-- passa dal tunnel e può metterci secondi: finché non rispondeva, il primo
-- cambio pagina restava fermo. Qui resta l'ultima risposta valida dell'agente:
-- un'istanza nuova la legge (circa 100 ms), risponde subito e aggiorna in
-- sottofondo. `health` è il corpo di `/api/health`, così i numeri e la copia
-- si ricavano con lo stesso codice della chiamata diretta.
--
-- Ci accede solo la service role, che ignora le RLS: nessuna policy.

create table if not exists public.drive_agent_state (
  id boolean primary key default true check (id),
  agent_url text not null check (length(agent_url) between 1 and 300),
  health jsonb not null,
  fetched_at timestamptz not null default now()
);

alter table public.drive_agent_state enable row level security;
revoke all on public.drive_agent_state from anon, authenticated;
