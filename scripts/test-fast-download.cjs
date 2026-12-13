const {chromium, webkit}=require('playwright'), fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const base='https://local.invalid/al-quran-al-karim/',url=base+'downloads/';
const file=crypto.randomBytes(14*1048576+37),sha256=b=>crypto.createHash('sha256').update(b).digest('hex');
const meta={bytes:file.length,version:'1.0.16',sha256:sha256(file)};
(async()=>{
  for(const engine of process.argv.includes('--webkit')?[chromium,webkit]:[chromium]){
    const b=await engine.launch();
    try{
    for(const [test,w,h] of (engine===webkit?[['ok',390,844]]:[['ok',320,568],['pause',390,844],['cancel',320,568],['full',768,1024],['corrupt',1280,800],['wrong',760,360],['nometadata',360,812],['offline',390,844],['recover',390,844]])){
      const p=await b.newPage({viewport:{width:w,height:h},isMobile:w<900,hasTouch:w<900,reducedMotion:test==='pause'?'reduce':'no-preference',colorScheme:test==='pause'||w>=900?'dark':'light',serviceWorkers:'block'});
      p.setDefaultTimeout(7500);
      // Keep CSP enforced. Older Playwright builds use eval in waitForFunction.
      const waitUntil=async check=>{
        for(let i=0;i<200;i++){
          if(await p.evaluate(check))return;
          await p.waitForTimeout(40);
        }
        assert.fail('Missing download state: '+test);
      };
      const errors=[],ranges=[];let inFlight=0,max=0;
      p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.text().includes('Content Security Policy'))errors.push(m.text())});
      await p.route('**/*',async r=>{
        const loc=r.request().url();
        if(loc===url)return r.fulfill({path:path.join(root,'downloads/index.html'),contentType:'text/html;charset=utf-8'});
        if(loc.split('?')[0]===url+'fast.js')return r.fulfill({path:path.join(root,'downloads/fast.js'),contentType:'application/javascript;charset=utf-8'});
        if(loc===base+'icon-192.png')return r.fulfill({path:path.join(root,'icon-192.png')});
        if(loc===base+'version.json')return r.fulfill({json:{...meta,...(test==='nometadata'?{version:'../unsafe'}:{}),...(test==='corrupt'?{sha256:'a'.repeat(64)}:{})}});
        if(loc!==url+'Tariq-Al-Deen.apk?v='+meta.version){errors.push('Unexpected '+loc);return r.abort();}
        const range=r.request().headers().range;
        const [,i,j]=range.match(/^bytes=(\d+)-(\d+)$/).map(Number);
        ranges.push([i,j]);inFlight++;max=Math.max(max,inFlight);
        try{
          if(test==='full')return await r.fulfill({status:200,body:Buffer.alloc(1)});
          if(test==='offline'&&i===131072&&ranges.filter(pair=>pair[0]===i).length<=3)return await r.abort();
          if(test==='recover'&&ranges.length===2)return await r.fulfill({status:503,body:''});
          if(i>0)await new Promise(resolve=>setTimeout(resolve,['pause','cancel'].includes(test)?390:50));
          await r.fulfill({status:206,headers:{'Content-Range':'bytes '+i+'-'+(test==='wrong'?j+1:j)+'/'+meta.bytes},body:file.subarray(i,j+1)});
        }catch(e){if(!['pause','cancel','offline'].includes(test))throw e}
        finally{inFlight--}
      });
      const checkWidth=async()=>{const size=await p.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);assert(size[0]<=size[1]+1);};
      await p.goto(url);
      if(test==='nometadata'){
        await waitUntil(()=>document.querySelector('#status').textContent.includes('جلب'));
        assert(await p.isHidden('#start'));assert(await p.isVisible('#direct'));
      }else{
        await p.locator('#start').waitFor();
        assert.equal(ranges.length,0);
        await checkWidth();
        if(w<900)await p.tap('#start');else await p.press('#start','Enter');
        if(test==='cancel'){
            await waitUntil(()=>document.querySelector('progress').value>0);
            await p.tap('#cancel');
            assert(await p.isHidden('#meter'));assert(await p.isHidden('#save'));
            assert(await p.isVisible('#start'));assert(await p.isHidden('#cancel'));
            await p.waitForTimeout(500);
            await p.tap('#start');
        }
        if(test==='pause'||test==='offline'){
          if(test==='pause'){
            await waitUntil(()=>document.querySelector('progress').value>0);
            await checkWidth();await p.tap('#stop');
          }
          await p.locator('#start').waitFor();
          assert((await p.innerText('#start')).includes('استئناف'));
          const first=await p.locator('progress').evaluate(n=>n.value);assert(first>0);
          await p.waitForTimeout(500);
          await p.tap('#start');
        }
        if(test==='full'||test==='wrong'){
          await waitUntil(()=>document.querySelector('#status').textContent.includes('إكمال'));
          assert.equal(ranges.length,1);assert(await p.isHidden('#save')); assert(await p.isVisible('#direct'));
        }else if(test==='corrupt'){
          await waitUntil(()=>document.querySelector('#status').textContent.includes('تتطابق'));
          assert(await p.isHidden('#save'));assert(await p.isHidden('#direct'));
        }else{
          await p.locator('#save').waitFor();
          assert.equal(ranges.filter(x=>!x[0]).length,test==='cancel'?2:1);
          assert.equal(await p.locator('#progress').evaluate(n=>n.value),meta.bytes);
          assert(max<=4);assert(max>1);
          if(test==='recover')assert.equal(ranges.length,6);if(test==='ok')assert.equal(ranges.reduce((n,[s,e])=>n+e-s+1,0),meta.bytes);
          const dlPromise=p.waitForEvent('download');await p.click('#save');const dl=await dlPromise;
          assert.equal(dl.suggestedFilename(),'Tariq-Al-Deen.apk');const f=await dl.path();assert.equal(sha256(fs.readFileSync(f)),meta.sha256);
        }
      }
      await checkWidth();
      assert.deepEqual(errors,[]);console.log(engine.name(),w,test,'PASS',ranges.length,'ranges, max',max);
      await p.close();
    }
    }finally{await b.close()}
  }
})().catch(e=>{console.error(e.stack.slice(0,560));process.exitCode=1});
