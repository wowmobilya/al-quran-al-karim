'use strict';
// Real shell, local account/directory fixtures. The simulated keyboard shortens
// visualViewport only, like a browser that keeps its layout viewport unchanged.
const assert=require('node:assert/strict'),path=require('node:path');
const {chromium,webkit,firefox}=require('playwright');
const base='https://wowmobilya.github.io/al-quran-al-karim/live/';
const version=require('./version.json');
const settle=p=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));

async function pinch(p,target){
  const c=await p.context().newCDPSession(p);
  try{
    const box=await p.locator(target).boundingBox();
    const move=(type,d)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:d?[-d,d].map((dx,index)=>({
      id:index+1,x:box.x+box.width/2+dx,y:box.y+box.height/2
    })):[]});
    await move('touchStart',20);
    for(let i=1;i<=8;i++)await move('touchMove',20+i*6);
    await move('touchEnd');
    await settle(p);
    assert.equal(await p.evaluate(()=>visualViewport.scale),1,'shell zoomed on '+target);
  }finally{await c.detach()}
}

async function check(engine,width,height){
  const browser=await engine.launch();
  try{
    const p=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:engine!==firefox,
      reducedMotion:'reduce',colorScheme:engine===webkit?'dark':'light',locale:'ar',serviceWorkers:'block'});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(7000);
    await p.route('**/*',r=>{
      const url=r.request().url();
      if(url===base+'version.json?build='+version.build)return r.fulfill({json:version});
      if(url==='https://sldthbnigivpsqixccah.supabase.co/functions/v1/tilawa-directory')
        return r.fulfill({json:{items:[],next:null},headers:{'access-control-allow-origin':new URL(base).origin}});
      const name=url.slice(base.length);
      if(['quran.html','icon-512.png','icon-192.png'].includes(name))return r.fulfill({path:path.join(__dirname,name)});
      return r.abort();
    });
    await require('./account-fixture.cjs')(p);
    await p.goto(base+'quran.html');
    await p.waitForSelector('#tlHost');
    await p.evaluate(()=>document.fonts.ready);
    const tap=id=>p.tap('#'+id);
    async function fixed(selector){
      await settle(p);
      const broken=await p.locator(selector).evaluateAll(nodes=>nodes.filter(n=>n.clientWidth&&(
        n.scrollWidth>n.clientWidth+1||n.scrollHeight>n.clientHeight+1
      )).map(n=>n.id||n.className||n.tagName));
      assert.deepEqual(broken,[],'unexpected scrolling in '+selector);
    }
    async function reachable(selector){
      const nodes=p.locator(selector);
      assert(await nodes.count(),'missing '+selector);
      const outside=await nodes.evaluateAll(nodes=>nodes.filter(n=>{
        const b=n.getBoundingClientRect();
        return !b.width||!b.height||(b.x<-.5||b.right>innerWidth+.5||b.top<-.5||b.bottom>visualViewport.height+1);
      }).map(n=>n.id||n.tagName));
      assert.deepEqual(outside,[],'unreachable controls in '+selector);
    }
    await fixed('html,body,#tlFeed,#tlRail');
    await tap('tlSearch');
    await fixed('html,#tlFeed,.tl-nav,.tl-head');
    await reachable('#tlQuery,#tlClear,.tl-nav button:visible,.tl-head button:visible');
    await tap('tlClear');
    if(engine===chromium)await pinch(p,'#tlRail');
    await tap('tlOptions');
    if(process.env.TILAWA_SCREENSHOTS)await p.screenshot({path:path.resolve(process.env.TILAWA_SCREENSHOTS,'settings-'+width+'.png')});
    await tap('tlPatterns');
    assert(await p.locator('#tlFeed').evaluate(n=>n.classList.contains('tl-plain')));
    await tap('tlPatterns');
    await tap('tlBroadcastTab');await reachable('#tlAuto');
    assert(!await p.isVisible('#tlBackgroundRow'));
    await tap('tlPracticeTab');await reachable('#tlGuide summary');
    await tap('tlGeneralTab');await tap('tlProfileLink');
    await p.waitForSelector('#tlIdentity:not([hidden])');
    await reachable('#tlIdentityBack,#tlEditProfile,#tlAccount');
    if(process.env.TILAWA_SCREENSHOTS)await p.screenshot({path:path.resolve(process.env.TILAWA_SCREENSHOTS,'teacher-'+width+'.png')});
    await tap('tlIdentityBack');
    if(await p.isVisible('#tlClose'))await tap('tlClose');
    await tap('tlRead');await tap('tlMode');
    if(engine===chromium){
      await pinch(p,'#tlPassage');
      assert(await p.locator('#tlPassage').evaluate(el=>Number(el.style.getPropertyValue('--tl-zoom'))>1));
      await p.setViewportSize({width:568,height:320});
      await fixed('#tlCheck');
      await reachable('#tlCheckStart,#tlCheckClose');
      await p.setViewportSize({width,height});
    }
    await tap('tlCheckClose');await tap('tlChannels');
    await fixed('#tlFeed,#tlCatalog');
    await tap('tlNewChannel');
    await p.fill('#lessonRoomName','مجالس التلاوة');
    assert(await p.isChecked('#tlUsageShare'));
    await reachable('#tlUsageShare');
    await fixed('html,#livePane,.live-lobby,.live-surface');
    await reachable('#liveBack,#lessonStart,#tlSaveChannel');
    if(engine===chromium){
      await p.setInputFiles('#tlChannelImage',path.join(__dirname,'icon-512.png'));
      await p.waitForSelector('#tlCropApply');
      await pinch(p,'#tlCrop canvas');
      assert(Number(await p.inputValue('#tlCropZoom'))>1);
      await tap('tlCropCancel');
      await p.focus('#lessonRoomName');
      const keyboard=async limit=>{
        await p.evaluate(h=>{
          if(h)Object.defineProperty(visualViewport,'height',{value:h,configurable:true});
          else delete visualViewport.height;
          visualViewport.dispatchEvent(new Event('resize'));
        },limit);
        await settle(p);
        assert.equal(await p.evaluate(()=>document.documentElement.classList.contains('tl-keyboard')),!!limit);
      };
      await keyboard(305);
      await reachable('#liveBack,#lessonRoomName');
      await keyboard(null);
      await fixed('html,#livePane,.live-lobby,.live-surface');
      await p.setViewportSize({width:844,height:390});
      await settle(p);
      await reachable('#liveBack,#lessonStart,#tlSaveChannel');
    }
    const header=await p.locator('.live-bar').boundingBox();
    await p.tap('.live-privacy summary');
    await p.locator('.live-surface').evaluate(el=>{el.scrollTop=el.scrollHeight});
    await settle(p);
    if(width<=390)assert(await p.locator('.live-surface').evaluate(el=>el.scrollTop>0),'privacy details must scroll inside the form');
    const after=await p.locator('.live-bar').boundingBox();
    assert.equal(header.y,after.y,'privacy must not move the header');
    assert(await p.evaluate(()=>!window.scrollY&&!window.scrollX));
    assert.deepEqual(errors,[]);
    console.log('PASS',engine.name(),width,height,'stable controls, search, reader and forms');
  }finally{await browser.close()}
}
(async()=>{
  for(const [engine,w,h] of [[chromium,360,640],[webkit,320,568],[firefox,1024,768]])
    await check(engine,w,h);
})().catch(e=>{console.error(e);process.exitCode=1});
