-- Client materials: photo / video / link cards per client. Everyone on the team can view, only the two admins add or remove.
create table if not exists public.client_materials (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  user_id uuid references auth.users(id),
  kind text not null default 'link' check (kind in ('photo','video','link')),
  title text not null check (char_length(title) between 1 and 120),
  url text not null check (url ~* '^https?://[^[:space:]]+$' and char_length(url) <= 600),
  created_at timestamptz not null default now()
);
create index if not exists client_materials_client_idx on public.client_materials(client_id, created_at desc);
alter table public.client_materials enable row level security;
drop policy if exists "cm read" on public.client_materials;
drop policy if exists "cm insert" on public.client_materials;
drop policy if exists "cm update" on public.client_materials;
drop policy if exists "cm delete" on public.client_materials;
create policy "cm read"   on public.client_materials for select to authenticated using (public.is_member());
create policy "cm insert" on public.client_materials for insert to authenticated with check (public.is_admin() and user_id = auth.uid());
create policy "cm update" on public.client_materials for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "cm delete" on public.client_materials for delete to authenticated using (public.is_admin());
revoke all on public.client_materials from anon;
revoke truncate, trigger, references on public.client_materials from authenticated;
grant select, insert, update, delete on public.client_materials to authenticated;

-- Only admins add clients (was: any invited team member).
drop policy if exists "clients insert" on public.clients;
create policy "clients insert" on public.clients for insert to authenticated with check (public.is_admin());

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='client_materials') then
    alter publication supabase_realtime add table public.client_materials;
  end if;
end $$;

-- Direct uploads: a row can point at a private file in Storage instead of a link.
alter table public.client_materials add column if not exists path text;
alter table public.client_materials add column if not exists mime text;
alter table public.client_materials add column if not exists bytes bigint;
alter table public.client_materials alter column url drop not null;
alter table public.client_materials drop constraint if exists client_materials_url_check;
alter table public.client_materials add constraint client_materials_url_check check (url is null or (url ~* '^https?://[^[:space:]]+$' and char_length(url) <= 600));
alter table public.client_materials drop constraint if exists client_materials_src_check;
alter table public.client_materials add constraint client_materials_src_check check ((url is not null) <> (path is not null));
alter table public.client_materials drop constraint if exists client_materials_path_check;
alter table public.client_materials add constraint client_materials_path_check check (path is null or path ~ '^[0-9a-f-]{36}/[A-Za-z0-9_.-]{1,120}$');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('client-materials', 'client-materials', false, 52428800,
  array['image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif','video/mp4','video/quicktime','video/webm'])
on conflict (id) do update set public = false, file_size_limit = 52428800, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "cm files read" on storage.objects;
drop policy if exists "cm files insert" on storage.objects;
drop policy if exists "cm files delete" on storage.objects;
create policy "cm files read"   on storage.objects for select to authenticated using (bucket_id = 'client-materials' and public.is_member());
create policy "cm files insert" on storage.objects for insert to authenticated with check (bucket_id = 'client-materials' and public.is_admin());
create policy "cm files delete" on storage.objects for delete to authenticated using (bucket_id = 'client-materials' and public.is_admin());

-- Storage meter for admins: real size of the stored files and of the database.
create or replace function public.usage_stats() returns jsonb language plpgsql stable security definer set search_path = public, storage as $$
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  return jsonb_build_object(
    'files_bytes', coalesce((select sum((metadata->>'size')::bigint) from storage.objects where bucket_id = 'client-materials'), 0),
    'files_count', (select count(*) from storage.objects where bucket_id = 'client-materials'),
    'db_bytes', pg_database_size(current_database()));
end $$;
revoke all on function public.usage_stats() from public, anon;
grant execute on function public.usage_stats() to authenticated;
