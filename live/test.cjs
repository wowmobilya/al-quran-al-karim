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
let pageErrors=0;
let browser;

// Keep polling in the test harness. The production page's strict CSP stays enabled.
async function waitForPage(page,predicate,arg,{timeout=9000,polling=50}={}){
  const deadline=Date.now()+timeout;
  do{
    if(await page.evaluate(predicate,arg))return;
    await page.waitForTimeout(polling);
  }while(Date.now()<deadline);
  assert.fail('Timed out waiting for expected page state');
}

async function client({width=390,height=844,hash='',scheme='light',reduced=false}={}){
  const touch=width<1000;
  const p=await browser.newPage({viewport:{width,height},hasTouch:touch,isMobile:touch,locale:'ar',reducedMotion:reduced?'reduce':'no-preference',colorScheme:scheme,serviceWorkers:'block'});
  p.setDefaultTimeout(9000);
  p.on('pageerror',()=>{pageErrors++});
  await p.route('**/*',r=>{
    const url=new URL(r.request().url());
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
    window.RTCPeerConnection=new Proxy(RTCPeerConnection,{construct(PC,[config]){return new PC({...config,iceServers:[]})}});
    window.testMedia=[];
    const acquire=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia=async opts=>{
      const media=await acquire(opts);
      window.testMedia.push(...media.getTracks());
      return media;
    };
    window.confirm=()=>true;
  });
  await p.goto(base+hash,{waitUntil:'domcontentloaded'});
  await p.waitForSelector(hash.startsWith('#room=')?'#lessonName':'#tlFeed');
  await waitForPage(p,()=>!!document.getElementById('lessonName')||!document.getElementById('tlError')?.hidden);
  await p.evaluate(async()=>{await document.fonts.ready});
  assert(await p.isHidden('#tlError'),'Standalone failed to open');
  return p;
}

async function noCapture(p){
  assert.equal(await p.evaluate(()=>window.testMedia.length),0,'Unexpected microphone or camera');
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
  const h=await client({width:390,height:844,reduced:true});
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
  assert.equal(await h.getAttribute('#lessonPublic','aria-checked'),'false');
  await h.tap('#lessonPublic');
  await h.waitForSelector('.ls-public[data-sharing=ready]',{timeout:18000});
  await h.tap('#lessonBack');
  await noCapture(h);
  return h;
}

async function directory(){
  const first=await publish('المعلّم يونس','حلقة النور');
  const second=await publish('المعلّم زيد','حلقة الفجر');
  const guest=await client({width:360,height:740});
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
  await guest.tap('#lessonJoin');
  await selected.waitForSelector('.join-yes');
  assert(await idle.isHidden('.join-yes'));
  assert(await guest.isHidden('#lessonRaise'));
  await selected.tap('.join-yes');
  await guest.waitForSelector('#lessonRaise');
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
  await h.fill('#lessonName','المعلّم');
  await noCapture(h);
  await h.tap('#lessonStart');
  await h.waitForSelector('#lessonCopy');
  await noCapture(h);
  await fullScreen(h);
  const invite=new URL(await h.inputValue('#lessonInvite'));
  assert(invite.origin+invite.pathname===base&&!invite.search,'Unexpected invite route');
  assert(/^#room=[a-f0-9]{32}$/.test(invite.hash),'Invalid invite format');
  console.log('PASS standalone host, no capture, isolated invite URL');
  const s=await client({width:360,height:740,scheme:'dark',hash:invite.hash});
  await s.fill('#lessonName','ليث');
  await noCapture(s);
  await s.tap('#lessonJoin');
  await s.waitForSelector('#lessonRaise');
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
  await s.tap('#lessonMute');
  await waitForPage(s,()=>testMedia[0].enabled);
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
