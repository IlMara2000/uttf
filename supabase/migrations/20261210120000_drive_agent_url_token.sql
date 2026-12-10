-- Fa scrivere al Mac solo l'URL del tunnel, senza la chiave service role.
--
-- `set_drive_agent_url(token, url)` e' l'unica cosa che `anon` puo' eseguire.
-- Controlla un token casuale (in tabella c'e' solo lo sha256) e accetta solo un
-- URL https del Quick Tunnel. Chi legge il token puo' al massimo falsare il
-- confronto dell'allarme "agente non raggiungibile": non tocca altri dati.

create table if not exists public.drive_agent_token (
  id boolean primary key default true check (id),
  token_sha256 text not null check (token_sha256 ~ '^[0-9a-f]{64}$'),
  updated_at timestamptz not null default now()
);

alter table public.drive_agent_token enable row level security;
-- Nessuna policy: si legge solo da qui dentro (security definer).
revoke all on public.drive_agent_token from anon, authenticated;

create or replace function public.set_drive_agent_url(p_token text, p_url text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  expected text;
begin
  if p_token is null or length(p_token) < 32 then
    raise exception 'token non valido' using errcode = '28000';
  end if;

  select token_sha256 into expected from public.drive_agent_token where id;
  if expected is null
     or encode(sha256(convert_to(p_token, 'UTF8')), 'hex') is distinct from expected then
    raise exception 'token non valido' using errcode = '28000';
  end if;

  -- Solo il Quick Tunnel: https, un solo nome host, niente porta ne' path.
  if p_url is null
     or p_url !~ '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?\.trycloudflare\.com$' then
    raise exception 'url non valido' using errcode = '22023';
  end if;

  insert into public.drive_agent_url (id, url, seen_at)
  values (true, p_url, now())
  on conflict (id) do update set url = excluded.url, seen_at = excluded.seen_at;
end;
$$;

revoke all on function public.set_drive_agent_url(text, text) from public;
grant execute on function public.set_drive_agent_url(text, text) to anon;
