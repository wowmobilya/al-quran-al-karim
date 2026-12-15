'use strict';
const {chromium,webkit,firefox}=require('playwright');
const assert=require('node:assert/strict'),path=require('node:path');
const site='https://wowmobilya.github.io/al-quran-al-karim/live/';
const android='https://appassets.androidplatform.net/assets/';
const portal='https://tilawa.wowfurniture.com.tr/';
async function check(engine){
  const browser=await engine.launch();
  try{
    const p=await browser.newPage({locale:'ar',viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
    p.setDefaultTimeout(8000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',r=>{
      const url=r.request().url();
      const local=[site,android].find(s=>url.startsWith(s));
      const file=url===portal?'downloads/index.html':local?url.slice(local.length).split('?')[0]:'';
      if(['quran.html','icon-512.png','icon-192.png','downloads/index.html','version.json'].includes(file))
        return r.fulfill({path:path.join(__dirname,file),headers:{'access-control-allow-origin':'*'}});
      return r.abort();
    });
    await p.addInitScript(()=>{
      // Record lifecycle even if a slow runner has already painted the frame.
      window.arrivals=0;
      new MutationObserver(records=>{
        for(const mutation of records)for(const n of mutation.addedNodes)
          if(n.classList?.contains('tl-book-scene'))window.arrivals++;
      }).observe(document,{childList:true,subtree:true});
    });
    await require('./account-fixture.cjs')(p);
    await p.goto(site+'quran.html');
    await p.waitForFunction(()=>window.arrivals===1);
    await p.tap('#tlChannels');
    assert.equal(await p.locator('.tl-book-scene').count(),0);
    await p.waitForSelector('#tlNewChannel');
    await p.tap('#tlAll');
    assert.equal(await p.evaluate(()=>window.arrivals),1);
    await p.goto(android+'quran.html');
    await p.waitForSelector('#tlRead');
    assert.equal(await p.evaluate(()=>window.arrivals),0);
    await p.evaluate(()=>window.dispatchEvent(new Event('tilawa-visible')));
    await p.waitForFunction(()=>window.arrivals===1);
    await p.waitForFunction(()=>!document.querySelector('.tl-book-scene')&&!document.documentElement.classList.contains('tl-arrival'));
    assert.equal(await p.locator('.tl-art').first().evaluate(n=>getComputedStyle(n).opacity),'1');
    await p.goto(portal);
    await p.waitForFunction(()=>window.arrivals===1);
    await p.tap('#motion');
    assert.equal(await p.locator('.tl-book-scene').count(),0);
    await p.emulateMedia({reducedMotion:'reduce'});
    await p.goto(site+'quran.html');
    await p.waitForSelector('#tlRead');
    assert.equal(await p.evaluate(()=>window.arrivals),0);
    assert.deepEqual(errors,[]);
    console.log('PASS',engine.name(),'opening, native visual fence, instant interruption, reduced motion');
  }finally{await browser.close()}
}
(async()=>{for(const engine of [chromium,webkit,firefox])await check(engine)})().catch(e=>{console.error(e);process.exitCode=1});
