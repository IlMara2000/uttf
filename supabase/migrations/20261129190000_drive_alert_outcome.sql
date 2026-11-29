-- Esito degli allarmi email del Drive.
--
-- Prima la prenotazione (`claim_drive_alert`) spostava `last_sent_at` subito,
-- quindi un invio fallito consumava la finestra di 23 ore e l'allarme andava
-- perso fino al giorno dopo. Ora la prenotazione tocca solo `last_attempt_at`:
-- `last_sent_at` avanza soltanto con un invio riuscito, e l'esito resta
-- visibile in `/drive`.
--
-- Dipende da 20261129120000_drive_alert_state.sql (tabella e funzione base).

alter table public.drive_alert_state
  add column if not exists last_attempt_at timestamptz not null default now(),
  add column if not exists last_result text not null default 'pending',
  add column if not exists last_error text;

-- Solo un invio riuscito chiude la finestra: `last_sent_at` può essere nullo.
alter table public.drive_alert_state alter column last_sent_at drop not null;
alter table public.drive_alert_state alter column last_sent_at drop default;

-- Le righe scritte dalla versione precedente avevano sempre `last_sent_at`:
-- erano invii riusciti.
update public.drive_alert_state
   set last_result = 'sent'
 where last_result = 'pending' and last_sent_at is not null;

alter table public.drive_alert_state
  drop constraint if exists drive_alert_state_last_result_check;
alter table public.drive_alert_state
  add constraint drive_alert_state_last_result_check
  check (last_result in ('pending', 'sent', 'failed'));

-- Prenota il tentativo: true la prima volta, poi solo passate le 23 ore
-- dall'ultimo invio riuscito. Il minuto di attesa evita che due richieste
-- quasi simultanee (cron e pagina) inviino due volte lo stesso allarme.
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
  insert into public.drive_alert_state as s
    (key, last_attempt_at, last_result, last_error, last_sent_at)
  values (p_key, now(), 'pending', null, null)
  on conflict (key) do update
    set last_attempt_at = now(),
        last_result = 'pending',
        last_error = null
    where (s.last_sent_at is null
           or s.last_sent_at <= now() - make_interval(secs => p_window_seconds))
      and s.last_attempt_at <= now() - interval '1 minute'
  returning true into claimed;

  return coalesce(claimed, false);
end;
$$;

-- Registra l'esito del tentativo prenotato. Con `p_sent = false` la finestra
-- resta aperta e l'errore viene conservato per il riepilogo in `/drive`.
create or replace function public.confirm_drive_alert(
  p_key text,
  p_sent boolean,
  p_error text default null
)
returns void
language plpgsql
set search_path = public
as $$
begin
  update public.drive_alert_state
     set last_sent_at = case when p_sent then now() else last_sent_at end,
         last_result = case when p_sent then 'sent' else 'failed' end,
         last_error = case
           when p_sent then null
           else left(coalesce(nullif(p_error, ''), 'errore sconosciuto'), 500)
         end
   where key = p_key;
end;
$$;

-- Le funzioni le chiama solo il server con la service role.
revoke all on function public.claim_drive_alert(text, integer) from public;
revoke all on function public.claim_drive_alert(text, integer) from anon, authenticated;
grant execute on function public.claim_drive_alert(text, integer) to service_role;

revoke all on function public.confirm_drive_alert(text, boolean, text) from public;
revoke all on function public.confirm_drive_alert(text, boolean, text) from anon, authenticated;
grant execute on function public.confirm_drive_alert(text, boolean, text) to service_role;
