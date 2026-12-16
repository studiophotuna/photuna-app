-- APPLY ONLY AFTER the gallery site (studiophotuna-gallery) is deployed with
-- the change that reads galleries through get_public_gallery() and
-- get_public_event_galleries() from 037. Applied earlier, every guest QR link
-- shows "gallery not found" until the site is deployed.
--
-- Removes the policy that let anyone with the public (anon) key list every
-- live gallery row and its signed photo URLs. Operators still read their own
-- galleries through "Users can read own galleries" (025); guests read through
-- the 037 functions, one slug or one event at a time.
--
-- To undo in an emergency (re-opens the exposure):
--   create policy "Public can read non-expired galleries" on public.galleries
--     for select using (expires_at is null or expires_at > now());

drop policy if exists "Public can read non-expired galleries" on public.galleries;
