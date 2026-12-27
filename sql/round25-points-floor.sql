-- round 25: the floor lives in one row, and the points page reads it there.
--
-- Until v144 the points page took the floor from whatever copy a function handed back:
-- points_me for the person's own page, points_summary for the admin ranking. Both copies were
-- computed when the page was opened, so an admin changing the floor left every open session
-- showing the old number, and an employee and an admin could read two different values in the
-- same minute. The app now reads public.point_settings on every open (v144) and no longer looks
-- at these columns. This drops them so nothing can quietly start reading them again.
--
-- Order matters: run this AFTER v144 is live. On the older build the floor line falls back to
-- "no floor is set" until the new build is in place. Nothing else changes: same guards, same
-- numbers, same grants, and under_line is still computed from the same row.
--
-- Safe to run twice. Run it after round24.

-- ===== points_summary: every person's totals, without the floor column ======
drop function if exists public.points_summary(text);
create or replace function public.points_summary(p_month text)
returns table (user_id uuid, m_earned int, m_deducted int, m_net int,
               p_earned int, p_deducted int, p_net int,
               under_line boolean, months int, first_month text, last_month text)
language plpgsql security definer set search_path = public as $$
declare v_n int; v_th int; v_first text;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if p_month is null or p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then raise exception 'bad month'; end if;
  select coalesce(s.review_months, 2), coalesce(s.threshold, 0) into v_n, v_th
    from public.point_settings s where s.id = 1;
  v_n := coalesce(v_n, 2); v_th := coalesce(v_th, 0);
  v_first := to_char(((p_month || '-01')::date - make_interval(months => v_n - 1)), 'YYYY-MM');

  return query
  with rws as (select * from public.points_period(p_month, v_n)),
  agg as (
    select p.id as uid,
      coalesce(sum(case when r.pts > 0 and r.mon = p_month then r.pts end), 0)::int as m_e,
      coalesce(sum(case when r.pts < 0 and r.mon = p_month then -r.pts end), 0)::int as m_d,
      coalesce(sum(case when r.mon = p_month then r.pts end), 0)::int as m_n,
      coalesce(sum(case when r.pts > 0 then r.pts end), 0)::int as p_e,
      coalesce(sum(case when r.pts < 0 then -r.pts end), 0)::int as p_d,
      coalesce(sum(r.pts), 0)::int as p_n
    from public.profiles p
    left join rws r on r.user_id = p.id
    where p.role <> 'admin' and p.disabled_at is null
    group by p.id
  )
  select a.uid, a.m_e, a.m_d, a.m_n, a.p_e, a.p_d, a.p_n,
         (a.p_n < v_th), v_n, v_first, p_month
  from agg a
  order by a.p_n desc, a.uid;
end $$;

-- ===== points_me: the caller's own numbers, without the floor column ========
drop function if exists public.points_me(text);
create or replace function public.points_me(p_month text)
returns table (pts int, earned int, deducted int, rk int, total int,
               p_earned int, p_deducted int, p_net int, under_line boolean,
               months int, first_month text, last_month text)
language plpgsql security definer set search_path = public as $$
declare v_uid uuid; v_n int; v_th int; v_first text;
begin
  if not public.is_member() then raise exception 'not allowed'; end if;
  if p_month is null or p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then raise exception 'bad month'; end if;
  v_uid := auth.uid();
  select coalesce(s.review_months, 2), coalesce(s.threshold, 0) into v_n, v_th
    from public.point_settings s where s.id = 1;
  v_n := coalesce(v_n, 2); v_th := coalesce(v_th, 0);
  v_first := to_char(((p_month || '-01')::date - make_interval(months => v_n - 1)), 'YYYY-MM');

  return query
  with rws as (select * from public.points_period(p_month, v_n) where user_id = v_uid),
  mine as (
    select coalesce(sum(case when r.pts > 0 and r.mon = p_month then r.pts end), 0)::int as m_e,
           coalesce(sum(case when r.pts < 0 and r.mon = p_month then -r.pts end), 0)::int as m_d,
           coalesce(sum(case when r.mon = p_month then r.pts end), 0)::int as m_n,
           coalesce(sum(case when r.pts > 0 then r.pts end), 0)::int as p_e,
           coalesce(sum(case when r.pts < 0 then -r.pts end), 0)::int as p_d,
           coalesce(sum(r.pts), 0)::int as p_n
    from rws r
  )
  select mine.m_n, mine.m_e, mine.m_d,
         (select b.rk from public.points_board(p_month) b where b.user_id = v_uid),
         (select count(*)::int from public.points_board(p_month)),
         mine.p_e, mine.p_d, mine.p_n,
         (mine.p_n < v_th), v_n, v_first, p_month
  from mine;
end $$;

-- ===== the grants, the same as round20 gave them ============================
revoke all on function public.points_summary(text) from public;
revoke all on function public.points_summary(text) from anon;
revoke all on function public.points_me(text) from public;
revoke all on function public.points_me(text) from anon;
grant execute on function public.points_summary(text) to authenticated;
grant execute on function public.points_me(text) to authenticated;

-- ===== one row owns the floor ==============================================
-- Nothing to change: round24 already defaults it to 0 and only an admin can write it. This is the
-- read the app now makes on every open, and it is the only place the number comes from.
--   select threshold from public.point_settings where id = 1;
