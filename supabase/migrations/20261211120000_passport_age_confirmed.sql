-- Passaporto: traccia della dichiarazione di avere almeno 14 anni.
-- La data resta vuota per i passaporti creati prima, perché allora la
-- dichiarazione non era chiesta e non si può ricostruire.

begin;

alter table public.passport_users
  add column if not exists age_confirmed_at timestamptz;

alter table public.passport_consent_events
  drop constraint if exists passport_consent_events_kind_check;

alter table public.passport_consent_events
  add constraint passport_consent_events_kind_check
  check (kind in ('privacy', 'age_confirmed', 'marketing', 'business_data'));

commit;
