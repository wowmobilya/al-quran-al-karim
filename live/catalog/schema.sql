-- The classroom keys stay on the owner's device. No listener or broadcast data.
create schema tilawa;
revoke all on schema tilawa from public, anon, authenticated;
grant usage on schema tilawa to service_role;
create table tilawa.channels (
  id text collate "C" primary key check (id ~ '^d18f0[0-9a-f]{27}$'),
  title text check (char_length(title) between 1 and 36 and title !~ '[[:cntrl:]]'),
  stamp bigint not null,
  created_at timestamptz not null default now()
);
alter table tilawa.channels enable row level security;
revoke all on table tilawa.channels from public, anon, authenticated;
grant select, insert, update, delete on tilawa.channels to service_role;
create index channels_created on tilawa.channels (created_at);

create function public.tilawa_catalog_list(after_id text default '')
returns table(id text,title text) language sql stable security invoker set search_path = ''
as $$
  select c.id,c.title from tilawa.channels c
   where c.title is not null and c.id > after_id
   order by c.id limit 101;
$$;
revoke all on function public.tilawa_catalog_list(text) from public, anon, authenticated;
grant execute on function public.tilawa_catalog_list(text) to service_role;

-- A short-lived deletion marker prevents replay of a prior signed publication.
-- Unlisting always works even if creation has reached the abuse limit.
create function public.tilawa_catalog_set(channel_id text, label text, issued bigint)
returns text language plpgsql volatile security invoker set search_path = ''
as $$
declare
  previous tilawa.channels;
  ms bigint := (extract(epoch from now())*1000)::bigint;
begin
  if issued is null or issued < ms-120000 or issued > ms+30000 then return 'clock'; end if;
  perform pg_advisory_xact_lock(17426354, 113082);
  delete from tilawa.channels where title is null and stamp < ms-180000;
  select * into previous from tilawa.channels where id=channel_id;
  if found then
    if issued=previous.stamp and previous.title is not distinct from label then return 'ok'; end if;
    if issued<=previous.stamp then return 'stale'; end if;
    if label is not null and issued-previous.stamp<1000 then return 'slow'; end if;
  else
    if label is null then return 'ok'; end if;
    if (select count(*) from tilawa.channels where created_at>now()-interval '1 hour')>=100
       or (select count(*) from tilawa.channels)>=1000 then return 'slow'; end if;
  end if;
  insert into tilawa.channels(id,title,stamp) values(channel_id,label,issued)
    on conflict(id) do update set title=excluded.title,stamp=excluded.stamp;
  return 'ok';
end;
$$;
revoke all on function public.tilawa_catalog_set(text,text,bigint) from public, anon, authenticated;
grant execute on function public.tilawa_catalog_set(text,text,bigint) to service_role;
