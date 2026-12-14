-- 1.0.11, after catalog/schema.sql and rooms/schema.sql. No automatic
-- publication of existing rooms. Only the owner-signed publish operation
-- supplies a public title, never a student name or a raw polling token.
create table if not exists tilawa.channel_photos (
  channel_id text collate "C" primary key references tilawa.channels(id) on delete cascade,
  changed bigint not null,
  revision text collate "C" check (revision ~ '^[0-9a-f]{64}$'),
  image bytea check (octet_length(image) between 32 and 32768),
  check ((revision is null) = (image is null))
);
alter table tilawa.channel_photos enable row level security;
revoke all on tilawa.channel_photos from public,anon,authenticated;
grant select,insert,update,delete on tilawa.channel_photos to service_role;

-- The original directory endpoint may still unlist a channel. Clear its
-- photo in the same transaction; relisting never revives an old image.
create or replace function tilawa.purge_channel_photo() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  delete from tilawa.channel_photos where channel_id=new.id;
  return new;
end;
$$;
revoke all on function tilawa.purge_channel_photo() from public,anon,authenticated;
grant execute on function tilawa.purge_channel_photo() to service_role;
create or replace trigger tilawa_hide_photo after update of title on tilawa.channels
  for each row when (new.title is null) execute function tilawa.purge_channel_photo();

-- Only revisions travel with the paginated directory. Fetch bytes on demand
-- and check publication again, including when a viewer kept an old URL.
create or replace function public.tilawa_catalog_cards(after_id text)
returns table(id text,title text,photo text) language sql stable security invoker set search_path='' as $$
  select c.id,c.title,p.revision from tilawa.channels c
    left join tilawa.channel_photos p on p.channel_id=c.id
    left join tilawa.rooms r on r.id=c.id
   where c.title is not null and c.id>after_id and (r.id is null or r.token_digest is not null)
   order by c.id limit 101;
$$;
revoke all on function public.tilawa_catalog_cards(text) from public,anon,authenticated;
grant execute on function public.tilawa_catalog_cards(text) to service_role;

create or replace function public.tilawa_channel_photo(room_id text,requested_revision text)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('image',(
    select replace(encode(p.image,'base64'),E'\n','') from tilawa.channel_photos p
      join tilawa.channels c on c.id=p.channel_id
      left join tilawa.rooms r on r.id=c.id
     where c.id=room_id and c.title is not null and p.revision=requested_revision
       and (r.id is null or r.token_digest is not null)
  ));
$$;
revoke all on function public.tilawa_channel_photo(text,text) from public,anon,authenticated;
grant execute on function public.tilawa_channel_photo(text,text) to service_role;

create or replace function public.tilawa_room_publication(
  op text, room_id text, actor text, signed_at bigint, label text, capability_hash text,
  photo_base64 text, photo_revision text
) returns jsonb language plpgsql volatile security invoker set search_path = '' as $$
declare
  ms bigint := floor(extract(epoch from now())*1000)::bigint;
  current_title text;
  registration jsonb;
  publication text;
  old_revision text;
  last_change bigint;
  current_stamp bigint;
  new_image bytea;
begin
  if signed_at is null or signed_at not between ms-120000 and ms+30000 then
    return '{"status":"clock"}';
  end if;
  if room_id is null or room_id !~ '^d18f0[0-9a-f]{27}$'
     or actor is null or actor !~ '^04[0-9a-f]{128}$' then
    return '{"status":"invalid"}';
  end if;

  if op='profile' then
    -- Read both rows in one snapshot. A registered private room has a null
    -- title. Keep support for older public channels without a registration.
    select c.title,case when c.title is not null then p.revision end into current_title,old_revision
      from (values (room_id)) as wanted(id)
      left join tilawa.rooms r on r.id=wanted.id
      left join tilawa.channels c on c.id=wanted.id
      left join tilawa.channel_photos p on p.channel_id=wanted.id
     where r.token_digest is not null or (r.id is null and c.title is not null);
    if not found then return '{"status":"missing"}'; end if;
    return jsonb_build_object('status','ok','title',current_title,'photo',old_revision);
  end if;
  if op is null or op not in ('publish','photo','delete') then return '{"status":"invalid"}'; end if;
  if op='publish' and (label is null or label<>btrim(label)
     or char_length(label) not between 1 and 36
     or label ~* '[[:cntrl:]]|[a-f0-9]{32}|#room=|https?:|www\.|@'
     or capability_hash is null or capability_hash !~ '^[a-f0-9]{64}$') then
    return '{"status":"invalid"}';
  end if;
  if op='photo' and photo_base64 is null then return '{"status":"invalid"}'; end if;
  if coalesce(photo_base64,'')<>'' then
    if char_length(photo_base64)>43692 or photo_revision is null or photo_revision !~ '^[0-9a-f]{64}$'
       or photo_base64 !~ '^[a-zA-Z0-9+/]+={0,2}$' then return '{"status":"invalid"}'; end if;
    new_image := decode(photo_base64,'base64');
    if octet_length(new_image) not between 32 and 32768 or substring(new_image,1,2)<>decode('ffd8','hex')
       or substring(new_image,octet_length(new_image)-1,2)<>decode('ffd9','hex') then
      return '{"status":"invalid"}';
    end if;
  elsif photo_revision is not null then return '{"status":"invalid"}'; end if;

  -- Take the existing catalog and room locks in this order for every create
  -- and rename. Existing register, unlist and delete calls keep their locks.
  perform pg_advisory_xact_lock(17426354,113082);
  perform pg_advisory_xact_lock(17426354,113083);
  if op='delete' then
    -- Both old hide-then-delete clients and a single signed delete are safe.
    begin
      registration := public.tilawa_rooms('delete',room_id,actor,'',signed_at,'{}'::text[]);
      if registration->>'status' is distinct from 'ok' then return registration; end if;
      publication := public.tilawa_catalog_set(room_id,null,signed_at);
      if publication is distinct from 'ok' then raise exception using errcode='TLA01'; end if;
    exception when sqlstate 'TLA01' then
      return jsonb_build_object('status',publication);
    end;
    return '{"status":"ok"}';
  end if;
  select c.title,c.stamp,p.revision,p.changed into current_title,current_stamp,old_revision,last_change
    from tilawa.channels c left join tilawa.channel_photos p on p.channel_id=c.id
   where c.id=room_id;
  if op='photo' and (current_title is null or exists(
    select from tilawa.rooms r where r.id=room_id and r.token_digest is null
  )) then return '{"status":"missing"}'; end if;
  if photo_base64 is not null and signed_at<=greatest(current_stamp,last_change)
     and photo_revision is distinct from old_revision then return '{"status":"stale"}'; end if;
  -- Two equivalent signatures can arrive out of order. Only acknowledge
  -- older timestamps if *both* values are already active. Never undo a hide,
  -- rename, token rotation or deletion, and never regress either timestamp.
  if op='publish' and exists (
    select 1 from tilawa.rooms r join tilawa.channels c on c.id=r.id
     where r.id=room_id and c.title=label and r.token_digest=capability_hash
       and c.stamp>=signed_at and r.changed>=signed_at
  ) then return jsonb_build_object('status','ok','photo',old_revision); end if;
  if op='publish' then
  begin
    registration := public.tilawa_rooms('register',room_id,actor,capability_hash,signed_at,'{}'::text[]);
    if registration->>'status' is distinct from 'ok' then return registration; end if;

    -- A newly signed retry with the same visible title is not a rename.
    -- Advance its replay watermark without tripping the rename throttle.
    -- A hidden or renamed channel always goes through the catalog checks.
    update tilawa.channels c set stamp=signed_at
     where c.id=room_id and c.title=label and c.stamp<signed_at;
    if not found then
      publication := public.tilawa_catalog_set(room_id,label,signed_at);
      if publication is distinct from 'ok' then
        -- Catalog RPC failures are status strings. Roll the registration
        -- back as well, including any attempted change to a poll capability.
        raise exception using errcode='TLA01',message='publication rejected';
      end if;
    end if;
  exception when sqlstate 'TLA01' then
    return jsonb_build_object('status',publication);
  end;
  end if;
  if photo_base64 is not null and (last_change is null or signed_at>last_change) then
    -- Removing a photo retains only its replay watermark.
    insert into tilawa.channel_photos(channel_id,changed,revision,image)
      values(room_id,signed_at,photo_revision,new_image)
      on conflict(channel_id) do update set changed=excluded.changed,revision=excluded.revision,image=excluded.image;
    old_revision := photo_revision;
  end if;
  return jsonb_build_object('status','ok','photo',old_revision);
end;
$$;
revoke all on function public.tilawa_room_publication(text,text,text,bigint,text,text,text,text) from public,anon,authenticated;
grant execute on function public.tilawa_room_publication(text,text,text,bigint,text,text,text,text) to service_role;

-- Separate, private signing identity. No foreign key, room name, directory
-- entry, public URL or student record. Timing columns enforce quotas/replays.
create table if not exists tilawa.portrait_vault (
  id text collate "C" primary key check (id ~ '^d18f0[0-9a-f]{27}$'),
  rgb bytea check (octet_length(rgb)=6912),
  changed bigint not null,
  created_at timestamptz not null default now(),
  saved_at timestamptz not null default now()
);
create index if not exists portrait_vault_recent on tilawa.portrait_vault(created_at);
create index if not exists portrait_vault_purge on tilawa.portrait_vault(changed) where rgb is null;
alter table tilawa.portrait_vault enable row level security;
revoke all on tilawa.portrait_vault from public,anon,authenticated;
grant select,insert,update,delete on tilawa.portrait_vault to service_role;

create or replace function public.tilawa_portrait(op text,vault_id text,signed_at bigint,pixels text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare
  ms bigint := floor(extract(epoch from now())*1000)::bigint;
  previous tilawa.portrait_vault;
  incoming bytea;
begin
  if signed_at is null or signed_at not between ms-120000 and ms+30000 then return '{"status":"clock"}'; end if;
  if vault_id is null or vault_id !~ '^d18f0[0-9a-f]{27}$' or pixels is null then return '{"status":"invalid"}'; end if;
  if op='portrait-get' and pixels='' then
    select * into previous from tilawa.portrait_vault where id=vault_id;
    -- A captured older read must not reveal a subsequently changed image.
    if previous.changed>signed_at and previous.rgb is not null then return '{"status":"stale"}'; end if;
    return jsonb_build_object('status','ok','portrait',coalesce(replace(encode(previous.rgb,'base64'),E'\n',''),''));
  end if;
  if op is distinct from 'portrait-set' then return '{"status":"invalid"}'; end if;
  if pixels<>'' then
    if octet_length(pixels)<>9216 or pixels !~ '^[A-Za-z0-9+/]+$' then return '{"status":"invalid"}'; end if;
    incoming := decode(pixels,'base64');
  end if;

  perform pg_advisory_xact_lock(17426354,113084);
  delete from tilawa.portrait_vault where rgb is null and changed<ms-180000;
  select * into previous from tilawa.portrait_vault where id=vault_id;
  if found then
    if signed_at<=previous.changed then
      if signed_at=previous.changed and previous.rgb is not distinct from incoming then return '{"status":"ok"}'; end if;
      return '{"status":"stale"}';
    end if;
    -- Byte removal is always permitted, even when updates are throttled.
    if incoming is not null and previous.rgb is distinct from incoming
       and previous.saved_at>now()-interval '1 second' then return '{"status":"slow"}'; end if;
    update tilawa.portrait_vault set changed=signed_at,rgb=incoming,saved_at=now() where id=vault_id;
  else
    -- At most 2,500 × 6,912 bytes of pixels, with a bounded creation rate.
    if (select count(*) from tilawa.portrait_vault where created_at>now()-interval '1 hour')>=100
       or (select count(*) from tilawa.portrait_vault)>=2500 then return '{"status":"slow"}'; end if;
    insert into tilawa.portrait_vault(id,rgb,changed) values(vault_id,incoming,signed_at);
  end if;
  return '{"status":"ok"}';
end;
$$;
revoke all on function public.tilawa_portrait(text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.tilawa_portrait(text,text,bigint,text) to service_role;
