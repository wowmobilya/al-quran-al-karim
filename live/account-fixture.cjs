'use strict';
// This helper is never bundled. Only replace account verification, host
// authorization and badge lookup. Leave application state, IndexedDB,
// WebCrypto, and each test's existing service fixtures intact.
const assert=require('node:assert/strict');
const {webcrypto,createHash}=require('node:crypto');
const endpoint='https://sldthbnigivpsqixccah.supabase.co/functions/v1/tilawa-rooms';
const headers={'access-control-allow-origin':'*','access-control-allow-headers':'content-type',
  'access-control-allow-methods':'GET, POST, OPTIONS','cache-control':'no-store'};
async function verify({pub,sig},text){
  assert.match(pub,/^04[a-f0-9]{128}$/);
  assert.match(sig,/^[a-f0-9]{128}$/);
  const key=await webcrypto.subtle.importKey('raw',Buffer.from(pub,'hex'),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  assert(await webcrypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,Buffer.from(sig,'hex'),Buffer.from('tariq/owner/1/'+text)));
}
async function verifyTeacher({teacher,action,id,issued,pub}){
  assert.deepEqual(Object.keys(teacher).sort(),['pub','sig']);
  assert.notEqual(teacher.pub,pub);
  await verify(teacher,'tilawa.host.v1|'+JSON.stringify([action,id,issued,pub]));
}
module.exports=async function accountFixture(page,role='teacher',name=role==='student'?'طالب':'المعلّم'){
  let accountPub;
  await page.addInitScript(()=>localStorage.setItem('tilawa.live.account-v1','yes'));
  await page.route(endpoint+'**',async route=>{
    const request=route.request(),url=new URL(request.url());
    const send=json=>route.fulfill({headers,json});
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(request.method()==='GET'&&url.searchParams.has('teacher')){
      assert.match(url.searchParams.get('teacher'),/^d18f0[a-f0-9]{27}$/);
      return send({role:'teacher'});
    }
    if(request.method()!=='POST')return route.fallback();
    const data=request.postDataJSON();
    const {action,id,pub,issued,value}=data;
    if(!['account-get','host','join','register','publish','request'].includes(action))return route.fallback();
    if(action==='host'||action==='account-get'||action==='join'){
      if(action==='join')assert.match(value,/^d18f0[a-f0-9]{27}$/);
      else assert.equal(value,'');
      assert.equal(id,'d18f0'+createHash('sha256').update('tariq/owner/1/'+pub).digest('hex').slice(5,32));
      await verify(data,'tilawa.rooms.v1|'+JSON.stringify([action,id,issued,value]));
    }
    if(action==='account-get'){
      accountPub=pub;
      return send({status:'ok',role,state:role==='student'?'student':'approved',name});
    }
    if(action==='join'){
      assert.equal(pub,accountPub,'joining requires the active account key');
      return send({status:'ok',role:'teacher'});
    }
    if(action!=='request')assert.equal(role,'teacher');
    await verifyTeacher(data);
    assert.equal(data.teacher.pub,accountPub,'counter-signature must come from the active account');
    if(action==='host')return send({status:'ok',role});
    return route.fallback();
  });
};
module.exports.verifyTeacher=verifyTeacher;
