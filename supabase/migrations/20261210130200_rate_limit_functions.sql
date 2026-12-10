-- Funzioni dei limiti di richiesta, nella versione che gira davvero sul database.
-- take_registration_slot mancava dal repo. take_booking_slot era già creata da
-- 20261117142218_booking_rate_limits.sql, ma il database ha una versione diversa:
-- qui viene riallineata. Solo il service role può eseguirle.

create or replace function public.take_registration_slot(bucket_key text) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare n integer;
begin
  delete from public.registration_rate_limits where expires_at < now();
  insert into public.registration_rate_limits(key, hits, expires_at)
  values (bucket_key, 1, now() + interval '1 hour')
  on conflict(key) do update set hits = public.registration_rate_limits.hits + 1
  returning hits into n;
  return n <= 15;
end $$;

revoke all on function public.take_registration_slot(text) from public, anon, authenticated;
grant execute on function public.take_registration_slot(text) to service_role;

-- Versione presente nel database: non cancella le righe scadute, le azzera
-- al primo inserimento dopo la scadenza.
create or replace function public.take_booking_slot(bucket_key text) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare n integer;
begin
  insert into public.booking_rate_limits(key, hits, expires_at)
  values (bucket_key, 1, now() + interval '1 hour')
  on conflict(key) do update set
    hits = case
      when public.booking_rate_limits.expires_at < now() then 1
      else public.booking_rate_limits.hits + 1
    end,
    expires_at = case
      when public.booking_rate_limits.expires_at < now() then now() + interval '1 hour'
      else public.booking_rate_limits.expires_at
    end
  returning hits into n;
  return n <= 15;
end $$;

revoke all on function public.take_booking_slot(text) from public, anon, authenticated;
grant execute on function public.take_booking_slot(text) to service_role;
