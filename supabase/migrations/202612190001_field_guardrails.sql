begin;
-- Additional fences only. Existing permissive policies still govern allowed actions.
create function public.field_site_visible(org uuid, site uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.has_org_role(org,array['owner','admin','manager','viewer'])
 or (public.has_org_role(org,array['technician','inspector','maintenance','supervisor'])
 and exists(select 1 from public.field_projects p join public.field_project_assignments a
 on a.project_id=p.id and a.organization_id=p.organization_id
 where p.organization_id=org and p.site_id=site and p.status<>'closed' and a.member_id=auth.uid()))
$$;
revoke all on function public.field_site_visible(uuid,uuid) from public;
grant execute on function public.field_site_visible(uuid,uuid) to authenticated;
alter table public.assets enable row level security;
create policy field_asset_scope on public.assets as restrictive for all to authenticated
 using(public.field_site_visible(organization_id,site_id));
alter table public.inspections enable row level security;
create policy field_inspection_scope on public.inspections as restrictive for all to authenticated
 using(exists(select from public.assets a where a.id=inspections.asset_id and a.organization_id=inspections.organization_id));
do $$
declare t text;
begin
 foreach t in array array['asset_photos','asset_components','asset_service_events'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('create policy field_parent on public.%I as restrictive for all to authenticated using(exists(select from public.assets a where a.id=%I.asset_id))',t,t);
 end loop;
end $$;
alter table public.inspection_photos enable row level security;
create policy field_parent on public.inspection_photos as restrictive for all to authenticated
 using(exists(select from public.inspections i where i.id=inspection_photos.inspection_id));
create policy field_storage_scope on storage.objects as restrictive for all to authenticated using(
 bucket_id <> 'inspection-photos' or exists(
 select from public.organization_members m where m.user_id=auth.uid() and m.organization_id::text=split_part(objects.name,'/',1)
 and (m.role in ('owner','admin','manager') or
 (split_part(objects.name,'/',2)='assets' and exists(select from public.assets x where x.organization_id=m.organization_id and x.id::text=split_part(objects.name,'/',3))) or
 (split_part(objects.name,'/',2)='inspections' and exists(select from public.inspections x where x.organization_id=m.organization_id and x.id::text=split_part(objects.name,'/',3))) or
 exists(select from public.organizations x where x.id=m.organization_id and x.logo_storage_path=objects.name))));
-- A recorded shift can remain open after a supervisor closes it.
create view public.review_shifts with (security_invoker=true) as
 select t.*,case when c.entry_id is null then t.clock_in_at else c.corrected_clock_in_at end as effective_in,
 case when c.entry_id is null then t.clock_out_at else c.corrected_clock_out_at end as effective_out,
 c.corrected_at as last_edit
 from public.technician_time_entries t left join lateral
 (select * from public.technician_time_corrections x where x.organization_id=t.organization_id and x.entry_id=t.id
 order by x.corrected_at desc limit 1) c on true;
revoke all on public.review_shifts from public,anon,authenticated;
grant select on public.review_shifts to service_role;

create table public.payroll_locks(organization_id uuid references public.organizations, period tstzrange not null,
 locked_at timestamptz default now(), check(not isempty(period)));
alter table public.payroll_locks enable row level security;
revoke all on public.payroll_locks from public,anon,authenticated;

alter table public.technician_time_corrections add column review_actor uuid;
create function public.guard_shift_edit() returns trigger language plpgsql security definer set search_path='' as $$
declare r public.review_shifts%rowtype; proposed tstzrange;
begin
 if tg_op<>'INSERT' then raise exception 'Append corrections only'; end if;
 perform 1 from public.technician_time_entries where id=new.entry_id and organization_id=new.organization_id for update;
 select * into strict r from public.review_shifts where id=new.entry_id and organization_id=new.organization_id;
 if auth.uid() is null or auth.uid()=r.technician_id or
 not coalesce(public.has_org_role(r.organization_id,array['owner','admin','supervisor','manager']),false)
 then raise exception 'Supervisor review required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(r.technician_id::text,0));
 if new.corrected_site_id is not null and not exists(select from public.sites where id=new.corrected_site_id and organization_id=r.organization_id)
 then raise exception 'Invalid site'; end if;
 if length(trim(coalesce(new.reason,'')))<5 or new.corrected_clock_in_at is null
 or new.corrected_clock_in_at>now() or new.corrected_clock_out_at>now()
 or new.corrected_clock_out_at<=new.corrected_clock_in_at
 or (r.effective_out is not null and new.corrected_clock_out_at is null)
 then raise exception 'Check time sequence and reason'; end if;
 proposed:=tstzrange(new.corrected_clock_in_at,new.corrected_clock_out_at,'[)');
 if exists(select from public.payroll_locks l where l.organization_id=r.organization_id and
 (l.period && proposed or l.period && tstzrange(r.effective_in,r.effective_out,'[)')))
 then raise exception 'Payroll locked'; end if;
 if exists(select from public.review_shifts s where s.technician_id=r.technician_id and s.organization_id=r.organization_id
 and s.id<>r.id and proposed && tstzrange(s.effective_in,s.effective_out,'[)'))
 then raise exception 'Overlapping shift'; end if;
 new.review_actor:=auth.uid();
 new.corrected_at:=clock_timestamp();
 return new;
end $$;
create trigger guard_shift_edit before insert or update or delete on public.technician_time_corrections
 for each row execute function public.guard_shift_edit();
revoke insert,update,delete,truncate on public.technician_time_entries,public.technician_time_corrections from anon,authenticated;
create function public.shift_history(p_org uuid,p_days int) returns jsonb language sql stable security definer set search_path='' as $$
 with visible as (
 select s.*,u.email as technician_email from public.review_shifts s join auth.users u on u.id=s.technician_id
 where s.organization_id=p_org and
 (public.has_org_role(p_org,array['owner','admin','manager','supervisor']) or
 (s.technician_id=auth.uid() and exists(select from public.organization_members where organization_id=p_org and user_id=auth.uid())))
 and (s.effective_out is null or greatest(s.clock_out_at,s.effective_out)>=now()-make_interval(days=>least(366,greatest(1,p_days)))))
 select jsonb_build_object('records',coalesce((select jsonb_agg(v) from visible v),'[]'),
 'edits',coalesce((select jsonb_agg(c order by c.corrected_at desc) from public.technician_time_corrections c
 join visible v on v.id=c.entry_id and c.organization_id=v.organization_id),'[]'))
$$;
revoke all on function public.shift_history(uuid,int) from public;
grant execute on function public.shift_history(uuid,int) to authenticated;

-- Device times are claims. Never backdate a server punch or automatically pay an offline claim.
create table public.offline_punches(
 id uuid primary key, organization_id uuid not null references public.organizations, technician_id uuid not null default auth.uid(),
 action text not null check(action in ('in','out')),device_at timestamptz not null,
 received_at timestamptz not null default now(),site_id uuid,work_type text,reviewed_at timestamptz,reviewed_by uuid);
alter table public.offline_punches enable row level security;
revoke all on public.offline_punches from public,anon,authenticated;
grant select on public.offline_punches to authenticated;
create policy punch_review on public.offline_punches for select to authenticated using(
 public.has_org_role(organization_id,array['owner','admin','manager','supervisor']) or
 (technician_id=auth.uid() and exists(select from public.organization_members m where m.organization_id=offline_punches.organization_id and m.user_id=auth.uid())));
create function public.submit_offline(p_org uuid,p_user uuid,p_event jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is distinct from p_user or not exists(select from public.organization_members where user_id=auth.uid() and organization_id=p_org and role<>'viewer')
 then raise exception 'Check membership';end if;
 insert into public.offline_punches(id,organization_id,technician_id,action,device_at,site_id,work_type)
 values((p_event->>'id')::uuid,p_org,auth.uid(),p_event->>'action',(p_event->>'at')::timestamptz,(p_event->>'site')::uuid,p_event->>'type')
 on conflict(id) do nothing;
 if not exists(select from public.offline_punches where id=(p_event->>'id')::uuid and technician_id=p_user and organization_id=p_org)
 then raise exception 'Invalid event';end if;
end $$;
revoke all on function public.submit_offline(uuid,uuid,jsonb) from public;
grant execute on function public.submit_offline(uuid,uuid,jsonb) to authenticated;
create function public.review_offline(p_id uuid,p_reason text) returns void language plpgsql security definer set search_path='' as $$
begin
 if coalesce(length(trim(p_reason)),0)<5 then raise exception 'Review reason required';end if;
 update public.offline_punches set reviewed_at=now(),reviewed_by=auth.uid(),review_reason=p_reason
 where id=p_id and reviewed_at is null and technician_id<>auth.uid()
 and public.has_org_role(organization_id,array['owner','admin','manager','supervisor']);
 if not found then raise exception 'Review unavailable';end if;
end $$;
alter table public.offline_punches add column review_reason text;
revoke all on function public.review_offline(uuid,text) from public;
grant execute on function public.review_offline(uuid,text) to authenticated;
commit;
