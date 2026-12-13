-- Fresh disposable loopback database only; inherited fixture checks the host.
\set ON_ERROR_STOP on
\ir record-storage-fixture.sql
create temporary table stock_before as select workspace_owner_id,public.suanjai_record_inventory(workspace_owner_id) inventory from public.suanjai_record_heads;
\ir ../supabase/migrations/007_transaction_stock.sql
do $$begin
 if exists(select 1 from stock_before where inventory<>public.suanjai_record_inventory(workspace_owner_id)) then raise exception 'Backfill changed stock';end if;
 if (select count(*) from public.suanjai_stock_entries)<>3 then raise exception 'Backfill lost source lines';end if;
 if not exists(select 1 from public.suanjai_stock_entries where kind='deliveries' and plot='' and grams=-179000) then raise exception 'Legacy reservation lost';end if;
end$$;
select 'PASS: typed reservation backfill preserves all workspace balances and legacy allocations';
