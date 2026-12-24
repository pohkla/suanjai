# Release verification — activity/settings update, 2026-12-24

Combined PR #13 (Owner/Admin contact settings) and #14 (pruning units and Other activities) on codex/release-activity-settings. Resolved only conflicting service-worker cache identifiers and their regression expectations; retained both features. Release shell cache: suanjai-v2.2.4-other-activity-r1.

Validation: npm ci; npm test (111/111); npm run build (local). In a new disposable PostgreSQL 18 instance listening only on 127.0.0.1:55489, ran tests/transaction-stock-fixture.sql, then tests/release-activity-settings-fixture.sql. Existing workspace isolation, stock, conflict and archive regressions passed. New live SQL assertions passed for Super Admin/Owner/Admin writes; Member/Viewer/outsider denial; elevated-role suspension; anonymous denial; stale revision and trigger guards; channel-list validation; actual Other/pruning record RPC persistence; invalid text/units/quantities; legacy tree records.

Production preflight inspected schema metadata only: channel table absent; account guard and membership/admin tables present; existing record validator body hash matches migration 006 (788007c05f5bfcace8af1b8ef0bdb64f). Migration history API is empty, so use actual schema, not that empty history, to determine prerequisites. Do not rerun 001–008.

Deployment order: 009_order_contact_channels; 20261224074417_contact_owner_admin; 20261224074549_pruning_area_units; 20261224100628_other_activity_type; then merge the combined release PR and verify Vercel Production. Production verification is limited to schema/privilege metadata and HTTP/static-asset checks, without inserting test records or modifying garden/order data. Auth signup and existing API/RLS paths remain unchanged.

Remaining UAT: signed-in Owner/Admin browser use, mobile activity entry/edit/export, two-device settings conflicts and real PWA update/offline restart. Automated shell simulation passed but is not a real-device test.

Rollback: restore the prior Vercel production deployment for UI problems, but retain validators/readers that understand Other and area fields if users have saved those records. Restore the Super Admin-only channel UPDATE policy with a new migration if permissions must be reduced. Preserve channel table, snapshots and records. Previous production deployment before this release: dpl_HeaeydZkPTwfcXELqsLeM8qwKuQC (commit d3c7e856e00bc6d3ec2e3be410dc73a2453bbb62). No reset, seed or fixture is ever run on production.

## Actual production result

Applied order_contact_channels (009), pruning_area_units and other_activity_type successfully. The contact_owner_admin migration was not executed: Supabase returned `status: expired` / `INVALID_ARGUMENT` for its confirmation twice. No alternate SQL path was used to bypass confirmation. Current UPDATE policy remains Super Admin-only, confirmed through pg_policies. Owner/Admin UI changes are therefore held in draft PR #15/#13.

Merged activity PR #14 and verified Vercel production deployment dpl_EDR21Sqc5yrUfst4AzrfX6e4SvoZ, commit 8b5470b2b8a312ff0c775ba7ff24188649738cdc, READY. https://suanjai.vercel.app/ and /sw.js returned HTTP 200 with Other activity, pruning unit selector and expected shell cache. Production metadata confirms contact RLS enabled, no anonymous SELECT, no authenticated DELETE, and both new record-validation paths installed. No production sample records were written. The disposable local PostgreSQL instance was stopped after verification.

Remaining deployment blocker: resolve the expired Supabase confirmation for contact_owner_admin, then release Owner/Admin UI from the pending PR. Do not claim those roles can configure channels until both are live.
