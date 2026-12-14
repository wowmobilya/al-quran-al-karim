'use strict';
const {chromium,webkit,firefox}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const domain='https://tilawa.wowfurniture.com.tr/',app='https://wowmobilya.github.io/al-quran-al-karim/live/';
const smart=domain+'?open=1';
const release=JSON.parse(fs.readFileSync(path.join(__dirname,'version.json')));
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8').replace(/\r/g,'');
let html;
if(process.env.TILAWA_LANDING_SOURCE){
  const digest=(s,e)=>require('node:crypto').createHash('sha256').update(s).digest(e);
  require('./src/landing.cjs')({read,digest,save:(_,text)=>html=text});
  Object.assign(release,JSON.parse(read('src/release.json')));
}else html=read('downloads/index.html');
async function verify(engine,width,height,dark=false,ios=false){
  const b=await engine.launch();try{
    const p=await b.newPage({viewport:{width,height},locale:'ar',hasTouch:true,colorScheme:dark?'dark':'light',reducedMotion:dark?'reduce':'no-preference',...(ios?{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1'}:{})});
    p.setDefaultTimeout(4000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    await p.addInitScript(()=>{Object.defineProperty(navigator,'share',{value:async v=>window.shared=v.url});Object.defineProperty(navigator,'clipboard',{value:{writeText:async v=>window.copied=v}})});
    await p.route('**/*',r=>{
      const u=new URL(r.request().url());u.hash='';
      if(u.href===domain)return r.fulfill({contentType:'text/html; charset=utf-8',body:html});
      if(u.href===app+'version.json')return r.fulfill({json:release,headers:{'access-control-allow-origin':'*'}});
      if(u.href===app+'icon-512.png'||u.href===app+'icon-192.png')return r.fulfill({path:path.join(__dirname,path.basename(u.pathname))});
      return r.abort();
    });
    await p.goto(domain);await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(750);
    if(process.env.TILAWA_SCREEN&&engine===chromium)await p.screenshot({path:path.join(process.env.TILAWA_SCREEN,'download-'+width+'.png'),fullPage:true});
    assert.deepEqual(errors,[]);
    assert.equal(await p.locator('[aria-selected=true]').getAttribute('id'),ios?'iphone':'android');
    assert.equal(await p.locator('#version').textContent(),release.version);
    assert.match(await p.locator('#size').textContent(),/MB/);
    assert.equal(await p.locator('#apk').getAttribute('href'),app+'downloads/Tariq-Al-Deen.apk?v='+release.build);
    const check=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await check();
    for(const key of ['web','iphone','android']){
      await p.tap('#'+key);
      assert.equal(await p.locator('[role=tabpanel]:visible').count(),1);
      await check();
    }
    await p.locator('#android').press('ArrowLeft');assert.equal(await p.locator('[aria-selected=true]').getAttribute('id'),'iphone');
    await p.tap('#web');
    await p.evaluate(()=>{location.hash='#room='+'a'.repeat(32)});
    await p.waitForFunction(()=>document.querySelector('#open').href.endsWith('a'.repeat(32)));
    await p.tap('.menu [data-dialog=help]');
    assert.equal(await p.locator('#proceed').getAttribute('href'),app+'quran.html#room='+'a'.repeat(32));
    await p.tap('#close');
    await p.evaluate(()=>{location.hash=''});
    await p.waitForFunction(()=>document.querySelector('#proceed').href.endsWith('quran.html'));
    await p.evaluate(()=>{location.hash='#room='+'a'.repeat(32)});
    await p.tap('#copy');assert.equal(await p.evaluate(()=>window.copied),smart);
    await p.tap('.share');assert.equal(await p.evaluate(()=>window.shared),smart);
    for(const key of ['code','news','about','help']){
      await p.locator('[data-dialog='+key+']').first().tap();
      assert(await p.locator('#'+key).isVisible());await p.keyboard.press('Escape');
      assert(!await p.locator('dialog').isVisible());
    }
    await p.tap('.mascot');
    await p.tap('.features button >> nth=1');
    assert.equal(await p.locator('#features .selected').count(),1);
    await p.tap('#close');
    await p.tap('.menu [data-dialog="code"]');
    await p.tap('#code summary');await p.tap('#copyMessage');
    assert((await p.evaluate(()=>window.copied)).endsWith(smart));
    assert(!(await p.evaluate(()=>window.copied)).includes('room='));
    const [download]=await Promise.all([p.waitForEvent('download'),p.tap('#saveQR')]);
    assert.match(download.suggestedFilename(),/^Tilawa-Live\.(png|svg)$/);
    assert.equal(await download.failure(),null);
    await p.tap('#close');
    for(const code of ['en','tr','ru','fr','ar']){
      await p.tap('#language');await p.tap('[data-lang='+code+']');await check();
      assert.equal(await p.locator('html').getAttribute('dir'),code==='ar'?'rtl':'ltr');
      assert.equal(await p.locator('html').getAttribute('lang'),code);
      await p.tap('.menu [data-dialog=help]');
      await p.tap('#systems button >> nth=2');
      assert.equal(await p.locator('#help li').count(),3);
      assert.equal(await p.locator('#proceed').getAttribute('href'),app+'quran.html#room='+'a'.repeat(32));
      assert(await p.locator('dialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
      await p.tap('#close');
    }
    await p.tap('nav a[href="#guide"]');await check();
    if(!dark)await p.tap('#motion');
    assert.equal(await p.evaluate(()=>document.getAnimations().filter(a=>a.effect?.getTiming().iterations===Infinity).length),0);
    assert.deepEqual(errors,[]);
    console.log('PASS',engine.name(),width,height,dark?'dark reduced':'light','tabs / QR / invite / share / guide');
    const android=engine===chromium&&width<500;
    if(android)await p.addInitScript(()=>Object.defineProperty(navigator,'userAgent',{value:'Mozilla/5.0 (Linux; Android 15)'}));
    if(ios&&width>500)await p.addInitScript(()=>{
      Object.defineProperty(navigator,'userAgent',{value:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'});
      Object.defineProperty(navigator,'platform',{value:'MacIntel'});
      Object.defineProperty(navigator,'maxTouchPoints',{value:5});
    });
    let apkRequests=0;
    await p.route(domain+'**',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:html}));
    await p.route(app+'quran.html**',r=>r.fulfill({contentType:'text/html',body:'<main>App</main>'}));
    await p.route('**/*.apk*',r=>{apkRequests++;return r.abort()});
    for(const hash of ['','#room='+'A'.repeat(32),'#room='+'a'.repeat(32)+'&next=https://invalid.example']){
      const dest=app+'quran.html'+(hash.length===38?hash.toLowerCase():'');
      await p.goto(smart+'&next=https://invalid.example/'+hash,{waitUntil:'commit'});
      if(android){
        await p.locator('#browserFallback').waitFor();
        assert.equal(await p.locator('#android').getAttribute('aria-selected'),'true');
        assert.equal(await p.locator('#browserFallback').getAttribute('href'),dest);
        assert(await p.locator('#apk').evaluate(a=>a.getBoundingClientRect().bottom<innerHeight));
        await check();
        await p.tap('#browserFallback');
      }
      await p.waitForURL(dest);
      assert.equal(apkRequests,0);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',engine.name(),width,'smart link, validated invitation and no automatic APK download');
  }finally{await b.close()}
}
(async()=>{
  for(const [e,w,h,d,i] of [[chromium,390,844],[chromium,1366,850],[webkit,320,620,true,true],[firefox,820,1024],[webkit,1024,768,true,true]])await verify(e,w,h,d,i);
})().catch(e=>{console.error(e);process.exitCode=1});
