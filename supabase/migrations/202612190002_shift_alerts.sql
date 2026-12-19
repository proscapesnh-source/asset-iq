begin;
create table public.shift_settings(
 organization_id uuid primary key references public.organizations,
 first_min int not null default 720 check(first_min>=1),
 second_min int not null default 750 check(second_min>first_min),
 limit_min int not null default 840 check(limit_min>second_min and limit_min<=10080));
create table public.shift_devices(
 organization_id uuid references public.organizations,user_id uuid default auth.uid() references auth.users,
 endpoint text not null,keys jsonb not null,primary key(organization_id,user_id,endpoint));
create table public.shift_confirmations(
 entry_id uuid references public.technician_time_entries,confirmed_at timestamptz default now(),
 technician_id uuid default auth.uid(),primary key(entry_id,confirmed_at));
create table public.shift_delivery(
 entry_id uuid references public.technician_time_entries,stage int,recipient uuid,endpoint text,
 lease_until timestamptz,sent_at timestamptz,primary key(entry_id,stage,recipient,endpoint));
alter table public.shift_settings enable row level security;
alter table public.shift_devices enable row level security;
alter table public.shift_confirmations enable row level security;
alter table public.shift_delivery enable row level security;
revoke all on public.shift_settings,public.shift_devices,public.shift_confirmations,public.shift_delivery from public,anon,authenticated;
grant select,insert,update on public.shift_settings to authenticated;
grant select,insert,update,delete on public.shift_devices to authenticated;
grant select on public.shift_confirmations to authenticated;
grant insert(entry_id) on public.shift_confirmations to authenticated;
grant all on public.shift_devices,public.shift_delivery to service_role;
create policy settings_read on public.shift_settings for select to authenticated using(exists(select from public.organization_members m where m.user_id=auth.uid() and m.organization_id=shift_settings.organization_id));
create policy settings_write on public.shift_settings for all to authenticated using(public.has_org_role(organization_id,array['owner','admin']));
create policy own_device on public.shift_devices for all to authenticated using(user_id=auth.uid() and exists(select from public.organization_members m where m.user_id=auth.uid() and m.organization_id=shift_devices.organization_id));
create function public.my_open_shift(p_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.review_shifts where id=p_id and technician_id=auth.uid() and effective_out is null)
$$;
revoke all on function public.my_open_shift(uuid) from public;
grant execute on function public.my_open_shift(uuid) to authenticated;
create policy own_confirm on public.shift_confirmations for insert to authenticated with check(technician_id=auth.uid() and public.my_open_shift(entry_id));
create policy own_confirm_read on public.shift_confirmations for select to authenticated using(technician_id=auth.uid());

-- Claim only the current threshold. Do not send a backlog of stale reminders.
create function public.claim_shift_alerts() returns table(shift_id uuid,level_no int,recipient_id uuid,target text,device_keys jsonb)
language sql security definer set search_path='' as $$
 with due as (
 select s.id,s.organization_id,s.technician_id,
 case when now()>=s.effective_in+make_interval(mins=>coalesce(f.limit_min,840)) then 3
 when now()>=s.effective_in+make_interval(mins=>coalesce(f.second_min,750)) then 2 else 1 end stage
 from public.review_shifts s left join public.shift_settings f using(organization_id)
 where s.effective_out is null and now()>=s.effective_in+make_interval(mins=>coalesce(f.first_min,720))
 ), candidates as (
 select d.id,d.stage,v.user_id,v.endpoint from due d
 join public.organization_members m on m.organization_id=d.organization_id
 join public.shift_devices v on v.organization_id=m.organization_id and v.user_id=m.user_id
 where (d.stage=3 and m.role in ('owner','admin','supervisor','manager') and m.user_id<>d.technician_id)
 or (d.stage<3 and m.user_id=d.technician_id and not exists(select from public.shift_confirmations c where c.entry_id=d.id and c.confirmed_at>now()-interval '30 minutes'))
 ), claimed as (
 insert into public.shift_delivery as log(entry_id,stage,recipient,endpoint,lease_until)
 select distinct id,stage,user_id,endpoint,now()+interval '5 minutes' from candidates
 on conflict(entry_id,stage,recipient,endpoint) do update set lease_until=excluded.lease_until
 where log.sent_at is null and log.lease_until<now()
 returning *
 )
 select c.entry_id,c.stage,c.recipient,c.endpoint,v.keys from claimed c
 join public.review_shifts s on s.id=c.entry_id
 join public.shift_devices v on v.endpoint=c.endpoint and v.user_id=c.recipient and v.organization_id=s.organization_id
$$;
revoke all on function public.claim_shift_alerts() from public,anon,authenticated;
grant execute on function public.claim_shift_alerts() to service_role;
commit;
