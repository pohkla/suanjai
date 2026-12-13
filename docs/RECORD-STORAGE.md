# Record storage and date-scoped loading

Implementation branch: `codex/record-storage`. This includes the revision-first sync change from PR #9. No Production database change or deployment has been performed for record storage.

## Data and reads

Migration **006** adds `suanjai_entries`: one row per activity (`records`), order (`deliveries`) or expense (`expenses`), keyed by workspace + kind + original ID. Each entry retains its existing JSON fields, with indexed date, per-row revision and a deletion tombstone. Order product lines remain inside their order; this is not a redesign of the order format. Gardens and calendar tasks remain in separately versioned workspace settings. No framework or Auth provisioning change is introduced.

The dashboard initially requests only the selected month's activities. Orders and expenses load when their screen needs them. Queries use a workspace/date index and stable date + ID cursor, at most 200 entries per response. The UI fetches all pages within the selected period to keep counts, filters, CSV and charts complete. Choosing “ทั้งหมด”, full JSON export or a full restore intentionally reads broader history. Finance fetches its selected period plus the previous comparison period. Unchanged cached activity data is reused when opening another collection at the same revision.

The client checks a small workspace head before/after a multi-page read and retries if it changed, avoiding a mixture of revisions. A 30-second unchanged poll reads only the head. Global activity/garden summaries and inventory are computed on the server, so unloading old months does not make garden deletion, summary cards or available harvest wrong. The old 2.8 MB **combined snapshot** restriction does not apply to these three row collections in record mode. Individual entries and settings retain a 3 MB safety bound; the selected period still has to fit browser storage/memory.

## Writes, isolation and stock

Normal edits send only changed entries, with expected row revisions. Different entries can be edited without the previous whole-snapshot conflict. A changed same entry returns a conflict without committing any part of the batch. Metadata uses its own settings revision. Deletes retain tombstone revisions, protecting against late offline resurrection.

All write RPCs recheck active membership and writing role. Viewer is read-only; suspended and cross-workspace access is denied on the server. RLS also protects direct reads, and authenticated direct table writes are not granted. No service-role key is added to the browser.

Mutating batches lock the workspace head and validate resulting inventory in the same transaction. Two simultaneous orders cannot both allocate the same remaining harvest. Checks include garden + plot + grade and the shared garden/grade and garden totals used for unassigned historical sales. Existing historical negative pools survive migration; ordinary writes cannot worsen them. Reducing/deleting harvest below already allocated sales is rejected too. The frontend keeps the pending operation and offers verified conflict recovery instead of silently dropping a rejected write.

## Offline and recovery

The cache is stored separately under the existing user-scoped key plus `:rows-v1`. It contains only loaded windows, their versions, server summaries and a durable operation journal. Each operation ID and body stays stable until acknowledgement. A lost response can be retried without applying the same mutation twice; later queued edits are rebased only after an earlier acknowledgement is persisted. A malformed journal, unreadable legacy pending cache or quota failure blocks changes without clearing the original data.

Cold offline startup can open the verified cached workspace and use its cached membership role. Viewer stays read-only. Only previously loaded date windows are available offline; the UI offers “ใช้ช่วงที่โหลดไว้” and does not display an unloaded period as an empty result. Missing offline comparison data is labelled explicitly. Server permissions are checked again on reconnect.

“สำรองข้อมูลและงานรอซิงก์ในเครื่อง” produces a **record recovery bundle**, not a misleading full v6 backup of a partial window. Importing it is restricted to the same workspace, after pending local work is handled, and cannot elevate the current role. Conflict downloads use this bundle format and include both sides. Resolution writes and reads back a two-sided backup before replacing cache data or rebasing a pending operation.

The normal JSON backup explicitly reads **all** periods and exports the existing v6 shape without replacing the bounded local cache with the full history. Older supported JSON versions still pass through the existing migration/validation. Explicit whole-workspace import has a dedicated revision-checked restore RPC, with an immutable complete server backup before replacement. Historical balances, including old overselling, are preserved exactly during this explicit restore; normal sales continue to enforce inventory. Restore is atomic and idempotent, and advances live and tombstone revisions so old offline writes conflict safely. It does not infer a plot or grade for old data.

## Activation on a separate test project

1. Keep Production and its environment unchanged. Use a separate test Supabase project with migrations 001–005 already installed. Apply **only 006** there. Never run the fixture SQL on a hosted or Production database.
2. Build against the test URL/publishable key with `SUPABASE_RECORD_STORAGE=true`. The flag defaults to false; local-only mode and existing deployments keep the legacy flow. A flag-enabled client fails closed if the new RPCs are unavailable.
3. Drain and verify **every device's** old pending writes before activation. Export full v6 JSON and retain device backups. A legacy dirty/unreadable cache deliberately blocks switching; the app never discards it automatically.
4. Sign in as the active workspace Owner. In จัดการข้อมูล, review the legacy data and choose “ย้ายไปจัดเก็บแยกรายการ”. It verifies a local migration backup before calling the activation RPC with the current legacy revision.
5. Activation locks and rechecks that revision, archives the original snapshot and checksum, then inserts every entry atomically with unchanged IDs/data. Any invalid row/duplicate aborts the transaction. The old snapshot and legacy cache remain intact.
6. After activation, a restrictive policy blocks old snapshot clients for that workspace. They cannot overwrite the new rows. All users of that workspace must use a record-aware build. New legacy workspaces also need Owner activation before writing with a flag-enabled client.

The immutable operation ledger and backups intentionally have no automatic destructive retention policy. Operators should plan retention separately once recovery requirements are established.

## Verification and remaining UAT

See [RECORD-STORAGE-VERIFICATION.md](RECORD-STORAGE-VERIFICATION.md) for actual results. Local PostgreSQL fixtures exercise real SQL/RLS/transactions; browser tests use synthetic loopback HTTP fixtures. Neither substitutes for hosted Supabase Auth/PostgREST integration.

Before release: run a separate hosted project with Owner/Admin/Member/Viewer, suspension, two workspaces/devices, actual HTTP RPC and schema reload, offline edit/reconnect, local storage exhaustion, long history, full export/import totals, conflict bundles and installed PWA update. Compare counts, order net sales/debt, expense totals and stock before/after migration, including multiple gardens/plots/grades. There is no capacity/load certification yet.

## Rollback

Before any workspace is activated, reverting the frontend/flag is safe; 006 can remain installed. After activation, **keep a record-aware build available**. Turning the flag off or reverting to the old snapshot-only deployment locks migrated workspaces and must not be used as a data rollback. Prefer a fix-forward or previously verified record-aware build with a fresh service-worker cache.

Do not delete heads, entries, journals or archives to unblock old clients: cascades and unsynced devices make that destructive. Returning to the old model requires separately reviewed recovery work, complete verified row exports and device journals, and confirmation that the latest full snapshot fits the legacy limits. No automatic reverse migration is included. Production migration/activation/deployment requires owner approval after UAT.
