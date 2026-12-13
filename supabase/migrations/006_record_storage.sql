-- Additive record storage. Install on a separate test project first.
-- Activation is explicit per workspace; old snapshots and migration backups survive.
begin;
create table public.suanjai_record_heads (
 workspace_owner_id uuid primary key references public.suanjai_workspaces(owner_id) on delete cascade,
 revision bigint not null default 1 check(revision>0),
 settings_revision bigint not null default 1 check(settings_revision>0),
 settings jsonb not null check(jsonb_typeof(settings->'gardens')='array' and jsonb_array_length(settings->'gardens')>0 and jsonb_typeof(settings->'tasks')='array')
);
create table public.suanjai_entries (
 workspace_owner_id uuid not null references public.suanjai_record_heads(workspace_owner_id) on delete cascade,
 kind text not null check(kind in ('records','deliveries','expenses')),
 id text not null check(length(id) between 1 and 128),
 date date not null,
 revision bigint not null check(revision>0),
 deleted boolean not null default false,
 data jsonb,
 primary key(workspace_owner_id,kind,id),
 check((deleted and data is null) or (not deleted and jsonb_typeof(data)='object' and data->>'id'=id and data->>'date'=date::text))
);
create index suanjai_entries_period on public.suanjai_entries(workspace_owner_id,kind,date,id) where not deleted;
create table public.suanjai_record_operations (
 workspace_owner_id uuid not null references public.suanjai_record_heads(workspace_owner_id) on delete cascade,
 op text not null check(length(op) between 1 and 128), request_hash text not null,result jsonb not null,
 created_at timestamptz not null default now(),primary key(workspace_owner_id,op)
);
create table public.suanjai_record_archives (
 workspace_owner_id uuid primary key references public.suanjai_workspaces(owner_id) on delete cascade,
 legacy_revision bigint not null,payload jsonb not null,checksum text not null,created_at timestamptz not null default now()
);
create table public.suanjai_record_restore_archives (
 workspace_owner_id uuid not null references public.suanjai_record_heads(workspace_owner_id) on delete cascade,
 op text not null,payload jsonb not null,revision bigint not null,checksum text not null,created_at timestamptz not null default now(),primary key(workspace_owner_id,op)
);
create function public.suanjai_record_access(w uuid,writing boolean default false) returns boolean
language sql stable security definer set search_path='' as $$
 select public.suanjai_account_active() and exists(select 1 from public.suanjai_workspace_memberships m
 where m.workspace_owner_id=w and m.user_id=auth.uid() and (not writing or m.role in ('owner','admin','member')))
$$;
alter table public.suanjai_record_heads enable row level security;
alter table public.suanjai_entries enable row level security;
alter table public.suanjai_record_operations enable row level security;
alter table public.suanjai_record_archives enable row level security;
alter table public.suanjai_record_restore_archives enable row level security;
create policy record_heads_read on public.suanjai_record_heads for select to authenticated using(public.suanjai_record_access(workspace_owner_id));
create policy entries_read on public.suanjai_entries for select to authenticated using(public.suanjai_record_access(workspace_owner_id));
create policy record_archives_read on public.suanjai_record_archives for select to authenticated using(public.suanjai_record_access(workspace_owner_id));
create policy record_restore_archives_read on public.suanjai_record_restore_archives for select to authenticated using(public.suanjai_record_access(workspace_owner_id) and public.suanjai_workspace_role(workspace_owner_id) in ('owner','admin'));
revoke all on public.suanjai_record_heads,public.suanjai_entries,public.suanjai_record_operations,public.suanjai_record_archives from public,anon,authenticated;
grant select on public.suanjai_record_heads,public.suanjai_entries,public.suanjai_record_archives to authenticated;
revoke all on public.suanjai_record_restore_archives from public,anon,authenticated;
grant select on public.suanjai_record_restore_archives to authenticated;
-- Activated workspaces cannot be read/written by an old snapshot client.
create policy record_mode_blocks_legacy on public.suanjai_workspaces as restrictive for all to authenticated
 using(not exists(select 1 from public.suanjai_record_heads h where h.workspace_owner_id=owner_id))
 with check(not exists(select 1 from public.suanjai_record_heads h where h.workspace_owner_id=owner_id));

create function public.suanjai_record_head(w uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare h public.suanjai_record_heads; r bigint;
begin
 if not public.suanjai_record_access(w) then raise exception 'Workspace access denied' using errcode='42501';end if;
 select * into h from public.suanjai_record_heads where workspace_owner_id=w;
 if found then return jsonb_build_object('mode','rows','revision',h.revision,'settingsRevision',h.settings_revision,'role',public.suanjai_workspace_role(w));end if;
 select revision into strict r from public.suanjai_workspaces where owner_id=w;
 return jsonb_build_object('mode','legacy','revision',r);
end$$;
create function public.suanjai_record_settings(w uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.suanjai_record_access(w) then raise exception 'Workspace access denied' using errcode='42501';end if;
 return (select jsonb_build_object('revision',settings_revision,'data',settings) from public.suanjai_record_heads where workspace_owner_id=w);
end$$;
create function public.suanjai_record_page(w uuid,k text,s text default '',e text default '',after_date text default '',after_id text default '',page_size integer default 200)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.suanjai_record_access(w) then raise exception 'Workspace access denied' using errcode='42501';end if;
 if k is null or s is null or e is null or after_date is null or after_id is null or page_size is null or k not in ('records','deliveries','expenses') or page_size not between 1 and 200 or (s<>'' and e<>'' and s::date>e::date) then raise exception 'Invalid range';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'date',q.date,'revision',q.revision,'data',q.data) order by q.date,q.id) from
 (select id,date,revision,data from public.suanjai_entries where workspace_owner_id=w and kind=k and not deleted
 and (s='' or date>=s::date) and (e='' or date<=e::date)
 and (after_date='' or (date,id)>(after_date::date,after_id)) order by date,id limit page_size) q),'[]'::jsonb);
end$$;

-- Canonical source key matches the browser's stable plot-ID/name fallback.
create function public.suanjai_record_stock_key(settings jsonb,item jsonb) returns text language sql immutable set search_path='' as $$
 select jsonb_build_array(item->>'gardenId',case when coalesce(nullif(item->>'plotId',''),
 (select p->>'id' from jsonb_array_elements(settings->'gardens') g cross join lateral jsonb_array_elements(coalesce(g->'plots','[]'::jsonb)) p
 where g->>'id'=item->>'gardenId' and p->>'name'=coalesce(item->>'plot','') limit 1)) is not null
 then 'id:'||coalesce(nullif(item->>'plotId',''),(select p->>'id' from jsonb_array_elements(settings->'gardens') g cross join lateral jsonb_array_elements(coalesce(g->'plots','[]'::jsonb)) p where g->>'id'=item->>'gardenId' and p->>'name'=coalesce(item->>'plot','') limit 1))
 else 'name:'||coalesce(item->>'plot','') end,coalesce(item->>'group',''))::text
$$;
create function public.suanjai_record_inventory(w uuid) returns jsonb language sql stable security definer set search_path='' as $$
 with sources as (
 select public.suanjai_record_stock_key(h.settings,i||jsonb_build_object('gardenId',r.data->>'gardenId','plot',coalesce(r.data->>'plot',''),'plotId',r.data->>'plotId')) key,round((i->>'weight')::numeric*1000) grams
 from public.suanjai_entries r join public.suanjai_record_heads h using(workspace_owner_id) cross join lateral jsonb_array_elements(r.data->'detail'->'items') i
 where r.workspace_owner_id=w and r.kind='records' and not r.deleted and r.data->>'type'='harvest'
 union all
 select public.suanjai_record_stock_key(h.settings,i||jsonb_build_object('gardenId',coalesce(i->>'gardenId',r.data->>'gardenId'))),-round((i->>'weight')::numeric*1000)
 from public.suanjai_entries r join public.suanjai_record_heads h using(workspace_owner_id) cross join lateral jsonb_array_elements(coalesce(r.data->'orderItems',jsonb_build_array(jsonb_build_object('group','','weight',r.data->'weight')))) i
 where r.workspace_owner_id=w and r.kind='deliveries' and not r.deleted
 ) select coalesce(jsonb_object_agg(key,grams),'{}'::jsonb) from (select key,sum(grams) grams from sources group by key) totals
$$;
create function public.suanjai_record_stock(w uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.suanjai_record_access(w) then raise exception 'Workspace access denied' using errcode='42501';end if;
 return public.suanjai_record_inventory(w);
end$$;
create function public.suanjai_record_usage(w uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb='{}';g jsonb; stats jsonb;day date=(now() at time zone 'Asia/Bangkok')::date;
begin
 if not public.suanjai_record_access(w) then raise exception 'Workspace access denied' using errcode='42501';end if;
 for g in select value from public.suanjai_record_heads h cross join lateral jsonb_array_elements(h.settings->'gardens') where h.workspace_owner_id=w loop
  select jsonb_build_object('activityCount',count(*),'todayCount',count(*) filter(where r.date=day),'monthCount',count(*) filter(where date_trunc('month',r.date)=date_trunc('month',day)),
   'cost',(select coalesce(sum((data->>'amount')::numeric),0) from public.suanjai_entries where workspace_owner_id=w and kind='expenses' and not deleted and data->>'gardenId'=g->>'id'),
   'orderCount',(select count(*) from public.suanjai_entries where workspace_owner_id=w and kind='deliveries' and not deleted and (data->>'gardenId'=g->>'id' or exists(select 1 from jsonb_array_elements(coalesce(data->'orderItems','[]'::jsonb)) i where i->>'gardenId'=g->>'id'))),
   'latestHarvest',(select data from public.suanjai_entries where workspace_owner_id=w and kind='records' and not deleted and data->>'type'='harvest' and data->>'gardenId'=g->>'id' and date<=day order by date desc,id desc limit 1)) into stats
  from public.suanjai_entries r where r.workspace_owner_id=w and r.kind='records' and not r.deleted and r.data->>'gardenId'=g->>'id';
  result=result||jsonb_build_object(g->>'id',stats);
 end loop;
 return result;
end$$;

create function public.suanjai_record_valid(k text,d jsonb,settings jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare x jsonb; items jsonb; total numeric; price numeric; field text;
begin
 if octet_length(d::text)>3000000 or jsonb_typeof(d) is distinct from 'object' or jsonb_typeof(d->'id') is distinct from 'string' or jsonb_typeof(d->'date') is distinct from 'string' or jsonb_typeof(d->'gardenId') is distinct from 'string' or coalesce(d->>'id','')='' or length(d->>'id')>128 or coalesce(d->>'date','')!~'^\d{4}-\d{2}-\d{2}$' or (d->>'date')::date::text<>d->>'date'
 or not exists(select 1 from jsonb_array_elements(settings->'gardens') g where g->>'id'=d->>'gardenId') then return false;end if;
 if k='records' then
  if coalesce(d->>'type','') not in ('spray','hormone','fertilizer','prune','water','harvest') or jsonb_typeof(d->'detail') is distinct from 'object' then return false;end if;
  if d->>'type' in ('spray','hormone','fertilizer') then
   items=coalesce(d->'detail'->'ingredients',case when d->>'type'='fertilizer' then jsonb_build_array(jsonb_build_object('name',d->'detail'->>'formula','amount',d->'detail'->'quantity','unit','กก.')) else jsonb_build_array(jsonb_build_object('name',d->'detail'->>'product','amount',d->'detail'->'amount','unit',d->'detail'->>'unit')) end);
   if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items)=0 then return false;end if;
   for x in select value from jsonb_array_elements(items) loop
    if jsonb_typeof(x->'name') is distinct from 'string' or jsonb_typeof(x->'unit') is distinct from 'string' or coalesce(trim(x->>'name'),'')='' or coalesce(trim(x->>'unit'),'')='' then return false;end if;
    if d->>'type'='fertilizer' then
     if coalesce(x->'amount','null'::jsonb)<>'null'::jsonb and (jsonb_typeof(x->'amount') is distinct from 'number' or (x->>'amount')::numeric<0) then return false;end if;
    elsif jsonb_typeof(x->'amount') is distinct from 'number' or (x->>'amount')::numeric<=0 then return false;end if;
   end loop;
   if d->>'type'<>'fertilizer' and (jsonb_typeof(d->'detail'->'waterVolume') is distinct from 'number' or (d->'detail'->>'waterVolume')::numeric<=0) then return false;end if;
  end if;
  foreach field in array array['trees','minutes','liters'] loop
   if d->'detail'?field and d->'detail'->field<>'null'::jsonb and (jsonb_typeof(d->'detail'->field) is distinct from 'number' or (d->'detail'->>field)::numeric<0) then return false;end if;
  end loop;
  if d->>'type'='harvest' then
   if jsonb_typeof(d->'detail'->'items') is distinct from 'array' or jsonb_array_length(d->'detail'->'items')=0 then return false;end if;
   for x in select value from jsonb_array_elements(d->'detail'->'items') loop
    if coalesce(x->>'group','') not in ('เบอร์ช่อ','เบอร์รอง') or jsonb_typeof(x->'weight') is distinct from 'number' or (x->>'weight')::numeric<=0 then return false;end if;
   end loop;
  end if;
 elsif k='deliveries' then
  if jsonb_typeof(d->'name') is distinct from 'string' or coalesce(trim(d->>'name'),'')='' or length(d->>'name')>120 or jsonb_typeof(d->'weight') is distinct from 'number' or (d->>'weight')::numeric<=0 then return false;end if;
  foreach field in array array['pricePerKg','discount','paidAmount'] loop
   if d?field and d->field<>'null'::jsonb and jsonb_typeof(d->field) is distinct from 'number' then return false;end if;
  end loop;
  price=(d->>'pricePerKg')::numeric;
  if price is null then return coalesce((d->>'discount')::numeric,0)=0 and coalesce((d->>'paidAmount')::numeric,0)=0 and not d?'orderItems';end if;
  total=(d->>'weight')::numeric*price-coalesce((d->>'discount')::numeric,0);
  if price<0 or coalesce((d->>'discount')::numeric,0)<0 or coalesce((d->>'paidAmount')::numeric,0)<0 or total<0 or coalesce((d->>'paidAmount')::numeric,0)>total+0.000001 then return false;end if;
  if d?'orderItems' then
   if jsonb_typeof(d->'orderItems') is distinct from 'array' or jsonb_array_length(d->'orderItems')=0 then return false;end if;
   for x in select value from jsonb_array_elements(d->'orderItems') loop
    if coalesce(x->>'group','') not in ('เบอร์ช่อ','เบอร์รอง','คัดพิเศษ','เกรดปกติ') or jsonb_typeof(x->'weight') is distinct from 'number' or (x->>'weight')::numeric<=0 or jsonb_typeof(x->'pricePerKg') is distinct from 'number' or (x->>'pricePerKg')::numeric<0 or not exists(select 1 from jsonb_array_elements(settings->'gardens') g where g->>'id'=coalesce(x->>'gardenId',d->>'gardenId')) then return false;end if;
   end loop;
   if abs((select sum((value->>'weight')::numeric) from jsonb_array_elements(d->'orderItems'))-(d->>'weight')::numeric)>0.000001
   or abs((select sum((value->>'weight')::numeric*(value->>'pricePerKg')::numeric) from jsonb_array_elements(d->'orderItems'))-(d->>'weight')::numeric*price)>0.000001 then return false;end if;
  end if;
 elsif k='expenses' then
  if jsonb_typeof(d->'item') is distinct from 'string' or coalesce(trim(d->>'item'),'')='' or length(d->>'item')>160 or jsonb_typeof(d->'amount') is distinct from 'number' or (d->>'amount')::numeric<=0 or coalesce(d->>'category','') not in ('electricity','equipment','agri','labor','transport','other') then return false;end if;
  foreach field in array array['quantity','unitPrice'] loop
   if d?field and d->field<>'null'::jsonb and (jsonb_typeof(d->field) is distinct from 'number' or (d->>field)::numeric<0) then return false;end if;
  end loop;
 else return false;
 end if;
 return true;
exception when others then return false;
end$$;

create function public.suanjai_record_settings_valid(d jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare g jsonb;p jsonb;t jsonb;field text;
begin
 if d->>'version' is distinct from '6' or octet_length(d::text)>3000000 or jsonb_typeof(d->'gardens') is distinct from 'array' or jsonb_array_length(d->'gardens')=0 or jsonb_typeof(d->'tasks') is distinct from 'array' then return false;end if;
 if (select count(*) from jsonb_array_elements(d->'gardens'))<>(select count(distinct value->>'id') from jsonb_array_elements(d->'gardens')) then return false;end if;
 for g in select value from jsonb_array_elements(d->'gardens') loop
  foreach field in array array['id','name','fruit','location'] loop if jsonb_typeof(g->field) is distinct from 'string' then return false;end if;end loop;
  if trim(g->>'id')='' or trim(g->>'name')='' or not g?'area' or g->'area'<>'null'::jsonb and (jsonb_typeof(g->'area') is distinct from 'number' or (g->>'area')::numeric<0) then return false;end if;
  if g?'photo' and (jsonb_typeof(g->'photo') is distinct from 'string' or length(g->>'photo')>100000 or g->>'photo'!~'^data:image/(webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$') then return false;end if;
  if g?'plots' then
   if jsonb_typeof(g->'plots') is distinct from 'array' or jsonb_array_length(g->'plots')=0 or jsonb_array_length(g->'plots')<>(select count(distinct value->>'id') from jsonb_array_elements(g->'plots')) then return false;end if;
   for p in select value from jsonb_array_elements(g->'plots') loop
    if jsonb_typeof(p->'id') is distinct from 'string' or trim(p->>'id')='' or jsonb_typeof(p->'name') is distinct from 'string' or trim(p->>'name')='' or length(p->>'name')>100 or jsonb_typeof(p->'area') is distinct from 'number' or (p->>'area')::numeric<0 then return false;end if;
   end loop;
   if g->'area'='null'::jsonb or abs((g->>'area')::numeric-(select sum((value->>'area')::numeric) from jsonb_array_elements(g->'plots')))>0.000000001 then return false;end if;
  end if;
 end loop;
 if jsonb_array_length(d->'tasks')<>(select count(distinct value->>'id') from jsonb_array_elements(d->'tasks')) then return false;end if;
 for t in select value from jsonb_array_elements(d->'tasks') loop
  foreach field in array array['id','date','gardenId','time','title','plot','notes'] loop if jsonb_typeof(t->field) is distinct from 'string' then return false;end if;end loop;
  if jsonb_typeof(t->'repeat') is distinct from 'number' or jsonb_typeof(t->'lead') is distinct from 'number' or coalesce(t->>'id','')='' or coalesce(t->>'type','') not in ('spray','hormone','fertilizer','prune','water','harvest','other') or coalesce(t->>'status','') not in ('pending','done')
   or coalesce(t->>'repeat','') not in ('0','1','7','14','30') or coalesce(t->>'lead','') not in ('0','1','3','7') or t->>'date'!~'^\d{4}-\d{2}-\d{2}$' or (t->>'date')::date::text<>t->>'date'
   or (t->>'time'<>'' and t->>'time'!~'^([01]\d|2[0-3]):[0-5]\d$') or not exists(select 1 from jsonb_array_elements(d->'gardens') g where g->>'id'=t->>'gardenId') then return false;end if;
 end loop;
 return true;
exception when others then return false;
end$$;
create function public.suanjai_record_activate(w uuid,expected_revision bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare old public.suanjai_workspaces; settings jsonb; k text; d jsonb;
begin
 if not public.suanjai_record_access(w,true) or public.suanjai_workspace_role(w)<>'owner' then raise exception 'Owner required' using errcode='42501';end if;
 select * into strict old from public.suanjai_workspaces where owner_id=w for update;
 if exists(select 1 from public.suanjai_record_heads where workspace_owner_id=w) then return public.suanjai_record_head(w);end if;
 if old.revision<>expected_revision then raise exception 'Snapshot changed; sync and back up again' using errcode='40001';end if;
 settings=jsonb_build_object('version',6,'gardens',old.payload->'gardens','tasks',coalesce(old.payload->'tasks','[]'::jsonb));
 if not public.suanjai_record_settings_valid(settings) then raise exception 'Invalid legacy settings';end if;
 insert into public.suanjai_record_archives values(w,old.revision,old.payload,md5(old.payload::text),now());
 insert into public.suanjai_record_heads(workspace_owner_id,settings) values(w,settings);
 foreach k in array array['records','deliveries','expenses'] loop
  for d in select value from jsonb_array_elements(coalesce(old.payload->k,'[]'::jsonb)) loop
   if not public.suanjai_record_valid(k,d,settings) then raise exception 'Invalid legacy row in %',k;end if;
   insert into public.suanjai_entries values(w,k,d->>'id',(d->>'date')::date,1,false,d);
  end loop;
 end loop;
 return public.suanjai_record_head(w);
end$$;

create function public.suanjai_record_apply(w uuid,operation text,changes jsonb,new_settings jsonb default null,expected_settings bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare h public.suanjai_record_heads; c jsonb; existing public.suanjai_entries; conflicts jsonb='[]'; results jsonb='[]'; previous public.suanjai_record_operations;
 fingerprint text; next_settings jsonb; before_stock jsonb; after_stock jsonb; b record; before_grams numeric; after_grams numeric; affects_stock boolean=false;
begin
 if not public.suanjai_record_access(w,true) then raise exception 'Workspace write denied' using errcode='42501';end if;
 if operation is null or length(operation) not between 1 and 128 or jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes)>100000 then raise exception 'Invalid operation';end if;
 select * into strict h from public.suanjai_record_heads where workspace_owner_id=w for update;
 fingerprint=md5(jsonb_build_array(changes,new_settings,expected_settings)::text);
 select * into previous from public.suanjai_record_operations where workspace_owner_id=w and op=operation;
 if found then if previous.request_hash<>fingerprint then raise exception 'Operation ID reused';end if;return previous.result;end if;
 next_settings=coalesce(new_settings,h.settings);
 if new_settings is not null and (expected_settings is distinct from h.settings_revision) then return jsonb_build_object('conflict',true,'settings',jsonb_build_object('revision',h.settings_revision,'data',h.settings),'rows','[]'::jsonb);end if;
 if not public.suanjai_record_settings_valid(next_settings) then raise exception 'Invalid settings';end if;
 if (select count(*) from jsonb_array_elements(changes))<>(select count(distinct(value->>'kind',value->>'id')) from jsonb_array_elements(changes)) then raise exception 'Duplicate row';end if;
 for c in select value from jsonb_array_elements(changes) loop
  if coalesce(c->>'kind','') not in ('records','deliveries','expenses') or jsonb_typeof(c->'id') is distinct from 'string' or coalesce(c->>'id','')='' or length(c->>'id')>128 or not c?'data' or not c?'base' then raise exception 'Invalid row identity';end if;
  if c->'base'<>'null'::jsonb and (jsonb_typeof(c->'base') is distinct from 'number' or (c->>'base')::numeric<>trunc((c->>'base')::numeric) or (c->>'base')::numeric<1 or (c->>'base')::numeric>9007199254740991) then raise exception 'Invalid row revision';end if;
  select * into existing from public.suanjai_entries where workspace_owner_id=w and kind=c->>'kind' and id=c->>'id';
  if (c->>'base')::bigint is distinct from existing.revision then conflicts=conflicts||jsonb_build_array(jsonb_build_object('kind',c->>'kind','id',c->>'id','revision',existing.revision,'data',existing.data,'deleted',coalesce(existing.deleted,true)));end if;
  if c->'data' is not null and c->'data'<>'null'::jsonb and (c->'data'->>'id' is distinct from c->>'id' or not public.suanjai_record_valid(c->>'kind',c->'data',next_settings)) then raise exception 'Invalid row data';end if;
  affects_stock=affects_stock or c->>'kind' in ('records','deliveries');
 end loop;
 if jsonb_array_length(conflicts)>0 then return jsonb_build_object('conflict',true,'rows',conflicts);end if;
 before_stock=public.suanjai_record_inventory(w);
 for c in select value from jsonb_array_elements(changes) loop
  select * into existing from public.suanjai_entries where workspace_owner_id=w and kind=c->>'kind' and id=c->>'id';
  if coalesce(c->'data','null'::jsonb)='null'::jsonb then
   if existing.id is not null then update public.suanjai_entries set deleted=true,data=null,revision=h.revision+1 where workspace_owner_id=w and kind=c->>'kind' and id=c->>'id';end if;
  else
   insert into public.suanjai_entries values(w,c->>'kind',c->>'id',(c->'data'->>'date')::date,h.revision+1,false,c->'data')
   on conflict(workspace_owner_id,kind,id) do update set date=excluded.date,revision=excluded.revision,deleted=false,data=excluded.data;
  end if;
  results=results||jsonb_build_array(jsonb_build_object('kind',c->>'kind','id',c->>'id','revision',h.revision+1));
 end loop;
 update public.suanjai_record_heads set revision=h.revision+1,settings=next_settings,settings_revision=case when new_settings is null then h.settings_revision else h.revision+1 end where workspace_owner_id=w;
 -- No garden may be removed while any historical row still references it.
 if exists(select 1 from public.suanjai_entries r where r.workspace_owner_id=w and not r.deleted and
 (not exists(select 1 from jsonb_array_elements(next_settings->'gardens') g where g->>'id'=r.data->>'gardenId')
 or (r.kind='deliveries' and exists(select 1 from jsonb_array_elements(coalesce(r.data->'orderItems','[]'::jsonb)) i where not exists(select 1 from jsonb_array_elements(next_settings->'gardens') g where g->>'id'=coalesce(i->>'gardenId',r.data->>'gardenId')))))) then raise exception 'Garden still in use';end if;
 -- Serialize inventory-affecting batches under the workspace head lock.
 -- Historical negative pools survive, but a batch cannot worsen overselling.
 if affects_stock then
  after_stock=public.suanjai_record_inventory(w);
  for b in select distinct value::jsonb->>0 garden,value::jsonb->>2 grade from jsonb_object_keys(after_stock||before_stock) value loop
   select coalesce(sum(value::numeric),0) into before_grams from jsonb_each_text(before_stock) where key::jsonb->>0=b.garden and key::jsonb->>2=b.grade;
   select coalesce(sum(value::numeric),0) into after_grams from jsonb_each_text(after_stock) where key::jsonb->>0=b.garden and key::jsonb->>2=b.grade;
   if after_grams<least(0,before_grams) then raise exception 'Insufficient harvest stock';end if;
  end loop;
  for b in select distinct value::jsonb->>0 garden from jsonb_object_keys(after_stock||before_stock) value loop
   select coalesce(sum(value::numeric),0) into before_grams from jsonb_each_text(before_stock) where key::jsonb->>0=b.garden;
   select coalesce(sum(value::numeric),0) into after_grams from jsonb_each_text(after_stock) where key::jsonb->>0=b.garden;
   if after_grams<least(0,before_grams) then raise exception 'Insufficient harvest stock';end if;
  end loop;
  for b in select key,value::numeric grams from jsonb_each_text(after_stock) loop
   if b.grams<least(0,coalesce((before_stock->>b.key)::numeric,0)) then raise exception 'Insufficient plot stock';end if;
  end loop;
 end if;
 previous.result=jsonb_build_object('revision',h.revision+1,'settingsRevision',case when new_settings is null then h.settings_revision else h.revision+1 end,'rows',results);
 insert into public.suanjai_record_operations(workspace_owner_id,op,request_hash,result) values(w,operation,fingerprint,previous.result);
 return previous.result;
end$$;

-- Explicit full-JSON restore retains historical balances, including legacy debt
-- or oversold data. It is not a normal sale allocation: the entire workspace is
-- replaced only against an unchanged head, with an immutable server backup.
create function public.suanjai_record_restore(w uuid,operation text,expected_revision bigint,snapshot jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare h public.suanjai_record_heads; prior public.suanjai_record_operations; fingerprint text; restored_settings jsonb; backup jsonb; k text; d jsonb; rows jsonb='[]';result jsonb;
begin
 if not public.suanjai_record_access(w,true) then raise exception 'Workspace write denied' using errcode='42501';end if;
 if operation is null or length(operation) not between 1 and 128 or snapshot->>'version' is distinct from '6' then raise exception 'Invalid restore';end if;
 select * into strict h from public.suanjai_record_heads where workspace_owner_id=w for update;
 fingerprint=md5(jsonb_build_array('restore',expected_revision,snapshot)::text);
 select * into prior from public.suanjai_record_operations where workspace_owner_id=w and op=operation;
 if found then if prior.request_hash<>fingerprint then raise exception 'Operation ID reused';end if;return prior.result;end if;
 if expected_revision is distinct from h.revision then return jsonb_build_object('conflict',true,'restore',true,'rows','[]'::jsonb);end if;
 restored_settings=jsonb_build_object('version',6,'gardens',snapshot->'gardens','tasks',coalesce(snapshot->'tasks','[]'::jsonb));
 if not public.suanjai_record_settings_valid(restored_settings) then raise exception 'Invalid restore settings';end if;
 foreach k in array array['records','deliveries','expenses'] loop
  if jsonb_typeof(snapshot->k) is distinct from 'array' or jsonb_array_length(snapshot->k)<>(select count(distinct value->>'id') from jsonb_array_elements(snapshot->k)) then raise exception 'Invalid restore rows';end if;
  for d in select value from jsonb_array_elements(snapshot->k) loop if not public.suanjai_record_valid(k,d,restored_settings) then raise exception 'Invalid restore row';end if;end loop;
 end loop;
 backup=h.settings;
 foreach k in array array['records','deliveries','expenses'] loop
  backup=backup||jsonb_build_object(k,coalesce((select jsonb_agg(data order by date,id) from public.suanjai_entries where workspace_owner_id=w and kind=k and not deleted),'[]'::jsonb));
 end loop;
 insert into public.suanjai_record_restore_archives(workspace_owner_id,op,payload,revision,checksum) values(w,operation,backup,h.revision,md5(backup::text));
 update public.suanjai_entries set deleted=true,data=null,revision=h.revision+1 where workspace_owner_id=w and not deleted;
 foreach k in array array['records','deliveries','expenses'] loop
  for d in select value from jsonb_array_elements(snapshot->k) loop
   insert into public.suanjai_entries values(w,k,d->>'id',(d->>'date')::date,h.revision+1,false,d)
   on conflict(workspace_owner_id,kind,id) do update set date=excluded.date,revision=excluded.revision,deleted=false,data=excluded.data;
   rows=rows||jsonb_build_array(jsonb_build_object('kind',k,'id',d->>'id','revision',h.revision+1));
  end loop;
 end loop;
 update public.suanjai_record_heads set revision=h.revision+1,settings_revision=h.revision+1,settings=restored_settings where workspace_owner_id=w;
 result=jsonb_build_object('restored',true,'revision',h.revision+1,'settingsRevision',h.revision+1,'rows',rows);
 insert into public.suanjai_record_operations(workspace_owner_id,op,request_hash,result) values(w,operation,fingerprint,result);
 return result;
end$$;

-- Default-deny every new RPC/helper, then expose only authorized entry points.
revoke all on function public.suanjai_record_access(uuid,boolean),public.suanjai_record_head(uuid),public.suanjai_record_settings(uuid),public.suanjai_record_page(uuid,text,text,text,text,text,integer),public.suanjai_record_stock_key(jsonb,jsonb),public.suanjai_record_inventory(uuid),public.suanjai_record_stock(uuid),public.suanjai_record_valid(text,jsonb,jsonb),public.suanjai_record_activate(uuid,bigint),public.suanjai_record_apply(uuid,text,jsonb,jsonb,bigint) from public,anon,authenticated;
revoke all on function public.suanjai_record_usage(uuid) from public,anon,authenticated;
revoke all on function public.suanjai_record_settings_valid(jsonb) from public,anon,authenticated;
revoke all on function public.suanjai_record_restore(uuid,text,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.suanjai_record_restore(uuid,text,bigint,jsonb) to authenticated;
grant execute on function public.suanjai_record_usage(uuid) to authenticated;
grant execute on function public.suanjai_record_access(uuid,boolean),public.suanjai_record_head(uuid),public.suanjai_record_settings(uuid),public.suanjai_record_page(uuid,text,text,text,text,text,integer),public.suanjai_record_stock(uuid),public.suanjai_record_activate(uuid,bigint),public.suanjai_record_apply(uuid,text,jsonb,jsonb,bigint) to authenticated;
notify pgrst,'reload schema';
commit;
