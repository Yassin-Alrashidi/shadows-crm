-- round 14: Arabic notification copy, and one push per event.
-- Supersedes the round-12 payload (title always 'Shadows', body a raw code).
-- Apply only AFTER the matching app build is live: the app must send kind
-- 'task_team' / 'task_moved' and put the chat text in the notification subject.
-- Nothing here sends by itself; rows still go through push_queue and the drain cron.

create or replace function public.push_on_notification() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name  text;
  v_title text;
  v_body  text;
  v_sub   text := coalesce(new.subject, '');
  v_msg   text;
  v_task  text;
  v_type  text;
begin
  select coalesce(nullif(btrim(p.name), ''), split_part(p.email, '@', 1))
    into v_name from public.profiles p where p.id = new.actor;
  v_name := coalesce(v_name, 'زميل');

  v_msg  := case when length(v_sub) > 90 then left(v_sub, 90) || '…' else v_sub end;
  v_task := case when length(v_sub) > 60 then left(v_sub, 60) || '…' else v_sub end;

  case new.kind
    when 'broadcast' then
      v_title := 'بث للفريق';
      v_body  := v_name || ': ' || v_msg;
    when 'star' then
      v_title := 'نجم الأسبوع';
      v_body  := 'اختارك ' || v_name || ' نجم الأسبوع.';
    when 'chat' then
      v_title := 'رسالة جديدة';
      v_body  := v_name || ': ' || v_msg;
    when 'task_assigned' then
      v_title := 'Task جديد';
      v_body  := 'كلّفك ' || v_name || ' بـTask: ' || v_task;
    when 'task_team' then
      v_title := 'Task للفريق';
      v_body  := 'Task جديد للفريق من ' || v_name || ': ' || v_task;
    when 'task_moved' then
      v_title := 'Task محوّل إليك';
      v_body  := 'حوّل ' || v_name || ' إليك Task: ' || v_task;
    when 'task_comment' then
      v_title := 'تعليق على Task';
      v_body  := v_name || ' علّق على Task: ' || v_task;
    when 'task_done' then
      v_title := 'Task مكتمل';
      v_body  := 'أكمل ' || v_name || ' Task: ' || v_task;
    when 'task_ack' then
      v_title := 'Task تم استلامه';
      v_body  := 'أكّد ' || v_name || ' استلام Task: ' || v_task;
    when 'leave_req' then
      v_title := 'طلب إجازة';
      v_type  := case v_sub
                   when 'annual' then 'إجازة سنوية'
                   when 'sick' then 'إجازة مرضية'
                   when 'unpaid' then 'إجازة بدون مرتب'
                   when 'emergency' then 'إجازة عارضة'
                   else 'إجازة' end;
      v_body  := v_name || ' طلب ' || v_type || '.';
    when 'leave_decided' then
      v_title := 'قرار على إجازتك';
      v_body  := case v_sub when 'approved' then 'قبل ' || v_name || ' طلب إجازتك.'
                            else 'رفض ' || v_name || ' طلب إجازتك.' end;
    when 'resign_req' then
      v_title := 'استقالة';
      v_body  := v_name || ' قدّم استقالة.';
    when 'resign_decided' then
      v_title := 'قرار على استقالتك';
      v_body  := case v_sub when 'accepted' then 'قبل ' || v_name || ' استقالتك.'
                            else 'رفض ' || v_name || ' استقالتك.' end;
    when 'expense_req' then
      v_title := 'طلب مصروف';
      v_body  := v_name || ' طلب مصروف أو سلفة.';
    when 'expense_decided' then
      v_title := 'قرار على طلب المصروف';
      v_body  := case v_sub when 'approved' then 'قبل ' || v_name || ' طلب المصروف.'
                            when 'settled'  then 'تم صرف طلب المصروف.'
                            else 'رفض ' || v_name || ' طلب المصروف.' end;
    when 'login_locked' then
      v_title := 'تنبيه دخول';
      v_body  := v_name || ': خمس محاولات دخول فاشلة، والحساب مقفول ١٥ دقيقة.';
    when 'account_request' then
      v_title := 'طلب حساب جديد';
      v_body  := 'طلب حساب جديد للإيميل ' || v_sub || '.';
    when 'task_due' then
      v_title := 'Task قرب ميعاده';
      v_body  := 'Task ' || v_task || ' ميعاده بكرة.';
    else
      v_title := 'Shadows';
      v_body  := v_msg;
  end case;

  perform public.enqueue_push(new.user_id, v_title, v_body, new.ref);
  return new;
end $$;

-- one push per task assignment: the app already writes a notification row, so the
-- tasks trigger was enqueueing a second, identical push for the same event.
drop trigger if exists push_on_task_t on public.tasks;
drop function if exists public.push_on_task();
