-- Run ONLY in a fresh disposable local PostgreSQL database, never production.
\set ON_ERROR_STOP on
do $$begin if inet_server_addr() is distinct from '127.0.0.1'::inet or current_database()!~'^suanjai_.*test' then raise exception 'Refusing fixture outside a disposable loopback test database';end if;end$$;
do $$begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin;end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin;end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls;end if;
end$$;
create schema auth;
create schema storage;
create table auth.users(id uuid primary key,email text);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
grant usage on schema auth,storage to anon,authenticated,service_role;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text references storage.buckets(id),name text,primary key(bucket_id,name));
alter table storage.objects enable row level security;
\ir ../supabase/migrations/001_initial_schema.sql
\ir ../supabase/migrations/002_workspace_membership.sql
-- Synthetic fixture identity matching migration 003's historical bootstrap.
-- No real account or session is used; this database is disposable and local.
insert into auth.users values('00000000-0000-4000-8000-000000000001','phadungsak6126@gmail.com');
insert into public.suanjai_workspaces(owner_id,revision,last_op,payload) values('00000000-0000-4000-8000-000000000001',1,'fixture-bootstrap','{"version":6,"gardens":[{"id":"bootstrap"}],"records":[],"deliveries":[],"expenses":[],"tasks":[]}');
\ir ../supabase/migrations/003_platform_admin.sql
\ir ../supabase/migrations/004_private_user_management.sql
\ir ../supabase/migrations/005_private_profile_photos.sql
\ir ../supabase/migrations/006_record_storage.sql

insert into auth.users values
 ('11111111-1111-4111-8111-111111111111','owner@example.test'),
 ('22222222-2222-4222-8222-222222222222','other@example.test'),
 ('33333333-3333-4333-8333-333333333333','viewer@example.test'),
 ('44444444-4444-4444-8444-444444444444','member@example.test');
insert into public.suanjai_workspaces values('11111111-1111-4111-8111-111111111111',1,'seed','{"version":6,"gardens":[{"id":"g1","name":"สวนทดสอบ","fruit":"สละ","location":"","area":3,"plots":[{"id":"p1","name":"แปลง 1","area":3}]}],"records":[{"id":"h1","date":"2026-12-01","gardenId":"g1","type":"harvest","plot":"แปลง 1","plotId":"p1","detail":{"items":[{"group":"เบอร์รอง","weight":179}]}}],"deliveries":[{"id":"o1","date":"2026-12-01","gardenId":"g1","name":"old","weight":179,"pricePerKg":25,"orderItems":[{"group":"เบอร์รอง","weight":179,"pricePerKg":25}]}],"expenses":[{"id":"e1","date":"2025-12-01","gardenId":"g1","category":"other","item":"เก่า","amount":10}],"tasks":[]}',now());
insert into public.suanjai_workspace_memberships(workspace_owner_id,user_id,email,role) values
 ('11111111-1111-4111-8111-111111111111','33333333-3333-4333-8333-333333333333','viewer@example.test','viewer'),
 ('11111111-1111-4111-8111-111111111111','44444444-4444-4444-8444-444444444444','member@example.test','member');
insert into public.suanjai_workspaces(owner_id,revision,last_op,payload)
 select '22222222-2222-4222-8222-222222222222',1,'other-workspace',jsonb_build_object('version',6,'gardens',payload->'gardens','records','[]'::jsonb,'deliveries','[]'::jsonb,'tasks','[]'::jsonb,'expenses','[{"id":"e1","date":"2025-12-01","gardenId":"g1","category":"other","item":"other workspace","amount":999}]'::jsonb)
 from public.suanjai_workspaces where owner_id='11111111-1111-4111-8111-111111111111';
set role authenticated;
set request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
select public.suanjai_record_activate('22222222-2222-4222-8222-222222222222',1);
set request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
select public.suanjai_record_activate('11111111-1111-4111-8111-111111111111',1);
do $$declare r jsonb;begin
 if (select count(*) from public.suanjai_entries)<>3 then raise exception 'migration count mismatch';end if;
 if (select count(*) from public.suanjai_workspaces)<>0 then raise exception 'legacy access still enabled';end if;
 r=public.suanjai_record_page('11111111-1111-4111-8111-111111111111','expenses','2026-12-01','2026-12-31');
 if jsonb_array_length(r)<>0 then raise exception 'range leaked old row';end if;
 r=public.suanjai_record_stock('11111111-1111-4111-8111-111111111111');
 if (select sum(value::numeric) from jsonb_each_text(r))<>0 then raise exception 'legacy stock mismatch';end if;
 perform public.suanjai_record_usage('11111111-1111-4111-8111-111111111111');
end$$;
select public.suanjai_record_apply('11111111-1111-4111-8111-111111111111','edit-one','[{"kind":"expenses","id":"e1","base":1,"data":{"id":"e1","date":"2025-12-01","gardenId":"g1","category":"other","item":"แก้ไข","amount":20}}]');
-- Retry the same operation must not increment revision twice.
select public.suanjai_record_apply('11111111-1111-4111-8111-111111111111','edit-one','[{"kind":"expenses","id":"e1","base":1,"data":{"id":"e1","date":"2025-12-01","gardenId":"g1","category":"other","item":"แก้ไข","amount":20}}]');
do $$declare r jsonb;begin
 if (public.suanjai_record_head('11111111-1111-4111-8111-111111111111')->>'revision')::bigint<>2 then raise exception 'duplicate operation replayed';end if;
 r=public.suanjai_record_apply('11111111-1111-4111-8111-111111111111','stale-edit','[{"kind":"expenses","id":"e1","base":1,"data":null}]');
 if not (r->>'conflict')::boolean then raise exception 'stale row accepted';end if;
 -- New sale must not reuse the 179 kg already allocated to unassigned legacy orders.
 begin
  perform public.suanjai_record_apply('11111111-1111-4111-8111-111111111111','oversell','[{"kind":"deliveries","id":"o2","base":null,"data":{"id":"o2","date":"2026-12-13","gardenId":"g1","name":"new","weight":1,"pricePerKg":25,"orderItems":[{"gardenId":"g1","plot":"แปลง 1","plotId":"p1","group":"เบอร์รอง","weight":1,"pricePerKg":25}]}}]');
  raise exception 'overselling allowed';
 exception when raise_exception then if sqlerrm<>'Insufficient harvest stock' then raise;end if;end;
 -- Direct writes bypassing the RPC are forbidden.
 begin
  delete from public.suanjai_entries;
  raise exception 'direct write allowed';
 exception when insufficient_privilege then null;end;
end$$;
set request.jwt.claim.sub='44444444-4444-4444-8444-444444444444';
-- Different record edits do not share the old snapshot revision conflict.
select public.suanjai_record_apply('11111111-1111-4111-8111-111111111111','different-row','[{"kind":"expenses","id":"e2","base":null,"data":{"id":"e2","date":"2026-12-13","gardenId":"g1","category":"other","item":"ใหม่","amount":30}}]');
set request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';
do $$begin
 perform public.suanjai_record_page('11111111-1111-4111-8111-111111111111','expenses','','');
 begin
  perform public.suanjai_record_apply('11111111-1111-4111-8111-111111111111','viewer-write','[]');
  raise exception 'viewer write allowed';
 exception when insufficient_privilege then null;end;
end$$;
set request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
do $$begin
 if (select count(*) from public.suanjai_entries where workspace_owner_id='11111111-1111-4111-8111-111111111111')<>0 then raise exception 'cross workspace RLS leak';end if;
 if (public.suanjai_record_page('22222222-2222-4222-8222-222222222222','expenses','','')->0->'data'->>'amount')::numeric<>999 then raise exception 'same-ID rows mixed across workspaces';end if;
 begin
  perform public.suanjai_record_head('11111111-1111-4111-8111-111111111111');
  raise exception 'cross workspace RPC leak';
 exception when insufficient_privilege then null;end;
 begin
  perform public.suanjai_record_apply('11111111-1111-4111-8111-111111111111','cross-workspace-write','[]');
  raise exception 'cross workspace write allowed';
 exception when insufficient_privilege then null;end;
end$$;
reset role;
insert into public.suanjai_account_controls values('44444444-4444-4444-8444-444444444444',true);
set role authenticated;
set request.jwt.claim.sub='44444444-4444-4444-8444-444444444444';
do $$begin
 begin
  perform public.suanjai_record_head('11111111-1111-4111-8111-111111111111');
  raise exception 'suspended access allowed';
 exception when insufficient_privilege then null;end;
end$$;
reset role;
set role authenticated;
set request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
do $$declare r jsonb;before_rev bigint;begin
 before_rev=(public.suanjai_record_head('11111111-1111-4111-8111-111111111111')->>'revision')::bigint;
 r=public.suanjai_record_apply('11111111-1111-4111-8111-111111111111','atomic-stale','[{"kind":"expenses","id":"e2","base":3,"data":null},{"kind":"expenses","id":"e1","base":1,"data":null}]');
 if not (r->>'conflict')::boolean or (public.suanjai_record_head('11111111-1111-4111-8111-111111111111')->>'revision')::bigint<>before_rev then raise exception 'conflicting batch partially committed';end if;
 begin
  perform public.suanjai_record_apply('11111111-1111-4111-8111-111111111111','bad-settings','[]','{"gardens":[{"id":"g1"}],"tasks":[]}',1);
  raise exception 'invalid settings accepted';
 exception when raise_exception then if sqlerrm<>'Invalid settings' then raise;end if;end;
 begin
  perform public.suanjai_record_apply('11111111-1111-4111-8111-111111111111','bad-row','[{"kind":"records","id":"bad","base":null,"data":{"id":"bad","date":"2026-12-13","gardenId":"g1","detail":{}}}]');
  raise exception 'invalid row accepted';
 exception when raise_exception then if sqlerrm<>'Invalid row data' then raise;end if;end;
 begin
  perform public.suanjai_record_page('11111111-1111-4111-8111-111111111111','expenses','','','','',null);
  raise exception 'unbounded page accepted';
 exception when raise_exception then if sqlerrm<>'Invalid range' then raise;end if;end;
 begin
  perform public.suanjai_record_apply('11111111-1111-4111-8111-111111111111','missing-data','[{"kind":"expenses","id":"e1","base":2}]');
  raise exception 'incomplete update deleted a row';
 exception when raise_exception then if sqlerrm<>'Invalid row identity' then raise;end if;end;
 if (public.suanjai_record_head('11111111-1111-4111-8111-111111111111')->>'revision')::bigint<>before_rev then raise exception 'failed write changed revision';end if;
 if (select checksum<>md5(payload::text) from public.suanjai_record_archives where workspace_owner_id='11111111-1111-4111-8111-111111111111') then raise exception 'archive checksum mismatch';end if;
end$$;
select public.suanjai_record_apply('11111111-1111-4111-8111-111111111111','more-harvest','[{"kind":"records","id":"h2","base":null,"data":{"id":"h2","date":"2026-12-13","gardenId":"g1","type":"harvest","plot":"แปลง 1","plotId":"p1","detail":{"items":[{"group":"เบอร์รอง","weight":10}]}}}]');
reset role;
select 'PASS: migration, range queries, idempotency, atomic row conflicts, stock, validation, archive, viewer/member, RLS and suspension' as result;
