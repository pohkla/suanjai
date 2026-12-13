# Revision-first Cloud synchronization

## Behavior

Routine sync now requests only `revision,last_op` for the selected workspace through the existing authenticated, no-store PostgREST path. This applies to startup with a valid cache, the 30-second foreground timer, manual sync, reconnect and returning to the visible tab. If the revision is unchanged and there is no pending write, no payload is downloaded, parsed, reapplied or rewritten locally.

The full snapshot is still fetched on first load without a usable cache, when a remote revision changes, when complete conflict data is needed, and when resolving a conflict. `last_op` remains in the small preflight response to recognize an already-committed local operation after an interrupted response. Pending writes retain the revision-qualified compare-and-swap PATCH, operation ID acknowledgement and existing write response. This change reduces repeated reads, not the size of writes or the 2.8 MB snapshot limit.

If metadata changes between the preflight and the payload read, the fully validated payload's own revision and operation ID are used. Clean-cache updates are deferred while an editor is open, with a second editor check after the download to protect a form opened during the request. Failed first-load downloads leave the account gate closed. Missing/denied/malformed metadata never falls back to a large read or write; unreadable pending caches still block sync entirely. Conflict resolution still saves and reads back both complete backups before replacing either side. Snapshot version, legacy keys, RLS and workspace isolation are unchanged.

## Actual verification (2026-12-13)

- `npm ci` passed; `npm test` passed 68/68; `npm run build` and `git diff --check` passed.
- Executed Cloud client tests confirm unchanged startup, manual sync, timer and visibility produce four metadata-only GETs and zero payload GETs. Requests retain the workspace filter, Bearer authorization and no-store behavior.
- Regression cases cover first-load fetch, latest-revision races, forms opened before/during download, pending CAS writes, acknowledgement without retransmission, concurrent-write conflict snapshots, verified two-sided backup, failed backups, denied/malformed responses, network failures, invalid payloads and offline/reconnect behavior.
- Existing simulated offline shell launch and old-cache replacement pass with `suanjai-v2.2.4-revision-first-r1`. Auth/API responses remain outside the shell cache.

Tests use local in-memory HTTP fixtures, not production or a live Supabase integration environment. Remaining UAT: two-device save/conflict/reconnect on a separate test Supabase project, browser Network confirmation and installed-PWA update. No database migration or production change is required or performed for this task.

## Rollback

Revert the client sync change and use a fresh shell cache version. Preserve all cached snapshots, pending envelopes and conflict backups. No SQL or data conversion rollback is needed. Production release requires owner approval.
