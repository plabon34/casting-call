-- Casting Call backend schema for Supabase.
-- All application reads and writes go through the casting-api Edge Function,
-- which validates the caller and uses the server-side service role key.
create table if not exists public.content_edits (
  collection text not null check (collection in ('talents','stories','notices')),
  item_id text not null,
  fields jsonb not null default '{}'::jsonb,
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  primary key (collection, item_id)
);

create table if not exists public.talent_registration (
  talent_id text primary key,
  details jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.talent_photos (
  talent_id text not null,
  slot text not null,
  filename text not null,
  mime text not null check (mime in ('image/jpeg','image/png','image/webp')),
  object_path text not null,
  updated_at timestamptz not null default now(),
  primary key (talent_id, slot)
);

create table if not exists public.admin_allowlist (
  email text primary key check (email = lower(email)),
  created_at timestamptz not null default now()
);

alter table public.content_edits enable row level security;
alter table public.talent_registration enable row level security;
alter table public.talent_photos enable row level security;
alter table public.admin_allowlist enable row level security;
revoke all on public.content_edits, public.talent_registration, public.talent_photos, public.admin_allowlist from anon, authenticated;
grant all on public.content_edits, public.talent_registration, public.talent_photos, public.admin_allowlist to service_role;

create or replace function public.save_content_edit(
  p_collection text, p_item_id text, p_fields jsonb, p_expected_revision integer
) returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
declare changed integer;
begin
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
revoke all on function public.save_content_edit(text,text,jsonb,integer) from public, anon, authenticated;
grant execute on function public.save_content_edit(text,text,jsonb,integer) to service_role;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('talent-photos','talent-photos',false,1572864,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false,file_size_limit=1572864,allowed_mime_types=excluded.allowed_mime_types;

-- No client policies are added: only the Edge Function service role accesses this private bucket.
