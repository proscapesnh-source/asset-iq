-- Optional isolated device QA only. Install pg_cron, pg_net and Vault in staging.
-- Provision shift_test_url (full staging Edge function URL), shift_test_jwt
-- (staging anon JWT) and shift_test_token matching SHIFT_CRON_TOKEN.
-- Never include credentials in the schedule text or a client bundle.
do $$
begin
 if current_setting('qa.allow_test_push',true) is distinct from 'synthetic-only'
 then raise exception 'Enable only in a disposable synthetic tenant';end if;
 if (select count(*) from vault.decrypted_secrets where name in
 ('shift_test_url','shift_test_jwt','shift_test_token'))<>3 then raise exception 'Missing test secrets';end if;
 perform cron.schedule('qa-shift-alerts','* * * * *',$job$
 select net.http_post(
 url:=(select decrypted_secret from vault.decrypted_secrets where name='shift_test_url'),
 headers:=jsonb_build_object('Content-Type','application/json',
 'Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='shift_test_jwt'),
 'x-shift-token',(select decrypted_secret from vault.decrypted_secrets where name='shift_test_token')),
 body:='{}'::jsonb,timeout_milliseconds:=30000);
 $job$);
end $$;
-- After QA run select cron.unschedule('qa-shift-alerts');
