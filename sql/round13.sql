-- round 13: drain the push queue every minute (pg_cron + pg_net)
-- Apply only AFTER the push function is deployed and its secrets are set.
-- __PUSH_SECRET__ is replaced at apply time with the same value held by the function's PUSH_SECRET env.
-- It ends up in cron.job.command, which only postgres and service_role can read.

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$ begin
  if exists (select 1 from cron.job where jobname = 'shadows-push-drain') then
    perform cron.unschedule('shadows-push-drain');
  end if;
  if exists (select 1 from cron.job where jobname = 'shadows-push-prune') then
    perform cron.unschedule('shadows-push-prune');
  end if;
end $$;

select cron.schedule('shadows-push-drain', '* * * * *', $job$
  select net.http_post(
    url := 'https://tqvkxqivvmdynvofnjsa.supabase.co/functions/v1/push',
    headers := jsonb_build_object('content-type', 'application/json', 'x-push-secret', '__PUSH_SECRET__'),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
$job$);

select cron.schedule('shadows-push-prune', '17 3 * * *', $job$
  delete from public.push_queue where status <> 'queued' and created_at < now() - interval '14 days';
$job$);
