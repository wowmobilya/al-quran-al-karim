-- Apply after migration-auto-publish.sql. Accounts are bound to a separate
-- signing key. No user-submitted role is a grant. The app cannot perform
-- reviews. The account table and the review operation are operator-only.
create table if not exists tilawa.accounts (
  id text collate "C" primary key check (id ~ '^d18f0[0-9a-f]{27}$'),
  display_name text not null check (char_length(display_name) between 1 and 24),
  role text not null check (role in ('student','teacher','sheikh')),
  state text not null check (
    (role='student' and state='student') or
    (role in ('teacher','sheikh') and state in ('pending','approved','denied'))
  ),
  revision bigint not null default 1 check (revision>0),
  changed bigint not null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists tilawa_accounts_review on tilawa.accounts(state,updated_at,id);
create index if not exists tilawa_accounts_created on tilawa.accounts(created_at);
alter table tilawa.accounts enable row level security;
revoke all on tilawa.accounts from public,anon,authenticated,service_role;

-- A room badge describes the currently attested host, never a permanent
-- property of an invitation. Temporary sessions do not create a listing.
create table if not exists tilawa.host_sessions (
  channel_id text collate "C" primary key check (channel_id ~ '^d18f0[0-9a-f]{27}$'),
  account_id text collate "C" not null references tilawa.accounts(id) on delete cascade,
  revision bigint not null,
  issued bigint not null,
  expires timestamptz not null
);
create index if not exists tilawa_host_expiry on tilawa.host_sessions(expires);
create index if not exists tilawa_host_account on tilawa.host_sessions(account_id);
alter table tilawa.host_sessions enable row level security;
revoke all on tilawa.host_sessions from public,anon,authenticated,service_role;

create or replace function tilawa.review_account(account_id text,expected_revision bigint,decision text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare item tilawa.accounts;
begin
  if decision is null or decision not in ('approve','deny','revoke') or expected_revision is null then
    return '{"status":"invalid"}';
  end if;
  select * into item from tilawa.accounts where id=account_id for update;
  if not found then return '{"status":"missing"}'; end if;
  if item.revision<>expected_revision or item.role not in ('teacher','sheikh')
     or (case when decision='revoke' then item.state<>'approved' else item.state<>'pending' end) then
    return '{"status":"stale"}';
  end if;
  update tilawa.accounts
    set state=case when decision='approve' then 'approved' else 'denied' end,
        revision=revision+1,updated_at=now()
    where id=account_id returning * into item;
  return jsonb_build_object('status','ok','state',item.state,'revision',item.revision);
end;
$$;
revoke all on function tilawa.review_account(text,bigint,text) from public,anon,authenticated,service_role;

create or replace function public.tilawa_account(op text,account_id text,signed_at bigint,label text,requested_role text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  ms bigint := floor(extract(epoch from now())*1000)::bigint;
  item tilawa.accounts;
begin
  if signed_at is null or signed_at not between ms-120000 and ms+30000 then return '{"status":"clock"}'; end if;
  if account_id is null or account_id !~ '^d18f0[0-9a-f]{27}$' then return '{"status":"invalid"}'; end if;
  if op='account-get' then
    select * into item from tilawa.accounts where id=account_id;
    if not found then return '{"status":"ok","state":"none","role":"student","name":""}'; end if;
  elsif op='account-set' then
    if label is null or char_length(label) not between 1 and 24 or label<>btrim(label)
      or label ~* '[[:cntrl:]<>]|#room=|https?:|www\.|@'
      or requested_role is null or requested_role not in ('student','teacher','sheikh') then
      return '{"status":"invalid"}';
    end if;
    perform pg_advisory_xact_lock(17426354,113085);
    select * into item from tilawa.accounts where id=account_id for update;
    if not found then
      if (select count(*) from tilawa.accounts where created_at>now()-interval '1 hour')>=2000
        or (select count(*) from tilawa.accounts)>=100000 then return '{"status":"slow"}'; end if;
      insert into tilawa.accounts(id,display_name,role,state,changed)
        values(account_id,label,requested_role,case when requested_role='student' then 'student' else 'pending' end,signed_at)
        returning * into item;
    elsif item.display_name=label and item.role=requested_role then
      -- Retries (even after review) cannot re-open a denied request or
      -- clear approval. Advance the watermark to exclude reordered edits.
      if signed_at>item.changed then
        update tilawa.accounts set changed=signed_at where id=account_id;
      end if;
    elsif signed_at<=item.changed then return '{"status":"stale"}';
    else
      update tilawa.accounts
        set display_name=label,role=requested_role,
            state=case when requested_role='student' then 'student' else 'pending' end,
            revision=revision+1,changed=signed_at,updated_at=now()
        where id=account_id returning * into item;
    end if;
  else return '{"status":"invalid"}'; end if;
  return jsonb_build_object('status','ok','name',item.display_name,'role',item.role,'state',item.state);
end;
$$;
revoke all on function public.tilawa_account(text,text,bigint,text,text) from public,anon,authenticated;
grant execute on function public.tilawa_account(text,text,bigint,text,text) to service_role;

create or replace function public.tilawa_teacher(room_id text)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('role',(
    select a.role from tilawa.host_sessions h join tilawa.accounts a on a.id=h.account_id
      where h.channel_id=room_id and h.expires>now() and a.revision=h.revision and a.state='approved'
        and not exists (select from tilawa.rooms r where r.id=h.channel_id and r.token_digest is null)
  ));
$$;
revoke all on function public.tilawa_teacher(text) from public,anon,authenticated;
grant execute on function public.tilawa_teacher(text) to service_role;

-- Even an older Edge deployment must not allow new rooms or listings.
-- Existing invoker functions still permit unlisting and deletion. Only the
-- narrow RPC below executes publication/registration as the schema owner.
create or replace function tilawa.require_host() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if current_user='service_role' then
    raise insufficient_privilege using message='Teacher authorization required';
  end if;
  return new;
end;
$$;
revoke all on function tilawa.require_host() from public,anon,authenticated;
create or replace trigger tilawa_host_channel before insert or update of title on tilawa.channels
  for each row when (new.title is not null) execute function tilawa.require_host();
create or replace trigger tilawa_host_registration before insert or update of token_digest on tilawa.rooms
  for each row when (new.token_digest is not null) execute function tilawa.require_host();

create or replace function public.tilawa_authorized_room(
  op text, room_id text, actor text, signed_at bigint, teacher_id text, label text,
  capability_hash text, photo_base64 text, photo_revision text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  ms bigint := floor(extract(epoch from now())*1000)::bigint;
  item tilawa.accounts;
  last_issue bigint;
begin
  if signed_at is null or signed_at not between ms-120000 and ms+30000 then return '{"status":"clock"}'; end if;
  if room_id is null or room_id !~ '^d18f0[0-9a-f]{27}$' or actor is null or actor !~ '^04[0-9a-f]{128}$'
    or teacher_id is null or teacher_id=room_id then return '{"status":"invalid"}'; end if;
  select * into item from tilawa.accounts where id=teacher_id and state='approved' for share;
  if not found then return '{"status":"forbidden"}'; end if;
  if op='publish' then
    return public.tilawa_room_publication(op,room_id,actor,signed_at,label,capability_hash,photo_base64,photo_revision);
  elsif op='register' and capability_hash is not null then
    return public.tilawa_rooms(op,room_id,actor,capability_hash,signed_at,'{}'::text[]);
  elsif op='host' then
    perform pg_advisory_xact_lock(17426354,113086);
    delete from tilawa.host_sessions where expires<=now();
    select issued into last_issue from tilawa.host_sessions where channel_id=room_id;
    if last_issue is not null and (last_issue>signed_at or
        (last_issue=signed_at and exists(select from tilawa.host_sessions where channel_id=room_id
          and (account_id<>teacher_id or revision<>item.revision)))) then return '{"status":"stale"}'; end if;
    if exists(select from tilawa.rooms where id=room_id and token_digest is null) then return '{"status":"missing"}'; end if;
    if last_issue is null and (select count(*) from tilawa.host_sessions where account_id=teacher_id)>=50 then
      return '{"status":"slow"}';
    end if;
    insert into tilawa.host_sessions(channel_id,account_id,revision,issued,expires)
      values(room_id,teacher_id,item.revision,signed_at,to_timestamp(signed_at/1000.0)+interval '8 hours')
      on conflict(channel_id) do update set account_id=excluded.account_id,revision=excluded.revision,
        issued=excluded.issued,expires=excluded.expires;
    return jsonb_build_object('status','ok','role',item.role);
  end if;
  return '{"status":"invalid"}';
end;
$$;
revoke all on function public.tilawa_authorized_room(text,text,text,bigint,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.tilawa_authorized_room(text,text,text,bigint,text,text,text,text,text) to service_role;
