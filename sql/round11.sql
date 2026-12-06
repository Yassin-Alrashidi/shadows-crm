-- round 11: required check-in time per day (admin-set), with audit trail
create table if not exists public.attendance_required (
  id uuid primary key default gen_random_uuid(),
  day date not null unique,
  required_time time not null,
  set_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.attendance_required enable row level security;
revoke all on public.attendance_required from anon;
grant select on public.attendance_required to authenticated;
grant insert, update, delete on public.attendance_required to authenticated;

drop policy if exists "areq read member" on public.attendance_required;
create policy "areq read member" on public.attendance_required for select to authenticated using (public.is_member());

drop policy if exists "areq write admin" on public.attendance_required;
create policy "areq write admin" on public.attendance_required for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.audit_attendance_required() returns trigger language plpgsql security definer set search_path=public as $f$
begin
  if tg_op = 'INSERT' then
    insert into public.activity_log(actor, action, kind, label)
      values (auth.uid(), 'add', 'attendance_required',
              json_build_object('day', new.day, 'required_time', new.required_time)::text);
    return new;
  end if;
  if new.required_time is distinct from old.required_time then
    insert into public.activity_log(actor, action, kind, label)
      values (auth.uid(), 'edit', 'attendance_required',
              json_build_object('day', new.day, 'before', old.required_time, 'after', new.required_time)::text);
  end if;
  new.updated_at := now();
  return new;
end $f$;
drop trigger if exists attendance_required_audit_t on public.attendance_required;
create trigger attendance_required_audit_t before insert or update on public.attendance_required
  for each row execute function public.audit_attendance_required();
