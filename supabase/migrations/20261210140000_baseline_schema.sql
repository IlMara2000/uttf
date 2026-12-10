-- Schema di base del gestionale: le tabelle, i permessi e le policy che
-- esistono nel database dal principio ma non avevano un file di migrazione.
-- Definizioni lette dal progetto UTTF, non inventate. Nessun dato.
--
-- Come si applica: si può eseguire anche sul progetto attuale. Le tabelle usano
-- "if not exists", quindi quelle già presenti non vengono toccate; le policy
-- vengono ricreate uguali. Le chiavi esterne puntano a auth.users, e le policy
-- usano auth.uid(), auth.jwt() e private.staff_role(), che Supabase fornisce.
--
-- Attenzione ai permessi: molte tabelle vecchie lasciano scrivere ad anon e
-- authenticated. Qui sono ricopiati come sono nel database, non come dovrebbero
-- essere. Le guardie "Staff insert/update/delete guard" limitano le scritture
-- alle persone dello staff.

-- Il vincolo bio_page_links_check usa questa funzione: va creata prima.
CREATE OR REPLACE FUNCTION public.valid_bio_links(items jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare item jsonb; seen text[] := '{}';
begin
  if jsonb_typeof(items) is distinct from 'array' then return false; end if;
  if jsonb_array_length(items) > 50 then return false; end if;
  for item in select value from jsonb_array_elements(items) loop
    if jsonb_typeof(item) is distinct from 'object'
      or jsonb_typeof(item->'id') is distinct from 'string'
      or length(item->>'id') not between 1 and 100
      or (item->>'id') = any(seen)
      or jsonb_typeof(item->'title') is distinct from 'string'
      or length(trim(item->>'title')) not between 1 and 100
      or jsonb_typeof(item->'description') is distinct from 'string'
      or length(item->>'description') > 200
      or jsonb_typeof(item->'visible') is distinct from 'boolean'
      or jsonb_typeof(item->'url') is distinct from 'string'
      or length(item->>'url') not between 1 and 2000
      or (item->>'url') ~ '[[:space:][:cntrl:]\\]'
      or not ((item->>'url') ~ '^/([^/]|$)' or (item->>'url') ~* '^(https?://[^/]+|mailto:[^@]+@[^@]+|tel:[+0-9])')
      then return false; end if;
    seen := array_append(seen, item->>'id');
  end loop;
  return true;
end;
$function$;

create table if not exists public.authorized_users (
  id uuid default gen_random_uuid() not null,
  email text not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  role text default 'staff'::text,
  constraint authorized_users_email_key UNIQUE (email),
  constraint authorized_users_pkey PRIMARY KEY (id),
  constraint authorized_users_role_check CHECK ((role = ANY (ARRAY['admin'::text, 'staff'::text])))
);
alter table public.authorized_users enable row level security;
grant delete, insert, references, select, trigger, truncate, update on public.authorized_users to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.authorized_users to service_role;

create table if not exists public.allowed_users (
  id uuid default gen_random_uuid() not null,
  email text not null,
  created_at timestamp with time zone default now(),
  constraint allowed_users_email_key UNIQUE (email),
  constraint allowed_users_pkey PRIMARY KEY (id)
);
alter table public.allowed_users enable row level security;
grant delete, insert, references, select, trigger, truncate, update on public.allowed_users to anon;
grant delete, insert, references, select, trigger, truncate, update on public.allowed_users to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.allowed_users to service_role;

create table if not exists public.profiles (
  id uuid not null,
  email text not null,
  username text,
  full_name text,
  account_color text default '#FF914D'::text not null,
  constraint profiles_account_color_hex_check CHECK ((account_color ~ '^#[0-9A-Fa-f]{6}$'::text)),
  constraint profiles_pkey PRIMARY KEY (id)
);
alter table public.profiles enable row level security;
grant delete, insert, references, select, trigger, truncate, update on public.profiles to anon;
grant delete, insert, references, select, trigger, truncate, update on public.profiles to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.profiles to service_role;

create table if not exists public.notes (
  id uuid default gen_random_uuid() not null,
  title text not null,
  content text,
  attachments text[] default '{}'::text[],
  user_id uuid,
  updated_at timestamp with time zone default timezone('utc'::text, now()),
  constraint notes_pkey PRIMARY KEY (id)
);
alter table public.notes enable row level security;
grant delete, insert, references, select, trigger, truncate, update on public.notes to anon;
grant delete, insert, references, select, trigger, truncate, update on public.notes to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.notes to service_role;

create table if not exists public.tasks (
  id uuid default gen_random_uuid() not null,
  title text not null,
  description text,
  status text default 'todo'::text,
  priority text default 'medium'::text,
  assigned_to uuid[],
  created_at timestamp with time zone default now(),
  deadline date,
  end_date date,
  time text,
  constraint tasks_pkey PRIMARY KEY (id),
  constraint tasks_priority_check CHECK ((priority = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text]))),
  constraint tasks_status_check CHECK ((status = ANY (ARRAY['todo'::text, 'in_progress'::text, 'done'::text])))
);
alter table public.tasks enable row level security;
grant delete, insert, references, select, trigger, truncate, update on public.tasks to anon;
grant delete, insert, references, select, trigger, truncate, update on public.tasks to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.tasks to service_role;

create table if not exists public.publications (
  id uuid default gen_random_uuid() not null,
  title text not null,
  content text,
  image_url text,
  created_at timestamp with time zone default now(),
  created_by uuid,
  description text,
  constraint publications_pkey PRIMARY KEY (id)
);
alter table public.publications enable row level security;
grant delete, insert, references, select, trigger, truncate, update on public.publications to anon;
grant delete, insert, references, select, trigger, truncate, update on public.publications to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.publications to service_role;

create table if not exists public.reviews (
  id bigint not null,
  created_at timestamp with time zone default now() not null,
  author_name text not null,
  comment text not null,
  rating numeric not null,
  constraint review_text_limits CHECK (((length(author_name) <= 120) AND (length(comment) <= 4000))) NOT VALID,
  constraint reviews_author_name_check CHECK ((char_length(TRIM(BOTH FROM author_name)) > 0)),
  constraint reviews_comment_check CHECK ((char_length(TRIM(BOTH FROM comment)) > 0)),
  constraint reviews_pkey PRIMARY KEY (id),
  constraint reviews_rating_check CHECK (((rating >= 0.5) AND (rating <= 5.0)))
);
alter table public.reviews enable row level security;
grant delete, insert, references, select, trigger, truncate, update on public.reviews to anon;
grant delete, insert, references, select, trigger, truncate, update on public.reviews to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.reviews to service_role;

create table if not exists public.events (
  id uuid default gen_random_uuid() not null,
  title text not null,
  description text,
  event_date date not null,
  category text default 'event'::text,
  created_at timestamp with time zone default now(),
  created_by uuid,
  constraint events_category_check CHECK ((category = ANY (ARRAY['event'::text, 'release'::text, 'meeting'::text, 'deadline'::text]))),
  constraint events_pkey PRIMARY KEY (id)
);
alter table public.events enable row level security;
grant delete, insert, references, select, trigger, truncate, update on public.events to anon;
grant delete, insert, references, select, trigger, truncate, update on public.events to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.events to service_role;

create table if not exists public.labs (
  slug text not null,
  title text not null,
  description text not null,
  "detailIntro" text not null,
  tags text[] not null,
  active boolean default false not null,
  "primaryLabel" text not null,
  "primaryUrl" text not null,
  "secondaryLabel" text not null,
  "secondaryUrl" text not null,
  photos text[] default '{}'::text[] not null,
  version integer default 0 not null,
  registration_config jsonb default '{}'::jsonb not null,
  constraint lab_photo_urls CHECK (((cardinality(photos) = 0) OR (array_to_string(photos, ','::text) ~ '^https://oieqtrfeoyfabyjirrqa[.]supabase[.]co/storage/v1/object/public/lab-photos/[a-z0-9/-]+[.](jpg|png|webp)(,https://oieqtrfeoyfabyjirrqa[.]supabase[.]co/storage/v1/object/public/lab-photos/[a-z0-9/-]+[.](jpg|png|webp))*$'::text))),
  constraint labs_description_check CHECK (((length(TRIM(BOTH FROM description)) >= 1) AND (length(TRIM(BOTH FROM description)) <= 2000))),
  constraint "labs_detailIntro_check" CHECK (((length(TRIM(BOTH FROM "detailIntro")) >= 1) AND (length(TRIM(BOTH FROM "detailIntro")) <= 4000))),
  constraint labs_photos_check CHECK (((cardinality(photos) <= 8) AND (array_to_string(photos, ','::text) !~ '[[:space:][:cntrl:]]'::text))),
  constraint labs_pkey PRIMARY KEY (slug),
  constraint "labs_primaryLabel_check" CHECK (((length(TRIM(BOTH FROM "primaryLabel")) >= 1) AND (length(TRIM(BOTH FROM "primaryLabel")) <= 80))),
  constraint "labs_primaryUrl_check" CHECK (((length("primaryUrl") <= 2000) AND ("primaryUrl" !~ '[[:space:][:cntrl:]\\]'::text) AND ("primaryUrl" ~* '^(/([^/]|$)|https?://[^/]+|mailto:[^@]+@[^@]+|tel:[+0-9])'::text))),
  constraint labs_registration_config_check CHECK (((jsonb_typeof(registration_config) = 'object'::text) AND (octet_length((registration_config)::text) <= 64000))),
  constraint "labs_secondaryLabel_check" CHECK (((length(TRIM(BOTH FROM "secondaryLabel")) >= 1) AND (length(TRIM(BOTH FROM "secondaryLabel")) <= 80))),
  constraint "labs_secondaryUrl_check" CHECK (((length("secondaryUrl") <= 2000) AND ("secondaryUrl" !~ '[[:space:][:cntrl:]\\]'::text) AND ("secondaryUrl" ~* '^(/([^/]|$)|https?://[^/]+|mailto:[^@]+@[^@]+|tel:[+0-9])'::text))),
  constraint labs_tags_check CHECK (((cardinality(tags) <= 40) AND (length(array_to_string(tags, ','::text)) <= 500))),
  constraint labs_title_check CHECK (((length(TRIM(BOTH FROM title)) >= 1) AND (length(TRIM(BOTH FROM title)) <= 120))),
  constraint labs_version_check CHECK ((version >= 0))
);
alter table public.labs enable row level security;
grant select on public.labs to anon;
grant select on public.labs to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.labs to service_role;

create table if not exists public.bio_page (
  id smallint default 1 not null,
  links jsonb not null,
  version integer default 0 not null,
  constraint bio_page_id_check CHECK ((id = 1)),
  constraint bio_page_links_check CHECK (valid_bio_links(links)),
  constraint bio_page_pkey PRIMARY KEY (id),
  constraint bio_page_version_check CHECK ((version >= 0))
);
alter table public.bio_page enable row level security;
grant delete, insert, references, select, trigger, truncate, update on public.bio_page to anon;
grant delete, insert, references, select, trigger, truncate, update on public.bio_page to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.bio_page to service_role;

create table if not exists public.team_intro (
  id smallint default 1 not null,
  title text not null,
  subtitle text not null,
  accent text not null,
  description text not null,
  version integer default 0 not null,
  constraint team_intro_accent_check CHECK (((length(TRIM(BOTH FROM accent)) >= 1) AND (length(TRIM(BOTH FROM accent)) <= 80))),
  constraint team_intro_description_check CHECK (((length(TRIM(BOTH FROM description)) >= 1) AND (length(TRIM(BOTH FROM description)) <= 2000))),
  constraint team_intro_id_check CHECK ((id = 1)),
  constraint team_intro_pkey PRIMARY KEY (id),
  constraint team_intro_subtitle_check CHECK (((length(TRIM(BOTH FROM subtitle)) >= 1) AND (length(TRIM(BOTH FROM subtitle)) <= 80))),
  constraint team_intro_title_check CHECK (((length(TRIM(BOTH FROM title)) >= 1) AND (length(TRIM(BOTH FROM title)) <= 80))),
  constraint team_intro_version_check CHECK ((version >= 0))
);
alter table public.team_intro enable row level security;
grant select on public.team_intro to anon;
grant select on public.team_intro to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.team_intro to service_role;

create table if not exists public.team_members (
  id uuid default gen_random_uuid() not null,
  sort_order bigint not null,
  name text not null,
  role text not null,
  description text not null,
  image text default '/team/placeholder.svg'::text not null,
  photo_position integer default 50 not null,
  skills text[] default '{}'::text[] not null,
  tags text[] default '{}'::text[] not null,
  link_url text default ''::text not null,
  link_label text default ''::text not null,
  version integer default 0 not null,
  constraint team_members_description_check CHECK (((length(TRIM(BOTH FROM description)) >= 1) AND (length(TRIM(BOTH FROM description)) <= 3000))),
  constraint team_members_image_check CHECK (((image = ANY (ARRAY['/team/elle-pio.jpg'::text, '/team/drew.jpg'::text, '/team/placeholder.svg'::text, '/team/gioitz.jpg'::text, '/team/geo.jpg'::text, '/team/den.jpg'::text])) OR (image ~ '^https://oieqtrfeoyfabyjirrqa[.]supabase[.]co/storage/v1/object/public/team-photos/[a-z0-9-]+/[a-z0-9-]+[.](jpg|png|webp)$'::text))),
  constraint team_members_link_label_check CHECK ((length(link_label) <= 80)),
  constraint team_members_link_url_check CHECK (((link_url = ''::text) OR ((length(link_url) <= 2000) AND (link_url !~ '[[:space:][:cntrl:]\\]'::text) AND (link_url ~* '^(/([^/]|$)|https?://[^/]+|mailto:[^@]+@[^@]+|tel:[+0-9])'::text)))),
  constraint team_members_name_check CHECK (((length(TRIM(BOTH FROM name)) >= 1) AND (length(TRIM(BOTH FROM name)) <= 120))),
  constraint team_members_photo_position_check CHECK (((photo_position >= 0) AND (photo_position <= 100))),
  constraint team_members_pkey PRIMARY KEY (id),
  constraint team_members_role_check CHECK (((length(TRIM(BOTH FROM role)) >= 1) AND (length(TRIM(BOTH FROM role)) <= 160))),
  constraint team_members_skills_check CHECK (((cardinality(skills) <= 20) AND (length(array_to_string(skills, ','::text)) <= 500))),
  constraint team_members_tags_check CHECK (((cardinality(tags) <= 20) AND (length(array_to_string(tags, ','::text)) <= 500))),
  constraint team_members_version_check CHECK ((version >= 0))
);
alter table public.team_members enable row level security;
grant select on public.team_members to anon;
grant select on public.team_members to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.team_members to service_role;

create table if not exists public.gallery_intro (
  id smallint default 1 not null,
  title text not null,
  subtitle text not null,
  accent text not null,
  description text not null,
  version integer default 0 not null,
  constraint gallery_intro_accent_check CHECK (((length(TRIM(BOTH FROM accent)) >= 1) AND (length(TRIM(BOTH FROM accent)) <= 80))),
  constraint gallery_intro_description_check CHECK (((length(TRIM(BOTH FROM description)) >= 1) AND (length(TRIM(BOTH FROM description)) <= 2000))),
  constraint gallery_intro_id_check CHECK ((id = 1)),
  constraint gallery_intro_pkey PRIMARY KEY (id),
  constraint gallery_intro_subtitle_check CHECK ((length(subtitle) <= 80)),
  constraint gallery_intro_title_check CHECK (((length(TRIM(BOTH FROM title)) >= 1) AND (length(TRIM(BOTH FROM title)) <= 80))),
  constraint gallery_intro_version_check CHECK ((version >= 0))
);
alter table public.gallery_intro enable row level security;
grant select on public.gallery_intro to anon;
grant select on public.gallery_intro to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.gallery_intro to service_role;

create table if not exists public.gallery_artworks (
  id uuid default gen_random_uuid() not null,
  sort_order bigint not null,
  name text not null,
  role text not null,
  description text not null,
  image text not null,
  photo_position integer default 50 not null,
  skills text[] default '{}'::text[] not null,
  tags text[] default '{}'::text[] not null,
  link_url text default ''::text not null,
  link_label text default ''::text not null,
  archived boolean default false not null,
  version integer default 0 not null,
  constraint gallery_artworks_description_check CHECK (((length(TRIM(BOTH FROM description)) >= 1) AND (length(TRIM(BOTH FROM description)) <= 3000))),
  constraint gallery_artworks_image_check CHECK (((image = ANY (ARRAY['/instagram/post1.jpeg'::text, '/instagram/post2.jpeg'::text, '/instagram/post3.jpeg'::text, '/instagram/post4.jpeg'::text, '/labs/foto1.jpeg'::text, '/labs/foto2.jpeg'::text])) OR (image ~ '^https://oieqtrfeoyfabyjirrqa[.]supabase[.]co/storage/v1/object/public/gallery-photos/[a-z0-9-]+/[a-z0-9-]+[.](jpg|png|webp)$'::text))),
  constraint gallery_artworks_link_label_check CHECK ((length(link_label) <= 80)),
  constraint gallery_artworks_link_url_check CHECK (((link_url = ''::text) OR ((length(link_url) <= 2000) AND (link_url !~ '[[:space:][:cntrl:]\\]'::text) AND (link_url ~* '^(/([^/]|$)|https?://[^/]+|mailto:[^@]+@[^@]+|tel:[+0-9])'::text)))),
  constraint gallery_artworks_name_check CHECK (((length(TRIM(BOTH FROM name)) >= 1) AND (length(TRIM(BOTH FROM name)) <= 120))),
  constraint gallery_artworks_photo_position_check CHECK (((photo_position >= 0) AND (photo_position <= 100))),
  constraint gallery_artworks_pkey PRIMARY KEY (id),
  constraint gallery_artworks_role_check CHECK (((length(TRIM(BOTH FROM role)) >= 1) AND (length(TRIM(BOTH FROM role)) <= 160))),
  constraint gallery_artworks_skills_check CHECK (((cardinality(skills) <= 20) AND (length(array_to_string(skills, ','::text)) <= 500))),
  constraint gallery_artworks_tags_check CHECK (((cardinality(tags) <= 20) AND (length(array_to_string(tags, ','::text)) <= 500))),
  constraint gallery_artworks_version_check CHECK ((version >= 0))
);
alter table public.gallery_artworks enable row level security;
grant select on public.gallery_artworks to anon;
grant select on public.gallery_artworks to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.gallery_artworks to service_role;

create table if not exists public.home_photo (
  id smallint default 1 not null,
  url text not null,
  version integer default 0 not null,
  constraint home_photo_id_check CHECK ((id = 1)),
  constraint home_photo_pkey PRIMARY KEY (id),
  constraint home_photo_url_check CHECK (((url = '/labs/foto1.jpeg'::text) OR (url ~ '^https://oieqtrfeoyfabyjirrqa[.]supabase[.]co/storage/v1/object/public/site-photos/home/[a-z0-9-]+[.](jpg|png|webp)$'::text))),
  constraint home_photo_version_check CHECK ((version >= 0))
);
alter table public.home_photo enable row level security;
grant select on public.home_photo to anon;
grant select on public.home_photo to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.home_photo to service_role;

create table if not exists public.newsletter_subscribers (
  id uuid default gen_random_uuid() not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  name text not null,
  email text not null,
  phone text,
  consent_at timestamp with time zone,
  consent_version text,
  consent_ip_hash text,
  constraint newsletter_subscribers_pkey PRIMARY KEY (id)
);
alter table public.newsletter_subscribers enable row level security;
grant delete, insert, references, select, trigger, truncate, update on public.newsletter_subscribers to anon;
grant delete, insert, references, select, trigger, truncate, update on public.newsletter_subscribers to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.newsletter_subscribers to service_role;

create table if not exists public.activities (
  id bigint not null,
  created_at timestamp with time zone default now() not null,
  title text,
  description text,
  status uuid default gen_random_uuid(),
  deadline timestamp without time zone,
  is_public boolean default false,
  constraint activities_pkey PRIMARY KEY (id)
);
alter table public.activities enable row level security;
grant delete, insert, references, select, trigger, truncate, update on public.activities to anon;
grant delete, insert, references, select, trigger, truncate, update on public.activities to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.activities to service_role;

create table if not exists public.activity_assignments (
  id uuid default gen_random_uuid() not null,
  activity_id bigint,
  profile_id bigint,
  constraint activity_assignments_pkey PRIMARY KEY (id)
);
alter table public.activity_assignments enable row level security;
grant delete, insert, references, select, trigger, truncate, update on public.activity_assignments to anon;
grant delete, insert, references, select, trigger, truncate, update on public.activity_assignments to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.activity_assignments to service_role;

create table if not exists public.media_storage (
  id bigint not null,
  created_at timestamp with time zone default now() not null,
  file_url text,
  is_social_ready boolean,
  activity_id bigint,
  constraint media_storage_pkey PRIMARY KEY (id)
);
alter table public.media_storage enable row level security;
grant delete, insert, references, select, trigger, truncate, update on public.media_storage to anon;
grant delete, insert, references, select, trigger, truncate, update on public.media_storage to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.media_storage to service_role;

create table if not exists public.social_posts (
  id uuid default gen_random_uuid() not null,
  activity_id bigint,
  media_id bigint,
  platform text,
  caption text,
  scheduled_at timestamp with time zone,
  published_at timestamp with time zone,
  status text default 'draft'::text,
  constraint social_posts_pkey PRIMARY KEY (id)
);
alter table public.social_posts enable row level security;
grant delete, insert, references, select, trigger, truncate, update on public.social_posts to anon;
grant delete, insert, references, select, trigger, truncate, update on public.social_posts to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.social_posts to service_role;

create table if not exists public.meeting_recordings (
  id uuid default gen_random_uuid() not null,
  created_by uuid not null,
  mode text not null,
  title text not null,
  location text,
  speaker_label text,
  mime_type text default 'audio/webm'::text not null,
  started_at timestamp with time zone not null,
  recorded_ms integer default 0 not null,
  pauses jsonb default '[]'::jsonb not null,
  chunk_count integer default 0 not null,
  status text default 'recording'::text not null,
  note_id uuid,
  transcript jsonb,
  error text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint meeting_recordings_chunk_count_check CHECK (((chunk_count >= 0) AND (chunk_count <= 6000))),
  constraint meeting_recordings_location_check CHECK (((location IS NULL) OR (char_length(location) <= 200))),
  constraint meeting_recordings_mime_type_check CHECK ((char_length(mime_type) <= 120)),
  constraint meeting_recordings_mode_check CHECK ((mode = ANY (ARRAY['call'::text, 'standalone'::text]))),
  constraint meeting_recordings_pauses_check CHECK ((jsonb_typeof(pauses) = 'array'::text)),
  constraint meeting_recordings_pkey PRIMARY KEY (id),
  constraint meeting_recordings_recorded_ms_check CHECK ((recorded_ms >= 0)),
  constraint meeting_recordings_speaker_label_check CHECK (((speaker_label IS NULL) OR (char_length(speaker_label) <= 120))),
  constraint meeting_recordings_status_check CHECK ((status = ANY (ARRAY['recording'::text, 'stopped'::text, 'transcribing'::text, 'ready'::text, 'failed'::text]))),
  constraint meeting_recordings_title_check CHECK (((char_length(TRIM(BOTH FROM title)) >= 1) AND (char_length(TRIM(BOTH FROM title)) <= 200)))
);
create index if not exists meeting_recordings_owner_idx ON public.meeting_recordings USING btree (created_by, started_at DESC);
alter table public.meeting_recordings enable row level security;
revoke all on public.meeting_recordings from anon, authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.meeting_recordings to service_role;

create table if not exists public.meeting_recording_chunks (
  recording_id uuid not null,
  chunk_index integer not null,
  hash text not null,
  byte_size integer not null,
  storage_path text not null,
  uploaded_at timestamp with time zone default now() not null,
  constraint meeting_recording_chunks_byte_size_check CHECK ((byte_size > 0)),
  constraint meeting_recording_chunks_chunk_index_check CHECK (((chunk_index >= 0) AND (chunk_index <= 5999))),
  constraint meeting_recording_chunks_hash_check CHECK ((hash ~ '^[0-9a-f]{64}$'::text)),
  constraint meeting_recording_chunks_pkey PRIMARY KEY (recording_id, chunk_index),
  constraint meeting_recording_chunks_storage_path_check CHECK ((char_length(storage_path) <= 400))
);
alter table public.meeting_recording_chunks enable row level security;
revoke all on public.meeting_recording_chunks from anon, authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.meeting_recording_chunks to service_role;

create table if not exists public.activity_registrations (
  id uuid not null,
  created_at timestamp with time zone default now() not null,
  lab_slug text not null,
  activity_title text not null,
  participant_name text not null,
  status text default 'pending'::text not null,
  submission_hash text not null,
  snapshot jsonb not null,
  files jsonb default '[]'::jsonb not null,
  constraint activity_registrations_pkey PRIMARY KEY (id),
  constraint activity_registrations_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'received'::text, 'reviewed'::text, 'declined'::text])))
);
create index if not exists activity_registrations_created ON public.activity_registrations USING btree (created_at DESC);
create index if not exists activity_registrations_lab ON public.activity_registrations USING btree (lab_slug);
alter table public.activity_registrations enable row level security;
revoke all on public.activity_registrations from anon, authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.activity_registrations to service_role;

-- Chiavi esterne, dopo la creazione di tutte le tabelle.
alter table public.profiles drop constraint if exists profiles_id_fkey;
alter table public.profiles add constraint profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.notes drop constraint if exists notes_user_id_fkey;
alter table public.notes add constraint notes_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id);
alter table public.publications drop constraint if exists publications_created_by_fkey;
alter table public.publications add constraint publications_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table public.events drop constraint if exists events_created_by_fkey;
alter table public.events add constraint events_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table public.activity_assignments drop constraint if exists activity_assignments_activity_id_fkey;
alter table public.activity_assignments add constraint activity_assignments_activity_id_fkey FOREIGN KEY (activity_id) REFERENCES activities(id) ON DELETE CASCADE;
alter table public.media_storage drop constraint if exists media_storage_activity_id_fkey;
alter table public.media_storage add constraint media_storage_activity_id_fkey FOREIGN KEY (activity_id) REFERENCES activities(id) ON DELETE SET NULL;
alter table public.social_posts drop constraint if exists social_posts_activity_id_fkey;
alter table public.social_posts add constraint social_posts_activity_id_fkey FOREIGN KEY (activity_id) REFERENCES activities(id);
alter table public.social_posts drop constraint if exists social_posts_media_id_fkey;
alter table public.social_posts add constraint social_posts_media_id_fkey FOREIGN KEY (media_id) REFERENCES media_storage(id);
alter table public.meeting_recordings drop constraint if exists meeting_recordings_created_by_fkey;
alter table public.meeting_recordings add constraint meeting_recordings_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.meeting_recording_chunks drop constraint if exists meeting_recording_chunks_recording_id_fkey;
alter table public.meeting_recording_chunks add constraint meeting_recording_chunks_recording_id_fkey FOREIGN KEY (recording_id) REFERENCES meeting_recordings(id) ON DELETE CASCADE;
alter table public.activity_registrations drop constraint if exists activity_registrations_lab_slug_fkey;
alter table public.activity_registrations add constraint activity_registrations_lab_slug_fkey FOREIGN KEY (lab_slug) REFERENCES labs(slug);

drop policy if exists "Current staff CRM access" on public.activities;
create policy "Current staff CRM access" on public.activities as permissive for all to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL))
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Current staff CRM access" on public.activity_assignments;
create policy "Current staff CRM access" on public.activity_assignments as permissive for all to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL))
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Admins manage membership" on public.authorized_users;
create policy "Admins manage membership" on public.authorized_users as permissive for all to authenticated
  using ((( SELECT private.staff_role() AS staff_role) = 'admin'::text))
  with check ((( SELECT private.staff_role() AS staff_role) = 'admin'::text));
drop policy if exists "Own membership or admin" on public.authorized_users;
create policy "Own membership or admin" on public.authorized_users as permissive for select to authenticated
  using (((lower(email) = lower(( SELECT (auth.jwt() ->> 'email'::text)))) OR (( SELECT private.staff_role() AS staff_role) = 'admin'::text)));
drop policy if exists "Read link in bio" on public.bio_page;
create policy "Read link in bio" on public.bio_page as permissive for select to anon, authenticated
  using (true);
drop policy if exists "Staff delete guard" on public.bio_page;
create policy "Staff delete guard" on public.bio_page as restrictive for delete to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff edits link in bio" on public.bio_page;
create policy "Staff edits link in bio" on public.bio_page as permissive for update to authenticated
  using (((( SELECT auth.uid() AS uid) IS NOT NULL) AND (COALESCE(( SELECT (auth.jwt() ->> 'is_anonymous'::text)), 'false'::text) = 'false'::text) AND (EXISTS ( SELECT 1
   FROM authorized_users
  WHERE (authorized_users.email = lower(( SELECT (auth.jwt() ->> 'email'::text))))))))
  with check (((( SELECT auth.uid() AS uid) IS NOT NULL) AND (COALESCE(( SELECT (auth.jwt() ->> 'is_anonymous'::text)), 'false'::text) = 'false'::text) AND (EXISTS ( SELECT 1
   FROM authorized_users
  WHERE (authorized_users.email = lower(( SELECT (auth.jwt() ->> 'email'::text))))))));
drop policy if exists "Staff insert guard" on public.bio_page;
create policy "Staff insert guard" on public.bio_page as restrictive for insert to authenticated
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff update guard" on public.bio_page;
create policy "Staff update guard" on public.bio_page as restrictive for update to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL))
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Current staff CRM access" on public.events;
create policy "Current staff CRM access" on public.events as permissive for all to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL))
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Accounts add gallery members" on public.gallery_artworks;
create policy "Accounts add gallery members" on public.gallery_artworks as permissive for insert to authenticated
  with check (((( SELECT auth.uid() AS uid) IS NOT NULL) AND (COALESCE(( SELECT (auth.jwt() ->> 'is_anonymous'::text)), 'false'::text) = 'false'::text) AND (EXISTS ( SELECT 1
   FROM authorized_users
  WHERE ((authorized_users.email = lower(( SELECT (auth.jwt() ->> 'email'::text)))) AND (authorized_users.role = ANY (ARRAY['staff'::text, 'admin'::text])))))));
drop policy if exists "Accounts edit gallery members" on public.gallery_artworks;
create policy "Accounts edit gallery members" on public.gallery_artworks as permissive for update to authenticated
  using (((( SELECT auth.uid() AS uid) IS NOT NULL) AND (COALESCE(( SELECT (auth.jwt() ->> 'is_anonymous'::text)), 'false'::text) = 'false'::text) AND (EXISTS ( SELECT 1
   FROM authorized_users
  WHERE ((authorized_users.email = lower(( SELECT (auth.jwt() ->> 'email'::text)))) AND (authorized_users.role = ANY (ARRAY['staff'::text, 'admin'::text])))))))
  with check (((( SELECT auth.uid() AS uid) IS NOT NULL) AND (COALESCE(( SELECT (auth.jwt() ->> 'is_anonymous'::text)), 'false'::text) = 'false'::text) AND (EXISTS ( SELECT 1
   FROM authorized_users
  WHERE ((authorized_users.email = lower(( SELECT (auth.jwt() ->> 'email'::text)))) AND (authorized_users.role = ANY (ARRAY['staff'::text, 'admin'::text])))))));
drop policy if exists "Public reads gallery" on public.gallery_artworks;
create policy "Public reads gallery" on public.gallery_artworks as permissive for select to anon, authenticated
  using ((NOT archived));
drop policy if exists "Staff reads archived artworks" on public.gallery_artworks;
create policy "Staff reads archived artworks" on public.gallery_artworks as permissive for select to authenticated
  using ((EXISTS ( SELECT 1
   FROM authorized_users
  WHERE ((authorized_users.email = lower(( SELECT (auth.jwt() ->> 'email'::text)))) AND (authorized_users.role = ANY (ARRAY['staff'::text, 'admin'::text]))))));
drop policy if exists "Accounts edit gallery intro" on public.gallery_intro;
create policy "Accounts edit gallery intro" on public.gallery_intro as permissive for update to authenticated
  using (((( SELECT auth.uid() AS uid) IS NOT NULL) AND (COALESCE(( SELECT (auth.jwt() ->> 'is_anonymous'::text)), 'false'::text) = 'false'::text) AND (EXISTS ( SELECT 1
   FROM authorized_users
  WHERE ((authorized_users.email = lower(( SELECT (auth.jwt() ->> 'email'::text)))) AND (authorized_users.role = ANY (ARRAY['staff'::text, 'admin'::text])))))))
  with check (((( SELECT auth.uid() AS uid) IS NOT NULL) AND (COALESCE(( SELECT (auth.jwt() ->> 'is_anonymous'::text)), 'false'::text) = 'false'::text) AND (EXISTS ( SELECT 1
   FROM authorized_users
  WHERE ((authorized_users.email = lower(( SELECT (auth.jwt() ->> 'email'::text)))) AND (authorized_users.role = ANY (ARRAY['staff'::text, 'admin'::text])))))));
drop policy if exists "Public reads gallery intro" on public.gallery_intro;
create policy "Public reads gallery intro" on public.gallery_intro as permissive for select to anon, authenticated
  using (true);
drop policy if exists "Accounts edit home photo" on public.home_photo;
create policy "Accounts edit home photo" on public.home_photo as permissive for update to authenticated
  using (((( SELECT auth.uid() AS uid) IS NOT NULL) AND (COALESCE(( SELECT (auth.jwt() ->> 'is_anonymous'::text)), 'false'::text) = 'false'::text)))
  with check (((( SELECT auth.uid() AS uid) IS NOT NULL) AND (COALESCE(( SELECT (auth.jwt() ->> 'is_anonymous'::text)), 'false'::text) = 'false'::text)));
drop policy if exists "Public reads home photo" on public.home_photo;
create policy "Public reads home photo" on public.home_photo as permissive for select to anon, authenticated
  using (true);
drop policy if exists "Staff delete guard" on public.home_photo;
create policy "Staff delete guard" on public.home_photo as restrictive for delete to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff insert guard" on public.home_photo;
create policy "Staff insert guard" on public.home_photo as restrictive for insert to authenticated
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff update guard" on public.home_photo;
create policy "Staff update guard" on public.home_photo as restrictive for update to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL))
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Accounts edit laboratories" on public.labs;
create policy "Accounts edit laboratories" on public.labs as permissive for update to authenticated
  using (((( SELECT auth.uid() AS uid) IS NOT NULL) AND (COALESCE(( SELECT (auth.jwt() ->> 'is_anonymous'::text)), 'false'::text) = 'false'::text)))
  with check (((( SELECT auth.uid() AS uid) IS NOT NULL) AND (COALESCE(( SELECT (auth.jwt() ->> 'is_anonymous'::text)), 'false'::text) = 'false'::text)));
drop policy if exists "Public reads laboratories" on public.labs;
create policy "Public reads laboratories" on public.labs as permissive for select to anon, authenticated
  using (true);
drop policy if exists "Staff creates activities" on public.labs;
create policy "Staff creates activities" on public.labs as permissive for insert to authenticated
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff delete guard" on public.labs;
create policy "Staff delete guard" on public.labs as restrictive for delete to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff insert guard" on public.labs;
create policy "Staff insert guard" on public.labs as restrictive for insert to authenticated
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff update guard" on public.labs;
create policy "Staff update guard" on public.labs as restrictive for update to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL))
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Current staff CRM access" on public.media_storage;
create policy "Current staff CRM access" on public.media_storage as permissive for all to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL))
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff read newsletter" on public.newsletter_subscribers;
create policy "Staff read newsletter" on public.newsletter_subscribers as permissive for select to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Current staff notes" on public.notes;
create policy "Current staff notes" on public.notes as permissive for all to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL))
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff insert own profile" on public.profiles;
create policy "Staff insert own profile" on public.profiles as permissive for insert to authenticated
  with check (((id = ( SELECT auth.uid() AS uid)) AND (( SELECT private.staff_role() AS staff_role) IS NOT NULL)));
drop policy if exists "Staff read profiles" on public.profiles;
create policy "Staff read profiles" on public.profiles as permissive for select to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff update own profile" on public.profiles;
create policy "Staff update own profile" on public.profiles as permissive for update to authenticated
  using (((id = ( SELECT auth.uid() AS uid)) AND (( SELECT private.staff_role() AS staff_role) IS NOT NULL)))
  with check (((id = ( SELECT auth.uid() AS uid)) AND (( SELECT private.staff_role() AS staff_role) IS NOT NULL)));
drop policy if exists "Enable read access for all users" on public.publications;
create policy "Enable read access for all users" on public.publications as permissive for select to public
  using (true);
drop policy if exists "Staff delete guard" on public.publications;
create policy "Staff delete guard" on public.publications as restrictive for delete to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff insert guard" on public.publications;
create policy "Staff insert guard" on public.publications as restrictive for insert to authenticated
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff publish" on public.publications;
create policy "Staff publish" on public.publications as permissive for all to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL))
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff update guard" on public.publications;
create policy "Staff update guard" on public.publications as restrictive for update to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL))
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff delete reviews" on public.reviews;
create policy "Staff delete reviews" on public.reviews as permissive for delete to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff delete reviews guard" on public.reviews;
create policy "Staff delete reviews guard" on public.reviews as restrictive for delete to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "public can insert reviews" on public.reviews;
create policy "public can insert reviews" on public.reviews as permissive for insert to public
  with check (true);
drop policy if exists "public can read reviews" on public.reviews;
create policy "public can read reviews" on public.reviews as permissive for select to public
  using (true);
drop policy if exists "Current staff CRM access" on public.social_posts;
create policy "Current staff CRM access" on public.social_posts as permissive for all to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL))
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Current staff tasks" on public.tasks;
create policy "Current staff tasks" on public.tasks as permissive for all to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL))
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Accounts edit team intro" on public.team_intro;
create policy "Accounts edit team intro" on public.team_intro as permissive for update to authenticated
  using (((( SELECT auth.uid() AS uid) IS NOT NULL) AND (COALESCE(( SELECT (auth.jwt() ->> 'is_anonymous'::text)), 'false'::text) = 'false'::text)))
  with check (((( SELECT auth.uid() AS uid) IS NOT NULL) AND (COALESCE(( SELECT (auth.jwt() ->> 'is_anonymous'::text)), 'false'::text) = 'false'::text)));
drop policy if exists "Public reads team intro" on public.team_intro;
create policy "Public reads team intro" on public.team_intro as permissive for select to anon, authenticated
  using (true);
drop policy if exists "Staff delete guard" on public.team_intro;
create policy "Staff delete guard" on public.team_intro as restrictive for delete to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff insert guard" on public.team_intro;
create policy "Staff insert guard" on public.team_intro as restrictive for insert to authenticated
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff update guard" on public.team_intro;
create policy "Staff update guard" on public.team_intro as restrictive for update to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL))
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Accounts add team members" on public.team_members;
create policy "Accounts add team members" on public.team_members as permissive for insert to authenticated
  with check (((( SELECT auth.uid() AS uid) IS NOT NULL) AND (COALESCE(( SELECT (auth.jwt() ->> 'is_anonymous'::text)), 'false'::text) = 'false'::text)));
drop policy if exists "Accounts edit team members" on public.team_members;
create policy "Accounts edit team members" on public.team_members as permissive for update to authenticated
  using (((( SELECT auth.uid() AS uid) IS NOT NULL) AND (COALESCE(( SELECT (auth.jwt() ->> 'is_anonymous'::text)), 'false'::text) = 'false'::text)))
  with check (((( SELECT auth.uid() AS uid) IS NOT NULL) AND (COALESCE(( SELECT (auth.jwt() ->> 'is_anonymous'::text)), 'false'::text) = 'false'::text)));
drop policy if exists "Public reads team" on public.team_members;
create policy "Public reads team" on public.team_members as permissive for select to anon, authenticated
  using (true);
drop policy if exists "Staff delete guard" on public.team_members;
create policy "Staff delete guard" on public.team_members as restrictive for delete to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff insert guard" on public.team_members;
create policy "Staff insert guard" on public.team_members as restrictive for insert to authenticated
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
drop policy if exists "Staff update guard" on public.team_members;
create policy "Staff update guard" on public.team_members as restrictive for update to authenticated
  using ((( SELECT private.staff_role() AS staff_role) IS NOT NULL))
  with check ((( SELECT private.staff_role() AS staff_role) IS NOT NULL));
