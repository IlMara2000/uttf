-- Passaporto Digitale UTTF.
-- Tre superfici (gestionale, area utente, area impresa) sullo stesso database.
-- Le tabelle sono usate solo dalla service role del server: RLS attiva e
-- nessuna policy per anon/authenticated. La sessione utente e quella impresa
-- sono cookie firmati dal server, non sessioni Supabase Auth.

begin;

create extension if not exists pgcrypto;

create table public.passport_events (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  description text not null default '' check (char_length(description) <= 4000),
  location text not null default '' check (char_length(location) <= 240),
  starts_on date not null,
  ends_on date not null,
  active boolean not null default true,
  duplicate_rule text not null default 'business'
    check (duplicate_rule in ('event', 'business', 'day')),
  registration_token text not null unique
    default encode(gen_random_bytes(18), 'hex'),
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);

create table public.passport_businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  contact_name text not null check (char_length(contact_name) between 1 and 120),
  email text not null check (char_length(email) <= 254),
  password_hash text not null,
  social_url text not null default '' check (char_length(social_url) <= 300),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);
create unique index passport_businesses_email_key
  on public.passport_businesses (lower(email));

create table public.passport_event_businesses (
  event_id uuid not null references public.passport_events(id) on delete cascade,
  business_id uuid not null references public.passport_businesses(id) on delete cascade,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (event_id, business_id)
);

create table public.passport_users (
  id uuid primary key default gen_random_uuid(),
  first_name text not null check (char_length(first_name) between 1 and 80),
  last_name text not null check (char_length(last_name) between 1 and 80),
  phone text not null check (char_length(phone) between 6 and 40),
  email text not null check (char_length(email) <= 254),
  username text not null check (char_length(username) between 3 and 24),
  -- Token opaco: il QR non contiene dati personali.
  qr_token text not null unique,
  privacy_accepted_at timestamptz not null default now(),
  marketing_consent boolean not null default false,
  business_data_consent boolean not null default false,
  signup_event_id uuid references public.passport_events(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  anonymized_at timestamptz
);
create unique index passport_users_email_key on public.passport_users (lower(email));
create unique index passport_users_username_key on public.passport_users (lower(username));

create table public.passport_stamps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.passport_users(id) on delete cascade,
  business_id uuid not null references public.passport_businesses(id) on delete cascade,
  event_id uuid not null references public.passport_events(id) on delete cascade,
  -- Data della timbratura (Europe/Rome). L'ora non si mostra mai.
  stamped_on date not null,
  created_at timestamptz not null default now()
);
create index passport_stamps_user_idx on public.passport_stamps (user_id, stamped_on desc);
create index passport_stamps_business_idx on public.passport_stamps (business_id, stamped_on desc);
create index passport_stamps_event_idx on public.passport_stamps (event_id, stamped_on desc);

create table public.passport_login_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.passport_users(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index passport_login_codes_user_idx
  on public.passport_login_codes (user_id, created_at desc);

create table public.passport_consent_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.passport_users(id) on delete cascade,
  kind text not null check (kind in ('privacy', 'marketing', 'business_data')),
  granted boolean not null,
  created_at timestamptz not null default now()
);
create index passport_consent_events_user_idx
  on public.passport_consent_events (user_id, created_at desc);

create table public.passport_data_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.passport_users(id) on delete cascade,
  kind text not null check (kind in ('deletion', 'export')),
  status text not null default 'pending'
    check (status in ('pending', 'done')),
  note text not null default '' check (char_length(note) <= 1000),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index passport_data_requests_status_idx
  on public.passport_data_requests (status, created_at desc);

create table public.passport_rate_limits (
  bucket text primary key,
  window_start timestamptz not null default now(),
  count integer not null default 0
);

-- Limite semplice per bucket (IP o account): una finestra scorrevole fissa.
create or replace function public.passport_rate_take(
  p_bucket text,
  p_max integer,
  p_window_seconds integer
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.passport_rate_limits;
begin
  perform pg_advisory_xact_lock(hashtext(p_bucket));
  select * into v_row from public.passport_rate_limits where bucket = p_bucket for update;
  if not found then
    insert into public.passport_rate_limits (bucket, window_start, count)
    values (p_bucket, now(), 1);
    return p_max >= 1;
  end if;
  if v_row.window_start < now() - make_interval(secs => p_window_seconds) then
    update public.passport_rate_limits
      set window_start = now(), count = 1
      where bucket = p_bucket;
    return p_max >= 1;
  end if;
  if v_row.count >= p_max then
    return false;
  end if;
  update public.passport_rate_limits
    set count = count + 1
    where bucket = p_bucket;
  return true;
end;
$$;

-- Timbratura atomica: controlla evento aperto, impresa autorizzata e regola
-- anti-duplicato dell'evento, poi inserisce il timbro.
create or replace function public.passport_stamp(
  p_user_id uuid,
  p_business_id uuid,
  p_event_id uuid,
  p_date date default null
) returns table (id uuid, stamped_on date, created_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event public.passport_events;
  v_day date := coalesce(p_date, (now() at time zone 'Europe/Rome')::date);
  v_count integer;
  v_stamp public.passport_stamps;
begin
  select * into v_event from public.passport_events e where e.id = p_event_id;
  if not found or not v_event.active or v_day < v_event.starts_on or v_day > v_event.ends_on then
    raise exception 'EVENT_NOT_OPEN';
  end if;

  if not exists (
    select 1 from public.passport_event_businesses eb
    where eb.event_id = p_event_id
      and eb.business_id = p_business_id
      and eb.active
  ) then
    raise exception 'BUSINESS_NOT_AUTHORIZED';
  end if;

  if not exists (select 1 from public.passport_users u where u.id = p_user_id) then
    raise exception 'USER_NOT_FOUND';
  end if;

  perform pg_advisory_xact_lock(
    hashtext(p_user_id::text || ':' || p_event_id::text || ':' || p_business_id::text)
  );

  if v_event.duplicate_rule = 'event' then
    select count(*) into v_count
    from public.passport_stamps s
    where s.user_id = p_user_id and s.event_id = p_event_id;
  elsif v_event.duplicate_rule = 'day' then
    select count(*) into v_count
    from public.passport_stamps s
    where s.user_id = p_user_id
      and s.business_id = p_business_id
      and s.stamped_on = v_day;
  else
    select count(*) into v_count
    from public.passport_stamps s
    where s.user_id = p_user_id
      and s.business_id = p_business_id
      and s.event_id = p_event_id;
  end if;

  if v_count > 0 then
    raise exception 'DUPLICATE_STAMP';
  end if;

  insert into public.passport_stamps (user_id, business_id, event_id, stamped_on)
  values (p_user_id, p_business_id, p_event_id, v_day)
  returning * into v_stamp;

  return query select v_stamp.id, v_stamp.stamped_on, v_stamp.created_at;
end;
$$;

-- Nessun accesso diretto dal browser: passano tutte dal server.
alter table public.passport_events enable row level security;
alter table public.passport_businesses enable row level security;
alter table public.passport_event_businesses enable row level security;
alter table public.passport_users enable row level security;
alter table public.passport_stamps enable row level security;
alter table public.passport_login_codes enable row level security;
alter table public.passport_consent_events enable row level security;
alter table public.passport_data_requests enable row level security;
alter table public.passport_rate_limits enable row level security;

revoke all on table public.passport_events from anon, authenticated;
revoke all on table public.passport_businesses from anon, authenticated;
revoke all on table public.passport_event_businesses from anon, authenticated;
revoke all on table public.passport_users from anon, authenticated;
revoke all on table public.passport_stamps from anon, authenticated;
revoke all on table public.passport_login_codes from anon, authenticated;
revoke all on table public.passport_consent_events from anon, authenticated;
revoke all on table public.passport_data_requests from anon, authenticated;
revoke all on table public.passport_rate_limits from anon, authenticated;

revoke execute on function public.passport_rate_take(text, integer, integer) from anon, authenticated;
revoke execute on function public.passport_stamp(uuid, uuid, uuid, date) from anon, authenticated;

-- Le funzioni nascono eseguibili da PUBLIC: si chiude e si apre solo al server.
revoke execute on function public.passport_rate_take(text, integer, integer) from public;
revoke execute on function public.passport_stamp(uuid, uuid, uuid, date) from public;
grant execute on function public.passport_rate_take(text, integer, integer) to service_role;
grant execute on function public.passport_stamp(uuid, uuid, uuid, date) to service_role;

-- La service role del server deve poter leggere e scrivere le tabelle nuove.
grant select, insert, update, delete on table
  public.passport_events,
  public.passport_businesses,
  public.passport_event_businesses,
  public.passport_users,
  public.passport_stamps,
  public.passport_login_codes,
  public.passport_consent_events,
  public.passport_data_requests,
  public.passport_rate_limits
  to service_role;

commit;
