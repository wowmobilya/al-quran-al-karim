'use strict';
const {chromium,webkit,firefox}=require('playwright');
const assert=require('node:assert/strict'),path=require('node:path');
const base='https://wowmobilya.github.io/al-quran-al-karim/live/';

async function navigation(engine,width,height){
  const browser=await engine.launch();
  try{
    const p=await browser.newPage({viewport:{width,height},locale:'ar',hasTouch:true,
      serviceWorkers:'block',colorScheme:engine===firefox?'dark':'light',
      reducedMotion:engine===webkit?'reduce':'no-preference'});
    p.setDefaultTimeout(5000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',r=>{
      // Model the background update check even on slow runners. Do not abort a real fixture request.
      if(r.request().url()===base+'version.json?build='+require('./version.json').build)
        return r.fulfill({json:require('./version.json')});
      if(r.request().url()==='https://sldthbnigivpsqixccah.supabase.co/functions/v1/tilawa-directory')
        return r.fulfill({json:{items:[],next:null},headers:{'access-control-allow-origin':new URL(base).origin}});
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
    await require('./account-fixture.cjs')(p);
    await p.goto(base+'quran.html');await check('feed',0);
    await p.waitForSelector('#tlHost');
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
    // No real identities or public requests. A different selected slide
    // in each tab catches accidental sharing of the same scroll container.
    await p.evaluate(async()=>{
      const id=n=>'d18f0'+String(n).padStart(27,'0');
      localStorage.setItem('tilawa.live.follow',JSON.stringify(Array.from({length:70},(_,n)=>
        ({id:id(n+100),title:'قناة رقم '+(n+100)}))));
      await new Promise((resolve,reject)=>{
        const req=indexedDB.open('tilawa.recurring.v1',1);
        req.onupgradeneeded=()=>req.transaction.abort();
        req.onblocked=()=>reject(Error('test database blocked'));
        req.onerror=()=>reject(req.error);
        req.onsuccess=()=>{
          if(!req.result.objectStoreNames.contains('hosts'))return reject(Error('missing hosts'));
          const db=req.result,tx=db.transaction('hosts','readwrite');
          tx.oncomplete=()=>{db.close();resolve()};
          tx.onabort=()=>reject(tx.error);
          for(let n=1;n<=6;n++)tx.objectStore('hosts').put({id:id(n),title:'درس '+n,updated:10-n,blocked:[],allowed:[]});
        };
      });
    });
    await p.goto(base+'quran.html#saved');await p.reload();
    await p.waitForSelector('#tlRail .tl-slide:nth-child(6)');
    const aligned=async n=>p.waitForFunction(i=>{
      const rail=document.getElementById('tlRail');
      return Math.abs(rail.children[i].offsetTop-rail.offsetTop-rail.scrollTop)<2;
    },n);
    await p.evaluate(()=>{for(let n=0;n<3;n++)document.getElementById('tlNext').click()});
    await aligned(3);
    await tap('tlAll');await check('feed',0);await aligned(0);
    await p.focus('#tlRail');await p.keyboard.press('ArrowDown');await aligned(1);
    await tap('tlSaved');await aligned(3);
    await tap('tlSearch');await p.fill('#tlQuery','درس 6');
    await check('search',2);await native();await check('saved',1);await aligned(3);
    await back();await check('feed',0);await aligned(1);
    await tap('tlChannels');await check('channels',1);
    const top=await p.evaluate(()=>{
      const el=document.getElementById('tlCatalog');
      el.scrollTop=el.scrollHeight;return el.scrollTop;
    });
    assert(top>0);
    await p.waitForFunction(()=>document.getElementById('tlList').childElementCount>=48);
    const settleRows=()=>p.evaluate(()=>new Promise(resolve=>{
      let frames=9;
      function next(){if(--frames)requestAnimationFrame(next);else resolve()}
      requestAnimationFrame(next);
    }));
    await settleRows();
    // Lazy rows outside the viewport can change their estimated height.
    // Compare what the user actually sees, not the virtual scroll extent.
    const anchor=await p.locator('#tlCatalog').evaluate(el=>{
      const top=el.getBoundingClientRect().top;
      const row=Array.from(el.querySelectorAll('.tl-channel')).find(n=>n.getBoundingClientRect().top>=top);
      return {id:row.dataset.room,offset:row.getBoundingClientRect().top-top};
    });
    const restored=async()=>{
      await settleRows();
      return p.waitForFunction(({id,offset})=>{
        const el=document.getElementById('tlCatalog');
        const row=el.querySelector('[data-room="'+id+'"]');
        return row&&Math.abs(row.getBoundingClientRect().top-el.getBoundingClientRect().top-offset)<3;
      },anchor);
    };
    await tap('tlSearch');await p.fill('#tlQuery','قناة رقم 169');
    await native();await check('channels',1);
    await restored();
    await tap('tlSaved');await aligned(3);
    await tap('tlChannels');await check('channels',1);
    await restored();
    await tap('tlChannels');await p.waitForFunction(()=>document.getElementById('tlCatalog').scrollTop<2);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
      !JSON.stringify(history.state).includes('169')&&!location.href.includes('169')));
    assert.deepEqual(errors,[]);
    console.log('PASS',engine.name(),'bounded tab history / rapid input / search / settings / practice / browser and Android back events');
  }finally{await browser.close()}
}
(async()=>{
  for(const [engine,w,h] of [[chromium,390,844],[webkit,320,620],[firefox,1024,768]])await navigation(engine,w,h);
})().catch(error=>{console.error(error);process.exitCode=1});
