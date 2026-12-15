import { z } from "npm:zod@4.1.12";

const origins = new Set(["https://appassets.androidplatform.net", "https://wowmobilya.github.io",
  "https://tilawa.wowfurniture.com.tr"]);
const id = z.string().regex(/^d18f0[0-9a-f]{27}$/);
const title = z.string().min(1).max(36).refine(s =>
  s.trim() === s && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|[0-9a-f]{32}|#room=|https?:|www\.|@/i.test(s)
  && /\p{L}/u.test(s));
const mutation = z.object({
  id, title: title.nullable(), issued: z.number().int().positive(),
  pub: z.string().regex(/^04[0-9a-f]{128}$/), sig: z.string().regex(/^[0-9a-f]{128}$/)
}).strict();
const bytes = (s:string) => new TextEncoder().encode(s);
const raw = (s:string) => Uint8Array.from(s.match(/../g)!, (v:string)=>parseInt(v,16));

// Every write, including unlisting, needs a fresh proof from the same key
// that owns the recurring classroom. A join token is not a credential.
async function owner(m:z.infer<typeof mutation>) {
  try {
    const hash = await crypto.subtle.digest("SHA-256", bytes("tariq/owner/1/"+m.pub));
    const hex = Array.from(new Uint8Array(hash), n=>n.toString(16).padStart(2,"0")).join("");
    if (m.id !== "d18f0"+hex.slice(5,32)) return false;
    const key = await crypto.subtle.importKey("raw", raw(m.pub),
      {name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
    const proof = "tariq/owner/1/tilawa.catalog.v1|"+JSON.stringify([m.id,m.title,m.issued]);
    return await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,raw(m.sig),bytes(proof));
  } catch { return false; }
}

async function rpc(name:"cards"|"set", args:Record<string,unknown>) {
  const url = Deno.env.get("SUPABASE_URL");
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !secret) throw Error("environment");
  const r = await fetch(url+"/rest/v1/rpc/tilawa_catalog_"+name,{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(4500),
    headers:{apikey:secret,Authorization:"Bearer "+secret,"Content-Type":"application/json"},
    body:JSON.stringify(args)
  });
  if (!r.ok) throw Error("catalog");
  return await r.json();
}
Deno.serve(async (request:Request) => {
  const origin = request.headers.get("origin") || "";
  const headers = new Headers({
    "Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":"content-type",
    "Access-Control-Max-Age":"600","Cache-Control":"no-store","Vary":"Origin","X-Content-Type-Options":"nosniff"
  });
  const send = (data:unknown,status=200) => Response.json(data,{status,headers});
  if (origin && !origins.has(origin)) return send({},403);
  if (origin) headers.set("Access-Control-Allow-Origin",origin);
  if (request.method==="OPTIONS") return new Response(null,{status:204,headers});
  try {
    if (request.method==="GET") {
      const after = new URL(request.url).searchParams.get("after") || "";
      if (after && !id.safeParse(after).success) return send({},400);
      const photo=z.string().regex(/^[a-f0-9]{64}$/).nullable();
      const rows = z.array(z.object({id,title,photo})).max(101).parse(await rpc("cards",{after_id:after}));
      const items=rows.slice(0,100).map(({id,title,photo})=>photo?{id,title,photo}:{id,title});
      return send({items,next:rows.length>100?rows[99].id:null});
    }
    if (request.method!=="POST") return send({},405);
    if (request.headers.get("content-type")?.split(";")[0]!=="application/json") return send({},415);
    const size = Number(request.headers.get("content-length"));
    if (!size || size<1 || size>1200 || request.headers.has("content-encoding")) return send({},413);
    const parsed = mutation.safeParse(await request.json().catch(()=>null));
    if (!parsed.success) return send({},400);
    const m = parsed.data;
    // Legacy room keys can still remove their listing. All publishing,
    // including renames, now requires the approved account countersignature.
    if (m.title!==null) return send({status:"forbidden"},403);
    if (!await owner(m)) return send({},403);
    const status = await rpc("set",{channel_id:m.id,label:m.title,issued:m.issued});
    return send({status}, status==="ok"?200:status==="slow"?429:409);
  } catch { return send({},503); }
});
