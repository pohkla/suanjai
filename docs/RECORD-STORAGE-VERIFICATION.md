# Record storage verification — 2026-12-13

Implementation and tests are local. Migration 006, activation and record-mode configuration have **not** been applied to Production. See [RECORD-STORAGE.md](RECORD-STORAGE.md) for the model, activation procedure and rollback limits.

## Automated client/build checks

`npm ci`, `npm test` (92/92), `npm run build` and `git diff --check` passed. The suite includes the previous garden/plot, order stock, accounting, profile photo, Auth and legacy sync regressions.

New coverage exercises date-scoped cursor pagination beyond 200 entries; lazy activity-only startup; unchanged-head polls; changing one collection without rereading unchanged collections; changed-row writes without deleting unloaded history; durable pending journals; exact idempotent replay after a lost acknowledgement; later-operation rebasing; same-row conflicts; verified two-sided backup and quota failure; local/remote resolution; full v6 export and explicit full restore; recovery-file workspace binding; Viewer/changed roles; offline cold startup and reconnect; invalid pending data; and both canonical and legacy-named pending keys. Opt-in build tests verify record mode defaults off and requires a configured Cloud project. Existing simulated offline shell/update checks pass with `suanjai-v2.2.4-record-storage-r1`; API/Auth responses are excluded from shell caching.

## Actual PostgreSQL 18 tests

Ran the actual migrations 001–006 in fresh **disposable loopback databases** with synthetic Auth/Storage fixtures. The fixtures refuse a non-loopback connection or a database outside the `suanjai_*test*` naming convention. No production reset, seed, migration or data mutation was performed.

The final fixture run passed:

- Original IDs, activity/order/expense values, archive checksum and counts survive activation. Old snapshot clients are blocked for an activated workspace.
- Server date queries omit out-of-period rows; page size is bounded, including rejection of a null limit.
- Exact operation replay does not increment revision twice. A stale row returns conflict and a mixed stale batch commits nothing. Incomplete updates cannot become deletions.
- Two migrated workspaces can have the same entry IDs without mixing data. Cross-workspace direct reads and RPC reads/writes are denied. Viewer reads succeed, writes fail; Member writes succeed; suspended access fails.
- Server inventory deducts legacy unassigned sales; the 179 kg harvest / 179 kg sales fixture cannot be sold again.
- Two simultaneous PostgreSQL connections attempted 7 kg each against 10 kg remaining. Exactly one committed; the other rolled back for insufficient stock.
- Explicit v6 restore preserves historical negative balances, archives the entire previous state with checksum, is idempotent, rejects a stale restore head and protects against late offline edits.

Repeat only in a fresh disposable local database, after starting an isolated PostgreSQL instance:

```powershell
createdb -h 127.0.0.1 -p 55487 -U postgres suanjai_records_test_run
psql -h 127.0.0.1 -p 55487 -U postgres -d suanjai_records_test_run -f tests/record-storage-fixture.sql
node tests/record-stock-concurrency.mjs 'C:/Program Files/PostgreSQL/18/bin/psql.exe' suanjai_records_test_run 55487
psql -h 127.0.0.1 -p 55487 -U postgres -d suanjai_records_test_run -f tests/record-restore-fixture.sql
```

The SQL fixtures use synthetic UUIDs. Migration 003's existing bootstrap email is matched only inside that disposable database; no real Auth account/session is used. The local database server was stopped after verification.

## Actual browser checks

The complete app was served on loopback with synthetic HTTP/Auth/RPC fixtures, without connecting to Supabase Production:

- Dashboard showed the two harvest activities totalling 179 kg.
- Monthly finance showed current expense 50; selecting the previous year showed expense 20 without mixing current entries.
- Editing that old expense to 25 persisted and rendered 25. Returning to the current year still showed 50, and all three current orders totalling 179 kg remained present.
- Selecting the actual garden/plot/grade in a new order showed **0 kg available**, despite period-scoped collection loading; the form was cancelled.
- A fresh origin verified the final lazy startup sent exactly one entry-page request: `records`, 2026-12-01 through 2026-12-31. Orders/expenses were not prefetched. Header returned to connected state.

The HTTP fixtures are not the live PostgREST service. Hosted test-project Auth/RPC/schema-cache integration, installed PWA update, real offline network transitions and large-workspace performance remain UAT. No load-capacity claim is made. Owner approval is still required before Production migration, activation or deployment.
