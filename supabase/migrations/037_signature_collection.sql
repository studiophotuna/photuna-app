-- ============================================================
-- 037_signature_collection
--
-- The Studio Photuna Signature Collection (20 finished frame designs) is
-- included with every paid plan. The free trial does not include it.
--
-- The print-quality overlays live in a private bucket, "signature-frames".
-- Only signed-in accounts on a paid plan whose period has not ended can read
-- it. The app downloads a design once, when the operator applies it, and keeps
-- it in their frame library, so designs already applied keep printing after a
-- subscription lapses; new designs stay locked until they subscribe again.
--
-- Paid plans: monthly, yearly (app), pro_monthly, pro_yearly, pro (website).
-- Keep in sync with SIGNATURE_PLANS in src/lib/signatureCollection.js.
--
-- Nobody can upload, change or delete through the API: no INSERT, UPDATE or
-- DELETE policy exists, so only the service role (scripts/upload-signature-
-- collection.js) can write.
-- ============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('signature-frames', 'signature-frames', false, 5242880, array['image/png'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.has_signature_access()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from public.licenses l
    where l.user_id = auth.uid()
      and l.plan in ('monthly', 'yearly', 'pro_monthly', 'pro_yearly', 'pro')
      and l.state in ('active', 'trialing')
      and coalesce(l.current_period_end, l.expires_at, 'infinity'::timestamptz) > now()
  );
$$;

revoke all on function public.has_signature_access() from public, anon;
grant execute on function public.has_signature_access() to authenticated;

drop policy if exists "Paid plans read signature frames" on storage.objects;
create policy "Paid plans read signature frames"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'signature-frames'
    and public.has_signature_access()
  );
