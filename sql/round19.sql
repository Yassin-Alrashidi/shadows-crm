-- round 19: employee points.
--
-- The admins build the rules inside the app (a name, an event that already happens in the app,
-- a number of points, on or off). The points then add up on their own, every month, from the
-- attendance and task data that is already here. On top of that: a manual adjustment with a
-- written reason, a team leaderboard, and conversion bands that produce one payroll line the
-- admin approves with a single tap. Nothing is ever taken off a salary on its own.
--
-- Safe to run twice. Nothing existing changes shape except one new nullable column,
-- tasks.done_at, which is what keeps a finished task counted in the month it was finished
-- (updated_at moves every time someone edits the task).
--
-- After this runs, the «النقاط» page works. Before it, the page says it is waiting for it.

-- ===== 1. when a task was actually finished ===================================
alter table public.tasks add column if not exists done_at timestamptz;

create or replace function public.tasks_done_at() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'done' then new.done_at := coalesce(new.done_at, now()); end if;
  elsif new.status = 'done' and old.status is distinct from 'done' then
    new.done_at := now();
  elsif new.status is distinct from 'done' then
    new.done_at := null;
  else
    new.done_at := coalesce(old.done_at, new.done_at);   -- still done: keep the first finish time
  end if;
  return new;
end $$;

drop trigger if exists tasks_done_at_t on public.tasks;
create trigger tasks_done_at_t before insert or update on public.tasks
  for each row execute function public.tasks_done_at();

-- tasks finished before this ran: the last edit is the closest thing we have to a finish time
update public.tasks set done_at = updated_at where status = 'done' and done_at is null;

-- ===== 2. the four tables ====================================================
create table if not exists public.point_rules (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  event text not null check (event in ('att_on_time','att_late','att_absent','task_on_time','task_late','leave_approved')),
  points int not null default 0 check (points between -100 and 100),
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- one manual adjustment: a number of points, a written reason, and the month it counts in
create table if not exists public.point_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  points int not null check (points <> 0 and points between -1000 and 1000),
  reason text not null check (char_length(btrim(reason)) between 2 and 300),
  month text not null default to_char((now() at time zone 'Africa/Cairo'), 'YYYY-MM')
    check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

-- what a month of points turns into. The admin writes his own ranges: min_points..max_points
-- (max null = no ceiling), a label, and either a bonus or a deduction amount.
create table if not exists public.point_bands (
  id uuid primary key default gen_random_uuid(),
  label text not null check (char_length(btrim(label)) between 1 and 40),
  min_points int not null,
  max_points int,
  kind text not null check (kind in ('bonus','deduction')),
  amount numeric(12,2) not null default 0 check (amount >= 0 and amount <= 1000000),
  created_at timestamptz not null default now(),
  constraint point_bands_order check (max_points is null or max_points >= min_points)
);

-- two bands must never cover the same number, or a month would have two answers
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'point_bands_no_overlap') then
    begin
      alter table public.point_bands add constraint point_bands_no_overlap
        exclude using gist (int4range(min_points, max_points, '[]') with &&);
    exception when others then
      raise notice 'point_bands_no_overlap not added (%): the app checks overlaps instead', sqlerrm;
    end;
  end if;
end $$;

-- one approved conversion per person per month; this is what stops a second tap adding twice
create table if not exists public.point_payouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  points int not null,
  band_label text not null,
  kind text not null check (kind in ('bonus','deduction')),
  amount numeric(12,2) not null,
  applied_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, month)
);

-- ===== 3. who may touch what =================================================
alter table public.point_rules enable row level security;
alter table public.point_entries enable row level security;
alter table public.point_bands enable row level security;
alter table public.point_payouts enable row level security;

revoke all on public.point_rules from anon;
revoke all on public.point_entries from anon;
revoke all on public.point_bands from anon;
revoke all on public.point_payouts from anon;
grant select, insert, update, delete on public.point_rules to authenticated;
grant select, insert, update, delete on public.point_entries to authenticated;
grant select, insert, update, delete on public.point_bands to authenticated;
grant select on public.point_payouts to authenticated;

drop policy if exists "prules admin" on public.point_rules;
create policy "prules admin" on public.point_rules for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "pentries admin" on public.point_entries;
create policy "pentries admin" on public.point_entries for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "pbands admin" on public.point_bands;
create policy "pbands admin" on public.point_bands for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "ppayouts admin" on public.point_payouts;
create policy "ppayouts admin" on public.point_payouts for select to authenticated
  using (public.is_admin());

-- ===== 4. defaults, only while the table is still empty ======================
insert into public.point_rules (name, event, points, active)
select v.name, v.event, v.points, true from (values
  ('حضور في الميعاد', 'att_on_time', 3),
  ('تأخير', 'att_late', -2),
  ('غياب', 'att_absent', -6),
  ('Task اتسلّم في الميعاد', 'task_on_time', 5),
  ('Task اتأخر', 'task_late', -3),
  ('إجازة معتمدة', 'leave_approved', 0)
) v(name, event, points)
where not exists (select 1 from public.point_rules);

-- two bonus bands, so the page means something on the first day. No deduction band is seeded on
-- purpose: the first month of a new feature is always a partial month, and a seeded deduction
-- would put half the team in it for no reason. A deduction band is one tap away in التحويل.
insert into public.point_bands (label, min_points, max_points, kind, amount)
select v.label, v.min_points, v.max_points, v.kind, v.amount from (values
  ('مكافأة كاملة', 90, null::int, 'bonus', 500::numeric),
  ('مكافأة', 70, 89, 'bonus', 250)
) v(label, min_points, max_points, kind, amount)
where not exists (select 1 from public.point_bands);

-- ===== 5. the monthly calculation ============================================
-- One row per thing that happened. Attendance and tasks only count when there is something to
-- judge against: a required time for that day, or a due date for that task. An absence is a day
-- the admin asked for attendance, the person is on the required list (employees), they never
-- checked in, they were not on approved leave that day, the day is not in the future, and the
-- account already existed. Approved leave is worth 0 by default: it stops an absence, it never
-- takes anything away.
create or replace function public.points_calc(p_month text)
returns table (user_id uuid, ev text, pts int, ts timestamptz, ref uuid, note text, actor uuid)
language plpgsql security definer set search_path = public as $$
declare
  m_start date; m_end date; today date;
  v_on int; v_late int; v_abs int; v_ton int; v_tlate int; v_leave int;
begin
  if p_month is null or p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then raise exception 'bad month'; end if;
  m_start := (p_month || '-01')::date;
  m_end   := (m_start + interval '1 month')::date;
  today   := (now() at time zone 'Africa/Cairo')::date;

  select coalesce(sum(r.points), 0) into v_on    from public.point_rules r where r.event = 'att_on_time'    and r.active;
  select coalesce(sum(r.points), 0) into v_late  from public.point_rules r where r.event = 'att_late'       and r.active;
  select coalesce(sum(r.points), 0) into v_abs   from public.point_rules r where r.event = 'att_absent'     and r.active;
  select coalesce(sum(r.points), 0) into v_ton   from public.point_rules r where r.event = 'task_on_time'   and r.active;
  select coalesce(sum(r.points), 0) into v_tlate from public.point_rules r where r.event = 'task_late'      and r.active;
  select coalesce(sum(r.points), 0) into v_leave from public.point_rules r where r.event = 'leave_approved' and r.active;

  -- attendance: the first check-in of each Cairo day
  return query
  with att as (
    select a.user_id as uid,
           (a.check_in at time zone 'Africa/Cairo')::date as day,
           min(a.check_in) as first_in
    from public.attendance a
    where (a.check_in at time zone 'Africa/Cairo') >= m_start::timestamp
      and (a.check_in at time zone 'Africa/Cairo') <  m_end::timestamp
    group by 1, 2
  )
  select att.uid,
         case when (att.first_in at time zone 'Africa/Cairo')::time <= req.required_time
              then 'att_on_time' else 'att_late' end,
         case when (att.first_in at time zone 'Africa/Cairo')::time <= req.required_time
              then v_on else v_late end,
         att.first_in, null::uuid, null::text, null::uuid
  from att
  join public.attendance_required req on req.day = att.day;

  -- absence: a required day, on the list, no check-in, no approved leave
  return query
  select p.id, 'att_absent'::text, v_abs,
         ((req.day)::timestamp at time zone 'Africa/Cairo'),
         null::uuid, null::text, null::uuid
  from public.attendance_required req
  join public.profiles p
    on p.role = 'employee'
   and p.disabled_at is null
   and (p.created_at at time zone 'Africa/Cairo')::date < req.day
  where req.day >= m_start and req.day < m_end and req.day <= today
    and not exists (select 1 from public.attendance a
                    where a.user_id = p.id
                      and (a.check_in at time zone 'Africa/Cairo')::date = req.day)
    and not exists (select 1 from public.leaves l
                    where l.user_id = p.id and l.status = 'approved'
                      and l.start_date <= req.day and l.end_date >= req.day);

  -- tasks finished in this month, judged against the due date (the due date itself is on time)
  return query
  select t.assigned_to,
         case when (coalesce(t.done_at, t.updated_at) at time zone 'Africa/Cairo')::date <= t.due_date
              then 'task_on_time' else 'task_late' end,
         case when (coalesce(t.done_at, t.updated_at) at time zone 'Africa/Cairo')::date <= t.due_date
              then v_ton else v_tlate end,
         coalesce(t.done_at, t.updated_at), t.id, t.title, null::uuid
  from public.tasks t
  where t.status = 'done'
    and t.assigned_to is not null
    and t.due_date is not null
    and (coalesce(t.done_at, t.updated_at) at time zone 'Africa/Cairo') >= m_start::timestamp
    and (coalesce(t.done_at, t.updated_at) at time zone 'Africa/Cairo') <  m_end::timestamp;

  -- approved leave: 0 by default, and the note is how many of its days fall in this month
  return query
  select l.user_id, 'leave_approved'::text, v_leave,
         (l.start_date::timestamp at time zone 'Africa/Cairo'), l.id,
         greatest(0, least(l.end_date, m_end - 1) - greatest(l.start_date, m_start) + 1)::text,
         null::uuid
  from public.leaves l
  where l.status = 'approved' and l.start_date < m_end and l.end_date >= m_start;

  -- manual adjustments
  return query
  select e.user_id, 'manual'::text, e.points, e.created_at, e.id, e.reason, e.created_by
  from public.point_entries e
  where e.month = p_month;
end $$;

-- ===== 6. what the app reads =================================================
-- one person's month, point by point. Self, or an admin. Nobody else, ever.
create or replace function public.points_ledger(p_user uuid, p_month text)
returns table (ev text, pts int, ts timestamptz, ref uuid, note text, actor uuid)
language plpgsql security definer set search_path = public as $$
begin
  if p_user is null then raise exception 'bad user'; end if;
  if not (p_user = auth.uid() or public.is_admin()) then raise exception 'not allowed'; end if;
  return query
  select c.ev, c.pts, c.ts, c.ref, c.note, c.actor
  from public.points_calc(p_month) c
  where c.user_id = p_user
  order by c.ts desc nulls last;
end $$;

-- the team ranking: name and points only, never anyone else's breakdown.
-- admins are not on it (they are not on the attendance list either), disabled accounts are not on it.
create or replace function public.points_board(p_month text)
returns table (user_id uuid, pts int, rk int)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'not allowed'; end if;
  return query
  with tot as (
    select p.id as uid, coalesce(sum(c.pts), 0)::int as tpts
    from public.profiles p
    left join public.points_calc(p_month) c on c.user_id = p.id
    where p.role <> 'admin' and p.disabled_at is null
    group by p.id
  )
  select tot.uid, tot.tpts, (rank() over (order by tot.tpts desc))::int
  from tot
  order by tot.tpts desc, tot.uid;
end $$;

-- the caller's own month: points, place, and what it turns into
create or replace function public.points_me(p_month text)
returns table (pts int, rk int, total int, band_label text, band_kind text, band_amount numeric, applied boolean)
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid; v_pts int; v_rk int; v_total int; v_label text; v_kind text; v_amount numeric;
begin
  if not public.is_member() then raise exception 'not allowed'; end if;
  v_uid := auth.uid();
  select b.pts, b.rk into v_pts, v_rk from public.points_board(p_month) b where b.user_id = v_uid;
  if v_pts is null then
    -- an admin (not on the board) still sees his own number, with no place
    select coalesce(sum(c.pts), 0)::int into v_pts from public.points_calc(p_month) c where c.user_id = v_uid;
    v_rk := null;
  end if;
  select count(*)::int into v_total from public.points_board(p_month);
  select b.label, b.kind, b.amount into v_label, v_kind, v_amount
  from public.point_bands b
  where b.min_points <= v_pts and (b.max_points is null or b.max_points >= v_pts)
  order by b.min_points desc limit 1;
  return query select coalesce(v_pts, 0), v_rk, v_total, v_label, v_kind, v_amount,
    exists (select 1 from public.point_payouts po where po.user_id = v_uid and po.month = p_month);
end $$;

-- admin: who this month lands on what, and whether it is already a payroll line
create or replace function public.points_apply_ready(p_month text)
returns table (user_id uuid, pts int, band_label text, kind text, amount numeric, applied boolean, in_payroll boolean)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  return query
  with tot as (
    select p.id as uid, coalesce(sum(c.pts), 0)::int as tpts
    from public.profiles p
    left join public.points_calc(p_month) c on c.user_id = p.id
    where p.role <> 'admin' and p.disabled_at is null
    group by p.id
  )
  select t.uid, t.tpts, b.label, b.kind, b.amount,
         exists (select 1 from public.point_payouts po where po.user_id = t.uid and po.month = p_month),
         exists (select 1 from public.payroll pr where pr.user_id = t.uid and pr.month = p_month)
  from tot t
  left join lateral (
    select bb.label, bb.kind, bb.amount from public.point_bands bb
    where bb.min_points <= t.tpts and (bb.max_points is null or bb.max_points >= t.tpts)
    order by bb.min_points desc limit 1
  ) b on true
  order by t.tpts desc, t.uid;
end $$;

-- admin, one tap: turn this month into a payroll line. Never touches a salary on its own, and a
-- second tap on the same person and month does nothing.
create or replace function public.points_apply(p_user uuid, p_month text)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_pts int; v_label text; v_kind text; v_amount numeric; v_row public.payroll; v_base numeric;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if p_user is null then raise exception 'bad user'; end if;
  if p_month is null or p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then raise exception 'bad month'; end if;
  if exists (select 1 from public.point_payouts po where po.user_id = p_user and po.month = p_month) then
    return json_build_object('status', 'already');
  end if;

  select coalesce(sum(c.pts), 0)::int into v_pts from public.points_calc(p_month) c where c.user_id = p_user;
  select b.label, b.kind, b.amount into v_label, v_kind, v_amount
  from public.point_bands b
  where b.min_points <= v_pts and (b.max_points is null or b.max_points >= v_pts)
  order by b.min_points desc limit 1;
  if v_label is null then
    return json_build_object('status', 'no_band', 'points', v_pts);
  end if;

  insert into public.point_payouts (user_id, month, points, band_label, kind, amount, applied_by)
  values (p_user, p_month, v_pts, v_label, v_kind, v_amount, auth.uid());

  select * into v_row from public.payroll where user_id = p_user and month = p_month;
  if v_row.id is null then
    select base into v_base from public.payroll
    where user_id = p_user and month < p_month order by month desc limit 1;
    insert into public.payroll (user_id, month, base, additions, deductions, note)
    values (p_user, p_month, coalesce(v_base, 0),
            case when v_kind = 'bonus' then v_amount else 0 end,
            case when v_kind = 'deduction' then v_amount else 0 end,
            'الأساسي متسحب من الشهر اللي فات · النقاط: ' || v_label);
  else
    update public.payroll set
      additions  = additions  + case when v_kind = 'bonus' then v_amount else 0 end,
      deductions = deductions + case when v_kind = 'deduction' then v_amount else 0 end,
      note = case when coalesce(note, '') = '' then '' else note || ' · ' end || 'النقاط: ' || v_label
    where id = v_row.id;
  end if;

  return json_build_object('status', 'applied', 'points', v_pts, 'label', v_label, 'kind', v_kind, 'amount', v_amount);
end $$;

-- ===== 7. calls ==============================================================
revoke all on function public.points_calc(text) from public;
revoke all on function public.points_calc(text) from anon;
revoke all on function public.points_calc(text) from authenticated;
grant execute on function public.points_ledger(uuid, text) to authenticated;
grant execute on function public.points_board(text) to authenticated;
grant execute on function public.points_me(text) to authenticated;
grant execute on function public.points_apply_ready(text) to authenticated;
grant execute on function public.points_apply(uuid, text) to authenticated;
