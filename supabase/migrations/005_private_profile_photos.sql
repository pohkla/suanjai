-- Add only after 004. Does not rewrite Auth users or workspace snapshots.
-- Apply to a separate test project first. Production requires owner approval.
begin;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('suanjai-profile-photos','suanjai-profile-photos',false,60000,array['image/jpeg']);

-- All active workspace roles, including viewers, may manage their own photo.
-- Neither the path nor the permission depends on client-editable user metadata.
create function public.suanjai_own_profile_photo(p_name text) returns boolean
language sql stable security invoker set search_path='' as $$
 select p_name = auth.uid()::text || '/avatar.jpg'
   and public.suanjai_account_active()
   and exists(select 1 from public.suanjai_workspace_memberships m where m.user_id=auth.uid())
$$;
revoke all on function public.suanjai_own_profile_photo(text) from public,anon;
grant execute on function public.suanjai_own_profile_photo(text) to authenticated;

-- Restrictive guard prevents unrelated permissive Storage policies from
-- granting access to another user's photo or to a suspended account.
-- Other buckets retain their existing policy behavior.
create policy suanjai_profile_photo_guard on storage.objects
as restrictive for all to authenticated
using (bucket_id <> 'suanjai-profile-photos' or public.suanjai_own_profile_photo(name))
with check (bucket_id <> 'suanjai-profile-photos' or public.suanjai_own_profile_photo(name));

create policy suanjai_profile_photo_owner on storage.objects
for all to authenticated
using (bucket_id = 'suanjai-profile-photos' and public.suanjai_own_profile_photo(name))
with check (bucket_id = 'suanjai-profile-photos' and public.suanjai_own_profile_photo(name));

-- Even an existing broad anonymous policy cannot expose this private bucket.
create policy suanjai_profile_photo_no_anonymous on storage.objects
as restrictive for all to anon
using (bucket_id <> 'suanjai-profile-photos')
with check (bucket_id <> 'suanjai-profile-photos');

commit;
