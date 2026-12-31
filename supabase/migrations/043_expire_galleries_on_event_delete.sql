-- ============================================================
-- 043_expire_galleries_on_event_delete
--
-- Deleting an event did not remove its guest galleries:
--   * installed Windows builds skipped the cleanup (it needed a service-role
--     key they deliberately do not ship), and the web app and iPad had no
--     cleanup at all, so galleries stayed online until their normal expiry
--     (up to 12 months);
--   * where it did run, delete_event_storage() deleted storage.objects rows
--     and gallery rows in SQL. SQL cannot delete the stored files, so they
--     were orphaned, and with their gallery rows gone the expiry cleanup
--     could never find them.
--
-- Now deleting an event expires its galleries. Guests lose access at once
-- (gallery_by_slug() and galleries_for_event() show only unexpired rows), and
-- the render service's hourly cleanup (claim_expired_galleries, migration
-- 036) removes the files through the Storage API and then the rows: the same
-- path normal expiry takes.
--
-- Safe to run more than once.
-- ============================================================

-- The operator's own galleries for one event, expired now. Also drops the
-- event's gallery branding. Returns how many galleries were expired.
-- SECURITY DEFINER so it may move expires_at, which the app itself may not
-- (galleries_cap_owner_writes, migration 040); it only ever touches the
-- caller's own rows.
create or replace function public.expire_event_galleries(p_event_id text)
returns int
language plpgsql security definer
set search_path = public
as $$
declare
  caller  uuid := auth.uid();
  expired int;
begin
  if caller is null then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  if p_event_id is null or length(p_event_id) < 1 then
    raise exception 'invalid_event_id' using errcode = '22023';
  end if;

  update public.galleries
     set expires_at = now(),
         deletion_claimed_at = null
   where event_id = p_event_id
     and owner_user_id = caller
     and (expires_at is null or expires_at > now());
  get diagnostics expired = row_count;

  delete from public.gallery_event_branding
   where event_id = p_event_id
     and owner_user_id = caller;

  return expired;
end;
$$;
revoke all on function public.expire_event_galleries(text) from public, anon;
grant execute on function public.expire_event_galleries(text) to authenticated;

-- Older builds still call delete_event_storage(). It no longer deletes in SQL
-- (which orphaned files); it expires the galleries the same way, so the
-- cleanup removes files and rows properly. The service role (no auth.uid())
-- may expire any owner's galleries for the event; a signed-in caller only
-- their own.
create or replace function public.delete_event_storage(p_event_id text, p_bucket text default 'studiophotuna')
returns int
language plpgsql security definer
set search_path = public
as $$
declare
  caller  uuid := auth.uid();
  expired int;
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

  update public.galleries
     set expires_at = now(),
         deletion_claimed_at = null
   where event_id = p_event_id
     and (caller is null or owner_user_id = caller)
     and (expires_at is null or expires_at > now());
  get diagnostics expired = row_count;

  delete from public.gallery_event_branding
   where event_id = p_event_id
     and (caller is null or owner_user_id = caller);

  return expired;
end;
$$;
revoke all on function public.delete_event_storage(text, text) from public, anon;
grant execute on function public.delete_event_storage(text, text) to authenticated, service_role;
