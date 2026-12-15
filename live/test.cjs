'use strict';
// Run after node live/build.cjs with Playwright >=1.48 and its Chromium installed.
// Standalone broadcast smoke test. Browser WebRTC with browser-generated test devices.
// All signaling is intercepted here. No real room, invitation or profile is published.
const { chromium }=require('playwright');
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
const root=__dirname;
const origin='https://wowmobilya.github.io',prefix='/al-quran-al-karim/live/';
const base=origin+prefix+'quran.html';
const mime={'.wasm':'application/wasm','.html':'text/html;charset=utf-8','.js':'application/javascript','.mjs':'application/javascript','.json':'application/json','.png':'image/png','.webp':'image/webp','.css':'text/css','.webmanifest':'application/manifest+json','.svg':'image/svg+xml'};
const secondVerse=JSON.parse(fs.readFileSync(path.join(repo,'quran.html'),'utf8').match(/<script id="quran-data"[^>]*>(.*?)<\/script>/s)[1]).surahs[0].ayahs[1];
const sockets=new Map();
const catalog=new Map();
const service='https://sldthbnigivpsqixccah.supabase.co/functions/v1/';
let published=0;
let pageErrors=0;
let browser;

function mockDirectory(route,url){
  const reply=(data,status=200)=>route.fulfill({status,json:data,headers:{
    'access-control-allow-origin':origin,'access-control-allow-headers':'content-type',
    'access-control-allow-methods':'GET, POST, OPTIONS'
  }});
  const req=route.request();
  if(req.method()==='OPTIONS')return reply({});
  if(url.pathname.endsWith('/tilawa-directory')&&req.method()==='GET'){
    const items=Array.from(catalog,([id,title])=>({id,title})).sort((a,b)=>a.id.localeCompare(b.id));
    return reply({items,next:null});
  }
  if(!url.pathname.endsWith('/tilawa-rooms')||req.method()!=='POST')return route.abort();
  const {action,id,value}=req.postDataJSON();
  if(!/^d18f0[a-f0-9]{27}$/.test(id))return reply({status:'invalid'},400);
  if(action==='publish'){
    const [title,digest]=JSON.parse(value);
    if(!title||!/^[a-f0-9]{64}$/.test(digest))return reply({status:'invalid'},400);
    catalog.set(id,title);published++;
    return reply({status:'ok'});
  }
  if(action==='profile')return reply({status:'ok',title:catalog.get(id)||''});
  if(action==='register')return reply({status:'ok'});
  if(action==='inbox')return reply({status:'ok',items:[]});
  if(action==='status')return reply({status:'ok',state:'none'});
  return reply({status:'invalid'},400);
}

// Count starts, not the presence protocol's normal lease renewals. Exercise
// delayed callbacks against the actual listing implementation in the bundle.
function checkPresence(){
  const html=fs.readFileSync(path.join(root,'quran.html'),'utf8');
  const start=html.indexOf('function publicListing(){'),end=html.indexOf('function buildLiveStage(',start);
  assert(start>=0&&end>start);
  const starts=[];
  let click,confirms=0;
  const el=()=>({dataset:{},append(){},setAttribute(){},removeAttribute(){delete this.dataset.sharing}});
  const room=require('node:vm').runInNewContext(html.slice(start,end)+';publicListing()',{
    el,button:(style,label,icon,action)=>{click=action;return el()},
    navigator:{onLine:true},window:{confirm(){confirms++;return true}},
    lessonDirectory:()=>({stop(){},publish(owner,callback){starts.push(callback)}})
  });
  const connected={connected:true,teacher:'host',me:'host',locked:false,reconnecting:false};
  const owner={id:'one',title:'حلقة',listed:true};
  const send=extra=>room.update({...owner},{...connected,...extra});
  for(const listed of [false,'pending',undefined]){
    room.reset();room.update({...owner,listed},connected);
  }
  room.update(null,connected);
  send({me:'listener'});
  assert.equal(starts.length,0,'no automatic listing for guests, temporary or unconfirmed rooms');
  send({reconnecting:true});assert.equal(starts.length,0);
  send();send();send();
  assert.equal(starts.length,1);assert.equal(confirms,0);
  send({reconnecting:true});send({reconnecting:true});send();send();
  assert.equal(starts.length,2,'a single restart on network recovery');
  starts[1]({status:'ready'});starts[0]({status:'error'});
  assert.equal(room.panel.dataset.sharing,'ready');
  click();send();send({reconnecting:true});send();
  starts[1]({status:'ready'});
  assert.equal(room.panel.dataset.sharing,undefined);assert.equal(starts.length,2);
  click();assert.equal(confirms,1);assert.equal(starts.length,3);
  send({reconnecting:true});send({locked:true,reconnecting:true});send();send();
  assert.equal(starts.length,3,'unlock must not silently republish');
  room.reset();send();assert.equal(starts.length,4,'new meeting uses confirmed visibility');
  room.reset();starts[3]({status:'ready'});assert(room.panel.hidden);
  console.log('PASS public presence consent, reconnection, stale callbacks, hide and lock');
}

// Keep polling in the test harness. The production page's strict CSP stays enabled.
async function waitForPage(page,predicate,arg,{timeout=9000,polling=50}={}){
  const deadline=Date.now()+timeout;
  do{
    if(await page.evaluate(predicate,arg))return;
    await page.waitForTimeout(polling);
  }while(Date.now()<deadline);
  assert.fail('Timed out waiting for expected page state');
}

async function client({width=390,height=844,hash='',scheme='light',reduced=false,role='teacher',name}={}){
  const touch=width<1000;
  const p=await browser.newPage({viewport:{width,height},hasTouch:touch,isMobile:touch,locale:'ar',reducedMotion:reduced?'reduce':'no-preference',colorScheme:scheme,serviceWorkers:'block'});
  p.setDefaultTimeout(9000);
  p.on('pageerror',()=>{pageErrors++});
  await p.route('**/*',r=>{
    const url=new URL(r.request().url());
    if(url.href.startsWith(service))return mockDirectory(r,url);
    if(url.origin!==origin)return r.abort();
    let route=url.pathname;
    if(route.startsWith(prefix))route=route.slice(prefix.length);
    else if(route.startsWith('/al-quran-al-karim/'))route=route.slice('/al-quran-al-karim/'.length);
    else return r.abort();
    if(!/^(?:asr\/)?[a-zA-Z0-9._-]+$/.test(route)||route.includes('..'))return r.abort();
    let file=path.join(root,route);
    if(!fs.existsSync(file)&&route.startsWith('asr/'))file=path.join(repo,route);
    if(!fs.existsSync(file))return r.fulfill({status:404,body:'missing'});
    return r.fulfill({path:file,contentType:mime[path.extname(file)]||'application/octet-stream'});
  });
  await p.routeWebSocket('**/*',ws=>{
    const id=new URL(ws.url()).searchParams.get('id');
    if(!id)return ws.close();
    if(sockets.has(id)){ws.send(JSON.stringify({type:'ID-TAKEN'}));return}
    sockets.set(id,ws);
    ws.onClose(()=>{if(sockets.get(id)===ws)sockets.delete(id)});
    ws.onMessage(payload=>{
      const m=JSON.parse(payload);if(m.type==='HEARTBEAT')return;
      const target=sockets.get(m.dst);
      if(target)target.send(JSON.stringify({...m,src:id}));
      else if(m.type==='OFFER')ws.send(JSON.stringify({type:'EXPIRE',src:m.dst}));
    });
    ws.send(JSON.stringify({type:'OPEN'}));
  });
  await p.addInitScript(()=>{
    window.testLinks=[];
    window.RTCPeerConnection=new Proxy(RTCPeerConnection,{construct(PC,[config]){
      const pc=new PC({...config,iceServers:[]});
      window.testLinks.push(pc);return pc;
    }});
    window.testMedia=[];
    const acquire=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia=async opts=>{
      const media=await acquire(opts);
      window.testMedia.push(...media.getTracks());
      return media;
    };
    window.presenceConfirms=0;
    window.confirm=message=>{
      if(String(message).includes('في البحث العام لهذا اللقاء'))window.presenceConfirms++;
      return true;
    };
  });
  await require('./account-fixture.cjs')(p,role,name);
  await p.goto(base+hash,{waitUntil:'domcontentloaded'});
  await p.waitForSelector(hash.startsWith('#room=')?'#lessonName':'#tlFeed');
  if(role==='teacher')await p.waitForSelector('html.tl-can-host',{state:'attached'});
  await waitForPage(p,()=>!!document.getElementById('lessonName')||!document.getElementById('tlError')?.hidden);
  await p.evaluate(async()=>{await document.fonts.ready});
  assert(await p.isHidden('#tlError'),'Standalone failed to open');
  return p;
}

async function noCapture(p){
  assert.equal(await p.evaluate(()=>window.testMedia.length),0,'Unexpected microphone or camera');
}

async function choosePortrait(p,color,cancel=false){
  const png=await p.evaluate(fill=>{
    const canvas=document.createElement('canvas');
    canvas.width=384;canvas.height=272;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle=fill;ctx.fillRect(0,0,384,272);
    return canvas.toDataURL().split(',')[1];
  },color);
  await p.locator('#tlPortraitFile').setInputFiles({
    name:'sample.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')
  });
  await p.tap(cancel?'#tlCropCancel':'#tlCropApply');
  await waitForPage(p,()=>!document.getElementById('tlPortraitPick').disabled);
  await p.waitForSelector('#tlPortraitPick canvas');
}

async function portraitColors(p,selector){
  return p.locator(selector).evaluateAll(nodes=>nodes.map(canvas=>{
    const [r,g,b]=canvas.getContext('2d').getImageData(24,24,1,1).data;
    return r>g&&r>b?'red':g>b?'green':'blue';
  }).sort());
}

async function fullScreen(p){
  const diagnostics=await p.evaluate(()=>{
    const nav=[...document.querySelectorAll('.view-tabs,.app-header,.content-toolbar,.audio-footer,#homePane,#toolsPane,#readPane')].filter(n=>n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden').map(n=>n.id||n.className);
    return {dir:getComputedStyle(document.body).direction,overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),nav};
  });
  assert.deepEqual(diagnostics,{dir:'rtl',overflow:0,nav:[]});
}

async function named(p,ids){
  for(const id of ids){
    const data=await p.locator('#'+id).evaluate(n=>{
      const r=n.getBoundingClientRect();
      return [n.getAttribute('aria-label')||n.title||n.innerText,Math.round(r.width),Math.round(r.height),r.left,r.right,innerWidth];
    });
    const [label,w,h,left,right,width]=data;
    assert(label.trim().length>0,id+' needs accessible label');
    assert(w>=40&&h>=40&&left>=-1&&right<=width+1,id+' touch bounds');
  }
}

async function publish(name,title){
  const before=published;
  const h=await client({width:390,height:844,reduced:true,name});
  await h.tap('#tlChannels');
  await h.tap('#tlNewChannel');
  await h.fill('#lessonRoomName','  ');
  await h.locator('#lessonRoomName').press('Enter');
  assert(await h.locator('#lessonRoomName[aria-invalid=true]:focus').count());
  await h.tap('#lessonStart');
  assert(await h.isVisible('#lessonRoomName[aria-invalid=true]'));
  await noCapture(h);
  await h.fill('#lessonName',name);
  await h.fill('#lessonRoomName',title);
  assert.equal(await h.locator('#lessonRoomName').getAttribute('aria-invalid'),null);
  await h.tap('#lessonStart');
  await h.waitForSelector('#lessonCopy');
  await h.tap('#lessonMembers');
  await h.tap('.ls-policy summary');
  assert.equal(published,before+1,'one durable publication per new channel');
  assert.equal(await h.getAttribute('#lessonPublic','aria-checked'),'true');
  await h.waitForSelector('.ls-public[data-sharing=ready]',{timeout:18000});
  assert.equal(await h.evaluate(()=>window.presenceConfirms),0);
  await h.tap('#lessonBack');
  await noCapture(h);
  return h;
}

async function directory(){
  const first=await publish('المعلّم يونس','حلقة النور');
  const second=await publish('المعلّم زيد','حلقة الفجر');
  const guest=await client({width:360,height:740,role:'student'});
  assert.equal(await guest.locator('#tlRail .tl-enter').count(),0);
  await guest.tap('#tlDiscover');
  await waitForPage(guest,()=>document.querySelectorAll('#tlRail .tl-slide .tl-enter').length===2,null,{timeout:18000});
  await guest.tap('#tlChannels');
  const channels=guest.locator('#tlCatalog .tl-channel');
  await waitForPage(guest,()=>document.querySelectorAll('#tlCatalog .tl-channel').length===2,null,{timeout:18000});
  const target=channels.filter({hasText:'حلقة الفجر'}).locator('.tl-follow');
  assert.equal(await target.getAttribute('aria-pressed'),'false');
  await target.tap();
  await guest.waitForSelector('#tlCatalog .tl-follow[aria-pressed=true]');
  assert.equal(await target.getAttribute('aria-pressed'),'true');
  await guest.tap('#tlFollowing');
  await waitForPage(guest,()=>document.querySelectorAll('#tlCatalog .tl-channel').length===1);
  assert((await channels.first().innerText()).includes('حلقة الفجر'));
  await fullScreen(guest);
  await noCapture(guest);
  await guest.tap('#tlAll');
  await waitForPage(guest,()=>document.querySelectorAll('#tlRail .tl-slide .tl-enter').length===2,null,{timeout:18000});
  console.log('PASS public channels, following only selected room, return to all');
  const cards=guest.locator('#tlRail .tl-slide').filter({has:guest.locator('.tl-enter')});
  await noCapture(guest);
  console.log('PASS two live public broadcasts',await cards.count());
  await fullScreen(guest);
  const titles=await cards.allInnerTexts();
  assert(titles.some(t=>t.includes('حلقة الفجر'))&&titles.some(t=>t.includes('حلقة النور')));
  await cards.nth(1).waitFor({state:'visible'});
  const shown=await cards.nth(1).boundingBox();
  const cdp=await guest.context().newCDPSession(guest);
  const finger=async(type,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:165,y,radiusX:3,radiusY:3}]});
  // A tap during Chromium's inertial swipe is consumed to stop scrolling.
  await guest.waitForTimeout(300);
  await finger('touchStart',650);
  for(let i=1;i<=10;i++){
    await finger('touchMove',650-i*62);
    await guest.waitForTimeout(34);
  }
  // Finish the drag with the finger stationary, so this test is independent
  // of the host computer's rendering speed and Chromium's fling timer.
  await guest.waitForTimeout(160);
  await finger('touchEnd');
  await guest.waitForTimeout(950);
  await waitForPage(guest,()=>{
    const c=document.querySelectorAll('#tlRail .tl-enter')[1]?.getBoundingClientRect();
    const rail=document.getElementById('tlRail');
    return rail.scrollHeight-rail.clientHeight-rail.scrollTop<3&&
      c&&c.top>=0&&c.bottom<=innerHeight&&document.getElementById('tlNext').disabled;
  },null,{polling:90});
  await cdp.detach();
  const moved=await cards.nth(1).boundingBox();
  assert(shown.y-moved.y>180,'vertical swipe did not move feed');
  await noCapture(guest);
  const [selected,idle]=(await cards.nth(1).innerText()).includes('حلقة الفجر')?[second,first]:[first,second];
  await cards.nth(1).locator('.tl-enter').tap();
  await guest.fill('#lessonName','طالب');
  await choosePortrait(guest,'#ee4444');
  assert.equal(await guest.isChecked('#tlPortraitShare'),false);
  await guest.tap('#lessonJoin');
  await selected.waitForSelector('.join-yes');
  await selected.waitForSelector('.join-picture:not(.tl-portrait):visible');
  assert(await idle.isHidden('.join-yes'));
  assert(await guest.isHidden('#lessonRaise'));
  await selected.tap('.join-yes');
  await guest.waitForSelector('#lessonRaise');
  await waitForPage(selected,()=>document.querySelectorAll('.ls-peer').length===2);
  assert.equal(await selected.locator('.ls-peer .tl-portrait').count(),0,'request photo stays private');
  await noCapture(guest);
  console.log('PASS approval on the chosen room only, no automatic capture');
  for(const p of [guest,second,first]){
    await p.tap('#lessonExit');
    await p.tap('#lessonLeaveConfirm');
    await p.close();
  }
}

async function layout(){
  for(const [width,height,scheme,reduced] of [[320,590,'light',true],[768,1024,'dark',false],[1320,820,'light',false]]){
    const p=await client({width,height,scheme,reduced});
    await fullScreen(p);
    await noCapture(p);
    await named(p,['tlHost','tlJoin','tlOptions','tlSearch','tlSaved','tlChannels','tlAll']);
    assert.equal(await p.locator('.tl-art img').getAttribute('alt'),'مصحف مفتوح، سورة العلق، الآية الأولى. ٱقْرَأْ بِٱسْمِ رَبِّكَ ٱلَّذِى خَلَقَ');
    if(width===320){
      await p.tap('#tlOptions');
      await p.tap('#tlTry');
      await p.waitForSelector('#tlCheck[open]');
      await p.selectOption('#tlCheckSurah','96');
      await p.tap('#tlPassage button[data-index="3"]');
      assert.equal(await p.locator('#tlPassage [aria-current=true]').textContent(),'رَبِّكَ');
      assert.equal(await p.locator('#tlPassage .tl-lit').count(),1);
      await p.selectOption('#tlCheckAyah','2');
      assert.equal(await p.locator('#tlPassage .tl-lit').count(),0);
      await p.tap('#tlCheckClose');
      await p.waitForSelector('#tlFeed');
      await noCapture(p);
    }
    if(width===768){
      await p.tap('#tlOptions');
      await p.waitForSelector('#tlSettings[open]');
      const before=await p.isChecked('#tlNight');
      await p.tap('#tlNight');
      assert.notEqual(await p.isChecked('#tlNight'),before);
      await p.tap('#tlClose');
      await p.waitForSelector('#tlSettings',{state:'hidden'});
      await noCapture(p);
      await p.tap('#tlSaved');
      await p.tap('#tlAll');
      await noCapture(p);
    }
    console.log('RTL layout',width,height,'scheme',scheme,'reduced motion',reduced);
    if(width>1000){
      await p.focus('#tlJoin');
      await p.keyboard.press('Enter');
    }else await p.tap('#tlJoin');
    await p.waitForSelector('#lessonJoin');
    await noCapture(p);
    await fullScreen(p);
    await p.goBack({waitUntil:'commit'});
    await p.waitForSelector('#tlFeed');
    await noCapture(p);
    await p.close();
  }
}

async function pair(){
  const h=await client({width:390,height:844,reduced:true});
  await h.tap('#tlHost');
  assert(await h.isVisible('#tlUsageShare')&&await h.isChecked('#tlUsageShare'));
  await h.uncheck('#tlUsageShare');
  await h.tap('#liveBack');
  await h.tap('#tlHost');
  assert(!await h.isChecked('#tlUsageShare'));
  await h.fill('#lessonName','المعلّم');
  await choosePortrait(h,'#ee4444');
  await choosePortrait(h,'#23bb38',true);
  assert.deepEqual(await portraitColors(h,'#tlPortraitPick canvas'),['red'],'cancel retains prior thumbnail');
  await h.tap('#tlPortraitClear');
  assert.equal(await h.locator('#tlPortraitPick canvas').count(),0);
  await choosePortrait(h,'#23bb38');
  await noCapture(h);
  await h.tap('#lessonStart');
  await h.waitForSelector('#lessonCopy');
  assert.equal(await h.locator('.tl-meter input').count(),1);
  assert(!await h.isChecked('.tl-meter input'),'preflight opt-out applies to this broadcast');
  await noCapture(h);
  await fullScreen(h);
  const invite=new URL(await h.inputValue('#lessonInvite'));
  assert(invite.origin+invite.pathname===base&&!invite.search,'Unexpected invite route');
  assert(/^#room=d18f0[a-f0-9]{27}$/.test(invite.hash),'Invalid signed invite format');
  console.log('PASS standalone host, no capture, isolated invite URL');
  const s=await client({width:360,height:740,scheme:'dark',hash:invite.hash,role:'student',name:'ليث'});
  await s.fill('#lessonName','ليث');
  await choosePortrait(s,'#ee4444');
  await s.check('#tlPortraitShare');
  await choosePortrait(s,'#3366ff');
  assert(!await s.isChecked('#tlPortraitShare'),'new selection needs fresh consent');
  await s.check('#tlPortraitShare');
  await noCapture(s);
  await s.tap('#lessonJoin');
  await h.waitForSelector('.join-yes');
  assert(await s.isHidden('#lessonRaise'),'private rooms also require approval');
  await h.tap('.join-yes');
  await s.waitForSelector('#lessonRaise');
  assert.equal(await s.locator('.tl-meter,#tlUsageShare').count(),0,'no guest telemetry');
  for(const p of [h,s]){
    await waitForPage(p,()=>document.querySelectorAll('.ls-peer .tl-portrait').length===2);
    const badge=p.locator('.ls-peer .tl-certified');
    await badge.waitFor({state:'visible'});
    assert.equal(await badge.count(),1,'only the verified host receives a badge');
    assert.equal(await badge.getAttribute('aria-label'),'معلّم موثّق');
    assert.deepEqual(await portraitColors(p,'.ls-peer .tl-portrait'),['blue','green']);
    assert.equal(await p.locator('#tlPortraitPick canvas').count(),0);
    assert(await p.evaluate(()=>Object.values(localStorage).every(value=>!value.includes('data:image'))));
  }
  console.log('PASS portrait choose, cancel, clear, replace and consented peer exchange');
  await fullScreen(s);
  await noCapture(s);
  assert(await s.isHidden('#lessonPicker'));
  await h.tap('#lessonNext');
  await waitForPage(s,text=>document.querySelector('.ls-paper .ls-current')?.textContent.includes(text),secondVerse);
  await h.tap('.ls-current [data-ls-word="2"]');
  await s.waitForSelector('.ls-current .ls-word[data-ls-word="2"]');
  await noCapture(h);
  await noCapture(s);
  console.log('PASS guest invitation, manual Quran verse and word position sync');
  const grip=h.locator('#lessonGrip');
  await grip.waitFor();
  const studentSize=await s.locator('.ls-paper').evaluate(el=>el.clientHeight);
  const normal=await h.locator('.ls-paper').evaluate(el=>el.clientHeight);
  await grip.press('Home');
  assert(await h.locator('.ls-paper').evaluate(el=>el.clientHeight)<normal);
  assert.equal(await s.locator('.ls-paper').evaluate(el=>el.clientHeight),studentSize);
  await grip.tap();
  await h.tap('#lessonClean');
  await waitForPage(h,()=>lessonClean.getAttribute('aria-pressed')==='true'&&document.querySelector('.ls-peers').offsetHeight>0);
  assert.equal(await h.locator('.ls-peer:visible').count(),2);
  assert.equal(await h.locator('.ls-current .ls-word').getAttribute('data-ls-word'),'2');
  await h.tap('#lessonClean');
  console.log('PASS local grip, participant gallery and reading position');
  await named(h,['lessonMic','lessonCamera']);
  await require('./test-display.cjs')({h,s,waitForPage,noCapture});
  await require('./test-seats.cjs')({h,s,waitForPage,noCapture});
  await require('./test-room-ux.cjs')({h,s,waitForPage,noCapture});
  await require('./test-rewards.cjs')({h,s,client,invite,waitForPage});
  await h.tap('#lessonCamera');
  await waitForPage(s,()=>lessonVideo.videoWidth>0&&!lessonVideo.hidden&&lessonVideo.srcObject?.getAudioTracks()[0]?.readyState==='live');
  await noCapture(s);
  await s.tap('#lessonListenOnly');
  await waitForPage(s,()=>lessonVideo.hidden);
  await s.tap('#lessonListenOnly');
  await waitForPage(s,()=>!lessonVideo.hidden);
  await h.tap('#lessonMembers');
  await s.tap('#lessonRaise');
  await h.tap('.lesson-person.has-hand .ls-grant');
  await s.waitForSelector('#lessonMic');
  await waitForPage(h,()=>testMedia.length===2&&testMedia.every(t=>t.readyState==='ended'));
  await noCapture(s);
  await s.tap('#lessonMic');
  await s.waitForSelector('#lessonStop');
  await waitForPage(h,()=>lessonVideo.srcObject?.getAudioTracks()[0]?.readyState==='live');
  await s.tap('#lessonMute');
  await waitForPage(s,()=>!testMedia[0].enabled);
  // Kill just the publisher's media transport while muted. A connected
  // data channel alone is not proof the host can receive audio again.
  await h.evaluate(()=>{window.previousStream=lessonVideo.srcObject});
  await s.evaluate(()=>{
    const sender=testLinks.find(pc=>pc.connectionState==='connected'&&
      pc.getSenders().some(s=>s.track?.kind==='audio'));
    sender.close();
  });
  await waitForPage(h,()=>lessonVideo.srcObject&&lessonVideo.srcObject!==previousStream&&
    lessonVideo.srcObject.getAudioTracks()[0]?.readyState==='live');
  assert(await s.evaluate(()=>testMedia.length===1&&!testMedia[0].enabled&&testMedia[0].readyState==='live'));
  await s.tap('#lessonMute');
  await waitForPage(s,()=>testMedia[0].enabled);
  await waitForPage(h,async()=>{
    for(const pc of testLinks)if(pc.connectionState==='connected'){
      for(const r of (await pc.getStats()).values())
        if(r.type==='inbound-rtp'&&r.kind==='audio'&&r.packetsReceived>5)return true;
    }
    return false;
  });
  console.log('PASS solo reader audio recovery, retained mute and resumed inbound packets');
  await s.tap('#lessonSwitchMedia');
  await waitForPage(h,()=>!lessonVideo.hidden&&lessonVideo.videoWidth>0);
  await s.tap('#lessonSwitchMedia');
  await waitForPage(h,()=>lessonVideo.hidden);
  await h.tap('#lessonBack');
  console.log('PASS WebRTC host video, audio-only, hand raise, handoff, mic, mute, video switch');
  await s.goBack({waitUntil:'commit'});
  await s.tap('#lessonStay');
  assert(await s.isVisible('#lessonStop'));
  assert(await s.evaluate(()=>testMedia[0].readyState==='live'));
  await s.goBack({waitUntil:'commit'});
  await s.tap('#lessonLeaveConfirm');
  await waitForPage(s,()=>testMedia.every(t=>t.readyState==='ended'));
  await s.waitForSelector('#tlFeed');
  await fullScreen(s);
  await h.tap('#lessonExit');
  await h.tap('#lessonLeaveConfirm');
  await h.waitForSelector('#tlFeed');
  await fullScreen(h);
  await s.close();
  await h.close();
  console.log('PASS Back, cancellation, explicit leave, device release, feed return for both roles');
}
(async()=>{
  checkPresence();
  browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']});
  try{
    await layout();
    await pair();
    await directory();
    assert.equal(pageErrors,0,'Unexpected browser script errors');
    console.log('PASS Tilawa Live, Chromium',browser.version());
  }finally{await browser.close()}
})().catch(e=>{
  // Deliberately omit error detail, URLs, invite tokens, media and page contents.
  const locations=String(e.stack||'').split('\n')
    .map(line=>line.match(/test\.cjs:\d+:\d+/)?.[0]).filter(Boolean);
  console.error('FAIL Tilawa Live',...locations);
  process.exitCode=1;
});
