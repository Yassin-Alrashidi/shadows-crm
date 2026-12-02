-- round 9: activity log (admins), one-tap employee disable, task-deadline reminders (hourly cron)

-- ---------- activity log ----------
create table if not exists public.activity_log (
  id uuid primary key default gen_random_uuid(),
  actor uuid,
  action text not null,           -- add | edit | delete | approve | reject | disable | enable
  kind text not null,             -- tasks | clients | client_materials | assets | account
  label text not null default '',
  created_at timestamptz not null default now()
);
alter table public.activity_log enable row level security;
revoke all on public.activity_log from anon;
grant select on public.activity_log to authenticated;
drop policy if exists "alog read admin" on public.activity_log;
create policy "alog read admin" on public.activity_log for select to authenticated using (public.is_admin());

create or replace function public.log_activity() returns trigger language plpgsql security definer set search_path = public as $$
declare lbl text; act text; nj jsonb; oj jsonb;
begin
  nj := to_jsonb(new); oj := to_jsonb(old);
  -- tasks: skip pure checklist ticks (only checklist + updated_at changed); status changes are logged
  if tg_table_name = 'tasks' and tg_op = 'UPDATE'
     and nj->>'title' is not distinct from oj->>'title' and nj->>'description' is not distinct from oj->>'description'
     and nj->>'assigned_to' is not distinct from oj->>'assigned_to' and nj->>'team' is not distinct from oj->>'team'
     and nj->>'priority' is not distinct from oj->>'priority' and nj->>'due_date' is not distinct from oj->>'due_date'
     and nj->>'client_id' is not distinct from oj->>'client_id' and nj->'links' is not distinct from oj->'links'
     and nj->>'status' is not distinct from oj->>'status' then
    return new;
  end if;
  act := case tg_op when 'INSERT' then 'add' when 'UPDATE' then 'edit' when 'DELETE' then 'delete' end;
  lbl := coalesce(case tg_table_name
    when 'tasks' then coalesce(nj->>'title', oj->>'title')
    when 'clients' then coalesce(nj->>'name', oj->>'name')
    when 'client_materials' then coalesce(nj->>'title', oj->>'title')
    when 'assets' then coalesce(nj->>'name', oj->>'name')
  end, '');
  insert into public.activity_log (actor, action, kind, label) values (auth.uid(), act, tg_table_name, left(lbl, 140));
  return coalesce(new, old);
end $$;
drop trigger if exists log_activity on public.tasks;
create trigger log_activity after insert or update or delete on public.tasks for each row execute function public.log_activity();
drop trigger if exists log_activity on public.clients;
create trigger log_activity after insert or update or delete on public.clients for each row execute function public.log_activity();
drop trigger if exists log_activity on public.client_materials;
create trigger log_activity after insert or update or delete on public.client_materials for each row execute function public.log_activity();
drop trigger if exists log_activity on public.assets;
create trigger log_activity after insert or update or delete on public.assets for each row execute function public.log_activity();

-- ---------- one-tap disable ----------
alter table public.profiles add column if not exists disabled_at timestamptz;

-- a disabled account loses membership instantly: every RLS policy goes through is_member()
create or replace function public.is_member() returns boolean language sql stable security definer set search_path = public, auth as $$
  select exists (select 1 from public.profiles p join auth.users u on u.id = p.id where p.id = auth.uid() and u.email_confirmed_at is not null and p.disabled_at is null);
$$;

create or replace function public.set_user_disabled(p_user uuid, p_disable boolean)
returns void language plpgsql security definer set search_path = public, auth as $$
declare r text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select role into r from public.profiles where id = p_user;
  if not found then raise exception 'no_user'; end if;
  if r = 'admin' then raise exception 'cannot_disable_admin'; end if;
  if p_user = auth.uid() then raise exception 'cannot_disable_self'; end if;
  update public.profiles set disabled_at = case when p_disable then now() else null end where id = p_user;
  update auth.users set banned_until = case when p_disable then timestamptz '2099-01-01' else null end where id = p_user;
  insert into public.activity_log (actor, action, kind, label)
  select auth.uid(), case when p_disable then 'disable' else 'enable' end, 'account', coalesce(p.name, p.email)
    from public.profiles p where p.id = p_user;
end $$;
revoke all on function public.set_user_disabled(uuid, boolean) from public;
grant execute on function public.set_user_disabled(uuid, boolean) to authenticated;

-- account approve/reject also lands in the activity log
create or replace function public.decide_account(p_id uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = public, auth, extensions as $$
declare r public.account_requests%rowtype; uid uuid := gen_random_uuid();
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> 'yvssin.shdw@gmail.com' then raise exception 'only_owner'; end if;
  select * into r from public.account_requests where id = p_id and status = 'pending';
  if not found then raise exception 'not_pending'; end if;
  update public.account_requests
     set status = case when p_approve then 'approved' else 'rejected' end, decided_at = now(), decided_by = auth.uid()
   where id = p_id;
  insert into public.activity_log (actor, action, kind, label) values (auth.uid(), case when p_approve then 'approve' else 'reject' end, 'account', r.email);
  if p_approve then
    if not exists (select 1 from public.invited_emails where lower(email) = r.email) then
      insert into public.invited_emails (email) values (r.email);
    end if;
    if r.requested_role = 'admin' and not exists (select 1 from public.admin_emails where lower(email) = r.email) then
      insert into public.admin_emails (email) values (r.email);
    end if;
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            confirmation_token, recovery_token, email_change, email_change_token_new,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', r.email, r.pw_hash, now(),
            '', '', '', '',
            '{"provider":"email","providers":["email"]}', '{}', now(), now());
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), uid, uid::text, jsonb_build_object('sub', uid::text, 'email', r.email), 'email', now(), now(), now());
  end if;
  update public.account_requests set pw_hash = '' where id = p_id;
end $$;

-- ---------- deadline reminders (hourly): one in-app reminder per task per person, a day before the deadline ----------
create or replace function public.send_due_reminders() returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (user_id, kind, ref, subject, actor, read)
  select u.uid, 'task_due', t.id::text, t.title, null, false
  from public.tasks t
  join lateral (
    select p.id as uid from public.profiles p
    where ((not t.team and p.id = t.assigned_to) or (t.team and p.role <> 'admin'))
      and p.disabled_at is null
  ) u on true
  where t.status <> 'done' and t.due_date is not null
    and t.due_date <= (now() at time zone 'Africa/Cairo')::date + 1
    and not exists (select 1 from public.notifications n where n.user_id = u.uid and n.kind = 'task_due' and n.ref = t.id::text);
end $$;
do $$ begin
  if not exists (select 1 from cron.job where jobname = 'due-reminders') then
    perform cron.schedule('due-reminders', '17 * * * *', 'select public.send_due_reminders()');
  end if;
end $$;
