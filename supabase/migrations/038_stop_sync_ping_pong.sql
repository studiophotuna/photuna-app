-- ============================================================
-- 038_stop_sync_ping_pong
--
-- Stops booths and dashboards from rewriting their synced settings forever.
--
-- Up to v0.4.23 each device kept its own order of events, templates, frames,
-- palettes and tones when merging. A new item is added at the top on the device
-- that made it but at the bottom on the others, so their orders differ. Each
-- device then saw the cloud row as "out of date", rewrote the whole row in its
-- own order and told the others, which did the same, every few seconds, for as
-- long as two devices of one account were open. With frame images stored in
-- the row that is several MB per write, and it used up the database's disk IO
-- budget.
--
-- Settings did the same: each device uploaded its own settings (its camera,
-- its printer) on every sync, so two devices with different settings also
-- overwrote each other forever.
--
-- v0.4.24 fixes both in the app. Booths that have not updated yet still do
-- it, so this trigger skips, on booth_settings:
--   * any write that changes nothing but the order of items, and
--   * a write that changes only settings/appearance when the row was already
--     written in the last 10 minutes.
-- The device sees its write "not applied", gives up after its normal retries,
-- and stops signalling the others, which ends the loop. Any change to events,
-- templates, frames, palettes or tones goes through unchanged. Cloud settings
-- only seed a newly set-up device (each device keeps its own), so delaying a
-- settings-only upload by a few minutes loses nothing on any booth.
--
-- Safe to run on its own, before or after 039. Undo with:
--   drop trigger booth_settings_skip_reorder_only on public.booth_settings;
-- ============================================================

-- A list compared without regard to order (sorted by id, then by content).
create or replace function public.jsonb_list_ignoring_order(list jsonb)
returns jsonb
language sql
immutable
as $$
  select case
    when jsonb_typeof(list) = 'array' then coalesce(
      (select jsonb_agg(e order by e->>'id', e::text) from jsonb_array_elements(list) as e),
      '[]'::jsonb)
    else list
  end;
$$;

create or replace function public.booth_settings_skip_reorder_only()
returns trigger
language plpgsql
as $$
begin
  if new.user_id   is distinct from old.user_id
  or new.sync_meta is distinct from old.sync_meta then
    return new;
  end if;

  if public.jsonb_list_ignoring_order(new.events)    is distinct from public.jsonb_list_ignoring_order(old.events)
  or public.jsonb_list_ignoring_order(new.templates) is distinct from public.jsonb_list_ignoring_order(old.templates)
  or public.jsonb_list_ignoring_order(new.frames)    is distinct from public.jsonb_list_ignoring_order(old.frames)
  or public.jsonb_list_ignoring_order(new.palettes)  is distinct from public.jsonb_list_ignoring_order(old.palettes)
  or public.jsonb_list_ignoring_order(new.tones)     is distinct from public.jsonb_list_ignoring_order(old.tones) then
    return new;
  end if;

  if new.settings   is distinct from old.settings
  or new.appearance is distinct from old.appearance then
    -- Only settings changed. Allow it unless the row was written moments ago,
    -- which is what two devices trading their own settings look like.
    if old.updated_at > now() - interval '10 minutes' then
      return null;
    end if;
    return new;
  end if;

  -- Only the order (or synced_at) changed: skip the write.
  return null;
end;
$$;

drop trigger if exists booth_settings_skip_reorder_only on public.booth_settings;
create trigger booth_settings_skip_reorder_only
  before update on public.booth_settings
  for each row execute procedure public.booth_settings_skip_reorder_only();
