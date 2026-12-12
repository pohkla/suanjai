# Production release: legacy order stock deduction

Owner requested production deployment on 2026-12-13. Production uses `main` in `pohkla/suanjai`, Vercel project `suanjai` (`prj_izRX078ZtSNAg5UWWdd0IdwAeMx0`), team `phadungsak`.

Only the inventory fix is included. Historical sales without a plot now constrain garden/grade and garden-wide availability as well as the named plot balance. Harvest 179 kg minus existing sales 179 kg yields zero available for a new order. Draft rows share these limits and editing releases only the edited order's old allocation. Existing data is not rewritten. No SQL, Auth, RLS or Storage change is included; the unfinished profile-photo feature remains local.

Verification on an archive of the exact staged release tree: npm ci passed, npm test 48/48 passed, npm run build passed. Tests include the reported 179 kg scenario, edit exclusion, multiple plots, unknown historical grades, workspace/garden isolation, cached offline shell launch and cache replacement. Production model URL and service-worker cache are versioned `legacy-stock-r2`.

Remaining UAT: verify the affected account's current snapshot shows zero on the new-order form and correct own-order weight during edits, plus installed-PWA update. No customer data was changed for testing. The client validates the current snapshot; existing revision/conflict protection remains unchanged.

Rollback target before this release: deployment `dpl_GD7CT964g39Eeb2kXZZqBTMCjcbG`, URL `https://suanjai-g87tixrk9-phadungsak.vercel.app`, commit `79464b2fbf639c9be665f7b424f5580d9e9cf405`. Restore that deployment if necessary or revert this PR with a fresh shell cache identifier. Retain all snapshots and pending writes. No database rollback is required.
