-- round 15 — one paste. Adds: the "clear this page" action, the teams table, and the
-- admin-only rules for names and job titles. Safe to run twice.
-- Run in Supabase -> SQL Editor -> New query -> Run. Expect: "Success. No rows returned."

-- 1) Clear a page (tasks, notifications, broadcasts, stars, attendance). Admin only, checked on the server.
--    Notifications clears only the caller's own. Returns the number of rows removed and logs one line.
create or replace function public.clear_page(p_page text)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_page = 'tasks' then
    delete from public.tasks where true; get diagnostics n = row_count;
  elsif p_page = 'notifications' then
    delete from public.notifications where user_id = auth.uid(); get diagnostics n = row_count;
  elsif p_page = 'broadcasts' then
    delete from public.broadcasts where true; get diagnostics n = row_count;
  elsif p_page = 'attendance' then
    delete from public.attendance where true; get diagnostics n = row_count;
  elsif p_page = 'stars' then
    delete from public.stars where true; get diagnostics n = row_count;
  else
    raise exception 'bad_page';
  end if;
  insert into public.activity_log (actor, action, kind, label) values (auth.uid(), 'delete', 'clear', p_page || ': ' || n::text);
  return n;
end $$;
revoke all on function public.clear_page(text) from public;
grant execute on function public.clear_page(text) to authenticated;

-- 2) Teams: the admin creates them, nothing is pre-made. Everyone reads, only admins add / rename / remove.
create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);
alter table public.teams add column if not exists name text;
alter table public.teams add column if not exists created_at timestamptz not null default now();
alter table public.teams drop constraint if exists teams_name_len;
alter table public.teams add constraint teams_name_len check (char_length(btrim(name)) between 1 and 40);
create unique index if not exists teams_name_uniq on public.teams (lower(btrim(name)));
alter table public.teams enable row level security;
drop policy if exists "teams read" on public.teams;
create policy "teams read" on public.teams for select to authenticated using (public.is_member());
drop policy if exists "teams insert" on public.teams;
create policy "teams insert" on public.teams for insert to authenticated with check (public.is_admin());
drop policy if exists "teams update" on public.teams;
create policy "teams update" on public.teams for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "teams delete" on public.teams;
create policy "teams delete" on public.teams for delete to authenticated using (public.is_admin());
grant select, insert, update, delete on public.teams to authenticated;

-- A team that still has people in it cannot be deleted (the app blocks it first; this is the server's own check).
create or replace function public.guard_team_delete() returns trigger language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  select count(*) into n from public.profiles where team = old.id::text;
  if n > 0 then raise exception 'team has % people', n; end if;
  return old;
end $$;
drop trigger if exists guard_team_delete on public.teams;
create trigger guard_team_delete before delete on public.teams for each row execute function public.guard_team_delete();

-- 3) Profile edits: managers still set a person's team; a person still edits their own name and title;
--    changing someone else's name or job title is admin only. (Job title column already exists.)
alter table public.profiles add column if not exists job_title text;
alter table public.profiles add column if not exists name text;
create or replace function public.guard_profile_update() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if new.role is distinct from old.role then
    if not public.is_admin() or old.role = 'admin' or new.role not in ('employee','manager') or old.id = auth.uid() then
      raise exception 'role change not allowed';
    end if;
  end if;
  if new.team is distinct from old.team then
    if not public.is_manager() or old.id = auth.uid() then raise exception 'team change not allowed'; end if;
  end if;
  if (new.name is distinct from old.name or new.job_title is distinct from old.job_title) and old.id <> auth.uid() then
    if not public.is_admin() then raise exception 'name change not allowed'; end if;
  end if;
  if new.email is distinct from old.email or new.id is distinct from old.id then raise exception 'not allowed'; end if;
  return new;
end $$;
drop trigger if exists guard_profile_update on public.profiles;
create trigger guard_profile_update before update on public.profiles for each row execute function public.guard_profile_update();

-- 4) "Mark everyone present" for a day: admin only, fills only people with no time recorded that Cairo day.
--    The app sends the ids it is about to fill, so the screen and the server agree on who is missing.
create or replace function public.attendance_stamp() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.check_in is null or not (public.is_admin() and new.user_id is distinct from auth.uid()) then new.check_in := now(); end if;
    if new.check_in > now() then new.check_in := now(); end if;
    new.check_out := null;
  else new.user_id := old.user_id; new.check_in := old.check_in;
       if old.check_out is not null then new.check_out := old.check_out; else new.check_out := now(); end if;
  end if;
  return new;
end $$;
create or replace function public.mark_all_present(p_ids uuid[], p_at timestamptz default null)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer := 0; u uuid; t timestamptz := least(coalesce(p_at, now()), now());
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  foreach u in array coalesce(p_ids, '{}'::uuid[]) loop
    if exists (select 1 from public.profiles p where p.id = u and p.disabled_at is null)
       and not exists (select 1 from public.attendance a
                       where a.user_id = u
                         and (a.check_in at time zone 'Africa/Cairo')::date = (t at time zone 'Africa/Cairo')::date)
    then
      insert into public.attendance (user_id, check_in) values (u, t);
      n := n + 1;
    end if;
  end loop;
  insert into public.activity_log (actor, action, kind, label) values (auth.uid(), 'create', 'attendance', 'mark all: ' || n::text);
  return n;
end $$;
revoke all on function public.mark_all_present(uuid[], timestamptz) from public;
grant execute on function public.mark_all_present(uuid[], timestamptz) to authenticated;

-- 5) Private notes an admin keeps about a person. Admin only, on the server: employees never see these rows.
create table if not exists public.staff_notes (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  note text,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.staff_notes enable row level security;
drop policy if exists "staff_notes admin" on public.staff_notes;
create policy "staff_notes admin" on public.staff_notes for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.staff_notes to authenticated;
