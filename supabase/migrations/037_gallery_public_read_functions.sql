-- Close the gallery table to anonymous listing and to cross-operator writes,
-- while keeping guest QR links and the event gallery page working.
--
-- Before this migration, 001_initial_schema.sql left three policies on
-- public.galleries that later migrations never removed:
--   * "Public can read non-expired galleries": anyone holding the public
--     (anon) key could list every live gallery row, including the signed
--     photo and video URLs, i.e. every guest's photos.
--   * "Authenticated can upsert galleries" / "Authenticated can update
--     galleries": any signed-in account could insert or change any
--     operator's gallery rows.
-- Row-level policies are OR'd, so the owner-only policies added in 025 did
-- not narrow these.
--
-- This migration:
--   1. drops the two write policies (owner-only insert/update from 025 stay);
--   2. adds two SECURITY DEFINER functions the gallery site calls instead of
--      reading the table: one gallery by its slug, or the galleries of one
--      event by its event id. Both return only non-expired rows, exactly the
--      rows the old public policy exposed, but only for a slug or event id
--      the caller already holds (both are random UUID-based values that come
--      from the QR code), and without internal columns.
--
-- The public read policy itself is removed in 038, which must be applied only
-- AFTER the gallery site (studiophotuna-gallery) is deployed with the change
-- that calls these functions. Applying 038 first breaks every QR link.
--
-- Safe to run more than once.

drop policy if exists "Authenticated can upsert galleries" on public.galleries;
drop policy if exists "Authenticated can update galleries" on public.galleries;

-- Columns guests never need: ownership, storage paths and worker bookkeeping.
-- Columns are removed by name from the row's JSON, so a column added to
-- public.galleries later is exposed to guests automatically: add it here if
-- guests should not see it.
create or replace function public._gallery_public_json(g public.galleries)
returns jsonb
language sql
stable
set search_path = public
as $fn$
  select to_jsonb(g)
    - 'id'
    - 'owner_user_id'
    - 'user_id'
    - 'final_path'
    - 'final_video_path'
    - 'photo_paths'
    - 'urls_expire_at'
    - 'video_status'
    - 'video_attempts'
    - 'video_claimed_at'
    - 'video_error'
    - 'videos_purged_at'
    - 'archived_at'
    - 'deletion_claimed_at';
$fn$;

revoke all on function public._gallery_public_json(public.galleries) from public;

create or replace function public.get_public_gallery(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $fn$
  select public._gallery_public_json(g)
  from public.galleries g
  where g.slug = p_slug
    and coalesce(length(p_slug), 0) > 0
    and (g.expires_at is null or g.expires_at > now())
  limit 1;
$fn$;

create or replace function public.get_public_event_galleries(p_event_id text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $fn$
  select coalesce(
    jsonb_agg(public._gallery_public_json(g) order by g.created_at asc),
    '[]'::jsonb
  )
  from public.galleries g
  where g.event_id = p_event_id
    and coalesce(length(p_event_id), 0) > 0
    and (g.expires_at is null or g.expires_at > now());
$fn$;

revoke all on function public.get_public_gallery(text) from public;
revoke all on function public.get_public_event_galleries(text) from public;
grant execute on function public.get_public_gallery(text) to anon, authenticated, service_role;
grant execute on function public.get_public_event_galleries(text) to anon, authenticated, service_role;

comment on function public.get_public_gallery(text) is
  'Guest gallery lookup by QR slug. Non-expired rows only, internal columns removed.';
comment on function public.get_public_event_galleries(text) is
  'Guest event gallery: all non-expired galleries of one event, oldest first.';
