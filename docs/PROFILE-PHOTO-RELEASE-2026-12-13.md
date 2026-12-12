# Production profile-photo release

Owner requested deployment of profile photos on 2026-12-13. Target: `pohkla/suanjai` main, Vercel project `suanjai` (`prj_izRX078ZtSNAg5UWWdd0IdwAeMx0`), team `phadungsak`; Supabase project `fygyihwlruszwuveayqn`.

The account menu gains **แก้ไขรูปโปรไฟล์**. Users choose JPG/PNG/WebP, preview a center crop, save a small private JPEG, or restore their initial. Names, passwords, roles and garden snapshots remain unchanged. The image is stored separately from Auth metadata and is not cached in the offline shell. The previous stock correction remains included.

Migration 005 was applied once through the authenticated Supabase SQL Editor. The transaction succeeded. Read-only verification returned `public=false`, `file_size_limit=60000`, `allowed_mime_types=[image/jpeg]`, and all three profile object policies. No migrations 001–004 were rerun; no production photo/test data was inserted.

Verification before release: npm ci, 56/56 tests, npm run build and git diff --check passed. The exact migration also passed an isolated PostgreSQL 18 fixture with active viewer CRUD and denial for cross-account, anonymous, suspended and membership-free access, even with broad existing permissive Storage policies. Browser testing previously confirmed select/preview/save in a local mock harness. Offline shell launch and cache replacement are simulated in the suite; new shell cache is `suanjai-v2.2.4-profile-photo-r2`.

Remaining UAT: real Storage API upload/replacement/deletion and persistence after sign-in on another device, real suspended/viewer API behavior, mobile and installed PWA update. There is no separate hosted test Supabase project in the available organization, so local SQL fixtures and mocked API tests must not be represented as full hosted integration coverage. Do not seed or test against production.

Rollback frontend to deployment `dpl_APrBwjMBDn6c9PKsNAAEXcGJfcxr` (`https://suanjai-j55z0tp30-phadungsak.vercel.app`), commit `bf5b484ee06efcd414c9f5a983970d5b348fa6fc`, if needed. Keep the private bucket and policies so uploaded photos remain protected. Do not delete user photos or undo older migrations. A source rollback must use a fresh shell cache version.
