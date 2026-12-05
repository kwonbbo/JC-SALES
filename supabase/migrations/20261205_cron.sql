-- ⏰ 정해진 시간 일 (Apps Script 트리거 대신): pg_cron이 Edge Function 'cron'을 부름
create extension if not exists pg_net;
create extension if not exists pg_cron;
create table if not exists private.cron_key (id int primary key default 1 check (id = 1), k text not null default encode(extensions.gen_random_bytes(24), 'hex'));
insert into private.cron_key (id) values (1) on conflict (id) do nothing;
create or replace function public.cron_key_ok(k text) returns boolean language sql security definer set search_path = private, public as $$ select exists (select 1 from private.cron_key c where c.k = cron_key_ok.k) $$;
create or replace function public.cron_tables() returns text[] language sql security definer set search_path = public as $$ select array_agg(table_name::text order by table_name) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' $$;
revoke all on function public.cron_key_ok(text) from public, anon, authenticated;
revoke all on function public.cron_tables() from public, anon, authenticated;
grant execute on function public.cron_key_ok(text) to service_role;
grant execute on function public.cron_tables() to service_role;
create or replace function private.cron_call(job text) returns bigint language sql security definer set search_path = private, public as $$
  select net.http_post(url := 'https://xijthlmvanxgxlslypca.supabase.co/functions/v1/cron',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', (select k from private.cron_key where id = 1)),
    body := jsonb_build_object('job', job), timeout_milliseconds := 120000) $$;
select cron.schedule('jc-briefing', '0 23 * * *', $$select private.cron_call('briefing')$$);   -- 매일 아침 8시 (주말엔 브리핑 없이 1일 ERP 알림만)
select cron.schedule('jc-backup', '0 9 * * 5', $$select private.cron_call('backup')$$);      -- 금요일 오후 6시
