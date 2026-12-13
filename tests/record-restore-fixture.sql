-- Run after record-storage-fixture.sql, optionally after concurrent stock check.
\set ON_ERROR_STOP on
do $$begin if inet_server_addr() is distinct from '127.0.0.1'::inet or current_database()!~'^suanjai_.*test' then raise exception 'Disposable loopback test database required';end if;end$$;
set role authenticated;
set request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
do $$declare snapshot jsonb;r jsonb;old_revision bigint;archive_count integer;begin
 select payload into snapshot from public.suanjai_record_archives where workspace_owner_id='11111111-1111-4111-8111-111111111111';
 -- Valid historical snapshots may contain negative inventory. Restore preserves
 -- their exact data; normal order entry still rejects further overselling.
 snapshot=jsonb_set(snapshot,'{deliveries,0,weight}','200');
 snapshot=jsonb_set(snapshot,'{deliveries,0,orderItems,0,weight}','200');
 old_revision=(public.suanjai_record_head('11111111-1111-4111-8111-111111111111')->>'revision')::bigint;
 r=public.suanjai_record_restore('11111111-1111-4111-8111-111111111111','restore-history',old_revision,snapshot);
 if not (r->>'restored')::boolean then raise exception 'restore failed';end if;
 if (select count(*) from public.suanjai_entries where not deleted)<>3 then raise exception 'restore did not replace all rows';end if;
 if (select sum(value::numeric) from jsonb_each_text(public.suanjai_record_stock('11111111-1111-4111-8111-111111111111')))<>-21000 then raise exception 'historical balances changed';end if;
 r=public.suanjai_record_restore('11111111-1111-4111-8111-111111111111','restore-history',old_revision,snapshot);
 if (r->>'revision')::bigint<>old_revision+1 then raise exception 'restore retried twice';end if;
 select count(*) into archive_count from public.suanjai_record_restore_archives where checksum=md5(payload::text);
 if archive_count<>1 then raise exception 'server backup missing';end if;
 r=public.suanjai_record_apply('11111111-1111-4111-8111-111111111111','late-offline-delete','[{"kind":"expenses","id":"e1","base":2,"data":null}]');
 if not (r->>'conflict')::boolean then raise exception 'late offline edit bypassed restore revision';end if;
 r=public.suanjai_record_restore('11111111-1111-4111-8111-111111111111','stale-restore',old_revision,snapshot);
 if not (r->>'conflict')::boolean then raise exception 'stale workspace restore accepted';end if;
end$$;
reset role;
select 'PASS: full legacy JSON restore, historical negative balances, idempotency, immutable server backup and stale-write rejection' as result;
