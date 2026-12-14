'use strict';
// Run with node live/test-offline.cjs [chromium|webkit|firefox].
// Restrict the fixture to this machine. Never connect to real lesson servers.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const engine=process.argv[2]||'chromium',generate=require('./src/offline.cjs');
assert(['chromium','webkit','firefox'].includes(engine));
const read=n=>fs.readFileSync(path.join(__dirname,n));
const parent=read('../sw.js').toString().replace(/\r/g,'').replace('al-quran-karim:','tilawa-live:');
let rev=1,corrupt=false;
const shell=['index.html','quran.html','app.webmanifest','icon-192.png','icon-512.png',
  ...Array.from({length:8},(_,i)=>'room-'+(i+1)+'.webp'),'room-previews.webp'];
const seen=[];
const asset=name=>name==='quran.html'?Buffer.from('<!doctype html><body>build-'+rev+'</body>'):
  name==='src/release.json'?JSON.stringify({build:rev}):read(name);
const server=http.createServer((req,res)=>{
  const name=req.url.split('?')[0].slice('/live/'.length)||'index.html';
  if(!req.url.startsWith('/live/')||!['sw.js',...shell,'asr/recognize.js'].includes(name))return res.writeHead(404).end();
  const type={'.webp':'image/webp','.png':'image/png','.html':'text/html','.js':'text/javascript','.webmanifest':'application/manifest+json'};
  seen.push(name);
  res.setHeader('content-type',type[path.extname(name)]);res.setHeader('cache-control','no-store');
  res.end(name==='sw.js'?generate(parent,asset):name==='quran.html'&&corrupt?'wrong bytes':asset(name));
});
const transfers=()=>seen.splice(0).filter(x=>x!=='sw.js').sort();
async function check(origin){
  const b=await require('playwright')[engine].launch();
  try{
    const ctx=await b.newContext(),p=await ctx.newPage();
    p.setDefaultTimeout(12000);
    await p.goto(origin+'quran.html');transfers();
    await p.evaluate(async()=>{
      await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;
    });
    await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
    assert.deepEqual(transfers(),[...shell].sort());
    const launch=async(version,where='')=>{
      await p.goto(origin+where,{waitUntil:'commit'});
      await p.waitForURL(origin+'quran.html*');
      assert.equal(await p.locator('body').innerText(),'build-'+version);
    };
    await launch(1);await launch(1,'quran.html?v=1');assert.deepEqual(transfers(),[]);
    await ctx.setOffline(true);await launch(1);
    const good=await p.evaluate(async arr=>(await Promise.all(arr.map(async name=>(await fetch(name)).ok))).every(Boolean),shell);
    assert(good);assert.deepEqual(transfers(),[]);
    await ctx.setOffline(false);
    await p.evaluate(async()=>{
      const base=new URL('./',location.href).href;
      const voice=await caches.open('noor-speech-v1:'+base);
      await voice.put('./asr/recognize.js',await fetch('./asr/recognize.js?voice=1'));
      await voice.put('./asr/cam.onnx',new Response('opt-in'));
      const unrelated=await caches.open('unrelated');await unrelated.put('/preserved',new Response('ok'));
    });
    assert.deepEqual(transfers(),['asr/recognize.js']);
    async function upgrade(){
      return p.evaluate(async()=>{
        const reg=await navigator.serviceWorker.getRegistration();
        return new Promise((resolve,reject)=>{
          const timer=setTimeout(()=>reject(Error('Timed out installing worker')),12000);
          reg.addEventListener('updatefound',()=>{
            const worker=reg.installing;
            worker.addEventListener('statechange',()=>{
              if(['activated','redundant'].includes(worker.state)){clearTimeout(timer);resolve(worker.state)}
            });
          },{once:true});
          reg.update().catch(reject);
        });
      });
    }
    rev=2;corrupt=true;
    assert.equal(await upgrade(),'redundant');assert.deepEqual(transfers(),['quran.html']);
    await launch(1);assert.deepEqual(transfers(),[]);
    rev=3;corrupt=false;
    assert.equal(await upgrade(),'activated');assert.deepEqual(transfers(),['quran.html']);
    await launch(3,'quran.html?v=3');assert.deepEqual(transfers(),[]);
    const state=await p.evaluate(async()=>{
      const keys=await caches.keys(),store=await caches.open(keys.find(x=>x.startsWith('tilawa-live:')));
      return {keys,assets:(await store.keys()).map(r=>new URL(r.url).pathname.slice(6)).sort(),voice:await(await fetch('./asr/cam.onnx')).text()};
    });
    assert.equal(state.voice,'opt-in');assert(state.keys.includes('unrelated'));
    assert.equal(state.keys.filter(x=>x.startsWith('tilawa-live:')).length,1);
    assert.deepEqual(state.assets,[...shell].sort());
    await p.evaluate(async()=>{const key=(await caches.keys()).find(x=>x.startsWith('tilawa-live:'));await(await caches.open(key)).delete('./room-2.webp');await fetch('./room-2.webp')});
    assert.deepEqual(transfers(),['room-2.webp']);
    console.log(engine,'PASS offline shell,',shell.length,'assets, cached repeat visits, failed and successful upgrades, optional ASR and partial recovery.');
  }finally{await b.close()}
}
server.listen(0,'127.0.0.1',()=>check('http://127.0.0.1:'+server.address().port+'/live/').catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close()));
