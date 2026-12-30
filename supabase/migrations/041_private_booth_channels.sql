-- 041_private_booth_channels.sql
--
-- 1. Booth realtime channels become private.
--    Remote booths sends commands (restart, stop, and from 0.4.31 "mark as
--    paid") on the broadcast channel `booth:<booth id>`. It was a public
--    channel: anyone holding the public anon key and a booth's ID could send
--    it commands. Settings sync (`booth-settings:<user id>`) and the
--    dashboard's live booth list (`booths-status:<user id>`) were public too.
--    These policies let only the booth's owner join or send on them. The app
--    (0.4.31+) joins them with { private: true }.
--
--    AFTER every booth runs 0.4.31 or later, turn OFF "Allow public access"
--    in Supabase → Realtime → Settings. Until then the old public channels
--    still work, so booths on older versions keep receiving commands.
--
--    Following Supabase's guidance this file only creates policies on
--    realtime.messages; it does not ALTER that table (RLS is already on, and
--    altering it fails with "must be owner").
--
-- 2. booths.alert: a booth reports a stuck payment (money inserted, payment
--    not finished) so Remote booths can show it and offer "Mark as paid".
--    booths.media: prints left on the booth's printer, shown on Remote booths.

-- ---------- 2. stuck-payment alert ----------
alter table public.booths add column if not exists alert jsonb;
alter table public.booths add column if not exists alert_at timestamptz;
alter table public.booths add column if not exists media jsonb;

-- ---------- 1. realtime authorization ----------
-- True when the channel being joined belongs to the signed-in user.
create or replace function public.realtime_topic_is_mine(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_topic like 'booth:%' then exists (
      select 1 from public.booths b
      where b.id::text = substr(p_topic, 7)
        and b.user_id = auth.uid()
    )
    when p_topic like 'booth-settings:%' then substr(p_topic, 16) = auth.uid()::text
    when p_topic like 'booths-status:%' then substr(p_topic, 15) = auth.uid()::text
    else false
  end;
$$;

revoke all on function public.realtime_topic_is_mine(text) from public, anon;
grant execute on function public.realtime_topic_is_mine(text) to authenticated;

drop policy if exists "Owners receive on their booth channels" on realtime.messages;
create policy "Owners receive on their booth channels" on realtime.messages
  for select to authenticated
  using (public.realtime_topic_is_mine((select realtime.topic())));

drop policy if exists "Owners send on their booth channels" on realtime.messages;
create policy "Owners send on their booth channels" on realtime.messages
  for insert to authenticated
  with check (
    public.realtime_topic_is_mine((select realtime.topic()))
    and realtime.messages.extension in ('broadcast')
  );
