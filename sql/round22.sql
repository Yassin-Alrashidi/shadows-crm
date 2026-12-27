-- round 22: delivery inside the task, a leader per group, a specialism and a monthly note per
-- person, and the weekly points window the star of the week is read from.
--
-- Nothing here is money. Points stay motivation only: no bonus, no deduction, no payroll line.
--
-- Safe to run twice: every table and column is created only if missing, every function is
-- replaced, every trigger is dropped before it is created again.
-- Run in Supabase -> SQL Editor -> New query -> Run. Expect: "Success. No rows returned."
--
-- After this runs, v141 works fully. Before it, the app still runs: the new fields are stripped
-- on the way out and the new blocks say they are waiting for this step.

-- ===== 1. the delivery inside the task ======================================
-- A task closes with a link and a note, and with the steps of its work type ticked.
-- The steps themselves live on the task's existing checklist (each gate step carries g = true).
alter table public.tasks add column if not exists work_type text;
alter table public.tasks add column if not exists delivery_link text;
alter table public.tasks add column if not exists delivery_note text;
alter table public.tasks add column if not exists delivered_at timestamptz;
alter table public.tasks add column if not exists via_leader boolean not null default false;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'tasks_work_type_chk') then
    alter table public.tasks add constraint tasks_work_type_chk
      check (work_type is null or work_type in ('reel','design','shoot','other'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tasks_delivery_link_ck') then
    alter table public.tasks add constraint tasks_delivery_link_ck
      check (delivery_link is null or (delivery_link ~* '^https?://[^[:space:]]+$' and char_length(delivery_link) <= 600));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tasks_delivery_note_ck') then
    alter table public.tasks add constraint tasks_delivery_note_ck
      check (delivery_note is null or char_length(delivery_note) <= 300);
  end if;
end $$;

-- the gate on the server: a task cannot move to done without its delivery link and note.
-- Only on the move into done, so editing a task that was finished before this ran still works.
create or replace function public.tasks_delivery_gate() returns trigger language plpgsql as $$
begin
  if new.status = 'done' and old.status is distinct from 'done' then
    if new.delivery_link is null or btrim(new.delivery_link) = '' then
      raise exception 'delivery_link_required';
    end if;
    if new.delivery_note is null or char_length(btrim(new.delivery_note)) < 2 then
      raise exception 'delivery_note_required';
    end if;
    if new.delivered_at is null then new.delivered_at := now(); end if;
  end if;
  return new;
end $$;

drop trigger if exists tasks_delivery_gate_t on public.tasks;
create trigger tasks_delivery_gate_t before update on public.tasks
  for each row execute function public.tasks_delivery_gate();

-- ===== 2. a leader per group ================================================
alter table public.teams add column if not exists leader_id uuid references public.profiles(id) on delete set null;
create index if not exists teams_leader_idx on public.teams (leader_id);

-- ===== 3. what a person does, and one note from an admin per month ==========
alter table public.profiles add column if not exists specialism text;

create table if not exists public.dev_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  note text not null default '' check (char_length(note) <= 2000),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index if not exists dev_notes_user_month on public.dev_notes (user_id, month);
alter table public.dev_notes enable row level security;
drop policy if exists "dev_notes admin" on public.dev_notes;
create policy "dev_notes admin" on public.dev_notes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.dev_notes to authenticated;

-- ===== 4. the weekly window =================================================
-- Points per person per 7-day window, ending at p_last_start. The star of the week is the highest
-- of these, read on the spot: nothing is written, nobody has to pick anything.
--
-- The week runs Saturday to Friday, the same anchor the app has used for its weekly star.
create or replace function public.points_weeks(p_last_start date, p_n int)
returns table (wk date, user_id uuid, pts int)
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
    -- the window can sit in one month or cross into the next, so both months are read
    select w.s as s, c.user_id as uid, c.pts as p, (c.ts at time zone 'Africa/Cairo')::date as d
    from w cross join lateral public.points_calc(to_char(w.s, 'YYYY-MM')) c
    union all
    select w.s, c.user_id, c.pts, (c.ts at time zone 'Africa/Cairo')::date
    from w cross join lateral public.points_calc(to_char(w.s + 6, 'YYYY-MM')) c
    where to_char(w.s, 'YYYY-MM') <> to_char(w.s + 6, 'YYYY-MM')
  )
  select r.s, r.uid, coalesce(sum(r.p), 0)::int
  from rws r
  where r.d between r.s and r.s + 6
  group by r.s, r.uid
  order by r.s, r.uid;
end $$;

revoke all on function public.points_weeks(date, int) from public;
revoke all on function public.points_weeks(date, int) from anon;
grant execute on function public.points_weeks(date, int) to authenticated;
