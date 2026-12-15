'use strict';
// No microphone, speech model or signalling server is needed to read.
const {chromium,webkit,firefox}=require('playwright');
const assert=require('node:assert/strict'),path=require('node:path');
const base='https://wowmobilya.github.io/al-quran-al-karim/live/';

async function test(engine,width,height){
  const browser=await engine.launch();
  try{
    const p=await browser.newPage({viewport:{width,height},locale:'ar',hasTouch:true,
      serviceWorkers:'block',reducedMotion:engine===webkit?'reduce':'no-preference',colorScheme:engine===firefox?'dark':'light'});
    p.setDefaultTimeout(6000);
    const errors=[],unexpected=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(()=>{
      if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=()=>{localStorage.setItem('micRequested','yes');throw Error('No microphone')};
    });
    await p.route('**/*',r=>{
      // Model the background update check even on slow runners. Do not abort a real fixture request.
      if(r.request().url()===base+'version.json?build='+require('./version.json').build)
        return r.fulfill({json:require('./version.json')});
      const name=r.request().url().slice(base.length);
      if(name.startsWith('asr/'))unexpected.push(name);
      if(['quran.html','icon-512.png','icon-192.png'].includes(name))return r.fulfill({path:path.join(__dirname,name)});
      return r.abort();
    });
    await require('./account-fixture.cjs')(p);
    await p.goto(base+'quran.html');
    await p.tap('#tlRead');
    await p.tap('#tlMode');
    const input=p.locator('#tlJumpForm input');
    const page=async n=>assert.equal(await p.inputValue('#tlSheet'),String(n));
    const fit=async()=>{
      // Measure after the Arabic font and the reader's queued sizing pass settle.
      const [content,available]=await p.locator('#tlCheck').evaluate(async dialog=>{
        await document.fonts.ready;
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
        return [dialog.scrollWidth,dialog.clientWidth];
      });
      assert(content<=available+1,'Reader horizontal overflow '+content+' / '+available);
    };
    await fit();
    await p.tap('#tlJump');await fit();
    await input.fill('٦٠٥');await input.press('Enter');
    assert(await input.evaluate(field=>!field.validity.valid));
    await page(1);
    await input.fill('٥٩٧');await input.press('Enter');
    await page(597);
    await p.tap('#tlJump');await input.fill('120');await p.tap('#tlJumpForm [type=button]');
    await page(597);
    await p.tap('#tlJump');await input.fill('1');
    await p.evaluate(()=>window.dispatchEvent(new Event('tariq-back',{cancelable:true})));
    assert(await p.isVisible('#tlPager'));await page(597);
    await p.tap('#tlJump');await input.fill('۶۰۴');await p.tap('#tlJumpForm button:first-of-type');
    await page(604);
    const word='#tlPassage [data-ref="114:6"][data-index="2"]';
    await p.tap(word);
    await p.evaluate(()=>window.dispatchEvent(new Event('noor-native-pause')));
    assert(!/توقّف الميكروفون/.test(await p.textContent('#tlCheckStatus')));
    await p.tap('#tlCheckClose');
    await p.waitForSelector('#tlFeed');
    await p.reload();
    await p.tap('#tlOptions');await p.tap('#tlTry');
    await p.waitForSelector('#tlPager');
    await page(604);
    const verify=async()=>{
      assert.equal(await p.getAttribute(word,'aria-current'),'true');
      assert.equal(await p.locator('#tlPassage .tl-lit').count(),1);
      assert.equal(await p.inputValue('#tlCheckSurah'),'114');
      assert.equal(await p.inputValue('#tlCheckAyah'),'6');
      assert(await p.locator(word).evaluate(el=>{
        const box=el.getBoundingClientRect(),paper=el.closest('#tlPassage').getBoundingClientRect();
        return box.top>=paper.top-1&&box.bottom<=paper.bottom+1;
      }),'Saved word must be visible');
    };
    await verify();
    await p.tap('#tlCheckStart');
    await p.waitForSelector('#tlPackDialog[open]');
    await p.tap('#tlPackReturn');
    await verify();
    if(width<500){
      await p.setViewportSize({width:height,height:width});
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))));
      await fit();await verify();
      assert(await p.locator('#tlCheckStart').evaluate(el=>{
        const box=el.getBoundingClientRect(),dialog=el.closest('dialog').getBoundingClientRect();
        return box.top>=dialog.top&&box.bottom<=dialog.bottom;
      }),'Stop control must fit the landscape phone screen');
    }
    await p.tap('#tlMode');
    await p.reload();await p.tap('#tlRead');
    assert(await p.isHidden('#tlPager'));
    await verify();
    // Close first to avoid overwriting the intentionally corrupted test fixture on pagehide.
    await p.tap('#tlCheckClose');await p.waitForSelector('#tlFeed');
    await p.evaluate(()=>localStorage.setItem('tilawa.live.practicePosition','{"s":115,"a":1,"word":999,"page":true}'));
    await p.reload();await p.tap('#tlRead');
    assert.equal(await p.inputValue('#tlCheckSurah'),'1');
    assert.equal(await p.locator('#tlPassage .tl-lit').count(),0);
    assert.equal(await p.evaluate(()=>localStorage.getItem('micRequested')),null);
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
    console.log('PASS',engine.name(),width,'direct page entry / local resume / no mic / no speech download');
  }finally{await browser.close()}
}
(async()=>{
  for(const [engine,width,height] of [[chromium,390,844],[webkit,320,620],[firefox,1024,768]])await test(engine,width,height);
})().catch(error=>{console.error(error);process.exitCode=1});
