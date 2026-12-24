# Order contact channels

- Add LINE (`line`) alongside Facebook, phone and Walk in. Existing identifiers and order values remain valid.
- Under จัดการข้อมูล, active Super Admins can set the ordered list of channels, one label per line (1–30 unique names, 60 characters each). This list is shared across the system. Removing a name disables it for new selections; existing orders retain that value when edited. Renaming a custom label creates a new choice and preserves the old value in historical orders.
- Migration 009 adds a separate configuration table with active-account read access, Super Admin-only updates, validation and revision checks. No workspace snapshots, pending writes or old imports are modified. Configuration is separate from workspace JSON exports.
- Loading failures retain default choices including LINE and the current order value. Custom choices require an online settings load after launch. Offline settings edits are not queued.

Verification: npm ci, npm test (98/98), npm run build (local mode). Automated service-worker simulation checks install assets, old-cache removal, offline navigation fallback and exclusion of external API requests. These checks do not replace real browser/PWA testing or live SQL/RLS verification.

Before release: apply only migration 009 to a separate test Supabase project; verify active Super Admin update success; Owner/Admin/Member/Viewer direct PATCH rejection; suspended and anonymous read/write rejection; invalid/duplicate names rejection; concurrent revision conflict; orders with LINE and custom channels in both snapshot and row modes; two browsers sharing settings; real PWA offline launch/update. No production database operations or deployment were performed.

Rollback: revert the application commit and bump the shell cache again. Leave migration 009 and its configuration in place. Preserve order values `line` and `custom:*` in validation when rolling back UI so new orders remain readable. Do not restore an older validator that rejects these values. Production merge/deployment requires owner approval.
## Full-payment checkbox

The order payment field now includes ชำระทั้งหมด and the current net amount. Checking fills the exact existing net total and makes the amount read-only; product/price/discount edits update it. Unchecking restores the prior manual amount. Existing fully paid positive-value orders reopen checked. Unpriced legacy orders and negative/non-finite totals disable the choice. Zero-net orders support the choice. The form saves the existing paidAmount field; no new payment schema or accounting formula is introduced. The payment input accepts fractional totals to preserve the current calculation rather than introduce rounding differences.

Verification: npm ci, npm test (102/102), npm run build (local); regression checks cover manual restoration, discount changes, zero/fractional totals and invalid/unpriced legacy orders. Service worker version updated; offline/update simulation passes. Remaining UAT: real browser desktop/mobile, create/edit/reopen orders, item add/remove, partial payments and PWA update/offline launch. No production deployment. Rollback this payment commit and bump the shell cache; persisted paidAmount values remain compatible.
