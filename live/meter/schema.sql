-- Install after catalog/schema.sql. No room ID, user ID, IP or media in this table.
-- Host signatures authenticate continuity, not the truth of client measurements.
begin;
create table if not exists tilawa.stream_samples(
  month_at date not null,
  sample_key text not null check(sample_key ~ '^[0-9a-f]{64}$'),
  first_seen timestamptz not null, last_seen timestamptz not null,
  reports integer not null default 1,
  counters bigint[] not null, baseline bigint[] not null,
  primary key(month_at,sample_key),
  check(array_length(counters,1)=6 and array_length(baseline,1)=6)
);
alter table tilawa.stream_samples enable row level security;
revoke all on tilawa.stream_samples from public,anon,authenticated,service_role;

create or replace function public.tilawa_record_stream(p_key text, p_counts bigint[])
returns boolean language plpgsql security definer set search_path='' as $meter$
declare
  t timestamptz:=statement_timestamp();
  m date:=date_trunc('month',t at time zone 'UTC')::date;
  prev tilawa.stream_samples;
  base bigint[]:=array[0,0,0,0,0,0]::bigint[];
  elapsed bigint;
begin
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' or array_dims(p_counts) is distinct from '[1:6]'
    or exists(select 1 from unnest(p_counts) x where x is null or x<0 or x>1000000000000)
    or p_counts[5] not between 1 and 604800 or p_counts[6]>p_counts[5]
    or p_counts[1]+p_counts[2]+p_counts[3]+p_counts[4] > (p_counts[5]+45)*10000000
    then raise exception 'BAD_SAMPLE';end if;
  if not pg_try_advisory_xact_lock(hashtextextended('tilawa.stream.ingest',0)) then return false;end if;
  select * into prev from tilawa.stream_samples where sample_key=p_key and month_at in (m,(m-interval '1 month')::date)
    order by month_at desc limit 1;
  if found then
    if exists(select 1 from generate_series(1,6) i where p_counts[i]<prev.counters[i]) then return false;end if;
    if prev.counters=p_counts then return true;end if;
    elapsed:=floor(extract(epoch from t-prev.last_seen));
    if elapsed<2 or prev.reports>=11000 or p_counts[5]-prev.counters[5]>elapsed+45
      or p_counts[6]-prev.counters[6]>p_counts[5]-prev.counters[5]+1
      or p_counts[5]-prev.baseline[5]>extract(epoch from t-prev.first_seen)+300
      then return false;end if;
    -- A cross-month first sample is a new baseline, never attribute the prior interval to this month.
    if prev.month_at<>m then base:=p_counts;end if;
  else
    if p_counts[5]>300 then return false;end if;
    if p_counts[5]>extract(epoch from t-(m::timestamp at time zone 'UTC')) then base:=p_counts;end if;
  end if;
  if (select count(*) from tilawa.stream_samples where month_at=m)>=10000 and prev.month_at is distinct from m then return false;end if;
  if (select coalesce(sum(reports),0) from tilawa.stream_samples where month_at=m)>=100000 then return false;end if;
  if prev.month_at is distinct from m then delete from tilawa.stream_samples where month_at<(m-interval '1 month')::date;end if;
  insert into tilawa.stream_samples as s(month_at,sample_key,first_seen,last_seen,counters,baseline)
    values(m,p_key,t,t,p_counts,base)
    on conflict(month_at,sample_key) do update set last_seen=t,counters=p_counts,reports=s.reports+1;
  return true;
end $meter$;
revoke all on function public.tilawa_record_stream(text,bigint[]) from public,anon,authenticated;
grant execute on function public.tilawa_record_stream(text,bigint[]) to service_role;

create or replace function tilawa.stream_summary() returns jsonb language sql stable security invoker set search_path='' as $totals$
  with bounds as (
    select statement_timestamp() ts,date_trunc('month',statement_timestamp() at time zone 'UTC') m
  )
  select jsonb_build_object(
    'capturedAt',b.ts,'periodStart',b.m at time zone 'UTC','periodEnd',(b.m+interval '1 month') at time zone 'UTC',
    'listedChannels',(select count(*) from tilawa.channels where title is not null),
    'sessions',count(s.sample_key),'liveSessions',count(*) filter(where s.last_seen>=b.ts-interval '90 seconds'),
    'lastReportAt',max(s.last_seen),
    'audioSent',coalesce(sum(s.counters[1]-s.baseline[1]),0),'audioReceived',coalesce(sum(s.counters[2]-s.baseline[2]),0),
    'videoSent',coalesce(sum(s.counters[3]-s.baseline[3]),0),'videoReceived',coalesce(sum(s.counters[4]-s.baseline[4]),0),
    'seconds',coalesce(sum(s.counters[5]-s.baseline[5]),0),'videoSeconds',coalesce(sum(s.counters[6]-s.baseline[6]),0))
  from bounds b left join tilawa.stream_samples s on s.month_at=b.m::date group by b.ts,b.m;
$totals$;
revoke all on function tilawa.stream_summary() from public,anon,authenticated,service_role;
commit;
