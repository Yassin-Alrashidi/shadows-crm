-- =====================================================================
-- Shadows CRM — security patch.  File: sql/round23-security.sql
-- (named apart from the other agent's sql/round23.sql, which adds the
--  specialism and group-leader columns; the two do not touch the same
--  columns and can run in either order)
--
-- Paste ALL of this in Supabase > SQL Editor > New query > Run.
-- Safe to run twice. Order matters. No data is deleted.
-- Expect at the end: "Success. No rows returned."
--
-- Sections 1-6 close the holes found in the audit (the "round 21" work).
-- Section 7 adds notifications.task_id so a comment on a shared task still
-- reaches the colleagues on that task (the "round 22" work); the app change
-- that goes with it is in the app patch. Either order works: the app only
-- sends task_id once the column exists.
-- Section 8 stops an account request from carrying a role (round 23).
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1) Push queue: nobody outside the server may queue a push.
--    Closes: the anon key (and any signed-in employee) could call
--    enqueue_push and send an arbitrary "Shadows" notification to any
--    employee's phone. The old revoke named anon/authenticated but not
--    PUBLIC, so Postgres's default PUBLIC execute still allowed it.
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.enqueue_push(uuid,text,text,text)') is not null then
    execute 'revoke all on function public.enqueue_push(uuid, text, text, text) from public';
    execute 'revoke all on function public.enqueue_push(uuid, text, text, text) from anon';
    execute 'revoke all on function public.enqueue_push(uuid, text, text, text) from authenticated';
  end if;
end $$;
-- The notification trigger still calls it: a security-definer trigger runs as
-- its owner (postgres), which keeps its own rights. The edge function writes
-- to push_queue directly and does not use this function.


-- ---------------------------------------------------------------------
-- 2) Reminder sweep: same default-PUBLIC hole, smaller effect.
--    Closes: anyone could trigger the hourly due-date reminder sweep.
--    The pg_cron job runs as its owner, so the schedule keeps working.
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.send_due_reminders()') is not null then
    execute 'revoke all on function public.send_due_reminders() from public';
    execute 'revoke all on function public.send_due_reminders() from anon';
    execute 'revoke all on function public.send_due_reminders() from authenticated';
  end if;
end $$;


-- ---------------------------------------------------------------------
-- 3) Accounts: disabled_at may only change through set_user_disabled().
--    Closes: a manager could PATCH any profile row and set disabled_at,
--    which empties that person's app (is_member() keys off it) - including
--    an admin's. The RPC also sets the auth ban, so the two stay in step.
-- ---------------------------------------------------------------------
create or replace function public.set_user_disabled(p_user uuid, p_disable boolean)
returns void language plpgsql security definer set search_path = public, auth as $$
declare r text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select role into r from public.profiles where id = p_user;
  if not found then raise exception 'no_user'; end if;
  if r = 'admin' then raise exception 'cannot_disable_admin'; end if;
  if p_user = auth.uid() then raise exception 'cannot_disable_self'; end if;
  -- transaction-local flag: the guard below accepts this one write, nothing else
  perform set_config('crm.disable_via_rpc', 'on', true);
  update public.profiles set disabled_at = case when p_disable then now() else null end where id = p_user;
  update auth.users set banned_until = case when p_disable then timestamptz '2099-01-01' else null end where id = p_user;
  insert into public.activity_log (actor, action, kind, label)
  select auth.uid(), case when p_disable then 'disable' else 'enable' end, 'account', coalesce(p.name, p.email)
    from public.profiles p where p.id = p_user;
end $$;
revoke all on function public.set_user_disabled(uuid, boolean) from public;
grant execute on function public.set_user_disabled(uuid, boolean) to authenticated;

create or replace function public.guard_profile_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;   -- server jobs (cron, service role)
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
  -- NEW: disable / enable only through set_user_disabled()
  if new.disabled_at is distinct from old.disabled_at
     and coalesce(current_setting('crm.disable_via_rpc', true), '') <> 'on' then
    raise exception 'use set_user_disabled';
  end if;
  return new;
end $$;
drop trigger if exists guard_profile_update on public.profiles;
create trigger guard_profile_update before update on public.profiles for each row execute function public.guard_profile_update();


-- ---------------------------------------------------------------------
-- 4) Tasks: an assignee may change progress, and may append new steps.
--    Closes: an employee assigned to a task could change drive_link
--    (live today) and, once round17/round20 run, estimate_value /
--    estimate_unit / due_time / points_value - i.e. move their own
--    deadline and set their own task worth.
--    Keeps: ticking steps, adding a new step to his own task.
--    Refuses: editing, removing or reordering a step, and re-opening a
--    step that is already ticked (an admin can still do that).
--    The column rule is an allow-list over whole rows, so any column
--    added later is covered without touching this function again.
-- ---------------------------------------------------------------------
create or replace function public.tasks_employee_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  allowed text[] := array['status','checklist','due_at','done_at','updated_at'];
  o jsonb; n jsonb; no int; nn int; i int;
begin
  if public.is_admin() then return new; end if;

  -- 1) every column outside the allow-list must be exactly as stored
  if (select jsonb_object_agg(f.k, f.v) from jsonb_each(to_jsonb(new)) as f(k, v) where f.k <> all(allowed))
     is distinct from
     (select jsonb_object_agg(f.k, f.v) from jsonb_each(to_jsonb(old)) as f(k, v) where f.k <> all(allowed)) then
    raise exception 'only progress can be changed on a task';
  end if;

  o := coalesce(old.checklist, '[]'::jsonb);
  n := coalesce(new.checklist, '[]'::jsonb);
  if jsonb_typeof(o) <> 'array' or jsonb_typeof(n) <> 'array' then
    raise exception 'bad checklist';
  end if;
  no := jsonb_array_length(o);
  nn := jsonb_array_length(n);

  -- 2) the steps that already exist stay, same text, same order
  if nn < no then raise exception 'a checklist step cannot be removed'; end if;
  for i in 0 .. no - 1 loop
    if (o->i->'t') is distinct from (n->i->'t') then raise exception 'a checklist step cannot be edited'; end if;
    if (o->i->'d') = 'true'::jsonb and coalesce((n->i->'d') = 'true'::jsonb, false) = false then
      raise exception 'a finished step can only be re-opened by an admin';
    end if;
  end loop;

  -- 3) new steps may only be appended, unticked, with text
  for i in no .. nn - 1 loop
    if jsonb_typeof(n->i) <> 'object' or jsonb_typeof(n->i->'t') <> 'string' or btrim(coalesce(n->i->>'t', '')) = '' then
      raise exception 'a new step needs text';
    end if;
    if (n->i->'d') = 'true'::jsonb then raise exception 'a new step starts unticked'; end if;
  end loop;

  new.updated_at := now();   -- the clock is the server's, not the phone's
  return new;
end $$;
drop trigger if exists tasks_employee_guard on public.tasks;
create trigger tasks_employee_guard before update on public.tasks for each row execute function public.tasks_employee_guard();
-- due_at and done_at stay in the allow-list on purpose: tasks_deadline() and
-- tasks_done_at() recompute them from fields the employee cannot touch.


-- ---------------------------------------------------------------------
-- 5) Clients: edit = admin + manager, delete = admin only.
--    Closes: any employee could rewrite or blank a client's contact,
--    phone, email, notes and links, and a manager could delete a client
--    (Yassin's rule: only admins delete clients).
-- ---------------------------------------------------------------------
drop policy if exists "clients update" on public.clients;
create policy "clients update" on public.clients for update to authenticated
  using (public.is_member() and public.is_manager())
  with check (public.is_member() and public.is_manager());

drop policy if exists "clients delete" on public.clients;
create policy "clients delete" on public.clients for delete to authenticated
  using (public.is_member() and public.is_admin());
-- clients insert is already admin-only (round6.sql) and is not touched here.


-- ---------------------------------------------------------------------
-- 6) Attendance: the Cairo day is set by the server again.
--    Closes: round15's rewrite dropped the check_day assignment, so every
--    row landed with check_day NULL and the one-check-in-per-day index
--    never applied - a client could create unlimited check-ins for a day.
-- ---------------------------------------------------------------------
-- the column round10 added; harmless if it is already there
-- (the function below reads it, so it must exist before the function does)
alter table public.attendance add column if not exists check_day date;

create or replace function public.attendance_stamp() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    -- the person checking in gets the server clock; an admin marking someone
    -- present may pass a time, and it is capped at now()
    if new.check_in is null or not (public.is_admin() and new.user_id is distinct from auth.uid()) then
      new.check_in := now();
    end if;
    if new.check_in > now() then new.check_in := now(); end if;
    new.check_out := null;
    new.check_day := (new.check_in at time zone 'Africa/Cairo')::date;
  else
    new.user_id := old.user_id;
    new.check_in := old.check_in;
    new.check_day := old.check_day;
    if old.check_out is not null then new.check_out := old.check_out; else new.check_out := now(); end if;
  end if;
  return new;
end $$;
drop trigger if exists attendance_stamp_t on public.attendance;
create trigger attendance_stamp_t before insert or update on public.attendance for each row execute function public.attendance_stamp();

-- Backfill the days that were saved without one. Non-destructive: for a day
-- with several rows it fills only the earliest and leaves the extras as they
-- are (a NULL check_day never conflicts with the unique index).
update public.attendance a
   set check_day = (a.check_in at time zone 'Africa/Cairo')::date
 where a.check_day is null
   and not exists (
     select 1 from public.attendance c
      where c.user_id = a.user_id
        and c.id <> a.id
        and (
              -- that day is already stamped on another row
              c.check_day = (a.check_in at time zone 'Africa/Cairo')::date
              -- or an earlier row of the same day will be the one that gets the stamp
              or (c.check_day is null
                  and (c.check_in at time zone 'Africa/Cairo')::date = (a.check_in at time zone 'Africa/Cairo')::date
                  and (c.check_in < a.check_in or (c.check_in = a.check_in and c.id < a.id)))
            )
   );
create unique index if not exists attendance_one_per_day on public.attendance (user_id, check_day);


-- ---------------------------------------------------------------------
-- 7a) Round 22: a notification can point at the task it is about.
--     Needed so the policy below can tell who is allowed to hear about a
--     comment on a shared task. The app only sends it once it exists.
-- ---------------------------------------------------------------------
alter table public.notifications add column if not exists task_id uuid references public.tasks(id) on delete cascade;
create index if not exists notifications_task_idx on public.notifications (task_id);


-- ---------------------------------------------------------------------
-- 7b) Notifications: a member may only notify people they are allowed to.
--     Closes: any member could insert a notification row for any colleague,
--     which fired the push trigger - fake "طلب حساب جديد", fake "قرار على
--     طلبك", fake "رسالة جديدة: <name>: <text>".
--     Server-only kinds (login_locked, account_request, task_due) are
--     written by security-definer functions, which bypass RLS, so they keep
--     working; a client can no longer fake them.
--     A task_comment may reach a colleague when both of them are on that
--     task, so comments on a shared task keep pinging the team.
-- ---------------------------------------------------------------------
drop policy if exists "notif insert" on public.notifications;
create policy "notif insert" on public.notifications for insert to authenticated
with check (
  public.is_member()
  and actor = auth.uid()
  and kind not in ('login_locked', 'account_request', 'task_due')
  and (
    user_id = auth.uid()                                              -- a note to yourself
    or public.is_manager()                                            -- managers and admins reach anyone
    or exists (select 1 from public.profiles p where p.id = notifications.user_id and p.role = 'admin')
    or (                                                              -- a comment on a task we are both on
      kind = 'task_comment'
      and task_id is not null
      and exists (
        select 1 from public.tasks t
         where t.id = notifications.task_id
           and (t.team or t.created_by = auth.uid() or t.assigned_to = auth.uid())
           and (t.team or t.created_by = notifications.user_id or t.assigned_to = notifications.user_id)
      )
    )
  )
);


-- ---------------------------------------------------------------------
-- 8) Account requests: the applicant never chooses a role.
--    Closes: the sign-up form let the person pick "admin" and the old
--    approve step turned that into a real admin account. Now every request
--    lands as an employee request, and the approving admin decides the role
--    (employee or manager - never admin, the two admins stay fixed).
-- ---------------------------------------------------------------------
create or replace function public.request_account(p_email text, p_password text, p_role text default 'employee')
returns void language plpgsql security definer set search_path = public, auth, extensions as $$
declare em text := lower(trim(coalesce(p_email, '')));
begin
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'bad_email'; end if;
  if char_length(coalesce(p_password, '')) < 8 then raise exception 'short_password'; end if;
  if exists (select 1 from auth.users where lower(email) = em) then raise exception 'account_exists'; end if;
  if exists (select 1 from public.account_requests where lower(email) = em and status = 'pending') then raise exception 'already_pending'; end if;
  -- p_role is still in the signature so the current app keeps working, and it is ignored on purpose
  insert into public.account_requests (email, requested_role, pw_hash)
  values (em, 'employee', crypt(p_password, gen_salt('bf')));
end $$;
revoke all on function public.request_account(text, text, text) from public;
grant execute on function public.request_account(text, text, text) to anon, authenticated;

-- old pending requests that asked for admin stop showing a role
update public.account_requests set requested_role = 'employee' where status = 'pending' and requested_role <> 'employee';

create or replace function public.decide_account(p_id uuid, p_approve boolean, p_role text default 'employee')
returns void language plpgsql security definer set search_path = public, auth, extensions as $$
declare r public.account_requests%rowtype; uid uuid := gen_random_uuid();
        v_role text := coalesce(nullif(trim(p_role), ''), 'employee');
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> 'yvssin.shdw@gmail.com' then raise exception 'only_owner'; end if;
  if v_role not in ('employee','manager') then raise exception 'bad_role'; end if;   -- a request never becomes an admin
  select * into r from public.account_requests where id = p_id and status = 'pending';
  if not found then raise exception 'not_pending'; end if;
  update public.account_requests
     set status = case when p_approve then 'approved' else 'rejected' end, decided_at = now(), decided_by = auth.uid()
   where id = p_id;
  insert into public.activity_log (actor, action, kind, label)
    values (auth.uid(), case when p_approve then 'approve' else 'reject' end, 'account', r.email || ' as ' || v_role);
  if p_approve then
    if not exists (select 1 from public.invited_emails where lower(email) = r.email) then
      insert into public.invited_emails (email) values (r.email);
    end if;
    -- the old admin_emails insert is gone: approving can no longer create an admin
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            confirmation_token, recovery_token, email_change, email_change_token_new,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', r.email, r.pw_hash, now(),
            '', '', '', '',
            '{"provider":"email","providers":["email"]}', '{}', now(), now());
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), uid, uid::text, jsonb_build_object('sub', uid::text, 'email', r.email), 'email', now(), now(), now());
    if v_role <> 'employee' then
      update public.profiles set role = v_role where id = uid;
    end if;
  end if;
  update public.account_requests set pw_hash = '' where id = p_id;
end $$;
revoke all on function public.decide_account(uuid, boolean, text) from public;
grant execute on function public.decide_account(uuid, boolean, text) to authenticated;
-- the app calls decide_account(id, approve); the role argument defaults to employee,
-- and an admin can move that person to manager afterwards in the Access chips.


-- ---------------------------------------------------------------------
-- 9) staff_notes gets a created_at.
--    Closes: the app reads every table with ?order=created_at.desc, and
--    staff_notes was the one table without that column, so the whole read
--    failed ("column staff_notes.created_at does not exist"), NOTES_LIVE
--    stayed false and the private-note box never appeared. The policy was
--    right all along; the feature just never loaded.
-- ---------------------------------------------------------------------
alter table public.staff_notes add column if not exists created_at timestamptz not null default now();
-- keep the column honest for rows written by anything that does not set it
create or replace function public.staff_notes_stamp() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then new.updated_at := coalesce(new.updated_at, now()); end if;
  return new;
end $$;
drop trigger if exists staff_notes_stamp_t on public.staff_notes;
create trigger staff_notes_stamp_t before insert on public.staff_notes
  for each row execute function public.staff_notes_stamp();


-- =====================================================================
-- What changes for the team after this runs (nothing else changes):
--   * An employee can still tick the steps on his own task and still add
--     a new step to it - but he can no longer edit, delete or reorder a
--     step, and he cannot un-tick a step that is already finished.
--     An admin can do all of that.
--   * A manager can no longer delete a client, and an employee can no
--     longer edit client details.
--   * A comment on a shared task keeps notifying the colleagues on it.
--   * A new account request always arrives as an employee request; the
--     applicant's choice of role is ignored, and approving gives employee
--     or manager only.
--   * The private-note box on a profile starts working: the table now has
--     the created_at column the app orders by.
--   * Everything else looks and behaves exactly as before.
-- =====================================================================
