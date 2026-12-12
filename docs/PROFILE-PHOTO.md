# Self-service profile photos

Users can open **แก้ไขรูปโปรไฟล์** from the account menu, choose an image, preview it, save it, or return to an initial. Names, email, roles and workspace data are unchanged. Active viewers can manage their own photo.

Input accepts JPG, PNG or WebP up to 10 MB. The browser crops the center to a 256×256 JPEG, limited to 60,000 bytes. Image data is not placed in Auth metadata, JWTs, localStorage or garden snapshots. The header changes only after a successful save. Cancel and failed saves preserve the existing photo. Account changes discard pending work and revoke preview URLs.

## Storage and release requirements

New migration `supabase/migrations/005_private_profile_photos.sql` creates the private `suanjai-profile-photos` bucket. Each account uses `<auth.uid()>/avatar.jpg`. Storage policies restrict access to the current active account with workspace membership, including restrictive policies to protect against broader existing policies. Downloads use authenticated requests with no-store. Migration 005 was applied once to Production on 2026-12-13 under the owner request to deploy profile photos. Read-only verification confirmed the bucket is private, JPEG-only, limited to 60,000 bytes, with all three object policies present.

For future environments, apply migration 005 after the existing migrations. Do not rerun migrations 001–004. Verify real upload, download, replacement and deletion with two accounts, cross-account denial, active viewer access, suspension denial, expired-token refresh and missing-bucket errors. Source-level policy tests do not substitute for live RLS tests. Owner authorization was provided in the deployment request. Migrations 001–004 were not rerun.

## Verification

- `npm ci` passed.
- `npm test`: 56 tests passed, including image preparation, private Storage request construction, identity changes, token retry, preview/save/cancel behavior and migration policy guards.
- `npm run build` and `git diff --check` passed.
- Browser test on a local mock Storage harness passed file selection, preview and save; success status appeared. This did not connect to Supabase or modify production.
- Service worker cache bumped to `suanjai-v2.2.4-profile-photo-r2`; private Storage responses remain outside the shell cache. Live offline/update and mobile UAT remain before release. Offline cold launch falls back to initials because private photos are not persisted in shell storage.

## Rollback

Revert the feature frontend and bump the shell cache. Keep the private bucket and ownership policies in place so existing photos remain private. Do not delete user photos or undo earlier migrations as a frontend rollback.

References: [Storage access control](https://supabase.com/docs/guides/storage/security/access-control), [private downloads](https://supabase.com/docs/guides/storage/serving/downloads), [uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads).

## Database verification for this release

The exact migration was executed against an isolated local PostgreSQL 18 instance with representative Auth and Storage schema fixtures, membership RLS and deliberately broad existing Storage policies. Active viewer create/read/update/delete passed; cross-account read/write/delete, anonymous access, suspended-account access and access without membership were denied. The local instance was stopped afterward. No separate hosted Supabase test project was available; live Storage API integration and two-device/photo persistence remain UAT. No production test accounts or photo objects were created.
