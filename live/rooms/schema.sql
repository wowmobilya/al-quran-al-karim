-- Requires live/catalog/schema.sql. Only the signature-checking edge function
-- may call the RPC. No titles, media, student photographs or raw poll tokens.
create table tilawa.rooms (
  id text collate "C" primary key check (id ~ '^d18f0[0-9a-f]{27}$'),
  token_digest text collate "C" check (token_digest ~ '^[a-f0-9]{64}$'),
  changed bigint not null,
  created_at timestamptz not null default now()
);
-- No FK to rooms: existing published channels can receive requests even
-- before their owner registers a background notification capability.
create table tilawa.room_requests (
  channel_id text collate "C" not null check (channel_id ~ '^d18f0[0-9a-f]{27}$'),
  pub text collate "C" not null check (pub ~ '^04[0-9a-f]{128}$'),
  nickname text not null check (char_length(nickname) between 1 and 32 and nickname !~ '[[:cntrl:]]'),
  state text not null default 'pending' check (state in ('pending','approved','denied')),
  stamp bigint not null,
  decision bigint,
  expires bigint not null,
  primary key(channel_id,pub)
);
create index rooms_created_at on tilawa.rooms(created_at);
create index rooms_notifications on tilawa.rooms(token_digest) where token_digest is not null;
create index rooms_deleted on tilawa.rooms(changed) where token_digest is null;
create index room_requests_expiry on tilawa.room_requests(expires);
create index room_requests_stamp on tilawa.room_requests(stamp);
alter table tilawa.rooms enable row level security;
alter table tilawa.room_requests enable row level security;
revoke all on tilawa.rooms,tilawa.room_requests from public,anon,authenticated;
grant select,insert,update,delete on tilawa.rooms,tilawa.room_requests to service_role;

create function public.tilawa_rooms(op text,room_id text,actor text,payload text,signed_at bigint,hashes text[])
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  ms bigint := floor(extract(epoch from now())*1000)::bigint;
  previous tilawa.rooms;
  entry tilawa.room_requests;
  result_state text;
  ok constant jsonb := '{"status":"ok"}';
begin
  if op='poll' then
    if coalesce(cardinality(hashes),0) not between 1 and 30 then return '{"status":"invalid"}'; end if;
    return jsonb_build_object('status','ok','stamp',coalesce((
      select max(q.stamp) from tilawa.rooms r join tilawa.room_requests q on q.channel_id=r.id
       where r.token_digest=any(hashes) and q.state='pending' and q.expires>ms
    ),0));
  end if;
  if signed_at is null or signed_at not between ms-120000 and ms+30000 then return '{"status":"clock"}'; end if;
  if room_id is null or actor is null or payload is null or room_id !~ '^d18f0[0-9a-f]{27}$'
     or actor !~ '^04[0-9a-f]{128}$' then return '{"status":"invalid"}'; end if;

  -- Serialize mutations only. Keep reads, including large batches of polls,
  -- lock-free. Housekeeping runs on writes and expiry is enforced on all reads.
  if op in ('register','delete','request','decide') then
    perform pg_advisory_xact_lock(17426354,113083);
    delete from tilawa.room_requests where expires<=ms;
    delete from tilawa.rooms r where token_digest is null and changed < ms-180000
      and not exists (select from tilawa.channels c where c.id=r.id and c.title is not null);
  end if;
  select * into previous from tilawa.rooms where id=room_id;
  if op in ('register','delete') then
    if (op='register' and payload !~ '^[a-f0-9]{64}$') or (op='delete' and payload<>'') then
      return '{"status":"invalid"}';
    end if;
    if previous.id is not null then
      if previous.changed>signed_at then return '{"status":"stale"}'; end if;
      if previous.changed=signed_at then
        if previous.token_digest is not distinct from nullif(payload,'') then return ok; end if;
        return '{"status":"stale"}';
      end if;
    elsif (select count(*) from tilawa.rooms where created_at>now()-interval '1 hour')>=200
       or (select count(*) from tilawa.rooms)>=10000 then
      return '{"status":"slow"}';
    end if;
    insert into tilawa.rooms(id,token_digest,changed) values(room_id,nullif(payload,''),signed_at)
      on conflict(id) do update set token_digest=excluded.token_digest,changed=excluded.changed;
    if op='delete' then delete from tilawa.room_requests where channel_id=room_id; end if;
    return ok;
  end if;
  if previous.token_digest is null and (previous.id is not null or not exists (
    select from tilawa.channels c where c.id=room_id and c.title is not null
  )) then return '{"status":"missing"}'; end if;
  if op='inbox' then
    return jsonb_build_object('status','ok','items',coalesce((
      select jsonb_agg(jsonb_build_object('pub',q.pub,'name',q.nickname) order by q.stamp,q.pub)
      from tilawa.room_requests q where q.channel_id=room_id and q.state='pending' and q.expires>ms
    ),'[]'::jsonb));
  end if;
  if op='decide' then
    if payload !~ '^(approve|deny):04[0-9a-f]{128}$' then return '{"status":"invalid"}'; end if;
    result_state := case split_part(payload,':',1) when 'approve' then 'approved' else 'denied' end;
    select * into entry from tilawa.room_requests where channel_id=room_id and pub=split_part(payload,':',2);
    if not found then return '{"status":"missing"}'; end if;
    if entry.decision is not null and signed_at<=entry.decision then
      if signed_at=entry.decision and result_state=entry.state then return ok; end if;
      return '{"status":"stale"}';
    end if;
    update tilawa.room_requests set state=result_state,decision=signed_at
      where channel_id=room_id and pub=entry.pub;
    return ok;
  end if;
  if op in ('status','request') then
    select * into entry from tilawa.room_requests where channel_id=room_id and pub=actor and expires>ms;
    if found or op='status' then return ok || jsonb_build_object('state',coalesce(entry.state,'none')); end if;
    -- Retries never refresh a timestamp, duplicate a notification or undo a denial.
    if (select count(*) from tilawa.room_requests where channel_id=room_id)>=100
       or (select count(*) from tilawa.room_requests where channel_id=room_id and stamp>ms-60000)>=20
       or (select count(*) from tilawa.room_requests where stamp>ms-3600000)>=1500
       or (select count(*) from tilawa.room_requests)>=25000 then return '{"status":"slow"}'; end if;
    insert into tilawa.room_requests(channel_id,pub,nickname,stamp,expires)
      values(room_id,actor,payload,ms,ms+604800000);
    return ok || '{"state":"pending"}'::jsonb;
  end if;
  return '{"status":"invalid"}';
end;
$$;
revoke all on function public.tilawa_rooms(text,text,text,text,bigint,text[]) from public,anon,authenticated;
grant execute on function public.tilawa_rooms(text,text,text,text,bigint,text[]) to service_role;
