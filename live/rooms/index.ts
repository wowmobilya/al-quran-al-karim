// Deploy with verify_jwt=false. P-256 proofs authenticate the exact command.
// A background capability is read-only and can only reveal a timestamp.
const allowed = new Set(["https://appassets.androidplatform.net", "https://wowmobilya.github.io",
  "https://tilawa.wowfurniture.com.tr"]);
const encoder = new TextEncoder();
const pubKey = /^04[0-9a-f]{128}$/;
const token = /^[0-9a-f]{64}$/;
const bytes = (s:string) => Uint8Array.from(s.match(/../g)!, v=>parseInt(v,16));
async function digest(s:string) {
  const hash = await crypto.subtle.digest("SHA-256",encoder.encode(s));
  return Array.from(new Uint8Array(hash), x=>x.toString(16).padStart(2,"0")).join("");
}

function nickname(s:unknown) {
  return typeof s==="string" && s.trim()===s && [...s].length<=32 && /[\p{L}\p{N}]/u.test(s) &&
    !/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069<>\ud800-\udfff]|[a-f0-9]{32}|#room=|https?:|www\.|@/iu.test(s);
}

async function proof(role:string, action:string, id:string, issued:number, value:string, pub:string, sig:string) {
  try {
    if (role==="owner" && id!=="d18f0"+(await digest("tariq/owner/1/"+pub)).slice(5,32)) return false;
    const key = await crypto.subtle.importKey("raw",bytes(pub),{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
    const msg = "tariq/"+role+"/1/tilawa.rooms.v1|"+JSON.stringify([action,id,issued,value]);
    return await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,bytes(sig),encoder.encode(msg));
  } catch { return false; }
}

async function rpc(args:Record<string,unknown>) {
  const url = Deno.env.get("SUPABASE_URL");
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !secret) throw Error("environment");
  const r = await fetch(url+"/rest/v1/rpc/tilawa_rooms",{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(4500),
    headers:{apikey:secret,Authorization:"Bearer "+secret,"Content-Type":"application/json"},
    body:JSON.stringify(args)
  });
  if (!r.ok) throw Error("rpc");
  return await r.json();
}

Deno.serve(async (request:Request) => {
  const origin = request.headers.get("origin") || "";
  const headers = new Headers({
    "Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"content-type",
    "Access-Control-Max-Age":"600","Cache-Control":"no-store","Vary":"Origin","X-Content-Type-Options":"nosniff"
  });
  const send = (data:unknown,status=200) => Response.json(data,{status,headers});
  const invalid = () => send({status:"invalid"},400);
  const unavailable = () => send({status:"unavailable"},503);
  if (origin && !allowed.has(origin)) return send({},403);
  if (origin) headers.set("Access-Control-Allow-Origin",origin);
  if (request.method==="OPTIONS") return new Response(null,{status:204,headers});
  if (request.method!=="POST") return send({},405);
  if (request.headers.get("content-type")?.split(";")[0]!=="application/json") return send({},415);
  const size = Number(request.headers.get("content-length"));
  if (!Number.isInteger(size) || size<1 || size>3072 || request.headers.has("content-encoding")) return send({},413);
  try {
    const m = await request.json().catch(()=>null);
    if (!m || typeof m!=="object" || Array.isArray(m)) return invalid();
    const {action,id,issued,value,pub,sig,tokens}=m;
    let args:Record<string,unknown>;
    if (action==="poll") {
      if (Object.keys(m).length!==2 || !Array.isArray(tokens) || tokens.length<1 || tokens.length>30 ||
          !tokens.every(t=>typeof t==="string" && token.test(t))) return invalid();
      args = {op:action,room_id:null,actor:null,payload:null,signed_at:null,
        hashes:await Promise.all([...new Set<string>(tokens)].map(digest))};
    } else {
      if (Object.keys(m).length!==6 || typeof id!=="string" || !/^d18f0[0-9a-f]{27}$/.test(id) ||
          typeof pub!=="string" || !pubKey.test(pub) || typeof sig!=="string" || !/^[a-f0-9]{128}$/.test(sig) ||
          !Number.isSafeInteger(issued) || typeof value!=="string") return invalid();
      switch(action) {
        case "register": if (!token.test(value)) return invalid(); break;
        case "request": if (!nickname(value)) return invalid(); break;
        case "decide": if (!/^(approve|deny):04[0-9a-f]{128}$/.test(value)) return invalid(); break;
        case "inbox": case "delete": case "status": if (value!=="") return invalid(); break;
        default: return invalid();
      }
      const now = Date.now();
      if (issued<now-120000 || issued>now+30000) return send({status:"clock"},409);
      const role = action==="request" || action==="status" ? "listener" : "owner";
      if (!await proof(role,action,id,issued,value,pub,sig)) return send({status:"forbidden"},403);
      args = {op:action,room_id:id,actor:pub,payload:value,signed_at:issued,hashes:[]};
    }
    // Construct narrow responses explicitly, never forward arbitrary database data.
    const {status,state,items,stamp} = await rpc(args);
    if (status==="slow") { headers.set("Retry-After","60"); return send({status},429); }
    if (status==="stale" || status==="clock") return send({status},409);
    if (status==="missing") return send({status},404);
    if (status!=="ok") return unavailable();
    if (action==="poll") return Number.isSafeInteger(stamp) && stamp>=0 ? send({status,stamp}) : unavailable();
    if (action==="inbox") {
      if (!Array.isArray(items) || items.length>100) return unavailable();
      return send({status,items:items.map(i=>{
        if (typeof i.pub!=="string" || !pubKey.test(i.pub) || !nickname(i.name)) throw Error("item");
        return {pub:i.pub,name:i.name};
      })});
    }
    if (action==="status" || action==="request") {
      return ["none","pending","approved","denied"].includes(state) ? send({status,state}) : unavailable();
    }
    return send({status});
  } catch { return unavailable(); }
});
