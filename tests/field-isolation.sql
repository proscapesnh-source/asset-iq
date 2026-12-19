-- Only in an empty, disposable CI database.
\set ON_ERROR_STOP on
do $$ begin if current_database()<>'synthetic_field_ci' then raise exception 'Wrong database';end if;end $$;
create role authenticated;
create role anon;
create role service_role bypassrls;
create schema auth;
create schema storage;
grant usage on schema auth,storage to authenticated;
create function auth.uid() returns uuid language sql stable as $$select current_setting('qa.uid')::uuid$$;
create table auth.users(id uuid primary key,email text);
create table public.organizations(id uuid primary key,logo_storage_path text);
create table public.organization_members(organization_id uuid,user_id uuid,role text);
create function public.has_org_role(o uuid,roles text[]) returns boolean language sql stable security definer as $$
 select exists(select from public.organization_members where user_id=auth.uid() and organization_id=o and role=any(roles))$$;
create table public.sites(id uuid primary key,organization_id uuid);
create table public.assets(id uuid primary key,organization_id uuid,site_id uuid);
create table public.inspections(id uuid,asset_id uuid,organization_id uuid);
create table public.asset_photos(asset_id uuid);
create table public.asset_components(asset_id uuid);
create table public.asset_service_events(asset_id uuid);
create table public.inspection_photos(inspection_id uuid);
create table storage.objects(bucket_id text,name text);
create table public.field_projects(id uuid,organization_id uuid,site_id uuid,status text);
create table public.field_project_assignments(project_id uuid,organization_id uuid,member_id uuid);
create table public.technician_time_entries(id uuid primary key,organization_id uuid,technician_id uuid,clock_in_at timestamptz,clock_out_at timestamptz);
create table public.technician_time_corrections(entry_id uuid,organization_id uuid,corrected_clock_in_at timestamptz,corrected_clock_out_at timestamptz,corrected_at timestamptz,reason text,corrected_site_id uuid);
grant select on all tables in schema public,storage to authenticated;
create policy fixture_allow on public.assets for select to authenticated using(true);
alter table storage.objects enable row level security;
create policy fixture_allow on storage.objects for select to authenticated using(true);
\ir ../supabase/migrations/202612190001_field_guardrails.sql
\ir ../supabase/migrations/202612190002_shift_alerts.sql
select gen_random_uuid() org,gen_random_uuid() other,gen_random_uuid() tech,gen_random_uuid() boss,gen_random_uuid() outsider,
 gen_random_uuid() site,gen_random_uuid() project,gen_random_uuid() shift,gen_random_uuid() asset,gen_random_uuid() event \gset
insert into auth.users values (:'tech','qa@example.invalid'),(:'boss','boss@example.invalid'),(:'outsider','other@example.invalid');
insert into public.organizations(id) values (:'org'),(:'other');
insert into public.organization_members values (:'org',:'tech','technician'),(:'org',:'boss','supervisor'),(:'other',:'outsider','owner');
insert into public.assets values (:'asset',:'org',:'site'),(gen_random_uuid(),:'org',gen_random_uuid()),(gen_random_uuid(),:'other',gen_random_uuid());
insert into storage.objects values ('inspection-photos',:'org'||'/assets/'||:'asset'||'/test.png');
insert into public.field_projects values(:'project',:'org',:'site','active');
insert into public.field_project_assignments values(:'project',:'org',:'tech');
insert into public.technician_time_entries values(:'shift',:'org',:'tech',now()-interval '20 days',null);
create function public.check_qa(ok boolean) returns void language plpgsql as $$begin if ok is not true then raise exception 'Synthetic assertion failed';end if;end$$;
set role authenticated;
set qa.uid=:'outsider';
select check_qa(count(*)=0) from storage.objects;
select check_qa(jsonb_array_length(shift_history(:'org',7)->'records')=0);
set qa.uid=:'tech';
select check_qa(count(*)=1) from assets;
select check_qa(count(*)=1) from storage.objects;
select check_qa(jsonb_array_length(shift_history(:'org',7)->'records')=1);
select submit_offline(:'org',:'tech',jsonb_build_object('id',:'event','action','out','at',now())) from generate_series(1,2);
select check_qa(count(*)=1) from offline_punches;
reset role;
insert into shift_devices values(:'org',:'boss','https://example.invalid/test','{}');
select check_qa(count(*)=1 and max(level_no)=3) from claim_shift_alerts();
select check_qa(count(*)=0) from claim_shift_alerts();
do $$begin
 begin
 insert into technician_time_corrections select id,organization_id,clock_in_at,clock_in_at+interval '12 hours',now(),'self edit',null from technician_time_entries;
 raise exception 'Self edit accepted';
 exception when raise_exception then if sqlerrm<>'Supervisor review required' then raise;end if; end;
end$$;
set qa.uid=:'boss';
insert into technician_time_corrections values(:'shift',:'org',now()-interval '20 days',now()-interval '19 days 12 hours',now(),'QA missed out',null);
select check_qa(clock_out_at is null and effective_out-effective_in=interval '12 hours') from review_shifts;
update field_projects set status='closed';
set qa.uid=:'tech';
set role authenticated;
select check_qa(count(*)=0) from assets;
select check_qa(count(*)=0) from storage.objects;
reset role;
-- Advance a synthetic shift through both reminders. No outbound HTTP.
select gen_random_uuid() as open_id \gset
insert into technician_time_entries values(:'open_id',:'org',:'tech',now()-interval '719 minutes',null);
insert into shift_devices values(:'org',:'tech','https://example.invalid/worker','{}');
select check_qa(count(*)=0) from claim_shift_alerts();
update technician_time_entries set clock_in_at=now()-interval '720 minutes' where id=:'open_id';
select check_qa(count(*)=1 and max(level_no)=1 and bool_and(recipient_id=:'tech')) from claim_shift_alerts();
select check_qa(count(*)=0) from claim_shift_alerts();
update shift_delivery set lease_until=now()-interval '1 minute' where entry_id=:'open_id';
select check_qa(count(*)=1 and max(level_no)=1) from claim_shift_alerts();
update shift_delivery set sent_at=now(),lease_until=now()-interval '1 minute' where entry_id=:'open_id';
select check_qa(count(*)=0) from claim_shift_alerts();
set role authenticated;
insert into shift_confirmations(entry_id) values(:'open_id');
reset role;
update technician_time_entries set clock_in_at=now()-interval '750 minutes' where id=:'open_id';
select check_qa(count(*)=0) from claim_shift_alerts();
update shift_confirmations set confirmed_at=now()-interval '31 minutes' where entry_id=:'open_id';
select check_qa(count(*)=1 and max(level_no)=2) from claim_shift_alerts();
update technician_time_entries set clock_out_at=now(),clock_in_at=now()-interval '840 minutes' where id=:'open_id';
select check_qa(count(*)=0) from claim_shift_alerts();
