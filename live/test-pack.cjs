'use strict';
// Exercise the packaged UI and service worker on loopback. Substitute small
// model files in memory only, keeping both CSP and shell integrity enabled.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs');
const crypto=require('node:crypto'),path=require('node:path'),{chromium}=require('playwright');
const read=name=>fs.readFileSync(path.join(__dirname,name));
const hash=(bytes,encoding='base64')=>crypto.createHash('sha256').update(bytes).digest(encoding);
const files={'cam.onnx':Buffer.alloc(8192,1),'split.onnx':Buffer.alloc(8192,2),'model.int8.onnx':Buffer.alloc(8192,3)};
const names=Object.keys(files);
const map=fn=>JSON.stringify(Object.fromEntries(names.map(name=>[name,fn(files[name])])));
const original=read('quran.html').toString().replace(/\r/g,'');
const script=original.split('<script>')[1].split('</script>')[0];
const fixture=script.replace(/^const modelHashes=.*$/m,'const modelHashes='+map(b=>hash(b,'hex'))+';')
  .replace(/^const modelSizes=.*$/m,'const modelSizes='+map(b=>b.length)+';');
const html=original.replace(script,()=>fixture).replace(hash(script),hash(fixture));
const sw=read('sw.js').toString().replace(hash(original),hash(html));
assert(sw.includes(hash(html)));
const assets=['index.html','app.webmanifest','icon-192.png','icon-512.png','room-previews.webp',
  ...Array.from({length:8},(_,i)=>'room-'+(i+1)+'.webp')];
const seen=[];
const server=http.createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(!req.url.startsWith('/live/'))return res.writeHead(404).end();
  const name=req.url.slice(6);
  if(name==='quran.html')return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html);
  if(name==='sw.js')return res.writeHead(200,{'Content-Type':'text/javascript'}).end(sw);
  if(assets.includes(name))return res.end(read(name));
  const key=names.find(n=>name==='asr/'+n+'?voice=1');
  if(!key)return res.writeHead(404).end();
  seen.push(key);
  const count=seen.filter(n=>n===key).length;
  if(key==='split.onnx'&&count===1){
    res.write(files[key].subarray(0,4096)); // Hold the stream until the user cancels.
    return;
  }
  if(key==='split.onnx'&&count===2)return res.end(Buffer.alloc(files[key].length,7));
  res.end(files[key]);
});
async function check(base){
  const browser=await chromium.launch();
  try{
    const ctx=await browser.newContext({hasTouch:true,viewport:{width:390,height:844}});
    await ctx.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
    const p=await ctx.newPage(),errors=[];
    p.setDefaultTimeout(9000);
    p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(()=>{navigator.mediaDevices.getUserMedia=()=>{localStorage.setItem('mic','1');throw Error('Unexpected microphone')}});
    const cached=()=>p.evaluate(async()=>{
      const cache=await caches.open('noor-speech-v1:'+new URL('./',location.href).href);
      return (await cache.keys()).map(r=>r.url.split('/').pop()).sort();
    });
    const waitNote=text=>p.waitForFunction(t=>document.getElementById('tlPackNote').textContent.includes(t),text);
    const tap=()=>p.tap('#tlPack');
    await require('./account-fixture.cjs')(p);
    await p.goto(base+'quran.html');await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await p.tap('#tlRead');await p.tap('#tlCheckStart');await p.waitForSelector('#tlPackDialog[open]');
    assert.deepEqual(seen,[]);
    await tap();
    await p.waitForFunction(()=>document.getElementById('tlPackProgress').value===12288);
    await tap();await waitNote('احتُفظ بالملفات المكتملة');
    assert.deepEqual(await cached(),['cam.onnx']);
    await tap();await waitNote('تعذّر إكمال التنزيل');
    assert.deepEqual(await cached(),['cam.onnx'],'Reject same-size download with wrong digest');
    await p.tap('#tlPackClose');await p.tap('#tlCheckClose');await p.tap('#tlOptions');await p.tap('#tlPracticeTab');
    await tap();await p.waitForSelector('#tlVerify');
    assert.deepEqual(await cached(),[...names].sort());
    assert.deepEqual(seen,['cam.onnx','split.onnx','split.onnx','split.onnx','model.int8.onnx']);
    await ctx.setOffline(true);
    await p.evaluate(async()=>{
      const cache=await caches.open('noor-speech-v1:'+new URL('./',location.href).href);
      const path='./asr/cam.onnx',original=await cache.match(path);
      const bytes=new Uint8Array(await original.arrayBuffer());bytes[0]^=1;
      await cache.put(path,new Response(bytes,{headers:original.headers}));
    });
    await p.reload();await p.tap('#tlOptions');await p.tap('#tlPracticeTab');await p.tap('#tlVerify');
    await waitNote('ملفات ناقصة أو تالفة');
    assert.deepEqual(await cached(),['model.int8.onnx','split.onnx']);
    await tap();await waitNote('اتصل بالإنترنت');
    assert.equal(seen.length,5);
    await ctx.setOffline(false);await tap();await p.waitForSelector('#tlVerify');
    assert.deepEqual(seen.slice(5),['cam.onnx']);
    await ctx.setOffline(true);await p.tap('#tlVerify');await waitNote('حزمة التسميع سليمة');
    assert.deepEqual(await cached(),[...names].sort());
    assert.equal(await p.evaluate(()=>localStorage.getItem('mic')),null);
    assert.deepEqual(errors,[]);
    console.log('PASS Chromium pack cancel / bad checksum / resume / offline verification / single-file repair / no microphone');
  }finally{await browser.close()}
}
server.listen(0,'127.0.0.1',()=>check('http://127.0.0.1:'+server.address().port+'/live/')
  .catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{server.close();server.closeAllConnections()}));
