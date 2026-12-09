-- Allarmi email del Drive: il fermo della copia va segnalato allo staff al
-- massimo una volta ogni 23 ore per tipo. Prima il limite viveva in una Map
-- del processo: su Vercel ogni istanza aveva la sua, quindi un allarme attivo
-- poteva arrivare più volte al giorno. Qui lo stato è condiviso.

create table if not exists public.drive_alert_state (
  key text primary key check (length(key) between 1 and 120),
  last_sent_at timestamptz not null default now()
);

alter table public.drive_alert_state enable row level security;
-- Nessuna policy: ci accede solo la service role, che ignora le RLS.

-- Prenota l'invio: true la prima volta e poi solo passate le 23 ore. La
-- finestra è sotto le 24 ore perché il cron giornaliero di Vercel può partire
-- con quasi un'ora di scarto e altrimenti salterebbe un giorno.
-- Insert e on conflict in un solo statement, così due istanze in parallelo non
-- possono vincere entrambe: la seconda rilegge la riga appena aggiornata e
-- trova la finestra ancora chiusa.
create or replace function public.claim_drive_alert(
  p_key text,
  p_window_seconds integer default 82800
)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  claimed boolean;
begin
  insert into public.drive_alert_state as s (key, last_sent_at)
  values (p_key, now())
  on conflict (key) do update
    set last_sent_at = now()
    where s.last_sent_at <= now() - make_interval(secs => p_window_seconds)
  returning true into claimed;

  return coalesce(claimed, false);
end;
$$;

-- La funzione la chiama solo il server con la service role: niente accesso
-- diretto per anon e authenticated.
revoke all on function public.claim_drive_alert(text, integer) from public;
revoke all on function public.claim_drive_alert(text, integer) from anon, authenticated;
grant execute on function public.claim_drive_alert(text, integer) to service_role;
