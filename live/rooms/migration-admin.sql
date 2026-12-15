-- Apply after migration-accounts.sql on the authorized project only. The caller's
-- identity and session come from the JWT validated by PostgREST. No identity,
-- workspace, elevated key or arbitrary SQL is accepted from the dashboard.
create table if not exists tilawa.account_reviews (
  account_id text not null references tilawa.accounts(id),
  revision bigint not null,
  actor uuid not null,
  decision text not null check (decision in ('approve','deny','revoke')),
  reviewed_at timestamptz not null default now(),
  primary key (account_id,revision)
);
alter table tilawa.account_reviews enable row level security;
revoke all on tilawa.account_reviews from public,anon,authenticated,service_role;

create or replace function public.tilawa_admin_review(action text,payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  founder uuid := auth.uid();
  session_id uuid := (auth.jwt()->>'session_id')::uuid;
  op text := payload->>'op';
  key_id text := payload->>'id';
  filter_state text := payload->>'state';
  page_after timestamptz;
  rows_json jsonb;
  result jsonb;
begin
  if founder is null or session_id is null then
    raise insufficient_privilege using message='ACCESS_DENIED';
  end if;
  perform public.wow_platform_require(founder,session_id);
  if action is distinct from 'platform.tilawaReview' or jsonb_typeof(payload) is distinct from 'object'
    or op is null then return '{"ok":false}'; end if;
  if op='list' then
    if filter_state is null or filter_state not in ('pending','approved')
      or payload-array['op','state','id','at']<>'{}'::jsonb then return '{"ok":false}'; end if;
    if payload ? 'at' or payload ? 'id' then
      if key_id is null or key_id !~ '^d18f0[0-9a-f]{27}$'
        or coalesce(payload->>'at','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]{8,15}([+-][0-9]{2}:[0-9]{2}|Z)$'
        then return '{"ok":false}'; end if;
      begin
        page_after := (payload->>'at')::timestamptz;
      exception when invalid_datetime_format or datetime_field_overflow then
        return '{"ok":false}';
      end;
    end if;
    -- Take one extra record to know whether a next page exists. Never return
    -- student records, keys, device information, room or contact details.
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',a.id,'name',a.display_name,'role',a.role,'revision',a.revision::text,'at',a.updated_at
    ) order by a.updated_at,a.id),'[]'::jsonb) into rows_json
    from (
      select id,display_name,role,revision,updated_at from tilawa.accounts
      where state=filter_state and role in ('teacher','sheikh')
        and (page_after is null or (updated_at,id)>(page_after,key_id))
      order by updated_at,id limit 21
    ) a;
    return jsonb_build_object('ok',true,'items',rows_json-20,'more',jsonb_array_length(rows_json)>20);
  end if;
  if op not in ('approve','deny','revoke') or key_id is null or key_id !~ '^d18f0[0-9a-f]{27}$'
    or payload-array['op','id','revision']<>'{}'::jsonb
    or coalesce(payload->>'revision','') !~ '^[1-9][0-9]{0,17}$' then return '{"ok":false}'; end if;
  result := tilawa.review_account(key_id,(payload->>'revision')::bigint,op);
  if result->>'status'='ok' then
    insert into tilawa.account_reviews(account_id,revision,actor,decision)
      values (key_id,(result->>'revision')::bigint,founder,op);
  end if;
  return jsonb_build_object('ok',true,'status',result->>'status');
end;
$$;
revoke all on function public.tilawa_admin_review(text,jsonb) from public,anon,authenticated,service_role;
-- Internal only. The separately deployed founder dashboard RPC checks access
-- and account restrictions before delegating. Never restore the legacy grant.
