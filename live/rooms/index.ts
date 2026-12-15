// Deploy with verify_jwt=false. P-256 proofs authenticate the exact command.
// A background capability is read-only and can only reveal a timestamp.
import jpeg from "npm:jpeg-js@0.4.4";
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

// Match catalog/index.ts. Do not normalize or trim the signed display name.
function catalogTitle(s:unknown):s is string {
  return typeof s==="string" && s.length>=1 && s.length<=36 && s.trim()===s &&
    !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]|[0-9a-f]{32}|#room=|https?:|www\.|@/iu.test(s) &&
    /\p{L}/u.test(s);
}

const jpegPrefix="data:image/jpeg;base64,";
const maxPhoto=32768;
function photoData(value:string):string {
  if (!value.startsWith(jpegPrefix)) throw Error("format");
  const data=value.slice(jpegPrefix.length), binary=atob(data);
  if (binary.length>maxPhoto || binary.length<32 || btoa(binary)!==data ||
      !binary.startsWith("\xff\xd8") || !binary.endsWith("\xff\xd9")) throw Error("jpeg");
  return binary;
}

// Keep encoded pixels but drop all APP/COM markers (EXIF, GPS, profiles,
// thumbnails, comments), including those between scans. Reject appended data.
// Decode under strict memory and resolution limits before storing anything.
function photoUpload(value:string) {
  const raw=photoData(value);
  const octet=(n:number)=>raw.charCodeAt(n);
  let clean=raw.slice(0,2), i=2, frame=false, scans=0;
  while (i<raw.length) {
    const start=i;
    if (octet(i++)!==255) throw Error("marker");
    while (octet(i)===255) i++;
    const marker=octet(i++);
    if (marker===0xd9) {
      if (i!==raw.length || !scans) throw Error("end");
      clean+="\xff\xd9";break;
    }
    const length=octet(i)*256+octet(i+1);
    if (!(length>=2 && i+length<=raw.length-2)) throw Error("segment");
    if (marker===0xfe || (marker>=0xe0 && marker<=0xef)) {i+=length;continue;}
    if (marker===0xc0 || marker===0xc2) {
      const height=octet(i+3)*256+octet(i+4), width=octet(i+5)*256+octet(i+6);
      if (frame || !width || !height || height>512 || width>512 ||
          octet(i+2)!==8 || ![1,3].includes(octet(i+7)) || length!==8+3*octet(i+7)) throw Error("frame");
      frame=true;
    } else if (![0xc4,0xdb,0xdd,0xda].includes(marker)) throw Error("unsupported");
    i+=length;
    if (marker===0xda) {
      if (!frame || ++scans>16) throw Error("scans");
      while (i<raw.length) {
        if (octet(i)!==255) {i++;continue;}
        const next=octet(i+1);
        if (next!==0 && !(next>=0xd0 && next<=0xd7)) break;
        i+=2;
      }
    }
    clean+=raw.slice(start,i);
  }
  jpeg.decode(Uint8Array.from(clean,c=>c.charCodeAt(0)),{
    useTArray:true,maxResolutionInMP:0.27,maxMemoryUsageInMB:24,tolerantDecoding:false
  });
  return btoa(clean);
}

function publication(value:string):[string,string,string?]|null {
  try {
    const pair=JSON.parse(value);
    if (Array.isArray(pair) && (pair.length===2 || (pair.length===3 && typeof pair[2]==="string")) && catalogTitle(pair[0]) &&
        typeof pair[1]==="string" && token.test(pair[1]) && JSON.stringify(pair)===value) {
      return [pair[0],pair[1],pair[2]];
    }
  } catch { /* not a signed JSON tuple */ }
  return null;
}

async function proof(role:string, action:string, id:string, issued:number, value:string, pub:string, sig:string) {
  try {
    if (role==="owner" && id!=="d18f0"+(await digest("tariq/owner/1/"+pub)).slice(5,32)) return false;
    const key = await crypto.subtle.importKey("raw",bytes(pub),{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
    const msg = "tariq/"+role+"/1/tilawa.rooms.v1|"+JSON.stringify([action,id,issued,value]);
    return await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,bytes(sig),encoder.encode(msg));
  } catch { return false; }
}

// Exactly 48×48 RGB pixels, or the explicit empty value for removal. No
// filenames, EXIF, data URLs, alpha channel, variable-size or padded encodings.
function portraitData(value:unknown):value is string {
  return typeof value==="string" && (value==="" || (value.length===9216 && /^[A-Za-z0-9+/]+$/.test(value)));
}

// The owner proves the exact room command. A separate account key must
// countersign its action, target, timestamp and room key. Never accept a
// user-supplied role, account ID or cached approval as authority to host.
async function hostAccount(teacher:unknown, action:string, id:string, issued:number, roomPub:string) {
  if (!teacher || typeof teacher!=="object" || Object.keys(teacher).length!==2) return null;
  const {pub,sig}=teacher as Record<string,unknown>;
  if (typeof pub!=="string" || pub===roomPub || !pubKey.test(pub) ||
      typeof sig!=="string" || !/^[0-9a-f]{128}$/.test(sig)) return null;
  try {
    const key=await crypto.subtle.importKey("raw",bytes(pub),{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
    const msg="tariq/owner/1/tilawa.host.v1|"+JSON.stringify([action,id,issued,roomPub]);
    const signed=await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,bytes(sig),encoder.encode(msg));
    return signed ? "d18f0"+(await digest("tariq/owner/1/"+pub)).slice(5,32) : null;
  } catch { return null; }
}

const instructor=(role:unknown)=>role==="teacher" || role==="sheikh";
function accountData(value:string):[string,string]|null {
  try {
    const pair=JSON.parse(value);
    if (Array.isArray(pair) && pair.length===2 && nickname(pair[0]) && pair[0].length<=24 &&
        (pair[1]==="student" || instructor(pair[1])) && JSON.stringify(pair)===value) return [pair[0],pair[1]];
  } catch { /* malformed tuple */ }
  return null;
}

type Endpoint="tilawa_room_publication"|"tilawa_rooms"|"tilawa_channel_photo"|"tilawa_portrait"|
  "tilawa_access"|"tilawa_teacher";

// A client hint, never proof of hardware identity. Discard the browser,
// build number and free-form UA. No trusted gateway IP is available here.
function deviceHint(userAgent:string|null):string|null {
  const ua=(userAgent||"").slice(0,384);
  const android=/\bAndroid (\d{1,2}(?:\.\d{1,2})?)(?:; *([a-zA-Z0-9 +._-]{1,45}?)(?: Build\/|[;)])|[;)])/i.exec(ua);
  if (android) {
    const model=android[2]?.trim();
    return "Android "+android[1]+(model && model!=="K" ? " · "+model : "");
  }
  const ios=/\b(iPhone|iPad); CPU (?:iPhone )?OS (\d{1,2}(?:_\d{1,2})?)/.exec(ua);
  if (ios) return ios[1]+" · iOS "+ios[2].replace("_",".");
  if (/\bWindows NT\b/.test(ua)) return "Windows";
  if (/\bMacintosh\b/.test(ua)) return "macOS";
  if (/\bLinux\b/.test(ua)) return "Linux";
  return null;
}
async function rpc(args:Record<string,unknown>, endpoint:Endpoint) {
  const url = Deno.env.get("SUPABASE_URL");
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !secret) throw Error("environment");
  const r = await fetch(url+"/rest/v1/rpc/"+endpoint,{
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
    "Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":"content-type",
    "Access-Control-Max-Age":"600","Cache-Control":"no-store","Vary":"Origin","X-Content-Type-Options":"nosniff"
  });
  const send = (data:unknown,status=200) => Response.json(data,{status,headers});
  const invalid = () => send({status:"invalid"},400);
  const forbidden = () => send({status:"forbidden"},403);
  const unavailable = () => send({status:"unavailable"},503);
  if (origin && !allowed.has(origin)) return send({},403);
  if (origin) headers.set("Access-Control-Allow-Origin",origin);
  if (request.method==="OPTIONS") return new Response(null,{status:204,headers});
  if (request.method==="GET") {
    const query=new URL(request.url).searchParams, id=query.get("id"), revision=query.get("photo");
    const room=query.get("teacher");
    if (query.size===1 && room && /^d18f0[0-9a-f]{27}$/.test(room)) {
      try {
        const {role}=await rpc({room_id:room},"tilawa_teacher");
        return role===null || instructor(role) ? send({role}) : unavailable();
      } catch {return unavailable();}
    }
    if (query.size!==2 || !id || !/^d18f0[0-9a-f]{27}$/.test(id) || !revision || !token.test(revision)) return invalid();
    try {
      const {image:data}=await rpc({room_id:id,requested_revision:revision},"tilawa_channel_photo");
      if (data===null) return send({status:"missing"},404);
      if (typeof data!=="string") return unavailable();
      const image=photoData(jpegPrefix+data);
      headers.set("Content-Type","image/jpeg");
      return new Response(Uint8Array.from(image,c=>c.charCodeAt(0)),{headers});
    } catch {return unavailable();}
  }
  if (request.method!=="POST") return send({},405);
  if (request.headers.get("content-type")?.split(";")[0]!=="application/json") return send({},415);
  const size = Number(request.headers.get("content-length"));
  if (!Number.isInteger(size) || size<1 || size>46080 || request.headers.has("content-encoding")) return send({},413);
  try {
    const m = await request.json().catch(()=>null);
    if (!m || typeof m!=="object" || Array.isArray(m)) return invalid();
    const {action,id,issued,value,pub,sig,tokens}=m;
    const publishing=["publish","profile","photo","delete"].includes(action);
    const hosting=["host","register","publish"].includes(action);
    const countersigned=hosting || action==="request";
    const account=action==="account-get" || action==="account-set";
    const vault=action==="portrait-get" || action==="portrait-set";
    if (size>(action==="portrait-set"?10240:3072) && action!=="publish" && action!=="photo") return send({},413);
    let args:Record<string,unknown>;
    if (action==="poll") {
      if (Object.keys(m).length!==2 || !Array.isArray(tokens) || tokens.length<1 || tokens.length>30 ||
          !tokens.every(t=>typeof t==="string" && token.test(t))) return invalid();
      args = {op:action,room_id:null,actor:null,payload:null,signed_at:null,
        hashes:await Promise.all([...new Set<string>(tokens)].map(digest))};
    } else {
      if (countersigned && !m.teacher) return forbidden();
      if (Object.keys(m).length!==(countersigned?7:6) || typeof id!=="string" || !/^d18f0[0-9a-f]{27}$/.test(id) ||
          typeof pub!=="string" || !pubKey.test(pub) || typeof sig!=="string" || !/^[a-f0-9]{128}$/.test(sig) ||
          !Number.isSafeInteger(issued) || typeof value!=="string") return invalid();
      let pair:[string,string,string?]|null=null;
      let profile:[string,string]|null=null;
      switch(action) {
        case "host": case "account-get": if (value!=="") return invalid(); break;
        case "join": if (!/^d18f0[0-9a-f]{27}$/.test(value)) return invalid(); break;
        case "account-set": profile=accountData(value); if (!profile) return invalid(); break;
        case "portrait-get": if (value!=="") return invalid(); break;
        case "portrait-set": if (!portraitData(value)) return invalid(); break;
        case "publish": pair=publication(value); if (!pair) return invalid(); break;
        case "photo": break;
        case "profile": if (value!=="") return invalid(); break;
        case "register": if (!token.test(value)) return invalid(); break;
        case "request": if (!nickname(value)) return invalid(); break;
        case "decide": if (!/^(approve|deny):04[0-9a-f]{128}$/.test(value)) return invalid(); break;
        case "inbox": case "delete": case "status": if (value!=="") return invalid(); break;
        default: return invalid();
      }
      const now = Date.now();
      if (issued<now-120000 || issued>now+30000) return send({status:"clock"},409);
      const role = action==="request" || action==="status" ? "listener" : "owner";
      if (!await proof(role,action,id,issued,value,pub,sig)) return forbidden();
      const account_id=countersigned ? await hostAccount(m.teacher,action,id,issued,pub) : null;
      if (countersigned && !account_id) return forbidden();
      if (account) {
        args={op:action,account_id:id,signed_at:issued,label:profile?.[0]??null,requested_role:profile?.[1]??null,
          device_label:deviceHint(request.headers.get("user-agent"))};
      } else if (action==="join") {
        args={op:action,account_id:id,room_id:value,signed_at:issued};
      } else if (action==="request") {
        args={op:action,account_id,room_id:id,actor:pub,label:value,signed_at:issued};
      } else if (vault) {
        // The client generates a separate vault-only key. Only its derived
        // identifier and signed operation reach this private namespace.
        args={op:action,vault_id:id,signed_at:issued,pixels:value};
      } else if (publishing || hosting) {
        const photo=action==="photo" ? value : pair?.[2];
        let photo_base64=photo??null;
        if (photo) {
          try { photo_base64=photoUpload(photo); } catch { return invalid(); }
        }
        args={op:action,room_id:id,actor:pub,signed_at:issued,label:pair?.[0]??null,
          ...(hosting?{account_id}:{}),capability_hash:action==="register"?value:(pair?.[1]??null),
          photo_base64,photo_revision:photo ? await digest(photo) : null};
      } else args={op:action,room_id:id,actor:pub,payload:value,signed_at:issued,hashes:[]};
    }
    // Construct narrow responses explicitly, never forward arbitrary database data.
    const endpoint=account||countersigned||action==="join"?"tilawa_access":
      vault?"tilawa_portrait":publishing?"tilawa_room_publication":"tilawa_rooms";
    const {status,state,items,stamp,title,photo,portrait,role,name} = await rpc(args,endpoint);
    if (status==="blocked" || status==="deleted" || status==="closed") return send({status},403);
    if (status==="forbidden") return forbidden();
    if (status==="slow") { headers.set("Retry-After","60"); return send({status},429); }
    if (status==="stale" || status==="clock") return send({status},409);
    if (status==="missing") return send({status},404);
    if (status==="invalid") return invalid();
    if (status!=="ok") return unavailable();
    if (account) {
      if (state==="none" && role==="student" && name==="") return send({status,state,role,name});
      if (!nickname(name) || name.length>24 ||
          !(role==="student" ? state==="student" : instructor(role) && ["pending","approved","denied"].includes(state))) return unavailable();
      return send({status,state,role,name});
    }
    if (action==="join") return role===null || instructor(role) ? send({status,role}) : unavailable();
    if (action==="host") return instructor(role) ? send({status,role}) : unavailable();
    if (action==="portrait-get") return portraitData(portrait) ? send({status,portrait}) : unavailable();
    if (action==="portrait-set") return send({status});
    if (publishing && action!=="delete") {
      if (photo!==null && !(typeof photo==="string" && token.test(photo))) return unavailable();
      if (action==="profile") return title===null || catalogTitle(title) ? send({status,title,photo}) : unavailable();
      return send({status,photo});
    }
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
