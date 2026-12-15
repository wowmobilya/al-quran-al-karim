'use strict';
// Exercise the bundled shell and real IndexedDB/WebCrypto keys. Only the
// network is simulated. Each new browser context starts without an account.
const assert=require('node:assert/strict');
const {webcrypto,createHash}=require('node:crypto');
const path=require('node:path');
const {chromium,webkit}=require('playwright');
const {verifyTeacher}=require('./account-fixture.cjs');
const base='https://wowmobilya.github.io/al-quran-al-karim/live/';
const service='https://sldthbnigivpsqixccah.supabase.co/functions/v1/';
const headers={'access-control-allow-origin':new URL(base).origin,'access-control-allow-methods':'GET, POST, OPTIONS',
  'access-control-allow-headers':'content-type','cache-control':'no-store'};

async function server(page){
  const api={account:null,portrait:'',actions:[],errors:[]};
  const keys={};
  page.on('pageerror',error=>api.errors.push(error.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=req.url();
    const send=(json,status=200)=>route.fulfill({json,headers,status});
    if(['quran.html','icon-192.png','icon-512.png'].some(name=>url.split('?')[0]===base+name))
      return route.fulfill({path:path.join(__dirname,url.split('?')[0].slice(base.length))});
    if(url.startsWith(base+'version.json?'))return send(require('./version.json'));
    if(url===service+'tilawa-directory')return send({items:[],next:null});
    if(url.startsWith('blob:'))return route.continue();
    if(url!==service+'tilawa-rooms')return route.abort();
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
    const data=req.postDataJSON(),{action,value,pub,sig,issued,id}=data;
    api.actions.push(action);
    try{
      const key=await webcrypto.subtle.importKey('raw',Buffer.from(pub,'hex'),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
      const signed='tariq/owner/1/tilawa.rooms.v1|'+JSON.stringify([action,id,issued,value]);
      assert(await webcrypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,Buffer.from(sig,'hex'),Buffer.from(signed)));
      if(action==='host'){
        await verifyTeacher(data);
        assert.equal(data.teacher.pub,keys.account);
        assert.equal(api.account.state,'denied');
        return send({status:'forbidden'},403);
      }
      const [kind]=action.split('-');
      assert(['account','portrait'].includes(kind),action);
      assert.equal(id,'d18f0'+createHash('sha256').update('tariq/owner/1/'+pub).digest('hex').slice(5,32));
      if(kind==='account')api.id=id;
      keys[kind]??=pub;
      assert.equal(keys[kind],pub,'key changed on reload');
      if(keys.portrait)assert.notEqual(keys.portrait,keys.account);
      if(action==='portrait-set'){
        if(value)assert.match(value,/^[a-zA-Z0-9+/]{9216}$/);
        api.portrait=value;
        return send({status:'ok'});
      }
      if(action==='portrait-get')return send({status:'ok',portrait:api.portrait});
      if(action==='account-set'){
        const [name,role]=JSON.parse(value);
        assert(['student','sheikh','teacher'].includes(role));
        api.account={name,role,state:role==='student'?'student':'pending'};
      }else assert.equal(action,'account-get');
      return send({status:'ok',...(api.account||{state:'none'})});
    }catch(e){api.errors.push(e.message);return send({status:'invalid'},400)}
  });
  return api;
}

async function fits(page){
  const dimensions=await page.locator('#tlIdentity').evaluate(el=>{
    const box=el.getBoundingClientRect();
    return {left:box.left,top:box.top,right:innerWidth-box.right,bottom:innerHeight-box.bottom,
      spare:el.clientWidth-el.scrollWidth,scroll:scrollY};
  });
  assert(Object.values(dimensions).every(x=>x>=-1)&&!dimensions.scroll,JSON.stringify(dimensions));
}

async function locked(p,api){
  await p.waitForSelector('#tlAccount');
  const before=api.actions.slice();
  assert.equal(await p.locator('#tlHost:visible,#tlMine:visible,#tlNewChannel:visible,#tlSaved:visible,#tlInbox:visible').count(),0);
  await p.evaluate(()=>{
    for(const id of ['tlHost','tlNewChannel','tlSaved'])document.getElementById(id).click();
  });
  assert(!await p.isVisible('#livePane'));
  assert.equal(await p.getAttribute('#tlSaved','aria-pressed'),'false');
  await p.tap('#tlJoin');
  assert(!await p.isVisible('#lessonAsHost'));
  await p.evaluate(()=>document.querySelector('#lessonAsHost').click());
  assert.equal(await p.getAttribute('#lessonAsGuest','aria-pressed'),'true');
  await p.tap('#liveBack');
  assert.deepEqual(api.actions.filter(a=>['register','host','publish'].includes(a)),
    before.filter(a=>['register','host','publish'].includes(a)));
}

async function scenario(browser,role,theme='light'){
  const p=await browser.newPage({viewport:{width:360,height:740},locale:'ar',isMobile:true,hasTouch:true,
    colorScheme:theme,reducedMotion:'reduce',serviceWorkers:'block'});
  p.setDefaultTimeout(5500);
  const api=await server(p),context=p.context();
  const start=base+'quran.html';
  try{
    if(role==='offline')await context.setOffline(true);
    await p.goto(start+(role==='teacher'?'#host':''));
    await p.waitForSelector('#tlIdentity:not([hidden])');
    await p.evaluate(()=>document.fonts.ready);
    await fits(p);
    if(process.env.TILAWA_SCREENSHOTS&&browser.browserType()===chromium&&['student','sheikh'].includes(role)){
      await p.screenshot({path:path.resolve(process.env.TILAWA_SCREENSHOTS,'account-'+theme+'.png')});
    }
    assert(!await p.isVisible('#tlIdRow'));
    await p.keyboard.press('Escape');
    assert(await p.isVisible('#tlIdentity:not([hidden])'));
    assert(!await p.isVisible('#tlIdentityBack'));
    assert.deepEqual(api.actions,[]);
    if(role==='offline'){
      await p.tap('#tlAccountOffline');
      await p.waitForSelector('#tlIdentity',{state:'hidden'});
      await p.waitForSelector('#tlAccount');
      assert(!await p.isVisible('#tlHost'));
      assert.deepEqual(api.actions,[]);
      return;
    }
    const name='حساب اختبار';
    await p.tap('#tlRoles input[value="'+role+'"]');
    if(role==='student'){
      for(const [width,height] of [[320,568],[568,320],[844,390],[360,740]]){
        await p.setViewportSize({width,height});await fits(p);
      }
      await p.setInputFiles('#tlPersonalFile',path.join(__dirname,'icon-512.png'));
      await p.locator('#tlCropZoom').press('ArrowRight');
      assert(Number(await p.inputValue('#tlCropZoom'))>1);
      await p.tap('#tlCropApply');
      await p.waitForSelector('#tlProfileFace canvas');
      assert.deepEqual(api.actions,[],'photo must wait for explicit submit');
    }
    await p.fill('#tlAccountName',name);
    await p.tap('#tlAccountApply');
    await p.waitForSelector('#tlIdentity',{state:'hidden'});
    assert.deepEqual(api.account,{role,name,state:role==='student'?'student':'pending'});
    if(role==='student')assert.equal(api.portrait.length,9216);
    await locked(p,api);
    if(role==='student')await p.evaluate(()=>{
      localStorage.setItem('tilawa.live.practiceMarks',JSON.stringify([[1,1,2],[114,6,2],[999,0,-1]]));
      localStorage.setItem('tilawa.live.practicePosition',JSON.stringify({s:1,a:1,word:2,page:false}));
      localStorage.setItem('tilawa.live.follow',JSON.stringify([{id:'d18f0'+'4'.repeat(27)}]));
    });
    await p.goto(start+'?reload#host');
    await p.waitForFunction(name=>document.querySelector('#tlProfileLink').textContent.includes(name),name);
    await p.waitForSelector('#tlAccount');
    await p.waitForSelector('#tlIdentity',{state:'hidden'});
    assert(api.actions.includes('account-get'));
    await locked(p,api);
    await p.tap('#tlAccount');
    await p.waitForSelector('#tlOverview');
    assert.equal(await p.locator('dialog[open]').count(),0);
    assert.equal(await p.getAttribute('#tlAccount','aria-pressed'),'true');
    assert.equal(await p.textContent('#tlProfileLabel'),name);
    assert(!await p.isVisible('#tlProfile'));
    assert.equal(await p.inputValue('#tlAccountName'),name);
    if(process.env.TILAWA_SCREENSHOTS&&browser.browserType()===chromium)
      await p.screenshot({path:path.resolve(process.env.TILAWA_SCREENSHOTS,'profile-'+role+'.png')});
    assert.equal(await p.textContent('#tlPublicId'),api.id);
    await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{window.copied=t}}}));
    await p.tap('#tlCopyId');
    assert.equal(await p.evaluate(()=>window.copied),api.id);
    await fits(p);
    if(role==='student'){
      await p.waitForSelector('#tlPortrait canvas');
      // The browser's Arabic locale can use either Arabic-Indic or Latin digits.
      const [two,one]=await p.evaluate(()=>[2,1].map(n=>new Intl.NumberFormat('ar').format(n)));
      assert.equal(await p.textContent('#tlMyMarks strong'),two);
      assert.equal(await p.textContent('#tlMyFollowing strong'),one);
      await p.tap('#tlMyMarks');assert(!await p.isVisible('#tlMarkList'));
      await p.tap('#tlMyMarks');assert.equal(await p.locator('.tl-jump').count(),2);
      await p.tap('#tlContinue');
      await p.waitForSelector('#tlPassage [aria-current=true][data-ref="1:1"][data-index="2"]');
      await p.tap('#tlCheckClose');
      await p.waitForFunction(()=>history.state?.screen==='account');
      await p.locator('.tl-jump').first().tap();
      await p.waitForSelector('#tlPassage [aria-current=true][data-ref="114:6"][data-index="2"]');
      await p.goBack({waitUntil:'commit'});
      await p.waitForSelector('#tlOverview');
      await p.waitForFunction(()=>document.querySelector('#tlContinue').textContent.includes('الناس'));
      await p.tap('#tlEditProfile');
      await p.fill('#tlAccountName','مسودة');
      await p.goBack({waitUntil:'commit'});await p.waitForSelector('#tlOverview');
      assert.equal(await p.textContent('#tlProfileLabel'),name);
      await p.tap('#tlMyFollowing');
      await p.waitForSelector('#tlFollowing[aria-pressed="true"]');
      await p.tap('#tlAccount');
      await p.tap('#tlEditProfile');
      assert.equal(await p.inputValue('#tlAccountName'),name);
      await p.waitForSelector('#tlProfileFace canvas');
      await p.tap('#tlRemovePhoto');
      await p.tap('#tlAccountApply');
      await p.waitForSelector('#tlOverview');
      assert.equal(api.portrait,'');
      await p.tap('#tlIdentityBack');await p.waitForSelector('#tlIdentity',{state:'hidden'});
      return;
    }
    assert(await p.isDisabled('#tlRoles input:checked'));
    assert(!await p.isVisible('#tlProfileLabel .tl-certified'));
    api.account.state='approved';
    await p.tap('#tlAccountRefresh');
    await p.waitForSelector('#tlProfileLabel .tl-certified');
    assert(await p.isVisible('#tlAccount'));
    assert(await p.isVisible('#tlMyRooms'));
    assert(await p.isVisible('#tlMyInbox'));
    await p.tap('#tlIdentityBack');
    await p.waitForSelector('#tlHost');
    await p.reload();
    await p.waitForSelector('#tlHost');
    await p.tap('#tlHost');
    await p.waitForSelector('#lessonStart');
    api.account.state='denied';
    if(browser.browserType()===chromium){
      await p.tap('#lessonStart');
      await p.waitForSelector('#tlAccount');
      assert.equal(api.actions.filter(a=>a==='host').length,1);
    }else{
      // Playwright's WebKit build has no RTCPeerConnection. Exercise
      // revocation on signed status reload without simulating WebRTC.
      await p.goto(start+'?recheck#host');
    }
    await p.waitForSelector('#tlAccount');
    await p.waitForFunction(name=>document.querySelector('#tlProfileLink').textContent.includes(name),name);
    await locked(p,api);
    await context.setOffline(true);
    await p.reload();
    await p.waitForSelector('#tlAccount');
    assert(!await p.isVisible('#tlHost'));
  }finally{
    await context.close();
    assert.deepEqual(api.errors,[]);
  }
}
(async()=>{
  for(const engine of [chromium,webkit]){
    const browser=await engine.launch();
    try{
      for(const role of ['student','sheikh','teacher','offline']){
        await scenario(browser,role,role==='sheikh'?'dark':'light');
        console.log('PASS',engine.name(),role,'account flow');
      }
    }finally{await browser.close()}
  }
})().catch(e=>{console.error(e);process.exitCode=1});
