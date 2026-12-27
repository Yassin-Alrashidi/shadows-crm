-- round 26: a name on the new-account request, and it lands on the profile at approval time.
-- The sign-up form asks for the person's name. The name lives on the request row only; nothing in
-- public.profiles changes until an admin approves, and then the profile is created with that name
-- instead of the email prefix. Safe to run more than once.

-- 1) the column on the request
alter table public.account_requests add column if not exists full_name text;

-- 2) the request itself: a fourth argument for the name.
--    The three-argument shape is dropped and re-created with p_name, so an app build that still
--    sends three arguments keeps working (p_name defaults to null) and there is never a second
--    overload to make the call ambiguous.
drop function if exists public.request_account(text, text, text);
create or replace function public.request_account(p_email text, p_password text, p_role text default 'employee', p_name text default null)
returns void language plpgsql security definer set search_path = public, auth, extensions as $$
declare em text := lower(trim(coalesce(p_email, '')));
        nm text := left(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), 60);
begin
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'bad_email'; end if;
  if char_length(coalesce(p_password, '')) < 8 then raise exception 'short_password'; end if;
  if exists (select 1 from auth.users where lower(email) = em) then raise exception 'account_exists'; end if;
  if exists (select 1 from public.account_requests where lower(email) = em and status = 'pending') then raise exception 'already_pending'; end if;
  -- p_role is still in the signature so the current app keeps working, and it is ignored on purpose
  insert into public.account_requests (email, requested_role, pw_hash, full_name)
  values (em, 'employee', crypt(p_password, gen_salt('bf')), nullif(nm, ''));
end $$;
revoke all on function public.request_account(text, text, text, text) from public;
grant execute on function public.request_account(text, text, text, text) to anon, authenticated;

-- 3) approval: the name rides on the auth user's metadata, so handle_new_user writes it to the
--    profile it creates, and one direct update makes the promise hold even on an older trigger.
--    Same signature as before, so the app's call decide_account(id, approve) is unchanged.
create or replace function public.decide_account(p_id uuid, p_approve boolean, p_role text default 'employee')
returns void language plpgsql security definer set search_path = public, auth as $$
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
    values (auth.uid(), case when p_approve then 'approve' else 'reject' end, 'account',
            r.email || case when coalesce(r.full_name,'') <> '' then ' (' || r.full_name || ')' else '' end || ' as ' || v_role);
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
            '{"provider":"email","providers":["email"]}',
            jsonb_strip_nulls(jsonb_build_object('name', nullif(left(regexp_replace(trim(coalesce(r.full_name, '')), '\s+', ' ', 'g'), 60), ''))),
            now(), now());
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), uid, uid::text, jsonb_build_object('sub', uid::text, 'email', r.email), 'email', now(), now(), now());
    if coalesce(r.full_name, '') <> '' then
      update public.profiles set name = left(regexp_replace(trim(r.full_name), '\s+', ' ', 'g'), 60) where id = uid;
    end if;
    if v_role <> 'employee' then
      update public.profiles set role = v_role where id = uid;
    end if;
  end if;
  update public.account_requests set pw_hash = '' where id = p_id;
end $$;
revoke all on function public.decide_account(uuid, boolean, text) from public;
grant execute on function public.decide_account(uuid, boolean, text) to authenticated;
