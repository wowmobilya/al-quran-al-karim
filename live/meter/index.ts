import {handle} from './handler.ts';

Deno.serve((request:Request)=>handle(request,async(p_key,p_counts)=>{
  const url=Deno.env.get('SUPABASE_URL'), secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(!url||!secret)throw Error();
  const result=await fetch(url+'/rest/v1/rpc/tilawa_record_stream',{
    method:'POST',headers:{apikey:secret,Authorization:'Bearer '+secret,'Content-Type':'application/json'},
    body:JSON.stringify({p_key,p_counts}),signal:AbortSignal.timeout(3500),redirect:'error'
  });
  if(!result.ok)throw Error();
  return await result.json()===true;
}));
