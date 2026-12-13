# Transactional stock reservations — step 3

Status: implementation on `codex/transaction-stock`, stacked on record-storage PR #10. Not deployed. Requires migration 006 and the opt-in record-storage client; legacy snapshot mode does not gain this guarantee.

Release compatibility addition: migration 008 fixes a PL/pgSQL variable/SQL alias collision in calendar task validation. It preserves existing task JSON and validation rules. A synthetic local PostgreSQL regression reproduces rejection before 008 and verifies completed/pending tasks, invalid task rejection, unchanged Owner activation/archive and ordinary writes after the fix. Apply 008 after 007 before activation; do not rerun 006.

## Behavior

Saving an order reserves its weight immediately. Unsaved forms and offline pending orders do not reserve server stock until accepted. An offline request can therefore be rejected when another user has consumed the balance. Existing recoverable pending/conflict handling remains in place. There is no new draft expiry or shipping-status workflow.

The existing `suanjai_record_apply` RPC locks the workspace head before reading inventory, validates row revisions, writes source rows and checks all resulting balances before committing. Migration 007 adds typed stock-source rows: positive harvest grams and negative order reservation grams, one row per source line. A source-row trigger replaces these rows inside the same transaction. Editing replaces the prior reservation; deletion releases it. Insufficient stock rolls back the order, reservation changes, other changes in the batch, revision and operation acknowledgement together. A repeated operation ID with the identical body returns its saved result and cannot reserve twice.

Stock keys retain garden + stable plot ID (or legacy plot name) + grade. Legacy orders without plot/grade continue consuming the shared garden/grade limits enforced by migration 006. They are not silently assigned to an arbitrary plot. Explicit historical JSON restore continues preserving negative historical balances and making a server backup; it is a recovery operation, not a normal sales allocation.

Direct authenticated stock writes and helper execution are revoked. RLS uses active workspace membership; Viewer cannot create reservations. Different workspaces have separate stock rows and locks. Writes within one workspace serialize, so this improves correctness rather than promising unlimited throughput. Inventory aggregation still scans that workspace's typed stock rows; production sizing requires measurements.

## Verification — 13 December 2026

- `npm ci`, `npm test` (92/92), `npm run build`, `git diff --check` passed.
- PostgreSQL 18 on loopback, fresh disposable synthetic database: migration 007 preserves inventory exactly during backfill, including legacy 179 kg reservations. Existing record-storage and historical-restore SQL checks pass with the new triggers.
- Real concurrent PostgreSQL connections: Owner and Member sell 7 kg each against 10 kg; exactly one commits. Identical simultaneous request replay reserves once. Concurrent order edit/new sale and harvest correction/new sale cannot oversell.
- Multiple lines exceeding the shared balance roll back the entire batch, including an expense and operation acknowledgement. Garden/plot/grade isolation, edit/rejected edit/delete/retry, direct-write denial, Viewer, cross-workspace and suspension checks pass.
- No Production database or real user data was used. No cached browser asset changed; a service worker cache bump is unnecessary for this SQL/test/documentation change.

Repeat only against a fresh disposable loopback database:

```powershell
createdb -h 127.0.0.1 -p 55487 -U postgres suanjai_stock_test_run
psql -h 127.0.0.1 -p 55487 -U postgres -d suanjai_stock_test_run -f tests/transaction-stock-fixture.sql
node tests/record-stock-concurrency.mjs 'C:/Program Files/PostgreSQL/18/bin/psql.exe' suanjai_stock_test_run
psql -h 127.0.0.1 -p 55487 -U postgres -d suanjai_stock_test_run -f tests/record-restore-fixture.sql
node tests/transaction-stock-concurrency.mjs 'C:/Program Files/PostgreSQL/18/bin/psql.exe' suanjai_stock_test_run
```

## Release gates and rollback

Owner approval is required before Production migration, activation or deployment. First verify on a separate hosted test Supabase project: actual Auth/PostgREST schema reload, RPC errors/retries from two logged-in devices, offline pending rejection/recovery and backup restore. Measure lock waits/backfill time with representative volume. These hosted and load checks remain UAT.

Follow PR #10's backup and activation plan. Install 006 before 007 in test; never rerun migrations 001–005 in Production. Migration 007 locks heads then entries, matching the write RPC's lock order, while backfilling and installing the trigger atomically. Schedule a controlled write pause for the eventual database change. Keep record mode disabled until all dependencies and UAT pass.

If 007 fails during installation, its transaction leaves the old functions/data intact. For a later rollback, pause writes and deploy a reviewed new migration restoring only the JSON-based `suanjai_record_inventory` function body from 006; keep the derived table/trigger for reconciliation. Do not rerun 006, erase source orders, disable stock checks or return activated workspaces to stale snapshot clients. Compare typed rows with source JSON before resuming writes. Existing record-mode archives, revisions and conflict backups remain authoritative.
