-- Preserve legacy calendar tasks: avoid ambiguity with the PL/pgSQL garden variable.
begin;
create or replace function public.suanjai_record_settings_valid(d jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare g jsonb;p jsonb;t jsonb;field text;
begin
 if d->>'version' is distinct from '6' or octet_length(d::text)>3000000 or jsonb_typeof(d->'gardens') is distinct from 'array' or jsonb_array_length(d->'gardens')=0 or jsonb_typeof(d->'tasks') is distinct from 'array' then return false;end if;
 if (select count(*) from jsonb_array_elements(d->'gardens'))<>(select count(distinct value->>'id') from jsonb_array_elements(d->'gardens')) then return false;end if;
 for g in select value from jsonb_array_elements(d->'gardens') loop
  foreach field in array array['id','name','fruit','location'] loop if jsonb_typeof(g->field) is distinct from 'string' then return false;end if;end loop;
  if trim(g->>'id')='' or trim(g->>'name')='' or not g?'area' or g->'area'<>'null'::jsonb and (jsonb_typeof(g->'area') is distinct from 'number' or (g->>'area')::numeric<0) then return false;end if;
  if g?'photo' and (jsonb_typeof(g->'photo') is distinct from 'string' or length(g->>'photo')>100000 or g->>'photo'!~'^data:image/(webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$') then return false;end if;
  if g?'plots' then
   if jsonb_typeof(g->'plots') is distinct from 'array' or jsonb_array_length(g->'plots')=0 or jsonb_array_length(g->'plots')<>(select count(distinct value->>'id') from jsonb_array_elements(g->'plots')) then return false;end if;
   for p in select value from jsonb_array_elements(g->'plots') loop
    if jsonb_typeof(p->'id') is distinct from 'string' or trim(p->>'id')='' or jsonb_typeof(p->'name') is distinct from 'string' or trim(p->>'name')='' or length(p->>'name')>100 or jsonb_typeof(p->'area') is distinct from 'number' or (p->>'area')::numeric<0 then return false;end if;
   end loop;
   if g->'area'='null'::jsonb or abs((g->>'area')::numeric-(select sum((value->>'area')::numeric) from jsonb_array_elements(g->'plots')))>0.000000001 then return false;end if;
  end if;
 end loop;
 if jsonb_array_length(d->'tasks')<>(select count(distinct value->>'id') from jsonb_array_elements(d->'tasks')) then return false;end if;
 for t in select value from jsonb_array_elements(d->'tasks') loop
  foreach field in array array['id','date','gardenId','time','title','plot','notes'] loop if jsonb_typeof(t->field) is distinct from 'string' then return false;end if;end loop;
  if jsonb_typeof(t->'repeat') is distinct from 'number' or jsonb_typeof(t->'lead') is distinct from 'number' or coalesce(t->>'id','')='' or coalesce(t->>'type','') not in ('spray','hormone','fertilizer','prune','water','harvest','other') or coalesce(t->>'status','') not in ('pending','done')
   or coalesce(t->>'repeat','') not in ('0','1','7','14','30') or coalesce(t->>'lead','') not in ('0','1','3','7') or t->>'date'!~'^\d{4}-\d{2}-\d{2}$' or (t->>'date')::date::text<>t->>'date'
   or (t->>'time'<>'' and t->>'time'!~'^([01]\d|2[0-3]):[0-5]\d$') or not exists(select 1 from jsonb_array_elements(d->'gardens') garden_row where garden_row->>'id'=t->>'gardenId') then return false;end if;
 end loop;
 return true;
exception when others then return false;
end$$;
revoke all on function public.suanjai_record_settings_valid(jsonb) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;

