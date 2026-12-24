-- Requires 009_order_contact_channels.sql. Shared configuration stays system-wide.
begin;
drop policy contact_channels_admin_update on public.suanjai_contact_channels;
create policy contact_channels_admin_update on public.suanjai_contact_channels
for update to authenticated
using (
 public.suanjai_account_active() and (
  exists(select 1 from public.suanjai_platform_admins where user_id=(select auth.uid()))
  or exists(select 1 from public.suanjai_workspace_memberships where user_id=(select auth.uid()) and role in ('owner','admin'))
 )
)
with check (
 public.suanjai_account_active() and (
  exists(select 1 from public.suanjai_platform_admins where user_id=(select auth.uid()))
  or exists(select 1 from public.suanjai_workspace_memberships where user_id=(select auth.uid()) and role in ('owner','admin'))
 )
);
notify pgrst,'reload schema';
commit;
