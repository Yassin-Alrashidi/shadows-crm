-- round 8: account requests (sign-up from the login screen; the owner admin approves or rejects)

create table if not exists public.account_requests (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  requested_role text not null check (requested_role in ('admin','employee')),
  pw_hash text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid
);
alter table public.account_requests enable row level security;
revoke all on public.account_requests from anon;
grant select on public.account_requests to authenticated;
-- only admins can read requests; nobody writes the table directly (RPCs only)
drop policy if exists "ar read admin" on public.account_requests;
create policy "ar read admin" on public.account_requests for select to authenticated using (public.is_admin());

-- request an account (anon, from the login screen): stores only a bcrypt hash, never the password itself.
-- no account is created here, so a pending request has zero access.
create or replace function public.request_account(p_email text, p_password text, p_role text)
returns void language plpgsql security definer set search_path = public, auth, extensions as $$
declare em text := lower(trim(coalesce(p_email, '')));
begin
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'bad_email'; end if;
  if p_role not in ('admin','employee') then raise exception 'bad_role'; end if;
  if char_length(coalesce(p_password, '')) < 8 then raise exception 'short_password'; end if;
  if exists (select 1 from auth.users where lower(email) = em) then raise exception 'account_exists'; end if;
  if exists (select 1 from public.account_requests where lower(email) = em and status = 'pending') then raise exception 'already_pending'; end if;
  insert into public.account_requests (email, requested_role, pw_hash) values (em, p_role, crypt(p_password, gen_salt('bf')));
end $$;
revoke all on function public.request_account(text, text, text) from public;
grant execute on function public.request_account(text, text, text) to anon, authenticated;

-- status lookup for the login screen (anon): exists / pending / rejected / none
create or replace function public.account_request_status(p_email text)
returns text language plpgsql security definer set search_path = public, auth as $$
declare em text := lower(trim(coalesce(p_email, ''))); st text;
begin
  if exists (select 1 from auth.users where lower(email) = em) then return 'exists'; end if;
  select status into st from public.account_requests where lower(email) = em order by created_at desc limit 1;
  return coalesce(st, 'none');
end $$;
revoke all on function public.account_request_status(text) from public;
grant execute on function public.account_request_status(text) to anon, authenticated;

-- decide: only the owner admin approves or rejects.
-- approval creates the auth account with the stored bcrypt hash (the plaintext password is never stored or shown).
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
revoke all on function public.decide_account(uuid, boolean) from public;
grant execute on function public.decide_account(uuid, boolean) to authenticated;

-- tell the admins about each new request
create or replace function public.notify_account_request() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (user_id, kind, ref, subject, actor, read)
  select p.id, 'account_request', 'home', new.email, null, false from public.profiles p where p.role = 'admin';
  return new;
end $$;
drop trigger if exists on_account_request on public.account_requests;
create trigger on_account_request after insert on public.account_requests for each row execute function public.notify_account_request();
