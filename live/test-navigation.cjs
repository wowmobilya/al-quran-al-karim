'use strict';
const {chromium,webkit,firefox}=require('playwright');
const assert=require('node:assert/strict'),path=require('node:path');
const base='https://wowmobilya.github.io/al-quran-al-karim/live/';

async function navigation(engine,width,height){
  const browser=await engine.launch();
  try{
    const p=await browser.newPage({viewport:{width,height},locale:'ar',hasTouch:true,
      serviceWorkers:'block',reducedMotion:engine===webkit?'reduce':'no-preference'});
    p.setDefaultTimeout(5000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',r=>{
      const name=r.request().url().slice(base.length);
      if(['quran.html','icon-512.png','icon-192.png'].includes(name))return r.fulfill({path:path.join(__dirname,name)});
      return r.abort();
    });
    const tap=id=>p.tap('#'+id);
    const check=async(screen,depth)=>{
      try{await p.waitForFunction(([s,d])=>history.state?.screen===s&&history.state.depth===d,[screen,depth])}
      catch(e){console.error({screen,depth,actual:await p.evaluate(()=>history.state),errors});throw e}
    };
    const back=()=>p.goBack({waitUntil:'commit'});
    const native=()=>p.evaluate(()=>window.dispatchEvent(new Event('tariq-back',{cancelable:true})));
    await p.goto(base+'quran.html');await check('feed',0);
    const start=await p.evaluate(()=>history.length);
    for(let i=0;i<3;i++){
      await tap('tlChannels');await check('channels',1);
      await tap('tlAll');await check('feed',0);
    }
    assert.equal(await p.evaluate(()=>history.length),start+1);
    await p.goForward({waitUntil:'commit'});
    await p.waitForSelector('#tlCatalog');
    await tap('tlSearch');await p.fill('#tlQuery','اختبار 123');
    await tap('tlOptions');await tap('tlTry');await check('check',3);
    await back();await p.waitForSelector('#tlFeed');
    await check('search',2);
    assert.equal(await p.inputValue('#tlQuery'),'اختبار 123');
    await back();await check('channels',1);
    assert(await p.isHidden('#tlQuery'));
    await p.goForward({waitUntil:'commit'});await p.waitForSelector('#tlQuery');
    await tap('tlSaved');await check('saved',1);
    await back();await check('feed',0);
    assert.equal(await p.getAttribute('#tlAll','aria-pressed'),'true');
    await p.evaluate(()=>{
      for(const id of ['tlSaved','tlSearch','tlChannels','tlAll','tlSaved','tlSearch','tlJoin']){
        document.getElementById(id).click();
      }
    });
    await check('room',3);
    await native();await check('search',2);
    await native();await check('saved',1);
    await native();await check('feed',0);
    await tap('tlOptions');await tap('tlUpdates');
    await p.waitForSelector('#updateDialog[open]');
    await back();await check('feed',0);
    assert(await p.isHidden('#updateDialog'));
    await tap('tlRead');await tap('tlCheckStart');
    await p.waitForSelector('#tlPackDialog[open]');
    await back();await check('check',1);
    assert(await p.isHidden('#tlPackDialog'));assert(await p.isVisible('#tlCheck'));
    await native();await check('feed',0);
    assert.deepEqual(errors,[]);
    console.log('PASS',engine.name(),'bounded tab history / rapid input / search / settings / practice / browser and Android back events');
  }finally{await browser.close()}
}
(async()=>{
  for(const [engine,w,h] of [[chromium,390,844],[webkit,320,620],[firefox,1024,768]])await navigation(engine,w,h);
})().catch(error=>{console.error(error);process.exitCode=1});
