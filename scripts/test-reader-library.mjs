import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

// Poll in Node. Older Playwright versions evaluate a string for the built-in
// polling predicate, which the release's strict script policy must reject.
async function waitForPage(page, predicate, argument, {timeout=10000}={}) {
  const deadline=Date.now()+timeout;
  do {
    if(await page.evaluate(predicate,argument))return;
    await page.waitForTimeout(32);
  } while(Date.now()<deadline);
  assert.fail('Timed out waiting for '+predicate.toString());
}

// Exercise review without microphone, downloaded recitations or a network.
async function verifyGuidedReview(browser,url){
  const page=await browser.newPage({viewport:{width:360,height:770},hasTouch:true,isMobile:true,reducedMotion:'reduce',serviceWorkers:'block'});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(6500);
  try {
    await page.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());
    await page.addInitScript(()=>{
      const bookmarks=['2:255','2:282',...Array.from({length:17},(_,i)=>'2:'+(i+1)),'1:1','0:0','2:999','2:17'];
      localStorage.setItem('mark-quran.v1.learning.v1',JSON.stringify({bookmarks,layout:'mushaf',follow:true}));
    });
    await page.goto(url);
    await waitForPage(page,()=>window.QuranApp&&!document.querySelector('#tariqLaunch'));
    await page.evaluate(()=>document.querySelectorAll('dialog[open]').forEach(n=>n.close()));
    await page.tap('#memorizeTab');
    await page.selectOption('#hifzReveal','full');
    assert(await page.isDisabled('[data-action=reveal-word]'));
    assert(await page.isDisabled('[data-action=previous-hifz]'));
    await page.selectOption('#hifzReveal','hidden');
    assert(await page.isEnabled('[data-action=reveal-word]'));
    await page.evaluate(()=>{
      const L=window.QuranLearning;
      L.getProgress().passages['1:6-7']={surah:1,start:6,end:7,due:Date.now()+300,last:Date.now()-86400000,interval:1,reviews:1,grade:'good',lapses:0};
      L.renderReview();
    });
    await page.tap('#practiceDue');
    const history=()=>page.evaluate(()=>QuranLearning.getProgress().history);
    await page.tap('#practiceHint');
    assert.equal(await page.locator('#practiceVerse .ayah').innerText(),await page.evaluate(()=>QuranApp.quran.surahs[0].ayahs[5].split(' ')[0]));
    assert.equal(await page.locator('[data-grade]').count(),0);
    await page.tap('#practiceReveal');
    await page.tap('[data-grade=again]');
    assert.equal((await history()).length,0);
    await page.goBack();
    await page.locator('#practiceDialog').waitFor({state:'hidden'});
    await page.tap('#practiceLaunch');
    assert.equal(await page.getAttribute('[data-round=resume] small','dir'),'ltr');
    await page.tap('[data-round=resume]');
    assert.match(await page.innerText('#practiceRef'),/[7٧]$/);
    await page.tap('#practiceReveal');
    await page.tap('[data-grade=good]');
    const log=await history();
    assert.deepEqual(log.map(h=>[h.key,h.grade,h.hints]),[['1:6-7','again',1]]);
    await page.tap('[data-round=retry]');
    assert.match(await page.innerText('#practiceRef'),/[6٦]$/);
    await page.tap('#practiceReveal');
    await page.tap('[data-grade=good]');
    assert.deepEqual(await history(),log);
    await page.goBack();
    await page.locator('#practiceDialog').waitFor({state:'hidden'});
    await page.selectOption('#hifzSurah','2');
    await page.fill('#hifzStart','1');
    await page.fill('#hifzEnd','1');
    await page.tap('#practiceLaunch');
    await page.tap('[data-round=range]');
    await page.tap('#practiceHint');
    assert.equal(await page.locator('[data-grade]').count(),3,'A one-word ayah is complete after one hint');
    await page.goBack();
    await page.locator('#practiceDialog').waitFor({state:'hidden'});
    await page.tap('#homeTab');
    await page.tap('.daily-library');
    const saved=page.locator('.saved-point'),find=page.locator('.saved-find input');
    assert.equal(await saved.count(),8);
    await page.tap('.saved-more:visible');
    assert.equal(await saved.count(),16);
    await page.tap('.saved-more:visible');
    assert.equal(await saved.count(),20);
    for(const query of ['البقرة ٢٥٥','صفحة ٤٢','الحي القيوم','۲:۲۵۵','٢:٢٥٥']){
      await find.fill(query);
      assert.equal(await saved.count(),1,query);
      assert.equal(await saved.locator('.saved-verse').textContent(),await page.evaluate(()=>QuranApp.quran.surahs[1].ayahs[254]));
    }
    await page.tap('.saved-summary button');
    assert.match(await page.innerText('#practiceRef'),/255|٢٥٥/);
    assert.equal(await page.locator('.practice-track progress').getAttribute('max'),'1');
    await page.tap('#practiceReveal');
    await page.tap('[data-grade=good]');
    assert.equal((await history()).at(-1).key,'2:255-255');
    await page.goBack();
    await page.locator('#practiceDialog').waitFor({state:'hidden'});
    await page.tap('.daily-library');
    await find.fill('البقرة ٢٨٢');
    await saved.tap();
    await waitForPage(page,()=>QuranApp.getState().view==='read'&&QuranLearning.getReadingReference().ayah===282);
    assert.equal(await page.evaluate(()=>QuranLearning.getReadingReference().surah),2);
    await page.evaluate(()=>{
      const select=document.getElementById('sleepSelect');
      select.value='end';
      select.dispatchEvent(new Event('change',{bubbles:true}));
    });
    assert.equal(await page.evaluate(()=>document.getElementById('sleepBadge').hidden),false);
    await page.evaluate(()=>document.getElementById('cancelSleep').click());
    assert.equal(await page.inputValue('#sleepSelect'),'0');
    assert.equal(await page.evaluate(()=>document.getElementById('sleepBadge').hidden),true);
    assert.deepEqual(errors,[]);
    console.log('Guided review, reminders, filtered bookmarks, exact navigation and sleep controls passed');
  } finally {await page.close();}
}


// Isolated browser clients. Signalling is local. No external peers, ICE
// servers, physical camera or microphone are used in this smoke test.
async function verifyLiveRooms(browser,url){
  const sockets=new Map(),pages=[],errors=[];
  async function client(fragment,width){
    const p=await browser.newPage({hasTouch:true,isMobile:true,viewport:{width,height:780},
      deviceScaleFactor:width===390?2.7:1,reducedMotion:'reduce'});
    pages.push(p);
    p.setDefaultTimeout(10000);
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',r=>r.request().url().startsWith(url+'/')?r.continue():r.abort());
    let attempts=0;
    await p.routeWebSocket('wss://0.peerjs.com/**',ws=>{
      // Simulate a dropped socket before admission. Do not replay user actions.
      if(fragment==='#host'&&++attempts===1){setTimeout(()=>ws.close({code:1001}),50);return;}
      const id=new URL(ws.url()).searchParams.get('id');
      sockets.set(id,ws);
      ws.onMessage(raw=>{
        const m=JSON.parse(raw);
        if(m.type!=='HEARTBEAT')sockets.get(m.dst)?.send(JSON.stringify({...m,src:id}));
      });
      ws.send(JSON.stringify({type:'OPEN'}));
    });
    await p.addInitScript(()=>{
      window.RTCPeerConnection=new Proxy(RTCPeerConnection,{
        construct(PC,[config]){return new PC({...config,iceServers:[]})}
      });
      // Exercise the in-app alert without asking the test machine for permission.
      Object.defineProperty(window,'Notification',{value:undefined});
      window.demoTracks=[];
      Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,writable:true,value:async({video})=>{
        const context=new AudioContext();
        const dest=context.createMediaStreamDestination(),osc=context.createOscillator();
        osc.connect(dest);osc.start();
        const stream=dest.stream;
        if(video){
          const canvas=document.createElement('canvas');
          canvas.width=240;canvas.height=320;
          const ctx=canvas.getContext('2d');
          const track=canvas.captureStream(12).getVideoTracks()[0];
          const timer=setInterval(()=>{
            if(track.readyState==='ended'){clearInterval(timer);return;}
            ctx.fillStyle='#076e69';ctx.fillRect(0,0,240,320);
            ctx.fillStyle='white';ctx.fillRect(80,100,80,80);
          },75);
          stream.addTrack(track);
        }
        window.demoTracks.push(...stream.getTracks());
        return stream;
      }});
    });
    await p.goto(url+'/quran.html'+fragment);
    await waitForPage(p,()=>!!document.getElementById('lessonWorkspace'));
    await p.evaluate(()=>document.querySelectorAll('dialog[open]').forEach(d=>d.close()));
    await p.locator('#livePane').waitFor();
    assert.equal(await p.evaluate(()=>location.hash),'#live');
    assert.equal(await p.locator('#lessonDialog').count(),0);
    assert(await p.evaluate(()=>[...document.querySelectorAll('.app-header,.view-tabs,.content-toolbar,.audio-footer')].every(n=>!n.getClientRects().length)));
    const primary=fragment==='#host'?'#lessonStart':'#lessonJoin';
    assert.equal(await p.locator(primary).evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(9, 116, 110)');
    assert.equal(await p.evaluate(()=>window.demoTracks.length),0);
    return p;
  }
  try{
    const h=await client('#host',390);
    await h.fill('#lessonName','المعلّم');
    await h.tap('#lessonStart');
    await h.locator('#lessonCopy').waitFor();
    assert.equal(await h.locator('.lesson-cover svg').count(),0);
    await h.locator('.ls-paper .ls-current').waitFor();
    assert(await h.locator('.ls-paper').evaluate(n=>n.clientHeight>innerHeight*.45));
    // Resizing must not capture media, change position or reset the other control.
    const room=h.locator('#lessonWorkspace');
    await h.tap('#lessonSizes');
    await h.tap('#lessonFontUp');
    assert.equal(await room.getAttribute('data-font-step'),'1');
    assert.equal(await room.getAttribute('data-circle-step'),'0');
    await h.tap('#lessonCircleUp');
    assert.equal(await room.getAttribute('data-circle-step'),'1');
    assert.equal(await room.getAttribute('data-font-step'),'1');
    await h.tap('#lessonSizeReset');
    assert.equal(await room.getAttribute('data-circle-step'),'0');
    assert.equal(await room.getAttribute('data-font-step'),'0');
    await h.tap('#lessonBack');
    // A tap can arm local tracking in advance without opening any device.
    const track=h.locator('.ls-reference #lessonTracker');
    await track.tap();
    assert.equal(await track.getAttribute('data-state'),'waiting');
    assert.equal(await h.evaluate(()=>window.demoTracks.length),0);
    await track.tap();
    assert.equal(await track.getAttribute('aria-pressed'),'false');
    await h.evaluate(()=>window.dispatchEvent(new Event('offline')));
    await h.waitForTimeout(90);
    await h.evaluate(()=>window.dispatchEvent(new Event('online')));
    assert(await h.locator('#lessonCopy').isVisible());
    const invitation=await h.inputValue('#lessonInvite');
    assert.equal(await h.locator('#lessonBackground option').count(),21);
    await h.evaluate(()=>Object.defineProperty(navigator,'share',{configurable:true,value:async p=>{window.testShare=p}}));
    await h.tap('#lessonCopy');
    assert.equal(await h.locator('#lessonInvitePanel canvas').count(),0);
    await h.tap('#lessonInvitePanel .invite-show');
    await h.locator('#lessonInvitePanel canvas').waitFor();
    await h.tap('#lessonInvitePanel .invite-show');
    await waitForPage(h,()=>/^[A-Z][0-9]{7}$/.test(document.querySelector('#lessonShortCode').textContent));
    await h.tap('#lessonShare');
    assert(await h.evaluate(()=>window.testShare.text.includes(lessonShortCode.textContent)));
    assert.equal(await h.evaluate(()=>window.testShare.url),invitation);
    await h.tap('#lessonBack');
    const prev=await h.locator('.ls-paper').evaluate(n=>n.clientHeight);
    await h.tap('#lessonClean');
    assert(await h.locator('.ls-paper').evaluate(n=>n.clientHeight)>prev);
    await h.tap('#lessonClean');
    assert.match(invitation,/#room=[a-f0-9]{32}$/);
    const g=await client(invitation.slice(-38),360);
    assert(await g.locator('.live-ready').isVisible());
    await g.fill('#lessonName','طالب');
    await g.tap('#lessonJoin');await g.locator('#lessonRaise').waitFor();
    assert.equal(await g.evaluate(()=>window.demoTracks.length),0);
    await g.tap('#lessonAlerts');
    await h.tap('#lessonMembers');await h.tap('#lessonLock');
    await waitForPage(g,()=>document.querySelector('.lesson-badge').textContent==='مقفلة');
    await h.tap('#lessonLock');await h.tap('#lessonBack');
    await waitForPage(g,()=>!!document.querySelector('.ls-paper .ls-current'));
    // Local pause does not hold the host. Resume applies the newest reference.
    assert.equal(await g.locator('.ls-current').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
    await g.tap('#lessonTracker');
    assert.equal(await g.getAttribute('#lessonTracker','aria-pressed'),'false');
    const initial=await g.locator('.ls-current').textContent();
    await h.tap('#lessonNext');await h.tap('#lessonNext');
    await h.fill('#lessonMessage','تم الانتقال');
    await h.tap('#lessonSend');
    await waitForPage(g,()=>document.querySelector('.lesson-chat').textContent.includes('تم الانتقال'));
    assert.equal(await g.locator('.ls-current').textContent(),initial);
    await g.tap('#lessonTracker');
    await waitForPage(g,()=>document.querySelector('.ls-current').textContent.includes(window.QuranApp.quran.surahs[0].ayahs[2]));
    assert.equal(await g.evaluate(()=>window.demoTracks.length),0);
    // Classroom masks apply to the learner on both layouts. No audio is
    // required for the teacher to give a single word as a hint.
    assert(await g.locator('#lessonView').isHidden());
    await h.tap('#lessonView');
    await g.locator('.ls-veil').waitFor();
    assert(await h.locator('.ls-veil').isHidden());
    await g.tap('#lessonFocus');
    assert.equal(await g.getAttribute('.lesson-verse p.ayah','aria-hidden'),'true');
    await g.tap('#lessonFocus');
    await h.tap('#lessonView');
    await g.locator('.ls-veil').waitFor({state:'hidden'});
    await h.tap('#lessonViewOptions');
    await h.tap('#lessonView3');
    await h.tap('.ls-current [data-ls-word="1"]');
    await g.locator('.ls-current .ls-word[data-ls-word="1"]').waitFor();
    await g.locator('.ls-current [data-ls-word="2"].ls-gap').waitFor();
    assert.equal(await h.locator('.ls-gap').count(),0);
    assert.equal(await h.evaluate(()=>window.demoTracks.length),0);
    await h.tap('#lessonView');
    await g.locator('.ls-paper .ls-gap').first().waitFor({state:'detached'});
    await h.tap('#lessonFocus');await g.tap('.ls-peer.is-reader');
    assert(await h.locator('.lesson-verse .ayah').isVisible());
    assert(await g.locator('.ls-paper').isHidden());
    await g.tap('#lessonFocus');await h.tap('#lessonFocus');
    await h.tap('#lessonFocus');
    const depth=await h.evaluate(()=>history.length);
    // The native event runs only in the bundled Android edition.
    await h.goBack();
    await waitForPage(h,()=>document.querySelector('#lessonWorkspace').classList.contains('ls-reading'));
    assert.equal(await h.evaluate(()=>history.length),depth);
    await h.tap('#lessonPicker');
    assert.equal(await h.locator('#lessonSurah option').count(),114);
    await h.selectOption('#lessonSurah','2',{force:true});await h.fill('#lessonAyah','255');
    await h.tap('#lessonPoint');
    await waitForPage(g,()=>document.querySelector('.lesson-verse .ayah').textContent===window.QuranApp.quran.surahs[1].ayahs[254]);
    await h.tap('#lessonNext');
    await waitForPage(g,()=>document.querySelector('.lesson-verse .ayah').textContent===window.QuranApp.quran.surahs[1].ayahs[255]);
    await waitForPage(g,()=>document.querySelector('.ls-paper .ls-current')?.textContent.includes(window.QuranApp.quran.surahs[1].ayahs[255]));
    assert(await g.locator('.ls-paper').isVisible());
    await g.fill('#lessonMessage','السلام عليكم');await g.press('#lessonMessage','Enter');
    await h.locator('.lesson-chat p').filter({hasText:'السلام عليكم'}).waitFor();
    await h.tap('#lessonChat');await h.tap('#lessonChatLock');
    await waitForPage(g,()=>document.getElementById('lessonMessage').disabled);
    await h.tap('#lessonChatLock');await h.tap('#lessonBack');
    await h.tap('#lessonCamera');
    await waitForPage(g,()=>!!document.getElementById('lessonVideo').srcObject?.getVideoTracks().length);
    await g.locator('.ls-announcement').waitFor();
    await g.tap('#lessonListenOnly');
    assert(await g.evaluate(()=>lessonVideo.hidden&&lessonVideo.srcObject.getAudioTracks()[0].readyState==='live'));
    assert(await h.evaluate(()=>lessonVideo.srcObject.getVideoTracks()[0].enabled));
    await g.tap('#lessonListenOnly');
    await waitForPage(g,()=>!document.getElementById('lessonVideo').hidden);
    await h.tap('#lessonRecord');await h.tap('#lessonRecord');
    await waitForPage(g,()=>document.querySelector('.lesson-badge').textContent==='يسجّل');
    await h.tap('#lessonMute');await h.tap('#lessonHide');
    assert(await h.evaluate(()=>window.demoTracks.length===2&&window.demoTracks.every(t=>!t.enabled)));
    await waitForPage(g,()=>document.getElementById('lessonVideo').hidden);
    await h.tap('#lessonMembers');await g.tap('#lessonRaise');
    await h.locator('.lesson-person small').filter({hasText:'طلب التلاوة'}).waitFor();
    await g.tap('#lessonRaise');
    await h.locator('.lesson-person small').filter({hasText:'طلب التلاوة'}).waitFor({state:'hidden'});
    await g.tap('#lessonRaise');
    await h.locator('.lesson-person small').filter({hasText:'طلب التلاوة'}).waitFor();
    await h.locator('.lesson-person.has-hand .ls-grant').click();
    await g.locator('#lessonMic').waitFor();
    assert(await h.evaluate(()=>window.demoTracks.every(t=>t.readyState==='ended')));
    await g.tap('#lessonMic');
    await waitForPage(h,()=>!!document.getElementById('lessonVideo').srcObject?.getAudioTracks().length);
    const mic=await g.evaluate(()=>lessonVideo.srcObject.getAudioTracks()[0].id);
    await g.tap('#lessonSwitchMedia');
    await waitForPage(h,()=>!document.getElementById('lessonVideo').hidden);
    await g.tap('#lessonSwitchMedia');
    await waitForPage(h,()=>document.getElementById('lessonVideo').hidden);
    assert.equal(await g.evaluate(()=>lessonVideo.srcObject.getAudioTracks()[0].id),mic);
    await h.goBack();
    await h.locator('#lessonTake').waitFor();assert(await h.locator('.lesson-members').isHidden());
    await h.tap('#lessonTake');
    await waitForPage(g,()=>window.demoTracks.length>1&&window.demoTracks.every(track=>track.readyState==='ended'));
    await g.goBack();await g.tap('#lessonStay');
    assert(await g.isVisible('#lessonRaise'));
    await g.goBack();await g.tap('#lessonLeaveConfirm');await g.locator('#lessonJoin').waitFor();
    assert(await g.locator('.live-pick').isVisible());
    await g.goBack();await g.locator('#homePane').waitFor();
    assert(await g.locator('.view-tabs').isVisible());
    assert.equal(await g.inputValue('#lessonCode'),'');
    await h.tap('#lessonExit');await h.tap('#lessonLeaveConfirm');await h.locator('#lessonStart').waitFor();
    await h.locator('#liveArchive summary').waitFor();
    await h.tap('#liveArchive summary');
    assert(await h.locator('#liveArchive .clip-list').isVisible());
    assert.deepEqual(errors,[]);
    console.log('Live section, two peers, ayah sync, chat, role transfer, media cleanup and Back passed');

    // A saved room must keep access control separate from the reading turn.
    await h.fill('#lessonRoomName','حلقة الفجر');
    await h.tap('#lessonStart');
    await h.locator('#lessonCopy').waitFor();
    const saved=new URL(await h.inputValue('#lessonInvite')).hash;
    await h.tap('#lessonMembers');
    await h.tap('.ls-policy summary');
    assert.equal(await h.getAttribute('#lessonPublic','aria-checked'),'false');
    await h.selectOption('#lessonStudentLimit','3');
    await h.selectOption('#lessonCoach','2');
    await h.tap('.ls-policy summary');
    const helper=await client(saved,320);
    await helper.fill('#lessonName','مساعد');
    await helper.tap('#lessonJoin');
    await h.locator('.room-accept').waitFor();
    assert.equal(await helper.locator('.ls-peer').count(),0);
    assert(await helper.isHidden('#lessonRaise'));
    await h.tap('.room-deny');
    await helper.tap('#lessonJoin');
    await h.tap('.room-accept');
    await helper.locator('#lessonRaise').waitFor();
    h.once('dialog',dialog=>dialog.accept());
    await h.tap('.room-assist');
    await helper.tap('#lessonMembers');
    await helper.locator('.room-owner').waitFor();
    await helper.locator('.room-helper').waitFor();
    assert(await helper.isHidden('#lessonPublic'));
    assert(await helper.isHidden('#lessonCoach'));
    assert.equal(await helper.locator('.ls-ban,.room-assist').count(),0);
    const student=await client(saved,360);
    await student.fill('#lessonName','ليث');
    await student.tap('#lessonJoin');
    await h.locator('.room-accept').waitFor();
    assert.equal(await helper.locator('.room-request').count(),0);
    await h.tap('.room-accept');
    const awardRow=h.locator('.lesson-person').filter({hasText:'ليث'});
    await awardRow.locator('[data-award=gold]').tap();
    await student.locator('.ls-peer>.ls-medal[data-medal=gold]').waitFor();
    assert.equal(await helper.locator('[data-award]').count(),0);
    await helper.tap('#lessonBack');
    await student.tap('#lessonRaise');
    await helper.locator('.ls-hand-strip bdi').filter({hasText:'ليث'}).waitFor();
    await helper.tap('.ls-hand-accept');
    await student.locator('#lessonMic').waitFor();
    assert.equal(await student.evaluate(()=>window.demoTracks.length),0);
    await helper.tap('#lessonTake');
    await student.locator('#lessonRaise').waitFor();
    await h.locator('.lesson-person').filter({has:h.locator('.room-helper')}).locator('.room-assist').tap();
    await helper.tap('#lessonMembers');
    await helper.locator('.room-helper').waitFor({state:'detached'});
    await student.tap('#lessonRaise');
    await h.locator('.lesson-person.has-hand').waitFor();
    assert.equal(await helper.locator('.ls-grant').count(),0);
    await h.tap('#lessonBack');
    await h.tap('#lessonConversation');
    const trio=[h,student,helper];
    await Promise.all(trio.map(p=>p.locator('.in-conversation').waitFor()));
    await Promise.all(trio.map(p=>p.tap('#lessonCamera')));
    for(const p of trio)await waitForPage(p,()=>[...document.querySelectorAll('.ls-peer')].filter(tile=>
      tile.dataset.audio==='on'&&tile.querySelector('video')?.videoWidth>0).length===3,null,{timeout:18000});
    // Host also owns ended tracks from the previous test room. Only the
    // current microphone and camera should survive a group reader change.
    const liveIds=p=>p.evaluate(()=>demoTracks.filter(t=>t.readyState==='live').map(t=>t.id));
    const before=await Promise.all(trio.map(liveIds));
    assert(before.every(ids=>ids.length===2));
    await h.locator('.ls-peer').filter({hasText:'ليث'}).tap();
    await waitForPage(h,()=>document.querySelector('.ls-peer.is-reader').textContent.includes('ليث'));
    assert.deepEqual(await Promise.all(trio.map(liveIds)),before);
    await Promise.all(trio.map(p=>p.tap('#lessonStop')));
    for(const p of trio)await waitForPage(p,()=>demoTracks.every(t=>t.readyState==='ended'));
    await h.tap('#lessonExit');await h.tap('#lessonLeaveConfirm');
    await h.tap('.room-config');
    await h.fill('.room-edit input','حلقة العصر');
    await h.tap('.room-save');
    await h.getByText('حلقة العصر',{exact:true}).waitFor();
    await h.tap('.room-open');
    await h.locator('#lessonCopy').waitFor();
    assert.equal(new URL(await h.inputValue('#lessonInvite')).hash,saved);
    assert.deepEqual(errors,[]);
    console.log('Saved invite, admission, named request, delegation, revocation and rename passed');
  }finally{await Promise.all(pages.map(p=>p.close()));}
}

async function verifyOpening(browser,url){
  // Stop before the data and main bundle, as on a cold WebView load.
  const markup=await readFile('quran.html','utf8');
  const part=markup.indexOf('<script id="quran-data"');
  assert(part>markup.indexOf('id="tariqLaunch"')&&part>0);
  const page=await browser.newPage({viewport:{width:360,height:780},hasTouch:true});
  await page.route('**/*',r=>r.request().url()===url+'/'
    ? r.fulfill({contentType:'text/html; charset=utf-8',body:markup.slice(0,part)})
    : r.abort());
  for(const dark of [false,true]){
    await page.emulateMedia({colorScheme:'dark',reducedMotion:dark?'reduce':'no-preference'});
    await page.goto(url);
    const result=await page.evaluate(()=>{
      const launch=document.querySelector('#tariqLaunch');
      const paint=getComputedStyle(launch);
      const front=[[15,20],[180,165],[240,738]].every(([x,y])=>launch.contains(document.elementFromPoint(x,y)));
      const turns=launch.getAnimations({subtree:true}).filter(a=>a.animationName==='dawn-open');
      return {front,turns:turns.length,paper:paint.backgroundColor,tile:paint.backgroundImage.includes('data:image/svg+xml')};
    });
    assert.deepEqual(result,{front:true,turns:dark?0:7,paper:dark?'rgb(15, 33, 31)':'rgb(250, 252, 251)',tile:true});
    await page.evaluate(()=>localStorage.setItem('mark-quran.v1',JSON.stringify({settings:{theme:'dark'}})));
  }
  await page.close();
}

async function verifyFolio(page) {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.locator('#readTab').click();
  await waitForPage(page, () => window.QuranLearning?.getTimings()?.words.length > 0 &&
    !!document.querySelector('#readingText .image-ready'));
  assert(await page.locator('#referenceMenu').isVisible());
  assert(await page.locator('#homeTab').isVisible());
  const swipe = async (dx, dy = 0, cancel = false) => page.evaluate(({dx,dy,cancel}) => {
    const target = document.querySelector('#readingText .mushaf-page-image.image-ready');
    for (const [name, x, y] of [['pointerdown',0,0],['pointermove',dx,dy],[cancel?'pointercancel':'pointerup',dx,dy]]) {
      target.dispatchEvent(new PointerEvent(name, {bubbles:true, pointerType:'touch', pointerId:11,
        isPrimary:true, clientX:150+x, clientY:260+y}));
    }
    return window.QuranLearning.getReadingPage();
  }, {dx,dy,cancel});
  assert.equal(await swipe(-100), 1);
  assert.equal(await swipe(100,120), 1);
  assert.equal(await swipe(90,0,true), 1);
  assert.equal(await swipe(100), 2);
  await page.locator('#readingText [data-page="2"] .image-ready').waitFor();
  assert.equal(await page.locator('.folio-leaf,.folio-lift').count(), 0);
  assert.equal(await swipe(-100), 1);
  await page.locator('#readingText [data-page="1"] .image-ready').waitFor();

  // Synthetic media clock only. Use the real bundled Alafasy alignment.
  const result = await page.evaluate(async () => {
    const {audio} = window.QuranApp, H = window.QuranLearning;
    const get = audio.getAttribute;
    let clock = 13.42, paused = false;
    try {
      audio.getAttribute = function (key) { return key === 'src' ? 'test.mp3' : get.call(this,key); };
      Object.defineProperties(audio, {
        currentTime: {configurable:true,get:()=>clock,set:t=>clock=t},
        paused: {configurable:true,get:()=>paused}
      });
      audio.dispatchEvent(new Event('timeupdate'));
      const current = () => document.querySelector('#folioCue [aria-current=true]')?.dataset.position;
      const first = current();
      document.querySelector('#folioCue [data-position="1"]').click();
      const sought = clock, modal = !!document.querySelector('dialog[open]');
      H.turnReadingPage(1);
      const held = [H.getReadingReference().surah,window.QuranApp.getState().surahId];
      document.getElementById('folioResume').click();
      const returned = H.getReadingPage();
      paused = true;
      clock = 29;
      audio.dispatchEvent(new Event('seeked'));
      const img = document.querySelector('#readingText .mushaf-page-image');
      if (!img.classList.contains('image-ready')) {
        await new Promise(resolve => {
          img.addEventListener('load', resolve, {once:true});
          setTimeout(resolve, 2500);
        });
      }
      const selected = document.querySelector('#readingText [data-active-ayah]')?.dataset.activeAyah;
      document.getElementById('followToggle').click();
      const cleared = document.getElementById('folioCue').hidden;
      document.getElementById('followToggle').click();
      return {first,sought,modal,held,returned,selected,cleared};
    } finally {
      delete audio.currentTime;
      delete audio.paused;
      delete audio.getAttribute;
    }
  });
  assert.deepEqual(result,{first:'2',sought:12.268,modal:false,held:[2,1],returned:1,selected:'1:5',cleared:true});
  await page.locator('#homeTab').click();
  assert(await page.locator('.app-header #referenceMenu').isVisible());
  await page.emulateMedia({reducedMotion:'no-preference'});
  // A browser-generated flick can suppress the first real tap even if synthetic
  // pointer events work. Verify vertical scrolling and the very next tap on CDP.
  const client = await page.context().newCDPSession(page);
  const finger = (type,x,y) => client.send('Input.dispatchTouchEvent',{
    type, touchPoints:type==='touchEnd' ? [] : [{id:1,x,y}]
  });
  try {
    await page.locator('#readTab').tap();
    await page.locator('#readingText .image-ready').first().waitFor();
    await page.evaluate(() => document.getElementById('mainContent').scrollTop=0);
    // Resolve the actual visible paper under the finger. Linux CI and Android
    // do not have the same text metrics or toolbar height.
    async function paperPoint(){
      const result=await page.evaluate(()=>{
        const area=document.getElementById('mainContent').getBoundingClientRect();
        const sheet=document.querySelector('#readingText .mushaf-page .image-ready').getBoundingClientRect();
        const left=Math.max(0,area.left,sheet.left),right=Math.min(innerWidth,area.right,sheet.right);
        const top=Math.max(0,area.top,sheet.top),bottom=Math.min(innerHeight,area.bottom,sheet.bottom);
        const x=Math.round(left+.26*(right-left));
        // Stay well clear of the zoom button. Touch browsers can retarget
        // a point outside its border into the nearest large tap target.
        for(const ratio of [.34,.42,.5,.58,.66]){
          const y=Math.round(top+ratio*(bottom-top));
          if(y<top+150||y>bottom-76)continue;
          const target=document.elementFromPoint(x,y);
          if(target?.closest('#readingText .mushaf-page')&&!target.closest('button:not(.paper-verse),a,input,select')){
            return {x,y,dx:Math.round((right-left)*.44)};
          }
        }
        return {area:area.toJSON(),sheet:sheet.toJSON()};
      });
      assert.ok(result.dx>=64,JSON.stringify(result));
      return result;
    }
    const vertical=await paperPoint();
    await finger('touchStart',vertical.x,vertical.y);
    for(let i=1;i<=8;i++) await finger('touchMove',vertical.x,vertical.y-i*18);
    // Release a stationary finger so the next gesture tests the page flip
    // rather than stopping inertial vertical scrolling.
    await page.waitForTimeout(160);
    await finger('touchMove',vertical.x,vertical.y-145);
    await finger('touchEnd');
    await waitForPage(page, ()=>document.getElementById('mainContent').scrollTop>24,null,{timeout:3500});
    assert.equal(await page.evaluate(()=>window.QuranLearning.getReadingPage()),1);
    await page.evaluate(()=>document.getElementById('mainContent').scrollTo({top:0,behavior:'instant'}));
    await page.waitForTimeout(400);
    const horizontal=await paperPoint();
    await finger('touchStart',horizontal.x,horizontal.y);
    for(let i=1;i<=11;i++){
      await finger('touchMove',horizontal.x+Math.round(horizontal.dx*i/11),horizontal.y+i);
      await page.waitForTimeout(18);
    }
    await finger('touchEnd');
    await waitForPage(page, ()=>window.QuranLearning.getReadingPage()===2,null,{timeout:3500});
    await page.waitForTimeout(450);
    await page.locator('#paperPrev').tap();
    await waitForPage(page, ()=>window.QuranLearning.getReadingPage()===1,null,{timeout:3500});
  } finally {
    await client.detach();
  }
  await page.locator('#homeTab').click();
}

// Exercise the private session state machine without recording a user or
// including recitations in CI. This is not a speaker-accuracy benchmark.
async function verifyPrivatePractice(browser) {
  const manifest=await readFile('android/AndroidManifest.xml','utf8');
  for(const permission of ['MODIFY_AUDIO_SETTINGS','RECORD_AUDIO']){
    assert(manifest.includes('android.permission.'+permission+'"'),permission+' is needed for microphone input');
  }
  const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block',offline:true});
  const url = 'https://appassets.androidplatform.net/assets/quran.html';
  const html = await readFile('quran.html');
  await page.route('**/*', r => r.request().url() === url
    ? r.fulfill({body:html,contentType:'text/html; charset=utf-8'}) : r.abort());
  await page.goto(url);
  await page.evaluate(()=>document.querySelectorAll('dialog[open]').forEach(d=>d.close()));
  await page.locator('#voiceTab').click();
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.selectOption('#voiceStart','112');
  await waitForPage(page,()=>document.querySelector('#voiceMushaf').hidden&&
    !!document.querySelector('#voiceReadingText [data-word]'));
  await page.selectOption('#voiceStart','1');
  const results = await page.evaluate(async()=>{
    const id = s=>document.getElementById(s);
    const start = ()=>document.querySelector('[data-action="start-voice"]').click();
    const button = id('ownSample'),value=()=>id('voiceProgress').value;
    const tracks=[],ctx=new AudioContext();
    let requests=0,providers=0,node,decoder,split;
    const windows=[],starts=[];
    let previews=0;
    const settle = ()=>new Promise(r=>setTimeout(r,50));
    navigator.mediaDevices.getUserMedia=async()=>{
      requests++;
      const stream=ctx.createMediaStreamDestination().stream;
      tracks.push(...stream.getTracks());
      return stream;
    };
    window.SpeechRecognition=window.webkitSpeechRecognition=class{constructor(){providers++;}};
    window.AudioContext=class {
      sampleRate=16000;
      createScriptProcessor(){return node={connect(){}};}
      createMediaStreamSource(){return {connect(){}};}
      async resume(){}
      async close(){}
    };
    window.Worker=class{
      postMessage(data){
        if(data.enroll)this.onmessage({data:{profile:new Float32Array(512).fill(.04)}});
        else if(data.splitOnly){split=this;}
        else if(data.load){
          if(!data.profile||!data.pipeline)throw Error('Expected a personal session');
          decoder=this;
        }
        else if(data.separate){
          windows.push(data.separate.length);
          this.onmessage({data:{samples:data.separate,channels:new Float32Array()}});
        }else if(data.samples){
          starts.push(data.start);
        }else if(data.preview){
          previews++;
          this.onmessage({data:{preview:[{text:'بس',start:.3,end:.9}]}});
        }
      }
      terminate(){this.dead=true;}
    };
    const feed=(count,level=.08)=>{
      const io={getChannelData:()=>new Float32Array(1024).fill(level)};
      for(let i=0;i<count;i++)node.onaudioprocess({inputBuffer:io,outputBuffer:io});
    };
    id('ownVoice').open=true;
    button.click();await settle();
    feed(94,0);
    const silent=id('ownLine').hidden&&tracks[0].readyState==='ended'&&id('ownNote').textContent.includes('لم يصل صوت');
    button.click();await settle();
    // Startup silence and one tap must not consume part of the sample.
    feed(10,0);feed(1);feed(12,0);
    const delayed=id('ownProgress').value===0&&tracks[1].readyState==='live';
    feed(93);
    const completeWindow=id('ownProgress').value===93*1024&&id('ownLine').hidden;
    feed(1);
    const enrolled=!id('ownLine').hidden&&tracks[1].readyState==='ended';
    const warmSplit=split,warmDecoder=decoder;
    start();await settle();
    const prepared=!!split&&!!decoder&&warmSplit===split&&warmDecoder===decoder&&requests===3;
    feed(60,0);
    const idle=!previews&&!windows.length;
    feed(15); // plus one retained block before speech
    const capturing=tracks.length===3&&tracks[2].readyState==='live'&&!previews;
    decoder.onmessage({data:{ready:true,personal:true,pipeline:true}});
    const waiting=!previews&&!windows.length;
    split.onmessage({data:{splitReady:true}});
    const provisional=id('ownLine').dataset.live==='1'&&value()===0;
    feed(7,0);
    const faded=!id('ownLine').dataset.live;
    const emit=(speaker,word)=>decoder.onmessage({data:{speaker,words:[{text:word,start:.1,end:.55}]}});
    const progress=[value()];
    for(const event of [['other','بسم'],['unclear','بسم'],['match','بسم'],['match','الرحمن'],['match','الله']]){
      // Hold the first full result until both hops have reached the
      // splitter, as on a cold WebView. The onset must still be present.
      feed([1,51,0,25,25][progress.length-1]);
      emit(...event);
      progress.push(value());
    }
    window.dispatchEvent(new Event('noor-native-pause'));
    emit('match','الرحمن');
    const cleared=id('ownLine').hidden&&decoder.dead&&split.dead&&tracks.every(t=>t.readyState==='ended');
    await ctx.close();
    return {silent,delayed,completeWindow,enrolled,prepared,idle,capturing,waiting,provisional,faded,windows,starts,progress,after:value(),cleared,requests,providers};
  });
  assert.deepEqual(results,{silent:true,delayed:true,completeWindow:true,enrolled:true,prepared:true,idle:true,capturing:true,waiting:true,provisional:true,faded:true,
    windows:[24576,51200,76800,51200,51200],starts:[0,0,0,51200,76800],
    progress:[0,0,0,1,1,2],after:2,cleared:true,requests:3,providers:0});
  await page.close();
}

async function verifyMicGuard(page) {
  await page.locator('#voiceTab').click();
  const result = await page.evaluate(async () => {
    let opened = 0, stopped = false, session;
    const mic = navigator.mediaDevices, original = mic.getUserMedia;
    const recognition = window.SpeechRecognition;
    const stream = new MediaStream();
    const context = new AudioContext();
    const input = context.createMediaStreamDestination().stream.getAudioTracks()[0];
    stream.addTrack(input);
    mic.getUserMedia = async () => { opened++; return stream; };
    window.SpeechRecognition = class {
      start(){ session=this;this.onstart(); }
      abort(){ stopped=true; }
    };
    const start = () => document.querySelector('[data-action="start-voice"]').click();
    try {
      start();
      const withoutConsent = opened > 0 || !!session;
      document.getElementById('voiceConsent').click();
      start();
      await new Promise(resolve=>setTimeout(resolve, 80));
      const values = [], results = [];
      for (const [transcript,confidence] of [
        ['السلام عليكم يا أخي',.98],['بسم الله الرحمن الرحيم',.4],['بسم الله الرحمن الرحيم',.97],
        ['كيف الحال اليوم',.98],['الحمد لله رب العالمين',.98]
      ]) {
        results.push(Object.assign([{transcript,confidence}], {isFinal:true}));
        session.onresult({resultIndex:results.length-1,results});
        values.push(document.getElementById('voiceProgress').value);
      }
      document.getElementById('voiceConsent').click();
      return {withoutConsent,values,stopped,released:!opened || input.readyState==='ended'};
    } finally {
      window.SpeechRecognition = recognition;
      mic.getUserMedia = original;
      input.stop();
      await context.close();
    }
  });
  assert.deepEqual(result,{withoutConsent:false,values:[0,0,4,4,8],stopped:true,released:true});
  await page.locator('#homeTab').click();
}

async function verifySharedScroll(page) {
  const arrow = page.locator('.tariq-scroll');
  const end = () => waitForPage(page, () => {
    const node = document.getElementById(document.querySelector('.tariq-scroll').getAttribute('aria-controls'));
    return Math.abs(node.scrollHeight - node.clientHeight - node.scrollTop) < 2;
  });
  const scroll = async (selector, fraction) => {
    const range = await page.locator(selector).evaluate((node, ratio) => {
      const max = node.scrollHeight - node.clientHeight;
      node.scrollTo({top: max * ratio, behavior: 'instant'});
      // The browser may coalesce two writes in one frame. Let this scroll
      // reach the application before testing a one-pixel reversal.
      return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(max))));
    }, fraction);
    if (range < 5) return false;
    await arrow.waitFor({state: 'visible', timeout: 4500});
    assert.equal(await arrow.count(), 1);
    assert(await arrow.evaluate((control, target) => {
      const area = document.getElementById(control.getAttribute('aria-controls'));
      const box = control.getBoundingClientRect();
      return area.matches(target) && box.width >= 44 && box.height >= 44 &&
        box.left >= 0 && box.right <= innerWidth + 1 && box.top >= 0 && box.bottom <= innerHeight + 1;
    }, selector), selector);
    return true;
  };
  await page.emulateMedia({reducedMotion: 'reduce'});
  for (const view of ['home','read','memorize','voice','tools']) {
    await page.locator('#'+view+'Tab').click();
    await waitForPage(page, v => document.body.dataset.view === v, view);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 &&
      mainContent.scrollWidth <= mainContent.clientWidth + 1), view+' width');
    if (!await scroll('#mainContent', .26)) {
      assert.equal(await arrow.isVisible(), false, view);
      continue;
    }
    if (view === 'read') assert.equal(await page.locator('#readerScrollTools > .tariq-scroll').count(), 1);
    assert.equal(await arrow.getAttribute('data-up'), null, view);
    await arrow.click();
    await end();
    await page.locator('.tariq-scroll[data-up]').waitFor({state:'visible'});
    await arrow.click();
    await waitForPage(page, ()=>document.getElementById('mainContent').scrollTop===0);
    await page.locator('.tariq-scroll:not([data-up])').waitFor({state:'visible'});
    assert.equal(await page.locator('#mainContent').evaluate(element => element.scrollTop), 0, view);
  }
  await scroll('#mainContent', .74);
  const shift = delta => page.locator('#mainContent').evaluate((n,d)=>n.scrollTop+=d,delta);
  await shift(-1);
  await page.locator('.tariq-scroll[data-up]').waitFor({state:'visible'});
  await shift(1);
  await page.locator('.tariq-scroll:not([data-up])').waitFor({state:'visible'});
  await shift(-1);
  await page.locator('.tariq-scroll[data-up]').waitFor({state:'visible'});
  const previous = await page.locator('#mainContent').evaluate(element => element.scrollTop);
  await page.locator('#referenceMenu').click();
  await page.locator('#referenceDrawer[open]').waitFor();
  if (await scroll('#referenceDrawer', .25)) {
    await arrow.click();
    await end();
    assert.equal(await page.locator('#mainContent').evaluate(element => element.scrollTop), previous);
  }
  await page.keyboard.press('Escape');
  await page.locator('#referenceDrawer[open]').waitFor({state:'detached'});
  await page.locator('body > .tariq-scroll[data-up]').waitFor({state:'visible'});
  assert.equal(await page.locator('#mainContent').evaluate(element => element.scrollTop), previous);
  await page.emulateMedia({reducedMotion: 'no-preference'});
}

// Run the bundled page with a deterministic substitute for JsPromptResult.
// The Android installer and DownloadManager are tested separately on device.
async function verifyBundledUpdate(browser){
  const page=await browser.newPage({hasTouch:true,isMobile:true,viewport:{width:320,height:568},reducedMotion:'reduce',serviceWorkers:'block'});
  const errors=[],local='https://appassets.androidplatform.net/assets/quran.html';
  const release=JSON.parse(await readFile('version.json','utf8'));
  const next={...release,version:'2.0.0',build:release.build+1,notes:['<b>نص عادي</b>']};
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{
    const url=r.request().url();
    if(url===local)return r.fulfill({path:'quran.html',contentType:'text/html; charset=utf-8'});
    if(url.startsWith('https://wowmobilya.github.io/al-quran-al-karim/version.json?'))return r.fulfill({
      json:next,headers:{'Access-Control-Allow-Origin':'*'}
    });
    return r.abort();
  });
  await page.addInitScript(()=>{
    window.testCalls=[];
    window.testJob={state:'idle'};
    window.prompt=(cmd,data)=>{
      if(cmd==='tariq-app-background-updates'){
        if(data==='on'||data==='off')window.automatic=data;
        return (window.automatic||'on')+(window.alertPermission?'+alerts':'');
      }
      if(cmd==='tariq-app-update-alert'){window.alertPermission=true;return 'ok';}
      if(cmd.startsWith('tariq-app-')){window.testCalls.push(cmd);return 'ok';}
      if(cmd==='tariq-update-download'){
        const job=JSON.parse(data);window.testCalls.push(job);
        const total=job.delta?.bytes||job.bytes;
        window.testJob={...job,state:'downloading',compact:!!job.delta,total,received:Math.floor(total/2)};
      }
      if(cmd==='tariq-update-cancel')window.testJob={state:'cancelled'};
      if(cmd==='tariq-update-install')window.testCalls.push(cmd);
      return JSON.stringify(window.testJob);
    };
  });
  try{
    await page.goto(local,{waitUntil:'domcontentloaded'});
    await page.evaluate(()=>document.querySelectorAll('dialog[open]').forEach(d=>d.close()));
    await page.locator('#updateDownload').waitFor();
    assert.match(await page.locator('#updateDownload').innerText(),/المختصر/);
    assert.equal(await page.locator('#updateDialog li b').count(),0);
    assert.equal(await page.locator('#updateDialog li').textContent(),next.notes[0]);
    const automatic=page.locator('#automaticUpdates');
    assert(await automatic.isChecked());
    await automatic.uncheck();
    assert.equal(await page.evaluate(()=>window.automatic),'off');
    assert(await page.locator('#automaticNotify').isHidden());
    await automatic.check();
    assert.equal(await page.evaluate(()=>window.automatic),'on');
    await page.tap('#automaticNotify');
    assert(await page.locator('#automaticNotify').isHidden());
    assert(await page.locator('.up-auto [role=status]').isVisible());
    await page.locator('#updateWifiOnly').check();
    await page.tap('#updateDownload');
    assert.deepEqual(await page.evaluate(()=>window.testCalls),[
      {version:next.version,build:next.build,bytes:next.bytes,sha256:next.sha256,delta:next.delta,wifiOnly:true,alerts:true}
    ]);
    await page.locator('#updateBackground').waitFor();
    assert(await page.locator('#updateDialog progress').evaluate(n=>n.position>.49&&n.position<=.5));
    await page.tap('#updateBackground');
    await waitForPage(page,()=>!history.state.layers);
    const back=()=>page.evaluate(()=>window.dispatchEvent(new Event('tariq-back',{cancelable:true})));
    assert.equal(await back(),false);
    await page.locator('#exitDialog[open]').waitFor();
    assert.match(await page.locator('#exitHint').innerText(),/التحديث/);
    assert.equal(await back(),true);
    await page.goBack();
    await waitForPage(page,()=>!document.querySelector('dialog[open]'));
    assert.equal(await page.evaluate(()=>window.testCalls.length),1);
    await page.evaluate(()=>{window.testJob.state='ready';window.dispatchEvent(new Event('tariq-resume'));});
    assert.equal(await page.locator('dialog[open]').count(),0);
    await page.evaluate(()=>window.dispatchEvent(new Event('tariq-open-updates')));
    await page.locator('#updateInstall').waitFor();
    assert.equal(await page.evaluate(()=>window.testCalls.length),1);
    await page.tap('#updateInstall');
    assert.equal(await page.evaluate(()=>window.testCalls[1]),'tariq-update-install');
    await page.tap('#updateLater');
    await waitForPage(page,()=>!history.state.layers);
    await page.tap('#referenceMenu');
    await page.tap('#exitMenu');
    assert.equal(await page.locator('#exitDialog .dialog-header img').count(),1);
    await page.tap('#appStay');
    await waitForPage(page,()=>!history.state.layers);
    assert.equal(await page.evaluate(()=>window.testCalls.length),2);
    assert.equal(await back(),false);
    await page.tap('#appMinimize');
    await waitForPage(page,()=>!history.state.layers);
    assert.equal(await page.evaluate(()=>window.testCalls[2]),'tariq-app-background');
    assert.equal(await back(),false);
    await page.tap('#appQuit');
    assert.equal(await page.evaluate(()=>window.testCalls[3]),'tariq-app-exit');
    await waitForPage(page,()=>!history.state.layers);
    await page.routeWebSocket('wss://0.peerjs.com/**',ws=>ws.send(JSON.stringify({type:'OPEN'})));
    await page.tap('#liveTab');await page.tap('#lessonAsHost');await page.tap('#lessonStart');
    await page.locator('.ls-paper .ls-current').waitFor();
    await page.tap('#lessonFocus');
    assert.equal(await back(),false);
    assert(await page.locator('.ls-paper').isVisible());
    assert.equal(await back(),false);
    await page.tap('#lessonLeaveConfirm');await page.locator('#lessonStart').waitFor();
    await waitForPage(page,()=>!history.state.layers);
    assert.deepEqual(errors,[]);
    // On metered networks a compact failure must require a second explicit action.
    await page.goBack();
    await waitForPage(page,()=>document.body.dataset.view==='home');
    await page.evaluate(job=>{
      window.testJob={state:'failed',build:job.build,version:job.version,total:job.bytes,compact:false};
      window.dispatchEvent(new Event('tariq-open-updates'));
    },next);
    await page.locator('#updateDownload').waitFor();
    assert.match(await page.innerText('#updateDownload'),/الحزمة الكاملة/);
    await page.uncheck('#updateWifiOnly');
    await page.tap('#updateDownload');
    const retry=await page.evaluate(()=>window.testCalls.at(-1));
    assert.equal(retry.wifiOnly,false);
    assert.equal(retry.delta,undefined);
    console.log('Compact and full updates, inert release text, background download, Back and exit passed');
  }finally{await page.close();}
}


const server = createServer(async (req, res) => {
  if (req.url === '/' || req.url.startsWith('/quran.html')) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(await readFile('quran.html'));
  } else {
    res.statusCode = 404;
    res.end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.QURAN_TEST_CHROMIUM || undefined
  });
  await verifyOpening(browser,url);
  await verifyGuidedReview(browser,url);
  await verifyBundledUpdate(browser);
  await verifyLiveRooms(browser,url);
  for (const width of [320, 390, 1280]) {
    const page = await browser.newPage({viewport: {width, height: 844}, hasTouch: width < 900});
    await page.route('**/*', route => /^(data:|blob:)/.test(route.request().url()) || route.request().url().startsWith(url)
      ? route.continue() : route.abort());
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url);
    await waitForPage(page, () => document.body.classList.contains('reference-interface') && !!window.QuranApp && !document.querySelector('#tariqLaunch'));
    await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close()));

    const menu=page.locator('#referenceMenu');
    assert.equal(await menu.evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(9, 116, 110)');
    await waitForPage(page,()=>document.querySelector('body > .tariq-scroll[data-docked]'));
    assert(await page.evaluate(()=>{
      const arrow=document.querySelector('.tariq-scroll').getBoundingClientRect();
      const menu=document.querySelector('#referenceMenu').getBoundingClientRect();
      const bar=document.querySelector('.app-header').getBoundingClientRect();
      const name=document.querySelector('#brandTitle');
      return arrow.top>=bar.top && arrow.bottom<=bar.bottom && menu.right<=arrow.left+1 &&
        name.scrollWidth <= name.clientWidth+1;
    }), 'Keep title and control targets distinct at '+width);
    await menu.click();
    const drawer=page.locator('#referenceDrawer');
    await drawer.waitFor();
    assert.equal(await drawer.locator('[data-shortcut]').count(),8);
    assert(await drawer.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    assert.equal(await drawer.locator('[aria-current=page]').count(),1);
    await page.locator('#referenceDrawerClose').click();
    await waitForPage(page,()=>!document.querySelector('dialog[open]'));
    await verifySharedScroll(page);
    if (width === 390) {
      const tool = page.locator('#toolsGrid [data-tool="search"]');
      await tool.scrollIntoViewIfNeeded();
      const box = await tool.boundingBox();
      await page.touchscreen.tap(box.x + box.width - 24, box.y + box.height - 20);
      await page.locator('#toolDetail[open]').waitFor();
      await page.keyboard.press('Escape');
      await page.locator('#toolDetail[open]').waitFor({state:'detached'});
    }
    await page.locator('#homeTab').click();
    await waitForPage(page, () => document.body.dataset.view === 'home');
    assert.equal(await page.locator('#openCommandCenter').isVisible(),false);
    assert(await page.locator('#indexSearch').isVisible());
    if(width<1024){
      const top=page.locator('.app-header');
      const height=await top.evaluate(node=>node.offsetHeight);
      await page.evaluate(()=>{
        const main=document.getElementById('mainContent');
        main.scrollTop+=document.getElementById('noorList').getBoundingClientRect().top-main.getBoundingClientRect().top+76;
      });
      await page.locator('.index-pinned .noor-tabs').waitFor();
      assert.equal(await top.evaluate(node=>node.offsetHeight),height);
      await waitForPage(page,()=>document.querySelector('body > .tariq-scroll[data-docked]'));
      assert(await page.evaluate(()=>{
        const arrow=document.querySelector('.tariq-scroll').getBoundingClientRect();
        const tabs=document.querySelector('.index-pinned .noor-tabs').getBoundingClientRect();
        const menu=document.querySelector('#referenceMenu').getBoundingClientRect();
        return menu.right<=arrow.left+1 && arrow.right<=tabs.left+1 && !!document.elementFromPoint(arrow.left+22,arrow.top+22)?.closest('.tariq-scroll');
      }), 'Pinned controls do not overlap at '+width);
      assert.equal(await page.locator('.noor-segment[data-mode=parts]').count(),1);
      await page.locator('.index-pinned [data-mode=parts]').tap();
      await page.locator('#mushafIndex [data-mode=parts][aria-pressed=true]').waitFor();
      await page.locator('#mushafIndex [data-mode=chapters]').tap();
      await page.evaluate(()=>document.getElementById('mainContent').scrollTop=0);
    }
    await page.setViewportSize({width: Math.max(320, width - 70), height: 800});
    await page.setViewportSize({width, height: 844});
    if (width === 390) { await verifyFolio(page); await verifyMicGuard(page); await verifyPrivatePractice(browser); }
    const count = await page.evaluate(() => window.QuranApp.readerCount());
    const panel = page.locator('#mainContent > #reciterPanel');
    const readers = panel.locator('.reciter-item');
    assert(count >= 249);
    assert.equal(await panel.isVisible(), false);
    await page.locator('.header-actions > .mobile-reciters').click();
    await panel.waitFor({state: 'visible'});
    assert.equal(await readers.count(), count);
    assert.equal(await page.locator('#openCommandCenter').isVisible(),false);
    assert(await page.locator('#reciterSearch').isVisible());
    assert.equal(await panel.evaluate(node => getComputedStyle(node).position), 'static');
    assert.equal(await page.locator('#reciterOverlay, dialog[open]').count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'reciterPanel');
    assert(await page.locator('#reciterList').evaluate(list => {
      return list.scrollHeight === list.clientHeight && list.scrollWidth <= list.clientWidth;
    }));

    const arrow = page.locator('.tariq-scroll');
    const content = page.locator('#mainContent');
    await arrow.waitFor({state:'visible'});
    assert.equal(await arrow.getAttribute('data-up'), null);
    assert.equal(await page.locator('.noor-listenbar').isVisible(), false);
    await content.evaluate(node => node.scrollTo({top: 620, behavior: 'instant'}));
    await arrow.waitFor({state: 'visible'});
    assert.equal(await arrow.getAttribute('data-up'), null);
    await page.emulateMedia({reducedMotion: 'reduce'});
    await arrow.click();
    await page.locator('.tariq-scroll[data-up]').waitFor({state: 'visible'});
    assert(await content.evaluate(n => n.scrollHeight - n.clientHeight - n.scrollTop < 2));
    await arrow.click();
    await page.locator('.tariq-scroll:not([data-up])').waitFor({state:'visible'});
    assert.equal(await content.evaluate(n => n.scrollTop), 0);
    await page.emulateMedia({reducedMotion: 'no-preference'});

    await page.locator('#reciterSearch').fill(String(count));
    assert.equal(await readers.count(), 1);
    const reader = await readers.first().getAttribute('data-reciter');
    await readers.first().click();
    assert.equal(await page.evaluate(() => window.QuranApp.getState().reciter.code), reader);
    assert.equal(await readers.first().getAttribute('aria-current'), 'true');
    assert.equal(await panel.isVisible(), true);
    await page.keyboard.press('Escape');
    assert.equal(await panel.isVisible(), true);
    await panel.locator('.reciter-surah-link').click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'surahIndexHeading');
    assert.equal(await page.locator('#surahIndexHeading').isVisible(), true);
    assert.equal(await page.locator('#openCommandCenter').isVisible(),false);
    assert(await page.locator('#surahSearch').isVisible());
    await page.goBack();
    await panel.waitFor({state: 'visible'});
    assert.equal(await page.locator('#reciterSearch').inputValue(), String(count));
    assert.equal(await readers.count(), 1);
    await panel.locator('.reciter-surah-link').click();
    // Playback uses the selected recording even when the audio host is unavailable.
    const surah = page.locator('#surahGrid [data-surah]:enabled').first();
    await surah.click();
    assert.equal(await page.locator('#audio').getAttribute('src'), await page.locator('#audioLink').getAttribute('href'));

    await page.evaluate(() => window.QuranApp.openReaderLibrary());
    assert.equal(await readers.count(), count);
    await page.locator('#favoritesOnly').click();
    await page.evaluate(() => window.QuranApp.openReaderLibrary());
    assert.equal(await page.locator('#favoritesOnly').getAttribute('aria-pressed'), 'false');
    assert.equal(await readers.count(), count);
    await page.setViewportSize({width: width < 900 ? 1280 : 390, height: 844});
    assert.equal(await panel.evaluate(node => getComputedStyle(node).position), 'static');
    assert.equal(await readers.count(), count);

    await page.evaluate(() => window.QuranApp.setView('home'));
    await page.locator('#listenTab').click();
    assert.equal(await readers.count(), count);
    assert.equal(await panel.isVisible(), true);
    await page.locator('#referenceMenu').click();
    await page.locator('#drawerSearch').click();
    await page.locator('#commandDialog[open] #commandQuery').waitFor();
    await page.goBack();
    await waitForPage(page,()=>!document.querySelector('dialog[open]'));
    assert.deepEqual(errors, []);
    console.log('Pages, drawer and reader library passed', width, count);
    await page.close();
  }
} finally {
  await browser?.close();
  server.close();
}
