-- round 7: admin-only task writes (employees keep progress), private employee<->admin chat

-- TASKS: only admins create / delete. Employees may update only progress on tasks assigned to them.
drop policy if exists "tasks insert" on public.tasks;
create policy "tasks insert" on public.tasks for insert with check (public.is_admin() and created_by = auth.uid());
drop policy if exists "tasks delete" on public.tasks;
create policy "tasks delete" on public.tasks for delete using (public.is_admin());
drop policy if exists "tasks update" on public.tasks;
create policy "tasks update" on public.tasks for update
  using (public.is_admin() or (public.is_member() and assigned_to = auth.uid()))
  with check (public.is_admin() or (public.is_member() and assigned_to = auth.uid()));

create or replace function public.tasks_employee_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then return new; end if;
  -- employees: only status and ticking checklist items; everything else must stay as it was
  if new.id is distinct from old.id or new.created_by is distinct from old.created_by or new.assigned_to is distinct from old.assigned_to
     or new.team is distinct from old.team or new.title is distinct from old.title or new.description is distinct from old.description
     or new.priority is distinct from old.priority or new.due_date is distinct from old.due_date or new.client_id is distinct from old.client_id
     or new.links is distinct from old.links or new.created_at is distinct from old.created_at then
    raise exception 'only admins can edit tasks';
  end if;
  if (select coalesce(jsonb_agg(e->'t'), '[]'::jsonb) from jsonb_array_elements(coalesce(new.checklist, '[]'::jsonb)) e)
     is distinct from (select coalesce(jsonb_agg(e->'t'), '[]'::jsonb) from jsonb_array_elements(coalesce(old.checklist, '[]'::jsonb)) e) then
    raise exception 'only admins can edit tasks';
  end if;
  return new;
end $$;
drop trigger if exists tasks_employee_guard on public.tasks;
create trigger tasks_employee_guard before update on public.tasks for each row execute function public.tasks_employee_guard();

-- CHAT: one private thread per employee, shared only with the admins
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  thread_user uuid not null references auth.users(id) on delete cascade,
  sender uuid not null default auth.uid() references auth.users(id),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_thread_idx on public.chat_messages (thread_user, created_at);
alter table public.chat_messages enable row level security;
revoke all on public.chat_messages from anon;
revoke truncate, trigger, references, update, delete on public.chat_messages from authenticated;
grant select, insert on public.chat_messages to authenticated;
drop policy if exists "chat read" on public.chat_messages;
create policy "chat read" on public.chat_messages for select using (public.is_member() and (thread_user = auth.uid() or public.is_admin()));
drop policy if exists "chat insert" on public.chat_messages;
create policy "chat insert" on public.chat_messages for insert with check (
  public.is_member() and sender = auth.uid() and (
    (not public.is_admin() and thread_user = auth.uid())
    or (public.is_admin() and thread_user <> auth.uid() and exists (select 1 from public.profiles p where p.id = thread_user and p.role <> 'admin'))));
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename='chat_messages') then
    alter publication supabase_realtime add table public.chat_messages;
  end if;
end $$;
