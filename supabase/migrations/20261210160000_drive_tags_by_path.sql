-- I tag del drive si agganciano al percorso del file, non al remote_id.
-- L'agente assegna un remote_id nuovo quando ricostruisce l'indice: con la
-- chiave sul remote_id il tag restava appeso a un id che non esisteva più.
-- rel_path è unica in drive_assets, quindi regge la chiave esterna.
--
-- La migrazione non perde tag: prima copia il percorso dall'asset con lo stesso
-- remote_id. Le righe che restano senza percorso puntano ad asset già spariti
-- dall'indice e vengono tolte (la chiave esterna le avrebbe comunque cancellate
-- al primo aggiornamento). Si può eseguire più volte.

alter table public.drive_asset_tags
  add column if not exists rel_path text;

-- Solo la prima volta: dopo la migrazione la colonna asset_id non esiste più.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'drive_asset_tags'
      and column_name = 'asset_id'
  ) then
    update public.drive_asset_tags t
    set rel_path = a.rel_path
    from public.drive_assets a
    where a.remote_id = t.asset_id
      and t.rel_path is null;
  end if;
end $$;

delete from public.drive_asset_tags where rel_path is null;

alter table public.drive_asset_tags drop constraint if exists drive_asset_tags_pkey;
alter table public.drive_asset_tags drop constraint if exists drive_asset_tags_asset_id_fkey;
alter table public.drive_asset_tags drop column if exists asset_id;

alter table public.drive_asset_tags alter column rel_path set not null;
alter table public.drive_asset_tags
  add constraint drive_asset_tags_pkey primary key (rel_path, tag_id);
alter table public.drive_asset_tags drop constraint if exists drive_asset_tags_rel_path_fkey;
alter table public.drive_asset_tags
  add constraint drive_asset_tags_rel_path_fkey
  foreign key (rel_path) references public.drive_assets(rel_path)
  on update cascade on delete cascade;

-- "quali file hanno questo tag" è la lettura più frequente dopo l'elenco.
create index if not exists drive_asset_tags_tag_idx
  on public.drive_asset_tags (tag_id);
