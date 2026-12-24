-- Allow Other activities; retain pruning area and all previous row checks.
begin;
create or replace function public.suanjai_record_valid(k text,d jsonb,settings jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare x jsonb; items jsonb; total numeric; price numeric; field text;
begin
 if octet_length(d::text)>3000000 or jsonb_typeof(d) is distinct from 'object' or jsonb_typeof(d->'id') is distinct from 'string' or jsonb_typeof(d->'date') is distinct from 'string' or jsonb_typeof(d->'gardenId') is distinct from 'string' or coalesce(d->>'id','')='' or length(d->>'id')>128 or coalesce(d->>'date','')!~'^\d{4}-\d{2}-\d{2}$' or (d->>'date')::date::text<>d->>'date'
 or not exists(select 1 from jsonb_array_elements(settings->'gardens') g where g->>'id'=d->>'gardenId') then return false;end if;
 if k='records' then
  if coalesce(d->>'type','') not in ('spray','hormone','fertilizer','prune','water','harvest','other') or jsonb_typeof(d->'detail') is distinct from 'object' then return false;end if;
  if d->>'type' in ('spray','hormone','fertilizer') then
   items=coalesce(d->'detail'->'ingredients',case when d->>'type'='fertilizer' then jsonb_build_array(jsonb_build_object('name',d->'detail'->>'formula','amount',d->'detail'->'quantity','unit','กก.')) else jsonb_build_array(jsonb_build_object('name',d->'detail'->>'product','amount',d->'detail'->'amount','unit',d->'detail'->>'unit')) end);
   if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items)=0 then return false;end if;
   for x in select value from jsonb_array_elements(items) loop
    if jsonb_typeof(x->'name') is distinct from 'string' or jsonb_typeof(x->'unit') is distinct from 'string' or coalesce(trim(x->>'name'),'')='' or coalesce(trim(x->>'unit'),'')='' then return false;end if;
    if d->>'type'='fertilizer' then
     if coalesce(x->'amount','null'::jsonb)<>'null'::jsonb and (jsonb_typeof(x->'amount') is distinct from 'number' or (x->>'amount')::numeric<0) then return false;end if;
    elsif jsonb_typeof(x->'amount') is distinct from 'number' or (x->>'amount')::numeric<=0 then return false;end if;
   end loop;
   if d->>'type'<>'fertilizer' and (jsonb_typeof(d->'detail'->'waterVolume') is distinct from 'number' or (d->'detail'->>'waterVolume')::numeric<=0) then return false;end if;
  end if;
  foreach field in array array['trees','minutes','liters'] loop
   if d->'detail'?field and d->'detail'->field<>'null'::jsonb and (jsonb_typeof(d->'detail'->field) is distinct from 'number' or (d->'detail'->>field)::numeric<0) then return false;end if;
  end loop;
  if d->>'type'='other' then
   if jsonb_typeof(d->'detail'->'activityName') is distinct from 'string' or trim(d->'detail'->>'activityName')='' or length(d->'detail'->>'activityName')>120 then return false;end if;
   if d->'detail'?'description' and (jsonb_typeof(d->'detail'->'description') is distinct from 'string' or length(d->'detail'->>'description')>2000) then return false;end if;
  end if;
  if d->>'type'='prune' then
   if d->'detail'?'areaUnit' then
    if coalesce(d->'detail'->>'areaUnit','') not in ('rai','ngan') or coalesce(d->'detail'->'trees','null'::jsonb)<>'null'::jsonb then return false;end if;
    if d->'detail'?'areaAmount' and d->'detail'->'areaAmount'<>'null'::jsonb and (jsonb_typeof(d->'detail'->'areaAmount') is distinct from 'number' or (d->'detail'->>'areaAmount')::numeric<0) then return false;end if;
   elsif d->'detail'?'areaAmount' then return false;
   end if;
  end if;
  if d->>'type'='harvest' then
   if jsonb_typeof(d->'detail'->'items') is distinct from 'array' or jsonb_array_length(d->'detail'->'items')=0 then return false;end if;
   for x in select value from jsonb_array_elements(d->'detail'->'items') loop
    if coalesce(x->>'group','') not in ('เบอร์ช่อ','เบอร์รอง') or jsonb_typeof(x->'weight') is distinct from 'number' or (x->>'weight')::numeric<=0 then return false;end if;
   end loop;
  end if;
 elsif k='deliveries' then
  if jsonb_typeof(d->'name') is distinct from 'string' or coalesce(trim(d->>'name'),'')='' or length(d->>'name')>120 or jsonb_typeof(d->'weight') is distinct from 'number' or (d->>'weight')::numeric<=0 then return false;end if;
  foreach field in array array['pricePerKg','discount','paidAmount'] loop
   if d?field and d->field<>'null'::jsonb and jsonb_typeof(d->field) is distinct from 'number' then return false;end if;
  end loop;
  price=(d->>'pricePerKg')::numeric;
  if price is null then return coalesce((d->>'discount')::numeric,0)=0 and coalesce((d->>'paidAmount')::numeric,0)=0 and not d?'orderItems';end if;
  total=(d->>'weight')::numeric*price-coalesce((d->>'discount')::numeric,0);
  if price<0 or coalesce((d->>'discount')::numeric,0)<0 or coalesce((d->>'paidAmount')::numeric,0)<0 or total<0 or coalesce((d->>'paidAmount')::numeric,0)>total+0.000001 then return false;end if;
  if d?'orderItems' then
   if jsonb_typeof(d->'orderItems') is distinct from 'array' or jsonb_array_length(d->'orderItems')=0 then return false;end if;
   for x in select value from jsonb_array_elements(d->'orderItems') loop
    if coalesce(x->>'group','') not in ('เบอร์ช่อ','เบอร์รอง','คัดพิเศษ','เกรดปกติ') or jsonb_typeof(x->'weight') is distinct from 'number' or (x->>'weight')::numeric<=0 or jsonb_typeof(x->'pricePerKg') is distinct from 'number' or (x->>'pricePerKg')::numeric<0 or not exists(select 1 from jsonb_array_elements(settings->'gardens') g where g->>'id'=coalesce(x->>'gardenId',d->>'gardenId')) then return false;end if;
   end loop;
   if abs((select sum((value->>'weight')::numeric) from jsonb_array_elements(d->'orderItems'))-(d->>'weight')::numeric)>0.000001
   or abs((select sum((value->>'weight')::numeric*(value->>'pricePerKg')::numeric) from jsonb_array_elements(d->'orderItems'))-(d->>'weight')::numeric*price)>0.000001 then return false;end if;
  end if;
 elsif k='expenses' then
  if jsonb_typeof(d->'item') is distinct from 'string' or coalesce(trim(d->>'item'),'')='' or length(d->>'item')>160 or jsonb_typeof(d->'amount') is distinct from 'number' or (d->>'amount')::numeric<=0 or coalesce(d->>'category','') not in ('electricity','equipment','agri','labor','transport','other') then return false;end if;
  foreach field in array array['quantity','unitPrice'] loop
   if d?field and d->field<>'null'::jsonb and (jsonb_typeof(d->field) is distinct from 'number' or (d->>field)::numeric<0) then return false;end if;
  end loop;
 else return false;
 end if;
 return true;
exception when others then return false;
end$$;
notify pgrst,'reload schema';
commit;
