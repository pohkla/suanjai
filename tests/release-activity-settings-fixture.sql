-- Run only after tests/transaction-stock-fixture.sql in a disposable local database.
\set ON_ERROR_STOP on
do $$begin if inet_server_addr() is distinct from '127.0.0.1'::inet or current_database()!~'^suanjai_.*test' then raise exception 'Disposable loopback test database required';end if;end$$;
\if :{?release_schema_ready}
\else
\ir ../supabase/migrations/008_calendar_settings_validation.sql
\ir ../supabase/migrations/009_order_contact_channels.sql
\ir ../supabase/migrations/20261224074417_contact_owner_admin.sql
\ir ../supabase/migrations/20261224074549_pruning_area_units.sql
\ir ../supabase/migrations/20261224100628_other_activity_type.sql
\endif
begin;
insert into auth.users values ('66666666-6666-4666-8666-666666666666','admin@example.test'),('77777777-7777-4777-8777-777777777777','outsider@example.test');
insert into public.suanjai_workspace_memberships(workspace_owner_id,user_id,email,role) values('11111111-1111-4111-8111-111111111111','66666666-6666-4666-8666-666666666666','admin@example.test','admin');
update public.suanjai_account_controls set suspended=false;
do $$declare c record; n integer;before_rev bigint;begin
 for c in select * from (values
 ('00000000-0000-4000-8000-000000000001',true),('11111111-1111-4111-8111-111111111111',true),('66666666-6666-4666-8666-666666666666',true),
 ('33333333-3333-4333-8333-333333333333',false),('44444444-4444-4444-8444-444444444444',false),('77777777-7777-4777-8777-777777777777',false)) t(actor,allowed) loop
  select revision into before_rev from public.suanjai_contact_channels;
  perform set_config('request.jwt.claim.sub',c.actor,true);set local role authenticated;
  update public.suanjai_contact_channels set revision=revision+1,names='["Facebook","LINE","เว็บไซต์"]' where id=1;
  get diagnostics n=row_count;reset role;
  if n<>(case when c.allowed then 1 else 0 end) then raise exception 'Role write mismatch: %',c.actor;end if;
  if (select revision from public.suanjai_contact_channels)<>before_rev+n then raise exception 'Denied update changed revision';end if;
 end loop;
 if public.suanjai_contact_names_valid('["LINE","LINE"]') or public.suanjai_contact_names_valid('[]') or public.suanjai_contact_names_valid('[null]') then raise exception 'Bad channel list accepted';end if;
 if not public.suanjai_contact_names_valid('["Instagram","LINE","โทรศัพท์"]') then raise exception 'Valid list rejected';end if;
end$$;
-- Suspension must override all three elevated roles, even with their prior identity.
insert into public.suanjai_account_controls(user_id,suspended) values('00000000-0000-4000-8000-000000000001',true),('11111111-1111-4111-8111-111111111111',true),('66666666-6666-4666-8666-666666666666',true) on conflict(user_id) do update set suspended=true;
do $$declare actor text;n integer;begin
 foreach actor in array array['00000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','66666666-6666-4666-8666-666666666666'] loop
  perform set_config('request.jwt.claim.sub',actor,true);set local role authenticated;
  select count(*) into n from public.suanjai_contact_channels;if n<>0 then raise exception 'Suspended read allowed';end if;
  update public.suanjai_contact_channels set revision=revision+1 where id=1;get diagnostics n=row_count;reset role;
  if n<>0 then raise exception 'Suspended write allowed';end if;
 end loop;
 set local role anon;
 begin perform * from public.suanjai_contact_channels;raise exception 'Anonymous read allowed';exception when insufficient_privilege then null;end;
 begin update public.suanjai_contact_channels set revision=revision+1;raise exception 'Anonymous update allowed';exception when insufficient_privilege then null;end;
 reset role;
end$$;
update public.suanjai_account_controls set suspended=false;
set local request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
set local role authenticated;
do $$declare n integer;begin
 update public.suanjai_contact_channels set revision=revision+1 where revision=0;get diagnostics n=row_count;if n<>0 then raise exception 'Stale revision written';end if;
 begin update public.suanjai_contact_channels set names='["LINE"]' where id=1;raise exception 'Revision guard bypassed';exception when raise_exception then if sqlerrm<>'Invalid contact settings revision' then raise;end if;end;
 perform public.suanjai_record_apply('11111111-1111-4111-8111-111111111111','other-activity-release','[{"kind":"records","id":"other-release","base":null,"data":{"id":"other-release","date":"2026-12-24","gardenId":"g1","type":"other","detail":{"activityName":"กำจัดวัชพืช","description":"รอบโคนต้น"}}},{"kind":"records","id":"area-release","base":null,"data":{"id":"area-release","date":"2026-12-24","gardenId":"g1","type":"prune","detail":{"areaUnit":"rai","areaAmount":1.5}}}]');
 if (select count(*) from public.suanjai_entries where id in ('other-release','area-release'))<>2 then raise exception 'Activity RPC write lost';end if;
 if not exists(select 1 from public.suanjai_entries where id='area-release' and data->'detail'->>'areaUnit'='rai') then raise exception 'Pruning unit lost';end if;
end$$;
reset role;
do $$declare s jsonb='{"gardens":[{"id":"g1"}]}';r jsonb='{"id":"v","date":"2026-12-24","gardenId":"g1","type":"other","detail":{"activityName":"งาน"}}';begin
 if not public.suanjai_record_valid('records',r,s) then raise exception 'Other rejected';end if;
 if public.suanjai_record_valid('records',jsonb_set(r,'{detail,activityName}','" "'),s) then raise exception 'Blank name accepted';end if;
 if public.suanjai_record_valid('records',jsonb_set(r,'{detail,description}',to_jsonb(repeat('x',2001))),s) then raise exception 'Overlong description accepted';end if;
 if not public.suanjai_record_valid('records',r||'{"type":"prune","detail":{"trees":12}}',s) then raise exception 'Legacy trees rejected';end if;
 if not public.suanjai_record_valid('records',r||'{"type":"prune","detail":{"areaUnit":"ngan","areaAmount":0.5}}',s) then raise exception 'Ngan rejected';end if;
 if public.suanjai_record_valid('records',r||'{"type":"prune","detail":{"areaUnit":"acre","areaAmount":1}}',s) then raise exception 'Bad area unit accepted';end if;
 if public.suanjai_record_valid('records',r||'{"type":"prune","detail":{"areaUnit":"rai","areaAmount":-1}}',s) then raise exception 'Negative area accepted';end if;
end$$;
rollback;
select 'PASS: Super Admin/Owner/Admin writes; Member/Viewer/outsider denial; suspension and anonymous denial; revision guard; Other/pruning RPC persistence and validation';
