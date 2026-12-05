-- Round 10: storage meter for every member, urgent alert cards, attendance is check-in only (one per day).
-- Part A (safe to run now, only adds things):
create or replace function public.usage_stats() returns jsonb language plpgsql stable security definer set search_path = public, storage as $$
begin
  if not public.is_member() then raise exception 'members only'; end if;
  return jsonb_build_object(
    'files_bytes', coalesce((select sum((metadata->>'size')::bigint) from storage.objects where bucket_id = 'client-materials'), 0),
    'files_count', (select count(*) from storage.objects where bucket_id = 'client-materials'),
    'db_bytes', pg_database_size(current_database()));
end $$;
revoke all on function public.usage_stats() from public, anon;
grant execute on function public.usage_stats() to authenticated;

alter table public.broadcasts add column if not exists alert boolean not null default false;
create table if not exists public.broadcast_acks (
  broadcast_id uuid not null references public.broadcasts(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (broadcast_id, user_id)
);
alter table public.broadcast_acks enable row level security;
grant select, insert on public.broadcast_acks to authenticated;
create policy "ack read" on public.broadcast_acks for select to authenticated using (public.is_member() and (user_id = auth.uid() or public.is_manager()));
create policy "ack insert" on public.broadcast_acks for insert to authenticated with check (public.is_member() and user_id = auth.uid());

-- Part B (run at deploy, together with the v117 app): one check-in per person per day (Cairo time), no more check-out.
alter table public.attendance add column if not exists check_day date;
create or replace function public.attendance_stamp() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then new.check_in := now(); new.check_out := null; new.check_day := (now() at time zone 'Africa/Cairo')::date;
  else new.user_id := old.user_id; new.check_in := old.check_in; new.check_day := old.check_day;
       if old.check_out is not null then new.check_out := old.check_out; else new.check_out := now(); end if;
  end if;
  return new;
end $$;
update public.attendance set check_day = (check_in at time zone 'Africa/Cairo')::date where check_day is null;
drop index if exists public.attendance_one_open;
create unique index if not exists attendance_one_per_day on public.attendance (user_id, check_day);
