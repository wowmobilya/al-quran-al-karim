// Node 24, @electric-sql/pglite, zod and jpeg-js 0.4.4 on NODE_PATH. No live DB.
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { createHash, randomBytes } = require("node:crypto");
const { stripTypeScriptTypes } = require("node:module");
const { PGlite } = require("@electric-sql/pglite");
const jpeg=require("jpeg-js");
const {z}=require("zod");
const read = file => readFileSync(join(__dirname,file),"utf8");
const digest = s => createHash("sha256").update(s).digest("hex");
const alg = {name:"ECDSA",hash:"SHA-256"};
async function identity(approved) {
  const {privateKey,publicKey}=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},false,["sign","verify"]);
  const pub = Buffer.from(await crypto.subtle.exportKey("raw",publicKey)).toString("hex");
  const id = "d18f0"+digest("tariq/owner/1/"+pub).slice(5,32);
  const proof=async text=>({pub,sig:Buffer.from(await crypto.subtle.sign(alg,privateKey,Buffer.from(text))).toString("hex")});
  async function sign(action,value="",room=id,issued=Date.now(),role=["request","status"].includes(action)?"listener":"owner") {
    const message={action,value,id:room,issued,...await proof("tariq/"+role+"/1/tilawa.rooms.v1|"+JSON.stringify([action,room,issued,value]))};
    if (approved && ["publish","register","host","request"].includes(action)) {
      message.teacher=await approved.proof("tariq/owner/1/tilawa.host.v1|"+JSON.stringify([action,room,issued,pub]));
    }
    return message;
  }
  return {id,pub,sign,proof};
}

test("signed room lifecycle, private notifications and role boundaries",async t=>{
  const db = new PGlite();
  t.after(()=>db.close());
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  await db.exec(read("../catalog/schema.sql"));
  await db.exec(read("schema.sql"));
  await db.exec(read("migration-auto-publish.sql"));
  await db.exec(read("migration-auto-publish.sql")); // safe to reapply
  await db.exec(read("migration-accounts.sql"));
  await db.exec(read("migration-accounts.sql"));
  await db.exec(read("migration-access.sql"));
  await db.exec(read("migration-access.sql"));
  const accessQuery="select public.tilawa_access($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) as response";
  const query = "select public.tilawa_rooms($1,$2,$3,$4,$5,$6) as response";
  const publish = "select public.tilawa_room_publication($1,$2,$3,$4,$5,$6,$7,$8) as response";
  const photoQuery="select public.tilawa_channel_photo($1,$2) as response";
  const privateQuery="select public.tilawa_portrait($1,$2,$3,$4) as response";
  const cards="select * from public.tilawa_catalog_cards($1)";
  const accountQuery="select public.tilawa_account($1,$2,$3,$4,$5) as response";
  const authorizedQuery="select public.tilawa_authorized_room($1,$2,$3,$4,$5,$6,$7,$8,$9) as response";
  const roleQuery="select public.tilawa_teacher($1) as response";
  const reviewQuery="select tilawa.review_account($1,$2,$3) as response";
  for (const role of ["anon","authenticated"]) {
    await db.exec("set role "+role);
    await assert.rejects(db.query(query,["poll",null,null,null,null,[]]),/permission denied/);
    await assert.rejects(db.query(publish,["profile",null,null,null,null,null,null,null]),/permission denied/);
    await assert.rejects(db.query(photoQuery,[null,null]),/permission denied/);
    await assert.rejects(db.query(privateQuery,["portrait-get",null,null,""]),/permission denied/);
    await assert.rejects(db.query(cards,[""]),/permission denied/);
    await assert.rejects(db.query(accountQuery,Array(5).fill(null)),/permission denied/);
    await assert.rejects(db.query(accessQuery,Array(11).fill(null)),/permission denied/);
    await assert.rejects(db.query(authorizedQuery,Array(9).fill(null)),/permission denied/);
    await assert.rejects(db.query(roleQuery,[null]),/permission denied/);
    await assert.rejects(db.query(reviewQuery,Array(3).fill(null)),/permission denied/);
    for (const table of ["rooms","room_requests","channel_photos","portrait_vault","accounts","host_sessions","room_access","account_access"]) {
      await assert.rejects(db.exec("select * from tilawa."+table),/permission denied/);
    }
    await db.exec("reset role");
  }
  await db.exec("set role service_role");
  const raw = randomBytes(32).toString("hex");
  let handler,directory,sqlError, loseResponse=false;
  const mock = async (url,options)=>{
    try {
      assert.ok(!options.body.includes(raw));
      if(url==="test/rest/v1/rpc/tilawa_portrait"){
        const vault=JSON.parse(options.body);
        assert.deepEqual(Object.keys(vault).sort(),["op","pixels","signed_at","vault_id"]);
        const result=await db.query(privateQuery,[vault.op,vault.vault_id,vault.signed_at,vault.pixels]);
        return Response.json(result.rows[0].response);
      }
      const {op,room_id,actor,payload,signed_at,hashes,label,capability_hash,photo_base64,photo_revision,requested_revision,after_id,account_id,requested_role,device_label}=JSON.parse(options.body);
      if(url==="test/rest/v1/rpc/tilawa_teacher")
        return Response.json((await db.query(roleQuery,[room_id])).rows[0].response);
      if(url==="test/rest/v1/rpc/tilawa_channel_photo")return Response.json((await db.query(photoQuery,[room_id,requested_revision])).rows[0].response);
      if(url==="test/rest/v1/rpc/tilawa_catalog_cards")return Response.json((await db.query(cards,[after_id])).rows);
      if(url==="test/rest/v1/rpc/tilawa_catalog_set"){
        const {channel_id,issued}=JSON.parse(options.body);
        return Response.json((await db.query("select public.tilawa_catalog_set($1,$2,$3) as response",[channel_id,label,issued])).rows[0].response);
      }
      const authorized=["publish","register","host","account-get","account-set","join","request"].includes(op),publishing=["profile","photo","delete"].includes(op);
      assert.equal(url,"test/rest/v1/rpc/"+(authorized?"tilawa_access":publishing?"tilawa_room_publication":"tilawa_rooms"));
      const result=authorized
        ? await db.query(accessQuery,[op,account_id,signed_at,room_id,actor,label,requested_role,device_label,capability_hash,photo_base64,photo_revision])
        : publishing
        ? await db.query(publish,[op,room_id,actor,signed_at,label,capability_hash,photo_base64,photo_revision])
        : await db.query(query,[op,room_id,actor,payload,signed_at,hashes]);
      if (loseResponse) {loseResponse=false;return new Response(null,{status:503});}
      return Response.json(result.rows[0].response);
    } catch(e) {sqlError=e; throw e;}
  };
  const source=file=>stripTypeScriptTypes(read(file).replace(/^import .* from "npm:.*";/m,""));
  new Function("Deno","fetch","jpeg",source("index.ts"))({serve:h=>handler=h,env:{get:()=>"test"}},mock,jpeg);
  new Function("Deno","fetch","z",source("../catalog/index.ts"))({serve:h=>directory=h,env:{get:()=>"test"}},mock,z);
  const call = async (obj,status=200,origin="https://tilawa.wowfurniture.com.tr")=>{
    const body=JSON.stringify(await obj);
    const res=await handler(new Request("https://example.invalid",{method:"POST",body,
      headers:{"content-length":String(Buffer.byteLength(body)),"content-type":"application/json",origin}}));
    if (sqlError) throw sqlError;
    const data=await res.json();
    assert.equal(res.headers.get("cache-control"),"no-store");
    assert.equal(res.status,status,JSON.stringify(data));
    return data;
  };
  const approved=await identity(),guest=await identity();
  const owner=await identity(approved), student=await identity(guest), other=await identity();
  const {id}=owner, nick="أحمد";
  const operator=async sql=>{
    await db.exec("reset role");
    try {return await sql()} finally {await db.exec("set role service_role")}
  };
  const review=async (actor,revision,action)=>operator(async()=>
    (await db.query(reviewQuery,[actor.id,revision,action])).rows[0].response);
  const set=(actor,role,name=nick,issued=Date.now())=>actor.sign("account-set",JSON.stringify([name,role]),actor.id,issued);
  const badge=async id=>{
    const res=await handler(new Request("https://example.invalid?teacher="+id));
    assert.equal(res.status,200);assert.equal(res.headers.get("cache-control"),"no-store");
    return res.json();
  };
  await t.test("operator-only reviews, signed account edits and expiring non-public host leases",async()=>{
    await assert.rejects(db.query(reviewQuery,[approved.id,1,"approve"]),/permission denied/);
    await assert.rejects(db.exec("select * from tilawa.accounts"),/permission denied/);
    const account=await identity(), meeting=await identity(account), same=await identity(account);
    assert.deepEqual(await call(account.sign("account-get")),{status:"ok",state:"none",role:"student",name:""});
    const stamp=Date.now();
    const initial=await set(account,"student",nick,stamp);
    assert.deepEqual(await call(initial),{status:"ok",state:"student",role:"student",name:nick});
    await call(set(account,"approved"),400);
    await call(set(account,"teacher","@name"),400);
    await call(set(account,"teacher","ط".repeat(25)),400);
    await call(student.sign("account-get","",account.id),403);
    await call({...initial,value:JSON.stringify([nick,"teacher"])},403);
    await call(meeting.sign("host"),403);
    await call(meeting.sign("register",digest(raw)),403);
    assert.deepEqual(await review(account,1,"approve"),{status:"stale"});
    const application=await set(account,"sheikh",nick,stamp+1);
    assert.equal((await call(application)).state,"pending");
    await call(initial,409);
    await call(meeting.sign("publish",JSON.stringify(["حلقة",digest(raw)])),403);
    await call(meeting.sign("host"),403);
    assert.deepEqual(await badge(meeting.id),{role:null});
    assert.deepEqual(await review(account,1,"approve"),{status:"stale"});
    assert.deepEqual(await review(account,2,"approve"),{status:"ok",state:"approved",revision:3});
    assert.deepEqual(await call(application),{status:"ok",state:"approved",name:nick,role:"sheikh"});
    const host=await meeting.sign("host"),unbound={...host};
    delete unbound.teacher;
    await call(unbound,403);
    await call({...await same.sign("host","",same.id,host.issued),teacher:host.teacher},403);
    await call({...await meeting.sign("host","",meeting.id,host.issued+1),teacher:host.teacher},403);
    await call({...await meeting.sign("register",digest(raw),meeting.id,host.issued),teacher:host.teacher},403);
    assert.deepEqual(await call(host),{status:"ok",role:"sheikh"});
    assert.deepEqual(await badge(meeting.id),{role:"sheikh"});
    assert.equal((await db.query(cards,[""])).rows.length,0);
    await call(meeting.sign("profile"),404);
    assert.equal((await call(set(account,"teacher",nick,stamp+2))).state,"pending");
    assert.deepEqual(await badge(meeting.id),{role:null});
    assert.equal((await review(account,4,"approve")).state,"approved");
    assert.deepEqual(await badge(meeting.id),{role:null});
    await call(meeting.sign("host","",meeting.id,host.issued+2));
    assert.deepEqual(await badge(meeting.id),{role:"teacher"});
    await operator(()=>db.exec("update tilawa.host_sessions set expires=now()-interval '1 second'"));
    assert.deepEqual(await badge(meeting.id),{role:null});
    assert.equal((await call(set(account,"teacher","علي",stamp+3))).state,"pending");
    assert.deepEqual(await review(account,6,"approve"),{status:"ok",state:"approved",revision:7});
    await call(meeting.sign("host"));
    assert.equal((await review(account,7,"revoke")).state,"denied");
    assert.deepEqual(await badge(meeting.id),{role:null});
    await call(meeting.sign("host"),403);
    assert.equal((await call(set(account,"teacher","علي"))).state,"denied");
  });
  await t.test("legacy signed directory cannot publish, direct legacy RPCs cannot bypass activation",async()=>{
    const legacy=async title=>{
      const issued=Date.now();
      const signed=await owner.proof("tariq/owner/1/tilawa.catalog.v1|"+JSON.stringify([id,title,issued]));
      const body=JSON.stringify({id,title,issued,...signed});
      return directory(new Request("https://example.invalid",{method:"POST",body,
        headers:{"content-length":String(Buffer.byteLength(body)),"content-type":"application/json"}}));
    };
    assert.equal((await legacy("حلقة")).status,403);
    assert.equal((await legacy(null)).status,200);
    await assert.rejects(db.query("select public.tilawa_catalog_set($1,'test',$2)",[id,Date.now()]),/Teacher authorization/);
    await assert.rejects(db.query(query,["register",id,owner.pub,digest(raw),Date.now(),[]]),/Teacher authorization/);
    await assert.rejects(db.query(publish,["publish",id,owner.pub,Date.now(),"room",digest(raw),null,null]),/Teacher authorization/);
  });
  assert.equal((await call(set(approved,"teacher"))).state,"pending");
  assert.equal((await review(approved,1,"approve")).state,"approved");
  assert.equal((await call(set(guest,"student"))).state,"student");
  const poll=(token=raw)=>call({action:"poll",tokens:[token]},200,"");
  const req=await student.sign("request",nick,id);
  const reg=await owner.sign("register",digest(raw));
  await call(req,404);
  await call(reg,403,"https://invalid.example");
  await call(reg);
  await call(reg);
  assert.deepEqual(await call(owner.sign("profile")),{status:"ok",title:null,photo:null});
  await call({...req,value:"عمر"},403);
  await call(student.sign("request",nick,id,Date.now(),"owner"),403);
  await call(student.sign("request","https://not-allowed",id),400);
  await call(student.sign("inbox","",id),403);
  await call(student.sign("delete","",id),403);
  await call(owner.sign("delete","",id,Date.now()-130000),409);
  await call({action:"poll",tokens:Array(31).fill(raw)},400);
  assert.equal((await call(req)).state,"pending");
  const first=await poll();
  assert.ok(first.stamp>0);
  assert.deepEqual(await poll("f".repeat(64)),{status:"ok",stamp:0});
  assert.equal((await call(req)).state,"pending");
  assert.deepEqual(await poll(),first);
  assert.equal((await call(other.sign("status","",id))).state,"none");
  assert.deepEqual((await call(owner.sign("inbox"))).items,[{pub:student.pub,name:nick}]);
  const yes=await owner.sign("decide","approve:"+student.pub);
  await call(yes);
  await call(yes);
  assert.equal((await call(student.sign("status","",id))).state,"approved");
  assert.equal((await poll()).stamp,0);
  await call(owner.sign("decide","deny:"+student.pub,id,yes.issued+1));
  await call(yes,409);
  assert.equal((await call(req)).state,"denied");
  await db.exec("update tilawa.room_requests set expires=0");
  assert.equal((await call(student.sign("status","",id))).state,"none");
  await call(student.sign("request",nick,id));
  const deletion=await owner.sign("delete");
  await call(deletion);
  await call(deletion);
  await call(owner.sign("profile"),404);
  await call(reg,409);
  await call(req,404);
  assert.equal((await db.query("select count(*)::int as n from tilawa.room_requests")).rows[0].n,0);
  await operator(()=>db.query("insert into tilawa.channels(id,title,stamp) values ($1,'legacy',1)",[other.id]));
  assert.equal((await call(student.sign("request",nick,other.id))).state,"pending");
  assert.equal((await call(other.sign("inbox"))).items.length,1);
  assert.deepEqual(await call(other.sign("profile")),{status:"ok",title:"legacy",photo:null});

  const teacher=await identity(approved), room=teacher.id, title="حلقة الإتقان";
  const base=Date.now()-20000;
  const pack=(name=title,hash=digest(raw))=>JSON.stringify([name,hash]);
  const create=await teacher.sign("publish",pack(),room,base);
  const info=()=>call(teacher.sign("profile"));
  const persisted=async()=> (await db.query(
    "select r.token_digest,c.title from tilawa.rooms r full join tilawa.channels c using(id) where id=$1",[room])).rows;
  await t.test("owner proof covers the exact title, capability hash and action",async()=>{
    await call(teacher.sign("profile"),404);
    await call(teacher.sign("profile","nonempty"),400);
    await call(student.sign("profile","",room),403);
    await call(student.sign("publish",pack(),room),403);
    await call(teacher.sign("publish",pack(),room,base,"listener"),403);
    await call({...create,value:pack("تغيير")},403);
    await call({...create,value:pack(title,digest("tampered"))},403);
    const altered={...create,action:"profile",value:""};
    delete altered.teacher;
    await call(altered,403);
    await call(teacher.sign("publish",pack(),room,base-130000),409);
    for (const name of [""," padded","12",null,{}, "أ".repeat(37),"أ\u202E","أ\nب","أ#room=","أ@","https://x","www.x","a".repeat(32)]) {
      await call(teacher.sign("publish",pack(name)),400);
    }
    for (const invalid of ["invalid",pack()+" ",pack(title,"x"),JSON.stringify([title]),JSON.stringify([title,digest(raw),nick])]) {
      await call(teacher.sign("publish",invalid),400);
    }
    assert.deepEqual(await persisted(),[]);
  });
  await t.test("lost response and concurrent signed retries create one public channel and registration",async()=>{
    loseResponse=true;
    await call(create,503);
    assert.deepEqual(await info(),{status:"ok",title,photo:null});
    // PGlite serializes SQL on one connection; exercise concurrent Edge requests
    // and both arrival orders separately below.
    const retries=await Promise.all(Array.from({length:10},(_,i)=>
      call(i%2 ? create : teacher.sign("publish",pack(),room,base+10-i))));
    for(const retry of retries)assert.deepEqual(retry,{status:"ok",photo:null});
    await call(teacher.sign("publish",pack(),room,base+1));
    await call(create);
    const stamps=(await db.query("select r.changed,c.stamp from tilawa.rooms r join tilawa.channels c using(id) where id=$1",[room])).rows;
    assert.deepEqual(stamps,[{changed:base+10,stamp:base+10}]);
    assert.deepEqual(await persisted(),[{token_digest:digest(raw),title}]);
    assert.equal((await call(student.sign("request",nick,room))).state,"pending");
    assert.ok((await poll()).stamp>0);
    assert.deepEqual(await info(),{status:"ok",title,photo:null});
  });
  await t.test("rename throttle, stale replay, unlist and delete preserve privacy and roll back both writes",async()=>{
    const renamed="حلقة التجويد", next=digest("rotation");
    const change=await teacher.sign("publish",pack(renamed,next),room,base+2000);
    await call(teacher.sign("publish",pack(renamed,next),room,base+12),429);
    assert.deepEqual(await persisted(),[{token_digest:digest(raw),title}]);
    await call(change);
    await call(create,409);
    assert.deepEqual(await info(),{status:"ok",title:renamed,photo:null});
    assert.equal((await poll()).stamp,0);
    const hide=await db.query("select public.tilawa_catalog_set($1,null,$2) as status",[room,base+4000]);
    assert.equal(hide.rows[0].status,"ok");
    await call(change,409);
    await call(teacher.sign("publish",pack(),room,base+3500),409);
    assert.deepEqual(await persisted(),[{token_digest:next,title:null}]);
    assert.deepEqual(await info(),{status:"ok",title:null,photo:null});
    await call(teacher.sign("delete","",room,base+5000));
    await call(teacher.sign("publish",pack(),room,base+4500),409);
    await call(teacher.sign("profile"),404);
    assert.deepEqual(await persisted(),[{token_digest:null,title:null}]);
  });
  const photoOwner=await identity(approved), channel=photoOwner.id;
  const jpg=(value,width=48)=>jpeg.encode({width,height:48,data:Buffer.alloc(width*48*4,value),comments:["EXIF GPS"]},80).data;
  const encoded=buf=>"data:image/jpeg;base64,"+buf.toString("base64");
  const photo1=encoded(jpg(50)), photo2=encoded(jpg(170));
  const upload=(pic,offset)=>photoOwner.sign("photo",pic,channel,base+offset);
  const withPhoto=(pic,offset)=>photoOwner.sign("publish",JSON.stringify([title,digest(raw),pic]),channel,base+offset);
  const listing=async()=>{
    const response=await directory(new Request("https://example.invalid"));
    assert.equal(response.status,200);
    return (await response.json()).items.find(row=>row.id===channel);
  };
  const get=async (pic,status=200)=>{
    const res=await handler(new Request("https://example.invalid?id="+channel+"&photo="+digest(pic)));
    assert.equal(res.status,status);
    assert.equal(res.headers.get("cache-control"),"no-store");
    if(status===200){
      assert.equal(res.headers.get("content-type"),"image/jpeg");
      assert.equal(res.headers.get("x-content-type-options"),"nosniff");
      const bytes=Buffer.from(await res.arrayBuffer());
      assert(!bytes.includes(Buffer.from("EXIF GPS")));
      assert.equal(jpeg.decode(bytes).width,48);
    }
  };
  await t.test("only the owner can upload bounded JPEG pixels and no metadata escapes",async()=>{
    await call(upload(photo1,0),404);
    await call(student.sign("photo",photo1,channel),403);
    const invalid=[null,"data:image/png;base64,AA==",encoded(Buffer.from("not a JPEG")),
      encoded(jpg(10,513)),encoded(Buffer.concat([jpg(9),Buffer.from([255,217])])),
      encoded(Buffer.concat([jpg(0).subarray(0,2),Buffer.alloc(33000),Buffer.from([255,217])]))];
    for(const image of invalid)await call(withPhoto(image,0),400);
    await call(photoOwner.sign("profile"),404);
    const request=await withPhoto(photo1,0);
    await call({...request,value:request.value.replace(photo1,photo2)},403);
    const expected={status:"ok",photo:digest(photo1)};
    assert.deepEqual(await call(request),expected);
    assert.deepEqual(await call(request),expected);
    assert.deepEqual(await call(photoOwner.sign("profile")),{...expected,title});
    assert.deepEqual(await listing(),{id:channel,title,photo:expected.photo});
    await get(photo1);
    await get(photo2,404);
    assert.equal((await handler(new Request("https://example.invalid?id="+channel+"&photo=bad"))).status,400);
  });
  await t.test("rename preserves, uncertain replacement reconciles, removal blocks replay and purges bytes",async()=>{
    const renamed="حلقة الإحسان";
    await call(photoOwner.sign("publish",pack(renamed),channel,base+2000));
    assert.deepEqual(await listing(),{id:channel,title:renamed,photo:digest(photo1)});
    loseResponse=true;
    const replacement=await upload(photo2,2100);
    await call(replacement,503);
    assert.deepEqual(await call(photoOwner.sign("profile")),{status:"ok",title:renamed,photo:digest(photo2)});
    await call(replacement);
    await get(photo1,404);
    await get(photo2);
    await call(upload("",2200));
    await get(photo2,404);
    await call(replacement,409);
    assert.deepEqual(await listing(),{id:channel,title:renamed});
    const bytes=await db.query("select image,revision from tilawa.channel_photos where channel_id=$1",[channel]);
    assert.deepEqual(bytes.rows,[{image:null,revision:null}]);
    await call(withPhoto(photo1,4000));
    await get(photo1);
    await call(withPhoto("",4100));
    await get(photo1,404);
  });
  await t.test("old directory hide and single owner delete both erase the cloud photo",async()=>{
    const absent=async()=>{
      assert.equal(await listing(),undefined);
      await get(photo1,404);
      const stored=await db.query("select 1 from tilawa.channel_photos where channel_id=$1",[channel]);
      assert.equal(stored.rows.length,0);
    };
    await call(upload(photo1,4200));
    await db.query("select public.tilawa_catalog_set($1,null,$2)",[channel,base+5000]);
    await absent();
    await call(upload(photo2,5200),404);
    await call(withPhoto(photo1,4100),409);
    await call(withPhoto(photo1,7000));
    await get(photo1);
    await call(student.sign("request",nick,channel));
    await call(photoOwner.sign("delete","",channel,base+7100));
    await absent();
    await call(photoOwner.sign("profile"),404);
    await call(student.sign("status","",channel),404);
    assert.equal((await db.query("select 1 from tilawa.room_requests where channel_id=$1",[channel])).rows.length,0);
  });
  await t.test("vault-only owner proof, fixed RGB size, no public photo or directory access",async()=>{
    const vault=await identity(),otherVault=await identity(),rgb=randomBytes(6912).toString("base64"),blank={status:"ok",portrait:""};
    const sign=(value,time=base)=>vault.sign("portrait-set",value,vault.id,time);
    const read=()=>vault.sign("portrait-get");
    assert.deepEqual(await call(read()),blank);
    await call(vault.sign("portrait-get","extra"),400);
    for(const wrong of [rgb.slice(1),rgb+"A",rgb.slice(1)+"=",rgb.slice(1)+" ",photo1]){
      await call(sign(wrong),400);
    }
    assert.equal((await db.query(privateQuery,["portrait-set",vault.id,base,"bad"])).rows[0].response.status,"invalid");
    await call(vault.sign("portrait-set",rgb,vault.id,base,"listener"),403);
    await call(sign(rgb,base-180000),409);
    const saved=await sign(rgb);
    await call({...saved,value:""},403);
    await call({...saved,action:"portrait-get",value:""},403);
    await call({...saved,room_id:room},400);
    assert.deepEqual(await call(saved),{status:"ok"});
    assert.deepEqual(await call(saved),{status:"ok"});
    assert.deepEqual(await call(read()),{status:"ok",portrait:rgb});
    await call(student.sign("portrait-get","",vault.id),403);
    await call(student.sign("portrait-set","",vault.id),403);
    assert.deepEqual(await call(otherVault.sign("portrait-get")),blank);
    await call(vault.sign("profile"),404);
    assert.equal((await db.query(cards,[""])).rows.some(row=>row.id===vault.id),false);
    const image=await handler(new Request("https://example.invalid?id="+vault.id+"&photo="+digest(rgb)));
    assert.equal(image.status,404);
    const updated=randomBytes(6912).toString("base64");
    await call(sign(updated,base+5),429);
    await db.query("update tilawa.portrait_vault set saved_at=now()-interval '2 seconds' where id=$1",[vault.id]);
    await call(sign(updated,base+6));
    await call(vault.sign("portrait-get","",vault.id,base+1),409);
    assert.deepEqual(await call(read()),{status:"ok",portrait:updated});
    await call(sign("",base+7));
    await call(saved,409);
    assert.deepEqual(await call(read()),blank);
    assert.equal((await db.query("select rgb from tilawa.portrait_vault where id=$1",[vault.id])).rows[0].rgb,null);
    await db.query("update tilawa.portrait_vault set changed=$1 where id=$2",[Date.now()-200000,vault.id]);
    await call(otherVault.sign("portrait-set",updated));
    assert.equal((await db.query("select 1 from tilawa.portrait_vault where id=$1",[vault.id])).rows.length,0);
    await db.exec("insert into tilawa.portrait_vault(id,changed) select 'd18f0'||lpad(to_hex(i),27,'0'),floor(extract(epoch from now())*1000)::bigint from generate_series(1,100) i");
    await call(sign(rgb),429);
    await call(otherVault.sign("portrait-set",""));
    assert.deepEqual(await call(otherVault.sign("portrait-get")),blank);
  });
  await require("./test-access.cjs")({t,db,call,identity,set,operator,badge,review,handler,cards,digest,raw});
  await t.test("catalog capacity rejection cannot leave a half-created room",async()=>{
    await operator(()=>db.exec("insert into tilawa.channels(id,title,stamp) select 'd18f0'||lpad(to_hex(i),27,'0'),'full',1 from generate_series(1,100) i"));
    const extra=await identity(approved);
    await call(extra.sign("publish",JSON.stringify([title,digest(raw),photo1])),429);
    await call(extra.sign("profile"),404);
    const rows=await db.query("select 1 from tilawa.rooms where id=$1",[extra.id]);
    assert.equal(rows.rows.length,0);
  });
});
