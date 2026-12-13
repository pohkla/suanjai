-- After transaction-stock-fixture.sql in a disposable local database only.
\set ON_ERROR_STOP on
do $$begin if inet_server_addr() is distinct from '127.0.0.1'::inet or current_database()!~'^suanjai_.*test' then raise exception 'Disposable loopback test database required';end if;end$$;
create temporary table calendar_case as select jsonb_build_object('version',6,'gardens',settings->'gardens','tasks',jsonb_build_array(jsonb_build_object('id','calendar-regression','date','2026-12-11','gardenId','g1','time','07:00','title','Calendar fixture','plot','','notes','','type','harvest','status','done','repeat',0,'lead',1,'completedAt','2026-12-11T00:00:00Z'))) settings from public.suanjai_record_heads where workspace_owner_id='11111111-1111-4111-8111-111111111111';
do $$begin if (select public.suanjai_record_settings_valid(settings) from calendar_case) then raise exception 'Regression did not reproduce';end if;end$$;
\ir ../supabase/migrations/008_calendar_settings_validation.sql
do $$declare d jsonb;begin
 select settings into d from calendar_case;
 if not public.suanjai_record_settings_valid(d) then raise exception 'Completed calendar task rejected';end if;
 if not public.suanjai_record_settings_valid(jsonb_set(jsonb_set(d,'{tasks,0,status}','"pending"'),'{tasks,0,completedAt}','null')) then raise exception 'Pending calendar task rejected';end if;
 if public.suanjai_record_settings_valid(jsonb_set(d,'{tasks,0,time}','"25:00"')) then raise exception 'Invalid time accepted';end if;
 if public.suanjai_record_settings_valid(jsonb_set(d,'{tasks,0,gardenId}','"missing"')) then raise exception 'Unknown garden accepted';end if;
 if public.suanjai_record_settings_valid(jsonb_set(d,'{tasks,0,date}','"2026-02-30"')) then raise exception 'Invalid date accepted';end if;
 if public.suanjai_record_settings_valid(jsonb_set(d,'{tasks,0,lead}','2')) then raise exception 'Unsupported reminder accepted';end if;
end$$;
insert into auth.users values('55555555-5555-4555-8555-555555555555','calendar@example.test');
insert into public.suanjai_workspaces(owner_id,revision,last_op,payload) select '55555555-5555-4555-8555-555555555555',1,'calendar-fixture',settings||'{"records":[],"deliveries":[],"expenses":[]}'::jsonb from calendar_case;
set role authenticated;
set request.jwt.claim.sub='55555555-5555-4555-8555-555555555555';
select public.suanjai_record_activate('55555555-5555-4555-8555-555555555555',1);
select public.suanjai_record_apply('55555555-5555-4555-8555-555555555555','calendar-noop','[]');
reset role;
do $$begin if (select h.settings->'tasks'<>a.payload->'tasks' from public.suanjai_record_heads h join public.suanjai_record_archives a using(workspace_owner_id) where workspace_owner_id='55555555-5555-4555-8555-555555555555') then raise exception 'Calendar task changed in migration';end if;end$$;
select 'PASS: pending/completed task validation, invalid task rejection, unchanged activation/archive and ordinary writes';
