-- Browser-side Supabase Auth and API access for the admin panel.
-- The only privileged identity is the confirmed email in admin_allowlist.

drop policy if exists admin_allowlist_self_read on public.admin_allowlist;
create policy admin_allowlist_self_read on public.admin_allowlist
  for select to authenticated
  using (email = lower(coalesce(auth.jwt()->>'email','')));
grant select on public.admin_allowlist to authenticated;

drop policy if exists content_edits_public_read on public.content_edits;
create policy content_edits_public_read on public.content_edits
  for select to anon, authenticated using (true);
drop policy if exists content_edits_admin_write on public.content_edits;
create policy content_edits_admin_write on public.content_edits
  for all to authenticated
  using (exists (select 1 from public.admin_allowlist a where a.email=lower(coalesce(auth.jwt()->>'email',''))))
  with check (exists (select 1 from public.admin_allowlist a where a.email=lower(coalesce(auth.jwt()->>'email',''))));
grant select on public.content_edits to anon, authenticated;
grant insert, update, delete on public.content_edits to authenticated;

drop policy if exists talent_registration_admin_all on public.talent_registration;
create policy talent_registration_admin_all on public.talent_registration
  for all to authenticated
  using (exists (select 1 from public.admin_allowlist a where a.email=lower(coalesce(auth.jwt()->>'email',''))))
  with check (exists (select 1 from public.admin_allowlist a where a.email=lower(coalesce(auth.jwt()->>'email',''))));
grant select, insert, update, delete on public.talent_registration to authenticated;

drop policy if exists talent_photos_admin_all on public.talent_photos;
create policy talent_photos_admin_all on public.talent_photos
  for all to authenticated
  using (exists (select 1 from public.admin_allowlist a where a.email=lower(coalesce(auth.jwt()->>'email',''))))
  with check (exists (select 1 from public.admin_allowlist a where a.email=lower(coalesce(auth.jwt()->>'email',''))));
grant select, insert, update, delete on public.talent_photos to authenticated;

drop policy if exists casting_photos_admin_read on storage.objects;
create policy casting_photos_admin_read on storage.objects
  for select to authenticated
  using (bucket_id='talent-photos' and exists (select 1 from public.admin_allowlist a where a.email=lower(coalesce(auth.jwt()->>'email',''))));
drop policy if exists casting_photos_admin_insert on storage.objects;
create policy casting_photos_admin_insert on storage.objects
  for insert to authenticated
  with check (bucket_id='talent-photos' and exists (select 1 from public.admin_allowlist a where a.email=lower(coalesce(auth.jwt()->>'email',''))));
drop policy if exists casting_photos_admin_update on storage.objects;
create policy casting_photos_admin_update on storage.objects
  for update to authenticated
  using (bucket_id='talent-photos' and exists (select 1 from public.admin_allowlist a where a.email=lower(coalesce(auth.jwt()->>'email',''))))
  with check (bucket_id='talent-photos' and exists (select 1 from public.admin_allowlist a where a.email=lower(coalesce(auth.jwt()->>'email',''))));
drop policy if exists casting_photos_admin_delete on storage.objects;
create policy casting_photos_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id='talent-photos' and exists (select 1 from public.admin_allowlist a where a.email=lower(coalesce(auth.jwt()->>'email',''))));
grant select, insert, update, delete on storage.objects to authenticated;

create or replace function public.save_content_edit(
  p_collection text, p_item_id text, p_fields jsonb, p_expected_revision integer
) returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
declare changed integer;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role'
     and not exists (select 1 from public.admin_allowlist a where a.email=lower(coalesce(auth.jwt()->>'email',''))) then
    raise exception 'Admin access required';
  end if;
  if p_collection not in ('talents','stories','notices') or p_expected_revision < 0 then
    raise exception 'Invalid content revision';
  end if;
  if p_expected_revision = 0 then
    insert into public.content_edits(collection,item_id,fields,revision)
    values (p_collection,p_item_id,p_fields,1) on conflict do nothing;
  else
    update public.content_edits
      set fields=p_fields, revision=revision+1, updated_at=now()
      where collection=p_collection and item_id=p_item_id and revision=p_expected_revision;
  end if;
  get diagnostics changed = row_count;
  return changed = 1;
end;
$$;
revoke all on function public.save_content_edit(text,text,jsonb,integer) from public, anon;
grant execute on function public.save_content_edit(text,text,jsonb,integer) to authenticated, service_role;
