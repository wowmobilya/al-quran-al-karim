// Exercise the local page picker with the built document and its original CSP.
const {chromium,firefox,webkit}=require('playwright');
const assert=require('node:assert/strict'),path=require('node:path');
const base='https://wowmobilya.github.io/al-quran-al-karim/live/';
async function check(engine,width,height,all){
  const browser=await engine.launch();
  try{
    const page=await browser.newPage({viewport:{width,height},locale:'ar',hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(6000);
    await page.route('**/*',route=>{
      // Model the background update check even on slow runners. Do not abort a real fixture request.
      if(route.request().url()===base+'version.json?build='+require('./version.json').build)
        return route.fulfill({json:require('./version.json')});
      const name=route.request().url().slice(base.length);
      if(!['quran.html','icon-512.png','icon-192.png'].includes(name))return route.abort();
      return route.fulfill({path:path.join(__dirname,name)});
    });
    await require('./account-fixture.cjs')(page);
    await page.goto(base+'quran.html');
    await page.tap('#tlOptions');await page.tap('#tlTry');await page.tap('#tlMode');
    await page.evaluate(()=>document.fonts.ready);
    const shot=async n=>{if(process.env.PAGE_PROOF)await page.screenshot({path:path.join(process.env.PAGE_PROOF,engine.name()+'-'+n+'.png')})};
    assert.equal(await page.locator('#tlSheet option').count(),604);
    await shot('first');
    assert(await page.isDisabled('#tlPagePrev'));
    await page.tap('#tlPageNext');await page.tap('#tlPageNext');
    await page.waitForTimeout(80);
    await shot('third');
    assert.equal(await page.inputValue('#tlSheet'),'3');
    await page.selectOption('#tlSheet','604');await shot('last');
    assert(await page.isDisabled('#tlPageNext'));
    const w='#tlPassage [data-ref="114:6"][data-index="2"]';
    await page.tap(w);
    assert.equal(await page.inputValue('#tlCheckSurah'),'114');
    assert.equal(await page.inputValue('#tlCheckAyah'),'6');
    assert.equal(await page.locator('#tlPassage .tl-lit').count(),1);
    await page.tap('#tlMode');
    assert.equal(await page.locator('#tlPassage .tl-lit').getAttribute('data-index'),'2');
    await page.tap('#tlMode');
    assert.equal(await page.inputValue('#tlSheet'),'604');
    const zoom=page.locator('#tlZoom');
    const verifyWord=async()=>{
      assert.equal(await page.getAttribute(w,'aria-current'),'true');
      assert(await page.locator(w).evaluate(word=>{
        const b=word.getBoundingClientRect(),paper=word.closest('#tlPassage');
        const area=paper.getBoundingClientRect();
        return b.top>=area.top-1&&b.bottom<=area.bottom+1&&paper.scrollWidth<=paper.clientWidth+1;
      }),'Keep the last word visible through changes of scale');
    };
    const grip=await zoom.boundingBox(),x=grip.x+grip.width/2,y=grip.y+grip.height/2;
    await page.mouse.move(x,y);await page.mouse.down();
    await page.mouse.move(x,y-55,{steps:8});await page.mouse.up();
    assert(+await zoom.getAttribute('aria-valuenow')>100);
    await verifyWord();
    for(const [key,expected] of [['End',200],['Home',80],['ArrowUp',85],['Enter',100]]){
      await zoom.press(key);assert.equal(await zoom.getAttribute('aria-valuenow'),String(expected));
      await verifyWord();
    }
    if(engine===chromium){
      const cdp=await page.context().newCDPSession(page);
      const fingers=(type,d)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:d?[{x:180-d,y:350,id:1},{x:180+d,y:350,id:2}]:[]});
      await fingers('touchStart',38);await fingers('touchMove',57);await fingers('touchEnd',0);
      assert.equal(await zoom.getAttribute('aria-valuenow'),'150');
      assert.equal(await page.getAttribute(w,'aria-current'),'true');
      await zoom.tap();assert.equal(await zoom.getAttribute('aria-valuenow'),'100');
      await cdp.detach();
    }
    const result=await page.evaluate(all=>{
      const picker=document.getElementById('tlSheet'),paper=document.getElementById('tlPassage');
      const source=JSON.parse(document.getElementById('quran-data').textContent).surahs;
      let words=0,headers=0,basmalas=0,verses=0;
      const seen=new Set();
      for(const page of all?Array.from({length:604},(_,i)=>i+1):[1,2,3,120,144,187,445,588,604]){
        picker.value=String(page);picker.dispatchEvent(new Event('change'));
        const rows=paper.children;
        if(rows.length!==(page<=2?8:15))throw Error('line count '+page);
        const normalized=paper.textContent.replace(/\s/g,'');
        if(page===187&&normalized.includes('بِسْمِٱللَّهِ'))throw Error('Basmala on 9');
        const displayed=new Map();
        for(const glyph of paper.querySelectorAll('button')){
          const {ref,index}=glyph.dataset;
          if(!displayed.has(ref))displayed.set(ref,[]);
          const tokens=displayed.get(ref);
          if(+index!==tokens.length+1)throw Error('word position '+ref);
          tokens.push(glyph.textContent);words++;
        }
        const openings=[...paper.querySelectorAll('.tl-bismillah')];
        for(const [ref,tokens] of displayed){
          const [s,a]=ref.split(':').map(Number);
          const original=source[s-1].ayahs[a-1].replace(/\s/g,'');
          const text=tokens.join('').replace(/\s/g,'');
          const prefix=a===1&&s!==1&&s!==9?openings.shift().textContent.replace(/\s/g,''):'';
          if(prefix+text!==original||seen.has(ref))throw Error('text mismatch '+ref);
          seen.add(ref);
        }
        headers+=paper.querySelectorAll('.tl-heading').length;
        basmalas+=paper.querySelectorAll('.tl-bismillah').length;
        verses+=paper.querySelectorAll('.tl-verse-end').length;
      }
      return {verses,words,headers,basmalas,unique:seen.size};
    },all);
    if(all)assert.deepEqual(result,{verses:6236,words:77433,headers:114,basmalas:112,unique:6236});
    assert.deepEqual(errors,[]);
    console.log(engine.name(),width,JSON.stringify(result));
  }finally{await browser.close()}
}
(async()=>{
  await check(chromium,390,844,true);
  await check(webkit,320,620,false);
  await check(firefox,1140,790,false);
})().catch(e=>{console.error(e.message.slice(0,295));process.exitCode=1});
