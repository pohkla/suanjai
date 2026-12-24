# Pruning measurement units

The ตัดแต่งกิ่ง activity now accepts a measurement unit of ต้น, ไร่ or งาน with an optional nonnegative quantity. Area quantities support decimals. The selector defaults to ต้น, and editing restores the stored unit and quantity. Selecting a different unit relabels the entered quantity; it does not convert trees or infer garden coverage.

Legacy records keep detail.trees. Area-based records use detail.areaAmount and detail.areaUnit (rai/ngan), keeping area out of tree counts. Descriptions used by activity/history views show the corresponding Thai unit. CSV preserves existing columns and appends area quantity/unit columns. JSON snapshot version 6, storage keys, pending operations and conflict handling are unchanged. No new role permission is introduced.

Migration 20261224074549_pruning_area_units.sql replaces the existing row validator to validate optional area fields while preserving all previous validation paths and function privileges. It changes no existing record or garden data. Apply on a separate test Supabase project first, after migrations 001–008; do not rerun old migrations. This change is independent of contact-settings migrations and PR #13.

Verification: npm ci; npm test (105/105); npm run build (local). Regression coverage: legacy tree records, rai/ngan form restore and collection, JSON roundtrip, Thai descriptions, invalid units/amounts and ambiguous tree/area data. Shell cache bumped; automated offline launch/update tests pass. Live SQL/RLS validation, browser/mobile create-edit-export UAT and real PWA update/offline launch remain pending. No production database changes or deployment were performed.

Rollback: keep the newer record validator and unit-aware reader so area-based records remain readable; revert only the new entry UI if needed and bump shell cache. Preserve area fields in backups and stored records; never relabel them as trees. Production database operations, merge and deployment require owner approval.

## Other activities

Adds อื่นๆ as a seventh activity category. Records store a required activityName (1–120 characters after trimming) and optional description (up to 2,000 characters). Edit forms restore both fields and escape free text. Shared type metadata and descriptions include Other in lists, filters, search, dashboard counts/charts and exports. CSV appends named fields for Other text; JSON remains v6. Other activities do not create harvest inventory or financial amounts. Existing calendar Other tasks keep their separate workflow.

The new migration 20261224100628_other_activity_type.sql extends the record validator after the pruning-units migration, retaining previous checks and function privileges. No existing data or RLS privileges change. The desktop category grid has seven columns with existing tablet/mobile breakpoints.

Verification: npm ci; npm test (109/109); npm run build (local). Tests cover form collection/restoration, blank and overlong text rejection, escaped textarea content, JSON roundtrip, activity search and CSV output, plus validator source checks. Offline launch/update simulation passes with the new cache version. Live SQL, staging sync in both storage modes, real browser/mobile and PWA UAT remain pending. No production SQL or deployment performed.

Rollback must retain Other-aware reading and validation for existing records. Disable new Other entries if needed, but preserve activityName/description in storage and exports; bump the shell cache on rollback.
