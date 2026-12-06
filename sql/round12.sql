-- round 12: push (FCM HTTP v1) — device tokens, queue, enqueue triggers
-- Nothing here sends anything on its own. Rows queue up and the push edge function drains them.
-- Safe to apply before the credential exists: with no credential the function reports "skipped" and nothing is sent.

-- ---------- devices ----------
create table if not exists public.device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  token text not null,
  platform text not null default 'android',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint device_tokens_token_key unique (token)
);
alter table public.device_tokens enable row level security;
revoke all on public.device_tokens from anon;
grant select, insert, update, delete on public.device_tokens to authenticated;

drop policy if exists "dtok own" on public.device_tokens;
create policy "dtok own" on public.device_tokens for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "dtok admin read" on public.device_tokens;
create policy "dtok admin read" on public.device_tokens for select to authenticated using (public.is_admin());

create or replace function public.device_tokens_stamp() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists device_tokens_stamp_t on public.device_tokens;
create trigger device_tokens_stamp_t before insert or update on public.device_tokens
  for each row execute function public.device_tokens_stamp();

-- ---------- queue ----------
create table if not exists public.push_queue (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default 'Shadows',
  body text not null default '',
  link text,
  status text not null default 'queued',   -- queued | sent | failed | skipped | no_device
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists push_queue_queued_idx on public.push_queue (created_at) where status = 'queued';
alter table public.push_queue enable row level security;
revoke all on public.push_queue from anon;
revoke all on public.push_queue from authenticated;
grant select on public.push_queue to authenticated;
grant all on public.device_tokens to service_role;
grant all on public.push_queue to service_role;
drop policy if exists "pq admin read" on public.push_queue;
create policy "pq admin read" on public.push_queue for select to authenticated using (public.is_admin());

-- ---------- enqueue helpers (security definer; never callable from the client) ----------
create or replace function public.enqueue_push(p_user uuid, p_title text, p_body text, p_link text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is null then return; end if;
  insert into public.push_queue(user_id, title, body, link)
  values (p_user, coalesce(nullif(p_title, ''), 'Shadows'), coalesce(p_body, ''), p_link);
end $$;
revoke all on function public.enqueue_push(uuid, text, text, text) from anon, authenticated;

create or replace function public.push_on_notification() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.enqueue_push(new.user_id, 'Shadows', coalesce(nullif(new.subject, ''), new.kind), new.ref);
  return new;
end $$;
drop trigger if exists push_on_notification_t on public.notifications;
create trigger push_on_notification_t after insert on public.notifications
  for each row execute function public.push_on_notification();

create or replace function public.push_on_task() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assigned_to is null then return new; end if;
  if tg_op = 'INSERT' then
    perform public.enqueue_push(new.assigned_to, 'Shadows', new.title, 'task:' || new.id);
  elsif new.assigned_to is distinct from old.assigned_to then
    perform public.enqueue_push(new.assigned_to, 'Shadows', new.title, 'task:' || new.id);
  end if;
  return new;
end $$;
drop trigger if exists push_on_task_t on public.tasks;
create trigger push_on_task_t after insert or update of assigned_to on public.tasks
  for each row execute function public.push_on_task();
