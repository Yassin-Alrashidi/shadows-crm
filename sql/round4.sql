-- round 4 (not run yet; needed only for the live switch): checklist and links on tasks
alter table public.tasks add column if not exists checklist jsonb not null default '[]'::jsonb;
alter table public.tasks add column if not exists links jsonb not null default '[]'::jsonb;
-- links on clients, and the notes log
alter table public.clients add column if not exists links jsonb not null default '[]'::jsonb;
create table if not exists public.client_notes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  body text not null check (char_length(body) between 1 and 600),
  created_at timestamptz not null default now()
);
alter table public.client_notes enable row level security;
drop policy if exists "cn read" on public.client_notes;
drop policy if exists "cn write" on public.client_notes;
drop policy if exists "cn delete" on public.client_notes;
create policy "cn read" on public.client_notes for select to authenticated using (public.is_member());
create policy "cn write" on public.client_notes for insert to authenticated with check (public.is_member() and user_id = auth.uid());
create policy "cn delete" on public.client_notes for delete to authenticated using (public.is_manager() or user_id = auth.uid());
-- payments tracker (managers only)
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  title text not null check (char_length(title) between 1 and 80),
  amount numeric not null check (amount > 0),
  due_date date,
  status text not null default 'sent' check (status in ('sent','paid')),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.invoices enable row level security;
drop policy if exists "inv read" on public.invoices;
drop policy if exists "inv write" on public.invoices;
drop policy if exists "inv update" on public.invoices;
drop policy if exists "inv delete" on public.invoices;
create policy "inv read" on public.invoices for select to authenticated using (public.is_manager());
create policy "inv write" on public.invoices for insert to authenticated with check (public.is_manager() and user_id = auth.uid());
create policy "inv update" on public.invoices for update to authenticated using (public.is_manager()) with check (public.is_manager());
create policy "inv delete" on public.invoices for delete to authenticated using (public.is_manager());

-- v95: monthly scope (promised vs delivered) per client
create table if not exists public.retainers (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  month text not null,
  label text not null,
  promised int not null default 0,
  delivered int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.retainers enable row level security;
drop policy if exists "ret read" on public.retainers;
drop policy if exists "ret write" on public.retainers;
drop policy if exists "ret update" on public.retainers;
drop policy if exists "ret delete" on public.retainers;
create policy "ret read" on public.retainers for select to authenticated using (true);
create policy "ret write" on public.retainers for insert to authenticated with check (public.is_manager());
create policy "ret update" on public.retainers for update to authenticated using (true) with check (true);
create policy "ret delete" on public.retainers for delete to authenticated using (public.is_manager());

-- v96: time tracking
create table if not exists public.time_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  task_id uuid references public.tasks(id) on delete cascade,
  client_id uuid references public.clients(id) on delete set null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  seconds int not null default 0,
  note text,
  created_at timestamptz not null default now()
);
alter table public.time_entries add column if not exists note text;
alter table public.time_entries enable row level security;
drop policy if exists "te read" on public.time_entries;
drop policy if exists "te write" on public.time_entries;
drop policy if exists "te update" on public.time_entries;
drop policy if exists "te delete" on public.time_entries;
create policy "te read" on public.time_entries for select to authenticated using (user_id = auth.uid() or public.is_manager());
create policy "te write" on public.time_entries for insert to authenticated with check (user_id = auth.uid());
create policy "te update" on public.time_entries for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "te delete" on public.time_entries for delete to authenticated using (user_id = auth.uid() or public.is_manager());

-- v97: content calendar per client
create table if not exists public.content_items (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  user_id uuid references auth.users(id),
  title text not null,
  platform text,
  due_date date,
  status text not null default 'idea',
  created_at timestamptz not null default now()
);
alter table public.content_items enable row level security;
drop policy if exists "ci read" on public.content_items;
drop policy if exists "ci write" on public.content_items;
drop policy if exists "ci update" on public.content_items;
drop policy if exists "ci delete" on public.content_items;
create policy "ci read" on public.content_items for select to authenticated using (true);
create policy "ci write" on public.content_items for insert to authenticated with check (user_id = auth.uid());
create policy "ci update" on public.content_items for update to authenticated using (true) with check (true);
create policy "ci delete" on public.content_items for delete to authenticated using (user_id = auth.uid() or public.is_manager());

create table if not exists public.meeting_notes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  user_id uuid references auth.users(id),
  title text not null,
  meeting_date date,
  body text,
  actions jsonb not null default '[]',
  created_at timestamptz not null default now()
);
alter table public.meeting_notes enable row level security;
drop policy if exists "mn read" on public.meeting_notes;
drop policy if exists "mn write" on public.meeting_notes;
drop policy if exists "mn update" on public.meeting_notes;
drop policy if exists "mn delete" on public.meeting_notes;
create policy "mn read" on public.meeting_notes for select to authenticated using (true);
create policy "mn write" on public.meeting_notes for insert to authenticated with check (user_id = auth.uid());
create policy "mn update" on public.meeting_notes for update to authenticated using (true) with check (true);
create policy "mn delete" on public.meeting_notes for delete to authenticated using (user_id = auth.uid() or public.is_manager());

-- ===== v102: sign-in lockout (5 wrong passwords) + admin alert. NOT RUN. =====
-- Also in Supabase dashboard: Auth > Providers > Email > turn OFF "Allow new users to sign up" (accounts are created by admin only).
create table if not exists public.login_attempts (
  email text primary key, n int not null default 0, locked_until timestamptz, updated_at timestamptz default now()
);
alter table public.login_attempts enable row level security;   -- no policies: only the function below touches it

create or replace function public.report_failed_login(p_email text) returns json
language plpgsql security definer set search_path = public as $$
declare r public.login_attempts; uid uuid;
begin
  p_email := lower(p_email);
  insert into public.login_attempts(email, n) values (p_email, 1)
    on conflict (email) do update set
      n = case when public.login_attempts.locked_until is not null and public.login_attempts.locked_until <= now() then 1 else public.login_attempts.n + 1 end,
      locked_until = case when public.login_attempts.locked_until <= now() then null else public.login_attempts.locked_until end,
      updated_at = now()
    returning * into r;
  if r.n >= 5 and (r.locked_until is null) then
    update public.login_attempts set locked_until = now() + interval '15 minutes' where email = p_email returning * into r;
    select id into uid from public.profiles where lower(email) = p_email;
    if uid is not null then   -- in-app alert to every admin; an edge function on this insert sends the e-mail
      insert into public.notifications(user_id, kind, ref, subject, actor, read)
        select id, 'login_locked', 'home', '', uid, false from public.profiles where role = 'admin';
    end if;
  end if;
  return json_build_object('n', r.n, 'locked', r.locked_until is not null and r.locked_until > now());
end $$;
grant execute on function public.report_failed_login(text) to anon, authenticated;
-- NOTE: the notifications insert policy needs actor = auth.uid(); this function is security definer so it bypasses it.
-- The e-mail itself: a Database Webhook on notifications (kind = 'login_locked') -> Supabase Edge Function -> e-mail provider (needs an API key).

-- ===== v105: salary. NOT RUN. Each employee reads only their own rows; only admins read all and write. =====
create table if not exists public.payroll (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  base numeric(12,2) not null default 0 check (base >= 0),
  additions numeric(12,2) not null default 0 check (additions >= 0),
  deductions numeric(12,2) not null default 0 check (deductions >= 0),
  note text default '',
  created_at timestamptz default now(),
  unique (user_id, month)
);
alter table public.payroll enable row level security;
drop policy if exists "pay read" on public.payroll;
drop policy if exists "pay insert" on public.payroll;
drop policy if exists "pay update" on public.payroll;
drop policy if exists "pay delete" on public.payroll;
create policy "pay read"   on public.payroll for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy "pay insert" on public.payroll for insert to authenticated with check (public.is_admin());
create policy "pay update" on public.payroll for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "pay delete" on public.payroll for delete to authenticated using (public.is_admin());
-- note: public.is_manager() is admin-only in this schema, so managers get no payroll access either (own row only).

-- ===== v107: permission fixes found in the role review. NOT RUN. =====
-- 1) Managers: the app (and its role text) lets a manager approve requests and run the team, but is_manager() only matched admins,
--    so a manager would see buttons the server refused. is_manager() now matches admin + manager. is_admin() stays admin only
--    (payroll, company assets, roles).
create or replace function public.is_manager() returns boolean language sql stable security definer set search_path = public as $$
  select public.is_member() and exists (select 1 from public.profiles where id = auth.uid() and role in ('admin','manager'));
$$;

-- 2) Clients: any signed-in account could add one. Now only invited team members.
drop policy if exists "clients insert" on public.clients;
create policy "clients insert" on public.clients for insert to authenticated with check (public.is_member());

-- 3) Roles and teams from the app: the old policy only let people edit their own row with the same role, so an admin
--    changing a role or a manager setting a team silently failed. Now: managers may set a team; only admins set roles,
--    only to employee/manager (the two admins are fixed, nobody can make or demote an admin from the app);
--    nobody changes their own role or team.
drop policy if exists "profiles self update" on public.profiles;
drop policy if exists "profiles update" on public.profiles;
create policy "profiles update" on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_manager()) with check (id = auth.uid() or public.is_manager());
create or replace function public.guard_profile_update() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role then
    if not public.is_admin() or old.role = 'admin' or new.role not in ('employee','manager') or old.id = auth.uid() then
      raise exception 'role change not allowed';
    end if;
  end if;
  if new.team is distinct from old.team then
    if not public.is_manager() or old.id = auth.uid() then raise exception 'team change not allowed'; end if;
  end if;
  if new.email is distinct from old.email or new.id is distinct from old.id then raise exception 'not allowed'; end if;
  return new;
end $$;
drop trigger if exists guard_profile_update on public.profiles;
create trigger guard_profile_update before update on public.profiles for each row execute function public.guard_profile_update();

-- 4) Retainers (monthly scope of work): any member could change any row. Updates now managers only.
drop policy if exists "ret update" on public.retainers;
create policy "ret update" on public.retainers for update to authenticated using (public.is_manager()) with check (public.is_manager());
