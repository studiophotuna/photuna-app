-- ============================================================
-- 040_close_gallery_and_function_holes
--
-- Security fixes from the 2026-12-29 review.
--
-- 1. galleries: migration 001 left three wide-open policies that 025's
--    owner-only policies never replaced. Policies of one kind are OR-ed, so
--    the open ones won:
--      * any visitor could list every gallery and its photo links;
--      * any signed-in account could insert or edit any gallery.
--    They are dropped. Guests still open a gallery from its QR through
--    gallery_by_slug() / galleries_for_event(), which return only the exact
--    link asked for, so galleries can no longer be listed.
-- 2. galleries: owners could still give their own rows a higher
--    gallery_tier than their licence, or an expiry that never comes. A
--    trigger now caps both for app callers (signed-in or anonymous API
--    requests). The service role and SECURITY DEFINER code are untouched.
-- 3. delete_event_storage(): the file match was "name LIKE event_id || '/%'",
--    so an event id of '%' matched every file, and any bucket could be named.
--    It now matches the exact folder, only in the studiophotuna bucket, and
--    deletes only the caller's own gallery rows.
-- 4. Maintenance functions ran with full rights for anyone, signed in or
--    not, because new functions are executable by PUBLIC by default. Only
--    pg_cron (running as postgres) and the service role need them.
-- 5. gallery_event_branding: an insert only had to come from a signed-in
--    account; it now has to name the caller as owner and must not be for an
--    event whose galleries belong to someone else.
-- 6. discount_codes: every signed-in account could list every active code.
--    The listing policy is dropped; check_discount_code() answers for one
--    code the caller already knows. Admin access (017) is unchanged.
--
-- Safe to run more than once. Run AFTER the gallery website update that
-- uses gallery_by_slug() is live (the site falls back to the table until
-- this runs, and then uses the functions).
-- ============================================================

-- ---------- 1. galleries policies ----------
drop policy if exists "Public can read non-expired galleries" on public.galleries;
drop policy if exists "Authenticated can upsert galleries"    on public.galleries;
drop policy if exists "Authenticated can update galleries"    on public.galleries;

-- The owner policies from 025, restated so this file stands on its own.
drop policy if exists "Users can read own galleries"   on public.galleries;
drop policy if exists "Users can insert own galleries" on public.galleries;
drop policy if exists "Users can update own galleries" on public.galleries;
create policy "Users can read own galleries" on public.galleries
  for select to authenticated using (auth.uid() = owner_user_id);
create policy "Users can insert own galleries" on public.galleries
  for insert to authenticated with check (auth.uid() = owner_user_id);
create policy "Users can update own galleries" on public.galleries
  for update to authenticated
  using (auth.uid() = owner_user_id) with check (auth.uid() = owner_user_id);

-- The website's admin dashboard counts galleries.
drop policy if exists "Admins can read galleries" on public.galleries;
create policy "Admins can read galleries" on public.galleries
  for select to authenticated using (public.current_user_is_admin());

-- One gallery, by its exact link. Same visibility the old public policy had
-- (not expired), but no listing.
create or replace function public.gallery_by_slug(p_slug text)
returns setof public.galleries
language sql stable security definer
set search_path = public
as $$
  select g.* from public.galleries g
  where g.slug = p_slug
    and (g.expires_at is null or g.expires_at > now())
  limit 1;
$$;

-- One event's galleries, by its exact id. Event ids are random UUIDs; the
-- booth's "default" fallback and short ids are refused so this can never
-- gather unrelated galleries.
create or replace function public.galleries_for_event(p_event_id text)
returns setof public.galleries
language sql stable security definer
set search_path = public
as $$
  select g.* from public.galleries g
  where g.event_id = p_event_id
    and length(coalesce(p_event_id, '')) >= 16
    and p_event_id <> 'default'
    and (g.expires_at is null or g.expires_at > now());
$$;

revoke all on function public.gallery_by_slug(text)     from public;
revoke all on function public.galleries_for_event(text) from public;
grant execute on function public.gallery_by_slug(text)     to anon, authenticated, service_role;
grant execute on function public.galleries_for_event(text) to anon, authenticated, service_role;

-- ---------- 2. tier and expiry caps ----------
-- The caller's own licensed gallery tier (no argument, so it cannot be used
-- to look up anyone else).
create or replace function public.galleries_my_licensed_tier()
returns text
language sql stable security definer
set search_path = public
as $$
  select coalesce((
    select case
      when lower(coalesce(l.gallery_tier, '')) in ('plus', 'business') then lower(l.gallery_tier)
      when l.gallery_addon then 'plus'
      else 'free'
    end
    from public.licenses l where l.user_id = auth.uid() limit 1
  ), 'free');
$$;
revoke all on function public.galleries_my_licensed_tier() from public, anon;
grant execute on function public.galleries_my_licensed_tier() to authenticated;

-- Runs with the caller's rights on purpose: current_user is then the API role
-- for requests from the app, and the function owner inside SECURITY DEFINER
-- code (cron, the render service's functions) or service_role for the server.
create or replace function public.galleries_cap_owner_writes()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  app_caller boolean := current_user in ('authenticated', 'anon');
  rank_of  constant jsonb := '{"free":0,"plus":1,"business":2}';
  licensed text;
  ceiling  timestamptz;
begin
  if not app_caller then
    return new;
  end if;

  if auth.uid() is null then
    raise exception 'galleries are written by a signed-in operator' using errcode = '42501';
  end if;
  licensed := public.galleries_my_licensed_tier();
  if coalesce((rank_of ->> lower(coalesce(new.gallery_tier, 'free')))::int, 0)
     > (rank_of ->> licensed)::int then
    new.gallery_tier := licensed;
  end if;

  if tg_op = 'INSERT' then
    -- The app asks for the plan's retention (session galleries) or 90 days
    -- (event QR galleries). Allow the longer of the two, never "forever".
    ceiling := greatest(public.gallery_default_expires_at(auth.uid()),
                        now() + interval '90 days');
    if new.expires_at is null or new.expires_at > ceiling then
      new.expires_at := ceiling;
    end if;
  elsif new.expires_at is distinct from old.expires_at then
    -- The app never moves an expiry; only server code may.
    new.expires_at := old.expires_at;
  end if;

  return new;
end;
$$;

drop trigger if exists galleries_cap_owner_writes on public.galleries;
create trigger galleries_cap_owner_writes
  before insert or update on public.galleries
  for each row execute function public.galleries_cap_owner_writes();

-- ---------- 3. delete_event_storage ----------
create or replace function public.delete_event_storage(p_event_id text, p_bucket text default 'studiophotuna')
returns int
language plpgsql security definer
set search_path = public
as $$
declare
  deleted int;
  caller  uuid := auth.uid();
  prefix  text;
begin
  if p_event_id is null or length(p_event_id) < 1 or p_event_id ~ '[/\\%_*]' then
    raise exception 'invalid_event_id' using errcode = '22023';
  end if;
  if coalesce(p_bucket, 'studiophotuna') <> 'studiophotuna' then
    raise exception 'bucket_not_allowed' using errcode = '42501';
  end if;
  if caller is null and auth.role() is distinct from 'service_role' then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  if caller is not null and not exists (
    select 1 from public.galleries where event_id = p_event_id and owner_user_id = caller
  ) then
    raise exception 'not_authorised_for_event %', p_event_id using errcode = '42501';
  end if;

  prefix := p_event_id || '/';
  with removed as (
    delete from storage.objects
    where bucket_id = 'studiophotuna'
      and left(name, length(prefix)) = prefix
    returning id
  )
  select count(*) into deleted from removed;

  delete from public.galleries
  where event_id = p_event_id
    and (caller is null or owner_user_id = caller);

  return deleted;
end;
$$;
revoke all on function public.delete_event_storage(text, text) from public, anon;
grant execute on function public.delete_event_storage(text, text) to authenticated, service_role;

-- ---------- 4. maintenance functions ----------
do $$
declare f text;
begin
  foreach f in array array[
    'public.archive_old_event_bookings()',
    'public.prune_old_public_reviews()',
    'public.prune_orphaned_consent_logs()',
    'public.prune_stale_license_devices()',
    'public.refresh_booking_calendar_day(date)',
    'public.alert_overdue_privacy_requests()',
    'public.mark_galleries_for_url_refresh()'
  ] loop
    if to_regprocedure(f) is not null then
      execute format('revoke all on function %s from public, anon, authenticated', f);
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end $$;

-- ---------- 5. gallery_event_branding ----------
-- Policies see other tables through the caller's own row rules, which would
-- hide another operator's galleries, so the ownership check runs as definer.
create or replace function public.event_owned_by_other(p_event_id text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.galleries g
    where g.event_id = p_event_id
      and g.owner_user_id is distinct from auth.uid()
  );
$$;
revoke all on function public.event_owned_by_other(text) from public, anon;
grant execute on function public.event_owned_by_other(text) to authenticated;

drop policy if exists "Authenticated can insert gallery branding" on public.gallery_event_branding;
create policy "Authenticated can insert gallery branding" on public.gallery_event_branding
  for insert to authenticated
  with check (
    owner_user_id = auth.uid()
    and not public.event_owned_by_other(event_id)
  );

-- ---------- 6. discount codes ----------
drop policy if exists "authenticated_read_active_discounts" on public.discount_codes;

create or replace function public.check_discount_code(p_code text)
returns setof public.discount_codes
language sql stable security definer
set search_path = public
as $$
  select d.* from public.discount_codes d
  where auth.uid() is not null
    and d.code = upper(trim(p_code))
    and d.is_active = true
  limit 1;
$$;
revoke all on function public.check_discount_code(text) from public, anon;
grant execute on function public.check_discount_code(text) to authenticated;
