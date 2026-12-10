-- Calendario Google dello staff: account collegati ed eventi importati.
-- Queste due tabelle esistevano solo nel database. Definizione letta dal
-- progetto UTTF (colonne, vincoli, indici, RLS e grant reali).

create table if not exists public.google_calendar_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  refresh_token_encrypted text not null,
  calendar_id text not null default 'primary',
  last_synced_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.google_calendar_events (
  id text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text,
  starts_on date not null,
  ends_on date,
  starts_at time,
  html_link text,
  updated_at timestamptz not null default now()
);

create index if not exists google_calendar_events_owner_start_idx
  on public.google_calendar_events (owner_id, starts_on);

-- Gli account contengono il refresh token cifrato: li legge solo il service role.
alter table public.google_calendar_accounts enable row level security;
revoke all on public.google_calendar_accounts from anon, authenticated;
grant all on public.google_calendar_accounts to service_role;

-- Gli eventi importati li legge lo staff autenticato non anonimo.
alter table public.google_calendar_events enable row level security;
revoke all on public.google_calendar_events from anon, authenticated;
grant select on public.google_calendar_events to authenticated;
grant all on public.google_calendar_events to service_role;

drop policy if exists "Staff reads imported Google events" on public.google_calendar_events;
create policy "Staff reads imported Google events"
  on public.google_calendar_events
  for select
  to authenticated
  using (
    coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'false'
    and exists (
      select 1
      from public.authorized_users u
      where u.email = lower(auth.jwt() ->> 'email')
        and u.role = any (array['staff', 'admin'])
    )
  );
