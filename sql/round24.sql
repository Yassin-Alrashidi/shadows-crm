-- round 24: one specialism per person from a list the admins edit, a category on every points
-- entry so development counts and not only volume, and the weighted weekly window the star of the
-- week is read from.
--
-- Points stay motivation only. Nothing here touches a salary, and nothing here is a punishment:
-- the development category only ever adds.
--
-- Safe to run twice. Run it after round22 and round23.

-- ===== 1. the specialisms ===================================================
-- A list the admins own, the way they own the teams: add, rename, remove. Renaming keeps
-- everyone who had it, because people point at the row and not at the word.
create table if not exists public.specialisms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  created_at timestamptz not null default now()
);
create unique index if not exists specialisms_name_uniq on public.specialisms (lower(btrim(name)));

alter table public.specialisms enable row level security;
drop policy if exists "spec read" on public.specialisms;
create policy "spec read" on public.specialisms for select to authenticated using (public.is_member());
drop policy if exists "spec admin" on public.specialisms;
create policy "spec admin" on public.specialisms for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.specialisms to authenticated;

-- the seven it starts with, only where the list is still empty of that name
insert into public.specialisms (name)
select v.name
from (values ('مونتاج'), ('تصميم'), ('تصوير'), ('كتابة'), ('سوشيال ميديا'), ('تطوير'), ('إدارة مشاريع')) v(name)
where not exists (select 1 from public.specialisms s where lower(btrim(s.name)) = lower(btrim(v.name)));

-- ===== 2. one specialism per person =========================================
-- The free-text field v141 carried is kept so nothing written before this runs is lost; it is
-- only read when a person has no specialism_id yet.
alter table public.profiles add column if not exists specialism text;
alter table public.profiles add column if not exists specialism_id uuid references public.specialisms(id) on delete set null;
create index if not exists profiles_spec_idx on public.profiles (specialism_id);

update public.profiles p
   set specialism_id = s.id
  from public.specialisms s
 where p.specialism_id is null
   and p.specialism is not null
   and lower(btrim(p.specialism)) = lower(btrim(s.name));

-- ===== 3. a category on every points entry ==================================
-- 'execution' is what the rules already produce (attendance, a delivered task, a manual note).
-- 'development' is the thing this round adds: learning a skill, a new responsibility, a clear
-- quality improvement, or teaching someone else.
alter table public.point_entries add column if not exists category text not null default 'execution';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'point_entries_cat_check') then
    alter table public.point_entries add constraint point_entries_cat_check
      check (category in ('execution', 'development'));
  end if;
end $$;

-- an accepted suggestion is a quality improvement, so it is development
update public.point_entries set category = 'development'
 where kind = 'suggestion' and category <> 'development';

-- managers may record a development entry: positive only, never a deduction, and never on
-- their own row. Everything else on this table stays admin-only.
drop policy if exists "pentries manager dev" on public.point_entries;
create policy "pentries manager dev" on public.point_entries for insert to authenticated
  with check (
    category = 'development'
    and points > 0
    and user_id <> auth.uid()
    and exists (
      select 1 from public.profiles p
       where p.id = auth.uid() and p.role in ('admin', 'manager')
    )
    and exists (
      select 1 from public.profiles t
       where t.id = user_id and t.role <> 'admin'
    )
  );

-- ===== 4. the weighted weekly window ========================================
-- The star of the week is ranked on execution + development counted double, which is the same
-- number as pts + dev_pts. Nothing is written: the window is read on the spot.
drop function if exists public.points_weeks(date, int);
create or replace function public.points_weeks(p_last_start date, p_n int)
returns table (wk date, user_id uuid, pts int, dev_pts int)
language plpgsql security definer set search_path = public as $$
declare v_n int := greatest(1, least(coalesce(p_n, 8), 26));
begin
  if not public.is_member() then raise exception 'not allowed'; end if;
  if p_last_start is null then raise exception 'bad week'; end if;
  return query
  with w as (
    select (p_last_start - make_interval(days => 7 * k))::date as s
    from generate_series(0, v_n - 1) k
  ), rws as (
    -- a window can sit inside one month or cross into the next, so both are read
    select w.s as s, c.user_id as uid, c.pts as p, c.ev as ev, c.ref as ref,
           (c.ts at time zone 'Africa/Cairo')::date as d
    from w cross join lateral public.points_calc(to_char(w.s, 'YYYY-MM')) c
    union all
    select w.s, c.user_id, c.pts, c.ev, c.ref, (c.ts at time zone 'Africa/Cairo')::date
    from w cross join lateral public.points_calc(to_char(w.s + 6, 'YYYY-MM')) c
    where to_char(w.s, 'YYYY-MM') <> to_char(w.s + 6, 'YYYY-MM')
  )
  select r.s,
         r.uid,
         coalesce(sum(r.p), 0)::int as pts,
         coalesce(sum(case when r.ev = 'suggestion' or e.category = 'development' then r.p else 0 end), 0)::int as dev_pts
  from rws r
  left join public.point_entries e on e.id = r.ref
  where r.d between r.s and r.s + 6
  group by r.s, r.uid
  order by r.s, r.uid;
end $$;

revoke all on function public.points_weeks(date, int) from public;
revoke all on function public.points_weeks(date, int) from anon;
grant execute on function public.points_weeks(date, int) to authenticated;

-- ===== 5. the leader of a group ============================================
-- Already in round22; repeated here so this round stands on its own.
alter table public.teams add column if not exists leader_id uuid references public.profiles(id) on delete set null;
create index if not exists teams_leader_idx on public.teams (leader_id);

-- ===== 6. the floor is the admins' own number ===============================
-- It was a fixed 1000 out of the box. It is now theirs: it starts at zero and they change it
-- from the points page whenever they like. Only an admin can write this row - the policy from
-- round20 ("psettings admin", for all, using and with check public.is_admin()) is what enforces
-- it on the server, so a manager or an employee cannot set it even from the console.
alter table public.point_settings alter column threshold set default 0;

-- The one row that exists carries the old default and has never been edited by anyone.
-- Guarded on updated_at = created_at, so this line does nothing on a second run and never
-- overwrites a floor an admin has actually set.
update public.point_settings
   set threshold = 0, updated_at = now()
 where id = 1
   and threshold = 1000
   and updated_at = created_at;

-- ===== 7. who may write a specialism, and who owns the teams ================
-- The teams themselves are already admin-only on the server: round15-16 gives insert, update and
-- delete on public.teams "using / with check public.is_admin()", and the leader is a column on
-- that same row, so setting a leader is covered by the same policy. is_admin() reads the caller's
-- own role, so it is every admin account, not one user id. Nothing to change there.
--
-- A person's specialism is different: it lives on public.profiles, and the guard from round15
-- checks role, team, name and job title but never looked at specialism. That left it writable by
-- a manager for anyone, and by anyone for their own row, through PostgREST. It is now an admin
-- write like the list itself. The rest of the guard is copied unchanged.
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
  if new.specialism is distinct from old.specialism or new.specialism_id is distinct from old.specialism_id then
    if not public.is_admin() then raise exception 'specialism change not allowed'; end if;
  end if;
  if new.email is distinct from old.email or new.id is distinct from old.id then raise exception 'not allowed'; end if;
  return new;
end $$;
drop trigger if exists guard_profile_update on public.profiles;
create trigger guard_profile_update before update on public.profiles for each row execute function public.guard_profile_update();

-- ===== 8. admins take no points =============================================
-- The ranking already leaves admins out: points_board and points_summary both filter on
-- p.role <> 'admin'. This closes the other end, so no entry can land on an admin at all, not from
-- a manager, not from another admin, not from the console. It is a trigger rather than a policy
-- because a policy only covers one role's path and this must hold for every insert.
create or replace function public.guard_point_entry_target() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.profiles p where p.id = new.user_id and p.role = 'admin') then
    raise exception 'admins do not take points';
  end if;
  return new;
end $$;
drop trigger if exists guard_point_entry_target on public.point_entries;
create trigger guard_point_entry_target before insert or update on public.point_entries
  for each row execute function public.guard_point_entry_target();
