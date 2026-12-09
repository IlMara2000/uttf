-- Ultimo URL dell'agente che ha risposto davvero.
--
-- Quando il Quick Tunnel riparte, `DRIVE_AGENT_URL` cambia e Vercel impiega
-- circa un minuto a mettere online il deploy con il valore nuovo: in quella
-- finestra il deploy vecchio chiama un hostname morto. Senza questa traccia
-- l'allarme "agente non raggiungibile" partirebbe per un falso positivo.
-- `readAgentStatus()` confronta l'URL configurato con questo: se sono diversi
-- salta l'invio, perché il guasto è del deploy e non dell'agente.

create table if not exists public.drive_agent_url (
  id boolean primary key default true check (id),
  url text not null check (length(url) between 1 and 300),
  seen_at timestamptz not null default now()
);

alter table public.drive_agent_url enable row level security;
-- Nessuna policy: ci accede solo la service role, che ignora le RLS.
revoke all on public.drive_agent_url from anon, authenticated;
