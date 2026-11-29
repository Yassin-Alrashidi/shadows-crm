-- Realtime: push row-change signals to signed-in users. RLS still decides who receives what.
do $$
declare t text;
begin
  foreach t in array array['profiles','tasks','task_comments','attendance','notifications','decisions','task_ack','stars','broadcasts','leaves','resignations','clients','expenses','assets','client_members','client_notes','invoices','retainers','time_entries','content_items','meeting_notes','payroll']
  loop
    if to_regclass('public.'||t) is not null and not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
select tablename from pg_publication_tables where pubname='supabase_realtime' order by 1;
