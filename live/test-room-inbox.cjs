'use strict';
// Exercise the production IndexedDB vault and P-256 proofs with two isolated
// browser profiles. Only the edge RPC and the Android prompt are simulated.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const read=f=>require('node:fs').readFileSync(require('node:path').join(__dirname,f),'utf8').replace(/\r/g,'');
const app=read('quran.html');
function between(start,end){
  const a=app.indexOf(start),b=app.indexOf(end,a+1);
  assert(a>=0&&b>a,'Missing fixture boundary '+start);
  return app.slice(a,b);
}
const page=`<!doctype html><html dir="rtl" lang="ar"><meta charset="utf-8">
${between('<style>','</style>')}${read('src/room-inbox.css')}</style>
${between('<body class="reference-interface','<div hidden><img id="referenceSplashLogo"')}
<div id="tlFeed"></div><p id="tlNotice"></p>
<script>
${between("const ns='http://www.w3.org/2000/svg';",'const motion=')}
${between("const siteRoot=","async function sha(")}
${between('const classroomKeys=(function roomShelf()', '/*\nQR Code Generator')}
let activeTab='channels';
// The isolated inbox component does not mount the application identity
// screen. Supply its signing contract with a distinct non-exportable key.
const tilawaAccess={
  canHost:()=>true,name:()=>'',
  async proof(action,id,issued,pub){
    const account=await classroomKeys.listener('tilawa.account.v1');
    return classroomKeys.sign(account,'owner','tilawa.host.v1|'+JSON.stringify([action,id,issued,pub]));
  }
};
function syncFeedHistory(){}
window.calls=[];
window.prompt=(cmd,payload)=>{
  if(cmd!=='tilawa-room-alerts')throw Error('Unexpected prompt');
  const args=JSON.parse(payload);calls.push(args);
  return args.sync?'disabled':'pending';
};
${read('src/room-inbox.js')}
roomInbox.accessChanged(true);
window.testInbox={keys:classroomKeys,api:roomInbox};
</script></body></html>`;
const digest=text=>crypto.createHash('sha256').update(text).digest('hex');
async function run(){
  const browser=await chromium.launch();
  try{
    const errors=[],actions=[],pending=new Map();
    let fail=false,ownerId,registered;
    async function profile(width,native=false){
      const p=await browser.newPage({viewport:{width,height:670},locale:'ar',hasTouch:true,
        reducedMotion:'reduce',serviceWorkers:'block'});
      p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.message));
      await p.route('**/*',async route=>{
        const req=route.request();
        if(req.isNavigationRequest())return route.fulfill({contentType:'text/html',body:page});
        if(!req.url().endsWith('/functions/v1/tilawa-rooms'))return route.abort();
        const headers={'access-control-allow-origin':'*','access-control-allow-headers':'content-type','access-control-allow-methods':'POST, OPTIONS'};
        if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
        const packet=req.postDataJSON(),{id,pub,sig,value,issued,action}=packet;
        const countersigned=['register','request'].includes(action);
        assert.deepEqual(Object.keys(packet).sort(),['action','id','issued','pub','sig',...(countersigned?['teacher']:[]),'value']);
        if(countersigned)await require('./account-fixture.cjs').verifyTeacher(packet);
        const role=['request','status'].includes(action)?'listener':'owner';
        const key=await crypto.webcrypto.subtle.importKey('raw',Buffer.from(pub,'hex'),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
        const msg='tariq/'+role+'/1/tilawa.rooms.v1|'+JSON.stringify([action,id,issued,value]);
        assert(await crypto.webcrypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,Buffer.from(sig,'hex'),Buffer.from(msg)));
        if(role==='owner')assert.equal(id,'d18f0'+digest('tariq/owner/1/'+pub).slice(5,32));
        if(ownerId)assert.equal(id,ownerId);
        actions.push(action);
        let json={status:'ok'};
        if(action==='register')registered=value;
        if(action==='request')pending.set(pub,{name:value,pub});
        if(action==='status'||action==='request')json.state=pending.has(pub)?'pending':'none';
        if(action==='inbox')json.items=[...pending.values()];
        if(action==='decide'){
          if(fail)return route.fulfill({headers,status:503,json:{status:'unavailable'}});
          pending.delete(value.split(':')[1]);
        }
        return route.fulfill({headers,json});
      });
      await p.goto('https://'+(native?'appassets.androidplatform.net':'wowmobilya.github.io')+'/al-quran-al-karim/live/quran.html#channels');
      if(errors.length)throw Error(errors.join(', '));
      return p;
    }
    const owner=await profile(360,true),guest=await profile(320);
    ownerId=await owner.evaluate(async()=>{
      const {keys,api}=testInbox,r=await keys.create('قناة التلاوة');
      await Promise.all([api.register(r),api.register(r)]);
      return r.id;
    });
    assert.equal(actions.filter(a=>a==='register').length,1);
    assert.match(registered,/^[a-f0-9]{64}$/);
    const ask=async(p,name)=>{
      await p.evaluate(id=>testInbox.api.ask({id,title:'قناة التلاوة'}),ownerId);
      if(name)await p.fill('#tlAskName',name);
      await p.tap('#tlAskSubmit');
      await p.waitForSelector('#tlRoomInbox form[hidden]',{state:'attached'});
      await p.keyboard.press('Escape');
      return p.evaluate(async id=>{
        const {keys}=testInbox;
        const ident=await keys.listener('td-'+(await keys.digest('lesson|'+id)).slice(0,32));
        return keys.digest(ident.pub);
      },ownerId);
    };
    const first=await ask(guest,'مريم'),second=await ask(await profile(375),'');
    assert.equal(pending.size,2);
    await owner.evaluate(([id,key])=>testInbox.keys.update(id,row=>({...row,blocked:[{key,name:'طالب'}]})).then(()=>true),[ownerId,second]);
    await owner.evaluate(()=>window.dispatchEvent(new Event('tilawa-open-requests')));
    const card=name=>owner.locator('.tl-inbox-card').filter({hasText:name});
    await owner.waitForSelector('.tl-inbox-card');
    assert.equal(await card('طالب').locator('.tl-inbox-main').isDisabled(),true);
    assert(await owner.locator('#tlRoomInbox').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    await owner.tap('#tlRoomAlerts');
    assert.equal(await owner.evaluate(()=>calls.at(-1).sync),false);
    const tokens=await owner.evaluate(()=>calls.at(-1).tokens);
    assert.equal(tokens.length,1);
    assert.match(tokens[0],/^[a-f0-9]{64}$/);
    assert.notEqual(tokens[0],registered);
    assert.equal(digest(tokens[0]),registered);
    await owner.evaluate(()=>window.dispatchEvent(new CustomEvent('tilawa-room-alerts-status',{detail:'disabled'})));
    const stored=()=>owner.evaluate(async id=>(await testInbox.keys.find(id)).allowed,ownerId);
    fail=true;await card('مريم').locator('.tl-inbox-main').tap();
    await owner.waitForSelector('.tl-inbox-main:enabled');
    assert.deepEqual(await stored(),[]);
    fail=false;await card('مريم').locator('.tl-inbox-main').tap();
    await card('مريم').waitFor({state:'detached'});
    assert.deepEqual(await stored(),[{key:first,name:'مريم'}]);
    await card('طالب').locator('.tl-inbox-no').tap();
    await card('طالب').waitFor({state:'detached'});
    assert.deepEqual(await stored(),[{key:first,name:'مريم'}]);
    assert.equal(await owner.evaluate(id=>testInbox.api.remove({id}),ownerId),true);
    assert.deepEqual(await owner.evaluate(()=>calls.at(-1).tokens),[]);
    assert.equal(actions.at(-1),'delete');
    assert.deepEqual(errors,[]);
    console.log('PASS signed registration, join, retry, local permission, block, alerts, deletion');
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
