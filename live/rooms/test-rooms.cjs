// Run with Node 24 and @electric-sql/pglite on NODE_PATH. No network or live DB.
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { createHash, randomBytes } = require("node:crypto");
const { stripTypeScriptTypes } = require("node:module");
const { PGlite } = require("@electric-sql/pglite");
const read = file => readFileSync(join(__dirname,file),"utf8");
const digest = s => createHash("sha256").update(s).digest("hex");
const alg = {name:"ECDSA",hash:"SHA-256"};
async function identity() {
  const {privateKey,publicKey}=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},false,["sign","verify"]);
  const pub = Buffer.from(await crypto.subtle.exportKey("raw",publicKey)).toString("hex");
  const id = "d18f0"+digest("tariq/owner/1/"+pub).slice(5,32);
  async function sign(action,value="",room=id,issued=Date.now(),role=["request","status"].includes(action)?"listener":"owner") {
    const encoded = Buffer.from("tariq/"+role+"/1/tilawa.rooms.v1|"+JSON.stringify([action,room,issued,value]));
    const sig=Buffer.from(await crypto.subtle.sign(alg,privateKey,encoded)).toString("hex");
    return {action,value,id:room,issued,pub,sig};
  }
  return {id,pub,sign};
}

test("signed room lifecycle, private notifications and role boundaries",async t=>{
  const db = new PGlite();
  t.after(()=>db.close());
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  await db.exec(read("../catalog/schema.sql"));
  await db.exec(read("schema.sql"));
  const query = "select public.tilawa_rooms($1,$2,$3,$4,$5,$6) as response";
  for (const role of ["anon","authenticated"]) {
    await db.exec("set role "+role);
    await assert.rejects(db.query(query,["poll",null,null,null,null,[]]),/permission denied/);
    for (const table of ["rooms","room_requests"]) {
      await assert.rejects(db.exec("select * from tilawa."+table),/permission denied/);
    }
    await db.exec("reset role");
  }
  await db.exec("set role service_role");
  const raw = randomBytes(32).toString("hex");
  let handler, sqlError;
  const mock = async (url,options)=>{
    try {
      assert.equal(url,"test/rest/v1/rpc/tilawa_rooms");
      assert.ok(!options.body.includes(raw));
      const {op,room_id,actor,payload,signed_at,hashes}=JSON.parse(options.body);
      const result=await db.query(query,[op,room_id,actor,payload,signed_at,hashes]);
      return Response.json(result.rows[0].response);
    } catch(e) {sqlError=e; throw e;}
  };
  new Function("Deno","fetch",stripTypeScriptTypes(read("index.ts")))({serve:h=>handler=h,env:{get:()=>"test"}},mock);
  const call = async (obj,status=200,origin="https://tilawa.wowfurniture.com.tr")=>{
    const body=JSON.stringify(await obj);
    const res=await handler(new Request("https://example.invalid",{method:"POST",body,
      headers:{"content-length":String(Buffer.byteLength(body)),"content-type":"application/json",origin}}));
    if (sqlError) throw sqlError;
    const data=await res.json();
    assert.equal(res.status,status,JSON.stringify(data));
    return data;
  };
  const owner=await identity(), student=await identity(), other=await identity();
  const {id}=owner, nick="أحمد";
  const poll=(token=raw)=>call({action:"poll",tokens:[token]},200,"");
  const req=await student.sign("request",nick,id);
  const reg=await owner.sign("register",digest(raw));
  await call(req,404);
  await call(reg,403,"https://invalid.example");
  await call(reg);
  await call(reg);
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
  await call(reg,409);
  await call(req,404);
  assert.equal((await db.query("select count(*)::int as n from tilawa.room_requests")).rows[0].n,0);
  await db.query("insert into tilawa.channels(id,title,stamp) values ($1,'legacy',1)",[other.id]);
  assert.equal((await call(student.sign("request",nick,other.id))).state,"pending");
  assert.equal((await call(other.sign("inbox"))).items.length,1);
});
