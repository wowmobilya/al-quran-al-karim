'use strict';
const {chromium,webkit,firefox}=require('playwright');
const assert=require('node:assert/strict'),path=require('node:path');
const base='https://wowmobilya.github.io/al-quran-al-karim/live/';
async function test(engine,width,height){
  const browser=await engine.launch();
  try{
    const p=await browser.newPage({viewport:{width,height},locale:'ar',hasTouch:true,serviceWorkers:'block',
      reducedMotion:engine===webkit?'reduce':'no-preference',colorScheme:engine===firefox?'dark':'light'});
    p.setDefaultTimeout(4500);
    const errors=[],speech=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',route=>{
      // Model the background update check even on slow runners. Do not abort a real fixture request.
      if(route.request().url()===base+'version.json?build='+require('./version.json').build)
        return route.fulfill({json:require('./version.json')});
      const name=route.request().url().slice(base.length);
      if(name.startsWith('asr/'))speech.push(name);
      if(['quran.html','icon-512.png','icon-192.png'].includes(name))return route.fulfill({path:path.join(__dirname,name)});
      return route.abort();
    });
    await p.addInitScript(()=>{
      if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=()=>{localStorage.setItem('micRequested','yes');throw Error('unexpected microphone')};
    });
    const tools=()=>p.tap('#tlPracticeToggle'),save=()=>p.tap('#tlSaveMark');
    const target='#tlPassage [data-ref="1:1"][data-index="2"]';
    const fit=async()=>assert(await p.evaluate(()=>['tlCheck','tlPracticeTools'].every(id=>{
      const box=document.getElementById(id);return box.scrollWidth<=box.clientWidth+1;
    })),'no horizontal overflow');
    const covered=()=>p.locator('#tlPassage .tl-covered').count();
    const back=()=>p.evaluate(()=>window.dispatchEvent(new Event('tariq-back',{cancelable:true})));
    await require('./account-fixture.cjs')(p);
    await p.goto(base+'quran.html');
    // Let WebKit finish its real signed account read before disconnecting.
    await p.waitForSelector('html.tl-can-host',{state:'attached'});
    await p.tap('#tlRead');
    await p.context().setOffline(true);
    await p.waitForSelector('html:not(.tl-can-host)',{state:'attached'});
    assert(await p.isHidden('#tlPracticeTools'));assert.equal(await covered(),0);
    await p.tap(target);await tools();await fit();
    await save();await save();assert.equal(await p.locator('#tlMarks li').count(),1);
    await p.tap('#tlMask');assert.equal(await covered(),4);
    assert(!(await p.textContent('#tlCheckStatus')).includes(await p.textContent(target)));
    assert.match(await p.getAttribute(target,'aria-label'),/كشف/);
    await p.tap(target);assert.equal(await covered(),3);
    await p.tap(target);assert.equal(await covered(),4);
    await p.tap('#tlMode');
    assert.equal(await covered(),await p.locator('#tlPassage .tl-word').count());
    await p.tap('#tlPageNext');assert((await covered())>4);
    const hiddenCount=await covered();
    await p.tap('#tlPassage [data-ref="2:2"][data-index="2"]');
    assert.equal(await covered(),hiddenCount-1,'reveal a word from a different ayah on the same page');
    await p.tap('#tlReveal');assert.equal(await covered(),0);
    await p.tap('#tlPassage [data-ref="2:2"][data-index="2"]');
    await tools();await save();assert.equal(await p.locator('#tlMarks li').count(),2);
    await back();assert(await p.isVisible('#tlPassage'));assert(await p.isHidden('#tlPracticeTools'));
    await tools();await p.goBack();await p.waitForSelector('#tlPassage');
    assert(await p.isHidden('#tlPracticeTools'));
    await tools();await p.tap('#tlMask');
    await p.tap('#tlCheckClose');await p.waitForSelector('#tlFeed');
    await p.context().setOffline(false);
    await p.waitForSelector('html.tl-can-host',{state:'attached'});
    await p.reload();await p.tap('#tlRead');
    assert.equal(await covered(),0);
    await tools();await fit();assert.equal(await p.locator('#tlMarks li').count(),2);
    await p.locator('#tlMarks .tl-mark-go').last().click();
    assert.equal(await p.getAttribute(target,'aria-current'),'true');
    await tools();await p.locator('#tlMarks .tl-mark-remove').first().click();
    assert.equal(await p.locator('#tlMarks li').count(),1);
    assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('tilawa.live.practiceMarks'))),[[1,1,2]]);
    await p.keyboard.press('Escape');await p.waitForSelector('#tlPassage');
    await p.evaluate(()=>localStorage.setItem('tilawa.live.practiceMarks','[[1,1,9999],[115,1,2],[0],null]'));
    await tools();assert.equal(await p.locator('#tlMarks li').count(),0);
    await p.evaluate(()=>{Storage.prototype.setItem=()=>{throw Error('storage full')}});
    await save();assert.match(await p.textContent('#tlMarksNote'),/تعذّر/);
    assert.equal(await p.locator('#tlMarks li').count(),0);
    assert.equal(await p.evaluate(()=>localStorage.getItem('micRequested')),null);
    assert.deepEqual(errors,[]);assert.deepEqual(speech,[]);
    console.log('PASS',engine.name(),width,height,'offline mask, bookmarks, native/browser back, storage errors, no microphone');
  }finally{await browser.close()}
}
(async()=>{
  for(const config of [[chromium,320,620],[webkit,640,320],[firefox,1024,768]])await test(...config);
})().catch(error=>{console.error(error);process.exitCode=1});
