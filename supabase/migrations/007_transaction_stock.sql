-- Requires 006. Test separately; do not apply to Production without approval.
-- Saved orders reserve stock immediately. No separate draft/expiry workflow.
begin;
-- Freeze source writes while the derived stock rows are backfilled and triggers
-- installed. Readers and existing snapshots remain intact.
-- Same lock order as the write RPC: heads first, source entries second.
lock table public.suanjai_record_heads,public.suanjai_entries in share row exclusive mode;

create table public.suanjai_stock_entries (
 workspace_owner_id uuid not null,
 kind text not null check(kind in ('records','deliveries')),
 entry_id text not null,
 line_no integer not null check(line_no>0),
 garden_id text not null,
 plot text not null,
 plot_id text,
 grade text not null,
 grams numeric not null check(grams not in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric)),
 primary key(workspace_owner_id,kind,entry_id,line_no),
 foreign key(workspace_owner_id,kind,entry_id) references public.suanjai_entries(workspace_owner_id,kind,id) on delete cascade,
 check((kind='records' and grams>=0) or (kind='deliveries' and grams<=0))
);
create index suanjai_stock_source on public.suanjai_stock_entries(workspace_owner_id,garden_id,grade);
alter table public.suanjai_stock_entries enable row level security;
revoke all on public.suanjai_stock_entries from public,anon,authenticated;
grant select on public.suanjai_stock_entries to authenticated;
create policy stock_entries_read on public.suanjai_stock_entries for select to authenticated
 using(public.suanjai_record_access(workspace_owner_id));

-- Pure projection of the existing source JSON. Empty plot/grade are deliberately
-- retained for legacy orders, rather than assigned to an arbitrary source.
create function public.suanjai_stock_source_rows(k text,d jsonb)
returns table(line_no integer,garden_id text,plot text,plot_id text,grade text,grams numeric)
language sql immutable set search_path='' as $$
 select ord::integer,d->>'gardenId',coalesce(d->>'plot',''),nullif(d->>'plotId',''),i->>'group',round((i->>'weight')::numeric*1000)
 from jsonb_array_elements(case when k='records' and d->>'type'='harvest' then d->'detail'->'items' else '[]'::jsonb end) with ordinality a(i,ord)
 union all
 select ord::integer,coalesce(i->>'gardenId',d->>'gardenId'),coalesce(i->>'plot',''),nullif(i->>'plotId',''),coalesce(i->>'group',''),-round((i->>'weight')::numeric*1000)
 from jsonb_array_elements(case when k='deliveries' then coalesce(d->'orderItems',jsonb_build_array(jsonb_build_object('weight',d->'weight','group',''))) else '[]'::jsonb end) with ordinality a(i,ord)
$$;
revoke all on function public.suanjai_stock_source_rows(text,jsonb) from public,anon,authenticated;

insert into public.suanjai_stock_entries
 select e.workspace_owner_id,e.kind,e.id,s.* from public.suanjai_entries e
 cross join lateral public.suanjai_stock_source_rows(e.kind,e.data) s
 where not e.deleted and e.kind in ('records','deliveries');

create function public.suanjai_sync_stock_entries() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op<>'INSERT' and old.kind in ('records','deliveries') then
  perform 1 from public.suanjai_record_heads where workspace_owner_id=old.workspace_owner_id for update;
  delete from public.suanjai_stock_entries where workspace_owner_id=old.workspace_owner_id and kind=old.kind and entry_id=old.id;
 end if;
 if tg_op<>'DELETE' and new.kind in ('records','deliveries') then
  perform 1 from public.suanjai_record_heads where workspace_owner_id=new.workspace_owner_id for update;
  if not new.deleted then
   insert into public.suanjai_stock_entries
    select new.workspace_owner_id,new.kind,new.id,s.* from public.suanjai_stock_source_rows(new.kind,new.data) s;
  end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end$$;
revoke all on function public.suanjai_sync_stock_entries() from public,anon,authenticated;
create trigger suanjai_entry_stock_sync after insert or update or delete on public.suanjai_entries
 for each row execute function public.suanjai_sync_stock_entries();

-- The existing atomic write RPC locks the workspace head before inspecting
-- stock, writes source rows, then checks stock again before returning success.
-- Trigger changes and operation acknowledgements roll back with that same RPC.
-- Read typed quantities instead of reparsing every historical order/harvest.
create or replace function public.suanjai_record_inventory(w uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(key,grams),'{}'::jsonb) from (
  select public.suanjai_record_stock_key(h.settings,jsonb_build_object('gardenId',s.garden_id,'plot',s.plot,'plotId',s.plot_id,'group',s.grade)) key,sum(s.grams) grams
  from public.suanjai_stock_entries s join public.suanjai_record_heads h using(workspace_owner_id)
  where s.workspace_owner_id=w group by 1
 ) totals
$$;
revoke all on function public.suanjai_record_inventory(uuid) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
