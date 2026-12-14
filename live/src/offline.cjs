'use strict';
// Generate a private, content-addressed shell from the exact files Pages serves.
// Storage never includes links, room data, requests with tokens or recordings.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const sha=input=>crypto.createHash('sha256').update(input).digest('base64');
const files=['index.html','quran.html','app.webmanifest','icon-192.png','icon-512.png',
  ...Array.from({length:8},(_,i)=>'room-'+(i+1)+'.webp'),'room-previews.webp'];
function render(base,read=name=>fs.readFileSync(path.join(root,name))){
  const hashes=Object.fromEntries(files.map(name=>[name,sha(read(name))]));
  const build=JSON.parse(read('src/release.json')).build;
  const worker=sha(read('asr/recognize.js'));
  if(!Number.isSafeInteger(build)||!base.includes('const prefix=\'tilawa-live:\'')||
    !base.includes("integrity:'sha256-"+sha(fs.readFileSync(path.join(root,'../asr/recognize.js')))+"'"))throw Error('Review Tilawa scope / speech integrity');
  const assetsStart=base.indexOf('const assets='),activate=base.indexOf("self.addEventListener('activate'"),
    fetchStart=base.indexOf("self.addEventListener('fetch'"),shellFetch=base.indexOf('  if(!assets.includes(key))return;'),
    notice=base.indexOf('// Only return to an open session.');
  const marks=[0,assetsStart,activate,fetchStart,shellFetch,notice];
  if(marks.some((n,i)=>i&&n<=marks[i-1]))throw Error('Review upstream cache boundaries');
  // A separate staging cache makes a failed update harmless to an active worker.
  const version=crypto.createHash('sha256').update(JSON.stringify([base,hashes,build,worker,render.toString().replace(/\r/g,'')])).digest('hex').slice(0,24);
  const before=base.slice(0,assetsStart).replace(/const version=prefix\+'[a-f0-9]+';/,"const version=prefix+'"+version+"';");
  if(!before.includes(version))throw Error('Unexpected upstream cache version');
  return before+'const sums='+JSON.stringify(hashes)+',release='+build+',speechHash='+JSON.stringify(worker)+';\n'+String.raw`
const assets=Object.keys(sums).map(name=>new URL(name,self.registration.scope).href);
async function valid(response,hash){
  if(!response?.ok||response.redirected||response.status!==200)return false;
  const bytes=await response.clone().arrayBuffer();
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))))===hash;
}
async function download(url,hash){
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),30000);
  try{
    const response=await fetch(url,{cache:'no-cache',credentials:'omit',redirect:'error',
      integrity:'sha256-'+hash,signal:abort.signal});
    if(!await valid(response,hash))throw Error('Invalid Tilawa asset');
    return response;
  }finally{clearTimeout(timer)}
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const previous=(await caches.keys()).filter(k=>k.startsWith(prefix)&&k!==version).reverse();
  const staging=await caches.open(version);
  // Reuse retained bytes only after verifying them, including legacy caches.
  async function save(name){
    const url=new URL(name,self.registration.scope).href,hash=sums[name];
    for(const key of [version,...previous]){
      const local=await (await caches.open(key)).match(url);
      if(!await valid(local,hash))continue;
      if(key!==version)await staging.put(url,local);
      return;
    }
    await staging.put(url,await download(url,hash));
  }
  // Bounded batches keep startup pressure low. A failed stage can be reused
  // during a subsequent installation and is never selected by the old worker.
  const names=Object.keys(sums);
  for(let i=0;i<names.length;i+=4)await Promise.all(names.slice(i,i+4).map(save));
  if(await caches.has(voiceKey)){
    const local=await (await caches.open(voiceKey)).match(script);
    if(local&&!await valid(local,speechHash))await staging.put(script,await download(script,speechHash));
  }
  await self.skipWaiting();
})()));
`+base.slice(activate,shellFetch)+String.raw`  if(!assets.includes(key))return;
  const requested=Number(new URL(req.url).searchParams.get('v'));
  event.respondWith((async()=>{
    const cache=await caches.open(version);
    const local=await cache.match(key);
    // Preserve an explicit upgrade when the old controller still owns the
    // navigation. Same-build launches, including old ?v links, stay offline.
    if(local){
      if(req.mode==='navigate'&&requested>release&&Number.isSafeInteger(requested)){
        try{
          const fresh=await fetch(req,{signal:AbortSignal.timeout(5000),redirect:'error'});
          if(fresh.status===200)return fresh;
        }catch{}
      }
      return local;
    }
    // Recover a missing entry from its canonical public URL only.
    const response=await download(key,sums[key.slice(self.registration.scope.length)]);
    try{await cache.put(key,response.clone())}catch{}
    return response;
  })());
});
`+base.slice(notice);
}
module.exports=render;
// This text reflects an actual activated cache; it is never shown as a
// guarantee when the browser has evicted files or disabled service workers.
module.exports.script=String.raw`
if(!bundled&&navigator.serviceWorker&&window.caches){
  const shellNote=el('small','', 'بعد حفظ التطبيق يمكنك فتحه دون إنترنت. تحتاج الحلقات المباشرة إلى اتصال.');
  $('tlPackNote').after(shellNote);
  async function storageStatus(){
    const scope=new URL('./',location.href).href;
    try{
      const worker=navigator.serviceWorker.controller;
      if(!worker||worker.scriptURL!==scope+'sw.js')return;
      const keys=(await caches.keys()).filter(k=>k.startsWith('tilawa-live:'+scope+':'));
      for(const key of keys){
        const cache=await caches.open(key);
        if(await cache.match(scope+'quran.html')&&await cache.match(scope+'index.html')){
          shellNote.textContent='تم حفظ المصحف للقراءة دون إنترنت. البث يحتاج إلى اتصال.';
          return;
        }
      }
    }catch{}
  }
  navigator.serviceWorker.addEventListener('controllerchange',storageStatus);
  $('tlOptions').addEventListener('click',storageStatus);
  storageStatus();
}
`;
