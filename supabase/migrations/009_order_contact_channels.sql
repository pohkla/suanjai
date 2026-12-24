-- Apply only to a separate test project first. No existing snapshots are changed.
begin;
create function public.suanjai_contact_names_valid(names jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
begin
 if jsonb_typeof(names) is distinct from 'array' then return false;end if;
 if jsonb_array_length(names) not between 1 and 30 then return false;end if;
 if exists(select 1 from jsonb_array_elements(names) n where jsonb_typeof(n)<>'string' or length(n#>>'{}') not between 1 and 60 or trim(n#>>'{}')<>(n#>>'{}') or (n#>>'{}') ~ E'[\\n\\r]') then return false;end if;
 return (select count(distinct n) from jsonb_array_elements(names) n)=jsonb_array_length(names);
end$$;
create table public.suanjai_contact_channels (
 id integer primary key check(id=1),
 revision bigint not null default 1 check(revision>0),
 names jsonb not null check(public.suanjai_contact_names_valid(names))
);
insert into public.suanjai_contact_channels(id,names) values(1,'["Facebook","LINE","โทรศัพท์","Walk in"]');
alter table public.suanjai_contact_channels enable row level security;
revoke all on public.suanjai_contact_channels from public,anon,authenticated;
grant select on public.suanjai_contact_channels to authenticated;
grant update(names,revision) on public.suanjai_contact_channels to authenticated;
create policy contact_channels_read on public.suanjai_contact_channels for select to authenticated using(public.suanjai_account_active());
create policy contact_channels_admin_update on public.suanjai_contact_channels for update to authenticated
 using(public.suanjai_account_active() and exists(select 1 from public.suanjai_platform_admins where user_id=(select auth.uid())))
 with check(public.suanjai_account_active() and exists(select 1 from public.suanjai_platform_admins where user_id=(select auth.uid())));
create function public.suanjai_contact_revision() returns trigger language plpgsql set search_path='' as $$
begin
 if new.revision<>old.revision+1 then raise exception 'Invalid contact settings revision';end if;
 return new;
end$$;
create trigger contact_revision before update on public.suanjai_contact_channels for each row execute function public.suanjai_contact_revision();
revoke all on function public.suanjai_contact_names_valid(jsonb),public.suanjai_contact_revision() from public,anon,authenticated;
grant execute on function public.suanjai_contact_names_valid(jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
