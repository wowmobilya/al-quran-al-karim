const test=require('node:test'),assert=require('node:assert/strict');
const {handle}=require('./meter/handler.ts');
test('collector verifies session ownership before passing only an opaque digest and counters to storage',async()=>{
 const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
 const pub=Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('base64');
 const session=crypto.randomUUID(),counts=[142,308,7000,9511,8,2];
 const sig=Buffer.from(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},keys.privateKey,
   new TextEncoder().encode(JSON.stringify([session,...counts])))).toString('base64');
 const data={session,pub,sig,audioSent:142,audioReceived:308,videoSent:7000,videoReceived:9511,seconds:8,videoSeconds:2};
 const writes=[];
 async function post(changes={},origin='https://wowmobilya.github.io',write=async(...args)=>{writes.push(args);return true}){
   const body=JSON.stringify({...data,...changes});
   return (await handle(new Request('https://example.invalid/',{method:'POST',body,headers:{origin,
     'content-length':body.length,'content-type':'application/json'}}),write)).status;
 }
 assert.equal(await post(),204);
 assert.match(writes[0][0],/^[a-f0-9]{64}$/);assert.deepEqual(writes[0][1],counts);assert.equal(writes[0].length,2);
 assert.equal(await post({},'https://appassets.androidplatform.net'),204);
 assert.deepEqual(writes[1],writes[0]);
 assert.equal(await post({},'https://example.invalid'),403);
 for(const bad of [{seconds:10},{videoReceived:9555},{session:crypto.randomUUID()}])assert.equal(await post(bad),403);
 for(const bad of [{name:'bad'},{pub:'x'},{sig:'x'},{seconds:-2},{videoSeconds:15},{audioSent:null}])assert.equal(await post(bad),400);
 assert.equal(await post({},undefined,async()=>false),429);
 assert.equal(await post({},undefined,async()=>{throw Error()}),503);
 assert.equal(writes.length,2);
});
