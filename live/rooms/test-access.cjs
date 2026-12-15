// Included by test-rooms.cjs to use its real signature, Edge and DB fixtures.
const assert=require("node:assert/strict");
module.exports=async function access({t,db,call,identity,set,operator,badge,review,handler,cards,digest,raw}){
  const faculty=await identity(), channel=await identity(faculty), guest=await identity();
  const listener=await identity(guest), stranger=await identity();
  const title=JSON.stringify(["مراجعة",digest(raw)]), id=channel.id;
  const join=()=>guest.sign("join",id);
  const apply=()=>listener.sign("request","أحمد",id);
  const mark=(actor,blocked,deleted=false)=>operator(()=>db.query(
    "update tilawa.account_access set blocked=$2,deleted=$3 where account_id=$1",[actor.id,blocked,deleted]));
  const listing=async()=>(await db.query(cards,[""])).rows.some(row=>row.id===id);
  await t.test("verified guest gate and bounded device label without trusting IP headers",async()=>{
    await assert.rejects(db.exec("select * from tilawa.account_access"),/permission denied/);
    await assert.rejects(db.exec("select * from tilawa.room_access"),/permission denied/);
    await assert.rejects(db.query("select public.tilawa_account('account-get',$1,1,null,null)",[guest.id]),/permission denied/);
    await assert.rejects(db.query("select public.tilawa_authorized_room('host',$1,'',1,$2,null,null,null,null)",[id,guest.id]),/permission denied/);
    await call(join(),403);
    await call(set(guest,"teacher"));
    const body=JSON.stringify(await guest.sign("account-get"));
    const res=await handler(new Request("https://example.invalid",{method:"POST",body,headers:{
      "content-length":String(Buffer.byteLength(body)),"content-type":"application/json",
      "x-forwarded-for":"203.0.113.42","x-real-ip":"198.51.100.1","cf-connecting-ip":"192.0.2.4",
      "user-agent":"Mozilla/5.0 (Linux; Android 14; SM-A135F Build/example; wv) Extra"
    }}));
    assert.deepEqual(await res.json(),{status:"ok",role:"teacher",state:"pending",name:"أحمد"});
    const info=await operator(()=>db.query("select last_ip,device,last_seen is not null as seen from tilawa.account_access where account_id=$1",[guest.id]));
    assert.deepEqual(info.rows,[{last_ip:null,device:"Android 14 · SM-A135F",seen:true}]);
    await call(set(faculty,"sheikh"));
    assert.equal((await review(faculty,1,"approve")).status,"ok");
    await call(channel.sign("publish",title));
    assert(await listing());
    assert.deepEqual(await call(join()),{status:"ok",role:null});
    await call(channel.sign("host"));
    assert.deepEqual(await call(join()),{status:"ok",role:"sheikh"});
    await call({...await join(),value:stranger.id},403);
    await call(guest.sign("join","bad-id"),400);
    await call(stranger.sign("request","أحمد",id),403);
    const req=await apply();
    const another=await identity(guest);
    await call({...await another.sign("request","أحمد",id,req.issued),teacher:req.teacher},403);
    await call({...await listener.sign("request","أحمد",stranger.id,req.issued),teacher:req.teacher},403);
    await call({...await listener.sign("request","أحمد",id,req.issued+1),teacher:req.teacher},403);
    assert.equal((await call(req)).state,"pending");
    assert.equal((await call(channel.sign("inbox"))).items.length,1);
  });
  await t.test("blocked and deleted applicants lose outstanding and new access",async()=>{
    for(const [status,blocked,deleted] of [["blocked",true,false],["deleted",true,true]]){
      await mark(guest,blocked,deleted);
      for(const cmd of [join(),apply(),guest.sign("account-get"),set(guest,"student")]){
        assert.deepEqual(await call(cmd,403),{status});
      }
      assert.deepEqual((await call(channel.sign("inbox"))).items,[]);
      await call(channel.sign("decide","approve:"+listener.pub),404);
    }
  });
  await t.test("suspended hosts, expired approval and explicit closure remove active badges and deny requests",async()=>{
    const student=await identity(),key=await identity(student);
    await call(set(student,"student"));
    const blockedRoom=async()=>{
      assert.deepEqual(await badge(id),{role:null});
      assert.equal(await listing(),false);
      assert.deepEqual(await call(student.sign("join",id),403),{status:"closed"});
      assert.deepEqual(await call(key.sign("request","أنس",id),403),{status:"closed"});
    };
    const hostDenied=async status=>{
      for(const cmd of [channel.sign("host"),channel.sign("register",digest(raw)),channel.sign("publish",title)])
        assert.deepEqual(await call(cmd,403),{status});
    };
    await mark(faculty,true);
    await blockedRoom();await hostDenied("blocked");
    await mark(faculty,false);
    assert.deepEqual(await badge(id),{role:null},'unblocking does not revive an old lease');
    await call(channel.sign("host"));
    await operator(()=>db.query("update tilawa.room_access set closed=true where channel_id=$1",[id]));
    await blockedRoom();await hostDenied("closed");
    await operator(()=>db.query("update tilawa.room_access set closed=false where channel_id=$1",[id]));
    await call(channel.sign("host"));
    assert.equal((await review(faculty,2,"revoke")).status,"ok");
    await blockedRoom();await hostDenied("forbidden");
    await mark(faculty,false,true);
    await hostDenied("deleted");
  });
};
