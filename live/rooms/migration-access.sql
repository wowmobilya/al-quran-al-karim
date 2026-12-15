-- Apply after migration-accounts.sql. The Edge verifies the account and
-- listener/owner keys first. Never expose this RPC or these tables to a client.
create table if not exists tilawa.account_access (
  account_id text collate "C" primary key references tilawa.accounts(id),
  blocked boolean not null default false,
  deleted boolean not null default false,
  last_ip inet,
  device text,
  last_seen timestamptz
);
create table if not exists tilawa.room_access (
  channel_id text collate "C" primary key check(channel_id ~ '^d18f0[0-9a-f]{27}$'),
  account_id text collate "C" references tilawa.accounts(id),
  closed boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table tilawa.account_access enable row level security;
alter table tilawa.room_access enable row level security;
revoke all on tilawa.account_access,tilawa.room_access from public,anon,authenticated,service_role;
create index if not exists tilawa_rooms_by_account on tilawa.room_access(account_id);
-- Keep only the link needed to cancel an outstanding application on a ban.
-- This table is already purged on request expiration and room deletion.
alter table tilawa.room_requests add column if not exists applicant text collate "C" references tilawa.accounts(id);
create index if not exists tilawa_pending_by_account on tilawa.room_requests(applicant);
insert into tilawa.account_access(account_id) select id from tilawa.accounts on conflict do nothing;
insert into tilawa.room_access(channel_id,account_id)
  select channel_id,account_id from tilawa.host_sessions where expires>now() on conflict do nothing;

create or replace function tilawa.cancel_access() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='account_access' then
    delete from tilawa.room_requests where applicant=new.account_id;
    delete from tilawa.host_sessions where account_id=new.account_id;
  else
    delete from tilawa.room_requests where channel_id=new.channel_id;
    delete from tilawa.host_sessions where channel_id=new.channel_id;
  end if;
  return new;
end;
$$;
revoke all on function tilawa.cancel_access() from public,anon,authenticated,service_role;
create or replace trigger tilawa_account_cancel after insert or update of blocked,deleted on tilawa.account_access
  for each row when(new.blocked or new.deleted) execute function tilawa.cancel_access();
create or replace trigger tilawa_room_cancel after insert or update of closed on tilawa.room_access
  for each row when(new.closed) execute function tilawa.cancel_access();
-- Older deployments cannot create unsigned-account requests. This trigger
-- reuses the existing guard against legacy service-role writes.
create or replace trigger tilawa_account_request before insert on tilawa.room_requests
  for each row execute function tilawa.require_host();

create or replace function tilawa.room_open(room_id text)
returns boolean language sql stable security invoker set search_path='' as $$
  select not exists (
    select from tilawa.room_access r
    left join tilawa.accounts a on a.id=r.account_id
    left join tilawa.account_access b on b.account_id=r.account_id
    where r.channel_id=room_id and (r.closed or b.deleted or b.blocked
      or (r.account_id is not null and a.state is distinct from 'approved'))
  );
$$;
revoke all on function tilawa.room_open(text) from public,anon,authenticated,service_role;

create or replace function public.tilawa_teacher(room_id text)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('role',(
    select a.role from tilawa.host_sessions h join tilawa.accounts a on a.id=h.account_id
      join tilawa.room_access r on r.channel_id=h.channel_id and r.account_id=a.id
      where h.channel_id=room_id and h.expires>now() and a.revision=h.revision and a.state='approved'
        and tilawa.room_open(room_id)
        and not exists(select from tilawa.rooms where id=room_id and token_digest is null)
  ));
$$;
revoke all on function public.tilawa_teacher(text) from public,anon,authenticated;
grant execute on function public.tilawa_teacher(text) to service_role;

-- Hide closed rooms and suspended hosts from the existing public directory.
create or replace function public.tilawa_catalog_cards(after_id text)
returns table(id text,title text,photo text) language sql stable security definer set search_path='' as $$
  select c.id,c.title,p.revision from tilawa.channels c
    left join tilawa.channel_photos p on p.channel_id=c.id
    left join tilawa.rooms r on r.id=c.id
   where c.title is not null and c.id>after_id and (r.id is null or r.token_digest is not null)
     and tilawa.room_open(c.id)
   order by c.id limit 101;
$$;
revoke all on function public.tilawa_catalog_cards(text) from public,anon,authenticated;
grant execute on function public.tilawa_catalog_cards(text) to service_role;

create or replace function public.tilawa_channel_photo(room_id text,requested_revision text)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('image',(
    select replace(encode(p.image,'base64'),E'\n','') from tilawa.channel_photos p
      join tilawa.channels c on c.id=p.channel_id
      left join tilawa.rooms r on r.id=c.id
     where c.id=room_id and c.title is not null and p.revision=requested_revision
       and (r.id is null or r.token_digest is not null) and tilawa.room_open(room_id)
  ));
$$;
revoke all on function public.tilawa_channel_photo(text,text) from public,anon,authenticated;
grant execute on function public.tilawa_channel_photo(text,text) to service_role;

-- Old unguarded RPCs remain private helpers for this transaction.
revoke all on function public.tilawa_account(text,text,bigint,text,text) from service_role;
revoke all on function public.tilawa_authorized_room(text,text,text,bigint,text,text,text,text,text) from service_role;
create or replace function public.tilawa_access(
  op text,account_id text,signed_at bigint,room_id text default null,actor text default null,
  label text default null,requested_role text default null,device_label text default null,
  capability_hash text default null,photo_base64 text default null,photo_revision text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  ms bigint := floor(extract(epoch from now())*1000)::bigint;
  flags tilawa.account_access;
  channel tilawa.room_access;
  result jsonb;
  actual_id text:=account_id;
  decision text;
begin
  if op is null or op not in ('account-set','account-get','host','publish','register','join','request')
     or account_id is null or account_id !~ '^d18f0[0-9a-f]{27}$' then return '{"status":"invalid"}'; end if;
  if signed_at is null or signed_at not between ms-120000 and ms+30000 then return '{"status":"clock"}'; end if;
  if op='account-set' then perform pg_advisory_xact_lock(17426354,113085); end if;
  -- Hold the ban flag until the protected write finishes. Concurrent checks
  -- may share this lock; profile touches lock exclusively before updating.
  if op in ('account-set','account-get') then
    select * into flags from tilawa.account_access f where f.account_id=actual_id for update;
  else
    select * into flags from tilawa.account_access f where f.account_id=actual_id for share;
  end if;
  if flags.deleted then return '{"status":"deleted"}'; end if;
  if flags.blocked then return '{"status":"blocked"}'; end if;
  if op in ('account-set','account-get') then
    result:=public.tilawa_account(op,account_id,signed_at,label,requested_role);
    if result->>'status'='ok' and result->>'state'<>'none' then
      -- The verified platform does not supply a trusted client IP here.
      -- Never turn arbitrary forwarding headers into verified IP evidence.
      insert into tilawa.account_access as f(account_id,device,last_seen)
      values(actual_id,case when char_length(device_label)<=64 and device_label !~ '[[:cntrl:]<>]' then device_label end,now())
      on conflict on constraint account_access_pkey do update
        set device=excluded.device,last_seen=excluded.last_seen
        where f.last_seen is null or f.last_seen<now()-interval '1 minute' or f.device is distinct from excluded.device;
    end if;
    return result;
  end if;
  if flags.account_id is null then return '{"status":"forbidden"}'; end if;
  if room_id is null or room_id !~ '^d18f0[0-9a-f]{27}$' then return '{"status":"invalid"}'; end if;
  if op in ('join','request') then
    perform 1 from tilawa.room_access r where r.channel_id=room_id for share;
    if not tilawa.room_open(room_id) then return '{"status":"closed"}'; end if;
    if op='join' then
      if exists(select from tilawa.rooms where id=room_id and token_digest is null) then return '{"status":"closed"}'; end if;
      return '{"status":"ok"}'::jsonb || public.tilawa_teacher(room_id);
    end if;
    result:=public.tilawa_rooms('request',room_id,actor,label,signed_at,'{}'::text[]);
    if result->>'status'='ok' then
      update tilawa.room_requests q set applicant=actual_id
        where q.channel_id=room_id and q.pub=actor and q.applicant is null;
      if exists(select from tilawa.room_requests q where q.channel_id=room_id and q.pub=actor
        and q.applicant<>actual_id) then return '{"status":"forbidden"}'; end if;
    end if;
    return result;
  end if;
  -- The same account owns future leases for this channel. An administrator
  -- can close even a temporary session; no later publish may silently reopen it.
  perform pg_advisory_xact_lock(17426355,hashtext(room_id));
  select * into channel from tilawa.room_access r where r.channel_id=room_id for update;
  if channel.closed then return '{"status":"closed"}'; end if;
  if channel.account_id<>actual_id then return '{"status":"forbidden"}'; end if;
  result:=public.tilawa_authorized_room(op,room_id,actor,signed_at,account_id,label,capability_hash,photo_base64,photo_revision);
  if result->>'status'='ok' then
    insert into tilawa.room_access as r(channel_id,account_id) values(room_id,actual_id)
      on conflict(channel_id) do update set account_id=actual_id,updated_at=now()
      where not r.closed and (r.account_id is null or r.account_id=actual_id);
    if not found then raise insufficient_privilege using message='Channel state changed'; end if;
  end if;
  return result;
end;
$$;
revoke all on function public.tilawa_access(text,text,bigint,text,text,text,text,text,text,text,text)
  from public,anon,authenticated;
grant execute on function public.tilawa_access(text,text,bigint,text,text,text,text,text,text,text,text) to service_role;
