-- ============================================================
-- 042_gallery_branding_from_licence
--
-- The gallery website showed an operator's branding colours, and the event
-- link (/event/<id>), only when a gallery row's gallery_tier was not 'free'.
-- Nothing writes a paid tier any more: the gallery is included with every
-- paid plan, the booth saves session galleries without a tier, and a
-- licence's gallery_tier defaults to 'free'. So every paid operator's guests
-- saw an unbranded gallery, and the event link said it needed the retired
-- "Plus or Business" plan.
--
-- The website now asks these functions instead. They answer only "is this
-- gallery's owner on a paid plan (or a retired gallery add-on)?", from the
-- licence, so a row's own gallery_tier no longer matters and cannot be used
-- to switch branding on.
--
-- Paid: a monthly or yearly plan (any spelling gallery_canonical_plan()
-- knows, migration 036) that has not expired, or the retired add-on
-- (gallery_tier 'plus'/'business', or gallery_addon).
--
-- Safe to run more than once. The website works before this runs (it falls
-- back to the old tier check) and uses these functions once they exist.
-- ============================================================

-- Takes any owner id, so it is not for the public API.
create or replace function public.gallery_owner_has_paid_gallery(p_owner uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce((
    select
      (public.gallery_canonical_plan(l.plan) in ('monthly', 'yearly')
        and (l.expires_at is null or l.expires_at > now()))
      or lower(coalesce(l.gallery_tier, '')) in ('plus', 'business')
      or coalesce(l.gallery_addon, false)
    from public.licenses l
    where l.user_id = p_owner
    limit 1
  ), false);
$$;
revoke all on function public.gallery_owner_has_paid_gallery(uuid) from public, anon, authenticated;
grant execute on function public.gallery_owner_has_paid_gallery(uuid) to service_role;

-- For one gallery link (the same rows gallery_by_slug() shows: not expired).
create or replace function public.gallery_branding_on(p_slug text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce((
    select public.gallery_owner_has_paid_gallery(g.owner_user_id)
    from public.galleries g
    where g.slug = p_slug
      and g.owner_user_id is not null
      and (g.expires_at is null or g.expires_at > now())
    limit 1
  ), false);
$$;

-- For one event (the same rule as galleries_for_event(): real event ids only).
create or replace function public.event_gallery_branding_on(p_event_id text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce((
    select public.gallery_owner_has_paid_gallery(g.owner_user_id)
    from public.galleries g
    where g.event_id = p_event_id
      and length(coalesce(p_event_id, '')) >= 16
      and p_event_id <> 'default'
      and g.owner_user_id is not null
      and (g.expires_at is null or g.expires_at > now())
    order by g.created_at desc
    limit 1
  ), false);
$$;

revoke all on function public.gallery_branding_on(text)       from public;
revoke all on function public.event_gallery_branding_on(text) from public;
grant execute on function public.gallery_branding_on(text)       to anon, authenticated, service_role;
grant execute on function public.event_gallery_branding_on(text) to anon, authenticated, service_role;
