-- ============================================================
-- 039_compact_settings_sync
--
-- Cuts the database disk IO used by booth settings sync.
--
-- Until now each operator's events, templates, frames, palettes and tones were
-- synced as one booth_settings row with every frame image, template preview and
-- tone LUT stored inside it. Each sync reads the whole row and each change
-- rewrites it, and a booth changes it after every guest session (the session log
-- lives on the event). Rows of several MB rewritten all day used up the
-- project's disk IO budget.
--
-- From v0.4.24 the app syncs to booth_settings_v2 instead. Any string of 16 KB
-- or more is uploaded once to the private "sync-blobs" bucket, named by its
-- SHA-256, and the row keeps only a short reference. Rows drop to a few KB.
--
-- booth_settings is left exactly as it is. Older app versions keep using it and
-- never see a reference; an updated device copies its account's old row into
-- the new table on its first sync. Once every booth has updated, the old table
-- can be emptied.
-- ============================================================

create table if not exists public.booth_settings_v2 (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  settings    jsonb not null default '{}',
  appearance  jsonb not null default '{}',
  events      jsonb not null default '[]',
  templates   jsonb not null default '[]',
  frames      jsonb not null default '[]',
  palettes    jsonb not null default '[]',
  tones       jsonb,
  sync_meta   jsonb,
  synced_at   timestamptz not null default now(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.booth_settings_v2 enable row level security;

drop policy if exists "Users manage own synced settings" on public.booth_settings_v2;
create policy "Users manage own synced settings"
  on public.booth_settings_v2
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- The app's conditional write depends on updated_at changing on every update.
drop trigger if exists booth_settings_v2_updated_at on public.booth_settings_v2;
create trigger booth_settings_v2_updated_at
  before update on public.booth_settings_v2
  for each row execute procedure public.set_updated_at();

-- Private bucket for the moved strings. Paths are "<user id>/sync-blobs/<sha256>.txt".
-- An account can read and add files only in its own folder. Files are never
-- changed (the name is the content's hash), so there is no update policy.
insert into storage.buckets (id, name, public, file_size_limit)
values ('sync-blobs', 'sync-blobs', false, 26214400)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit;

drop policy if exists "Own sync blobs: read" on storage.objects;
create policy "Own sync blobs: read"
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'sync-blobs' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Own sync blobs: add" on storage.objects;
create policy "Own sync blobs: add"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'sync-blobs' and (storage.foldername(name))[1] = auth.uid()::text);
