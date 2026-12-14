// Verify an ephemeral session signature, not a person or an invoice.
const origins = new Set(['https://appassets.androidplatform.net','https://wowmobilya.github.io','https://tilawa.wowfurniture.com.tr']);
const fields = ['audioSent','audioReceived','videoSent','videoReceived','seconds','videoSeconds'];
const bytes = (x:string) => Uint8Array.from(atob(x),c=>c.charCodeAt(0));
const encode = (x:string)=>new TextEncoder().encode(x);

export async function handle(request:Request, write:(key:string,counts:number[])=>Promise<boolean>) {
  const origin=request.headers.get('origin')||'';
  const headers=new Headers({'Cache-Control':'no-store','Vary':'Origin',
    'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'content-type',
    'Access-Control-Max-Age':'3600','X-Content-Type-Options':'nosniff'});
  const done=(status:number)=>new Response(null,{status,headers});
  if(!origins.has(origin))return done(403);
  headers.set('Access-Control-Allow-Origin',origin);
  if(request.method==='OPTIONS')return done(204);
  if(request.method!=='POST')return done(405);
  if(request.headers.get('content-type')?.split(';')[0]!=='application/json')return done(415);
  const size=Number(request.headers.get('content-length'));
  if(!(size>0&&size<=720)||request.headers.has('content-encoding'))return done(413);
  try{
    const payload=await request.json();
    if(!payload||Object.getPrototypeOf(payload)!==Object.prototype||Object.keys(payload).length!==9)return done(400);
    const {session,pub,sig}=payload;
    if(typeof session!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(session)
       ||typeof pub!=='string'||!/^[A-Za-z0-9+/]{87}=$/.test(pub)
       ||typeof sig!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(sig))return done(400);
    const counts=fields.map(k=>payload[k]);
    if(!counts.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1e12)||counts[4]<1||counts[4]>604800||counts[5]>counts[4]
      ||counts[0]+counts[1]+counts[2]+counts[3]>(counts[4]+45)*1e7)return done(400);
    const raw=bytes(pub);
    if(raw[0]!==4||btoa(String.fromCharCode(...raw))!==pub)return done(400);
    const key=await crypto.subtle.importKey('raw',raw,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
    const proof=encode(JSON.stringify([session,...counts]));
    if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,bytes(sig),proof))return done(403);
    const digest=await crypto.subtle.digest('SHA-256',encode('tilawa-meter/v1/'+session+'/'+pub));
    const id=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
    try{return done(await write(id,counts)?204:429)}catch{return done(503)}
  }catch{return done(400)}
}
