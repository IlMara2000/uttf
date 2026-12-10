-- Policy di storage.objects per le foto del sito, nei bucket gallery-photos,
-- lab-photos, site-photos e team-photos. Esistevano solo nel database:
-- definizioni lette dal progetto UTTF. Le guardie e le policy dello staff
-- sono già in 20261024011706_security_hardening.sql.

-- Lettura pubblica: i quattro bucket sono pubblici, il filtro è per bucket.
drop policy if exists "Public reads gallery photos" on storage.objects;
create policy "Public reads gallery photos" on storage.objects
  as permissive for select to anon, authenticated
  using (bucket_id = 'gallery-photos');

drop policy if exists "Public reads laboratory photos" on storage.objects;
create policy "Public reads laboratory photos" on storage.objects
  as permissive for select to anon, authenticated
  using (bucket_id = 'lab-photos');

drop policy if exists "Public reads site photos" on storage.objects;
create policy "Public reads site photos" on storage.objects
  as permissive for select to anon, authenticated
  using (bucket_id = 'site-photos');

drop policy if exists "Public reads team photos" on storage.objects;
create policy "Public reads team photos" on storage.objects
  as permissive for select to anon, authenticated
  using (bucket_id = 'team-photos');

-- Caricamento da parte degli account: serve una sessione vera, non anonima.
-- Per gallery-photos serve anche essere staff o admin.
drop policy if exists "Accounts upload gallery photos" on storage.objects;
create policy "Accounts upload gallery photos" on storage.objects
  as permissive for insert to authenticated
  with check (
    bucket_id = 'gallery-photos'
    and (select auth.uid()) is not null
    and coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'false'
    and exists (
      select 1
      from public.authorized_users u
      where u.email = lower(auth.jwt() ->> 'email')
        and u.role = any (array['staff', 'admin'])
    )
  );

drop policy if exists "Accounts upload laboratory photos" on storage.objects;
create policy "Accounts upload laboratory photos" on storage.objects
  as permissive for insert to authenticated
  with check (
    bucket_id = 'lab-photos'
    and (select auth.uid()) is not null
    and coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'false'
  );

drop policy if exists "Accounts upload site photos" on storage.objects;
create policy "Accounts upload site photos" on storage.objects
  as permissive for insert to authenticated
  with check (
    bucket_id = 'site-photos'
    and (select auth.uid()) is not null
    and coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'false'
  );

drop policy if exists "Accounts upload team photos" on storage.objects;
create policy "Accounts upload team photos" on storage.objects
  as permissive for insert to authenticated
  with check (
    bucket_id = 'team-photos'
    and (select auth.uid()) is not null
    and coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'false'
  );
