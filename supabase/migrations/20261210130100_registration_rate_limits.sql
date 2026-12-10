-- Tabella dei limiti per POST /api/registrations: 15 tentativi/ora per IP
-- (IP salvato hashato). Serve alla funzione take_registration_slot.
-- La tabella esisteva solo nel database: definizione letta dal progetto UTTF.

create table if not exists public.registration_rate_limits (
  key text primary key,
  hits integer not null,
  expires_at timestamptz not null
);

alter table public.registration_rate_limits enable row level security;
revoke all on public.registration_rate_limits from anon, authenticated;
grant all on public.registration_rate_limits to service_role;
