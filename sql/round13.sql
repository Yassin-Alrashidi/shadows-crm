-- round 13: drain the push queue every minute (pg_cron + pg_net)
-- Apply only AFTER the push function is deployed and its secrets are set.
-- The shared secret is read from Supabase Vault ('shadows_push_secret'), so it never sits in cron.job text.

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
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-push-secret', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'shadows_push_secret'), '')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
$job$);

-- keep the queue small
select cron.schedule('shadows-push-prune', '17 3 * * *', $job$
  delete from public.push_queue where status <> 'queued' and created_at < now() - interval '14 days';
$job$);
