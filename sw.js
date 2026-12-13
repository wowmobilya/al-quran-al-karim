/* Offline shell, scoped to this project. Never cache audio, requests to other sites, or personal data. */
const prefix='al-quran-karim:'+self.registration.scope+':';
const version=prefix+'1f584193df5a99c1';
const speechFiles=['cam.onnx','split.onnx','recognize.js','ort.wasm.bundle.min.mjs','ort-wasm-simd-threaded.wasm','model.int8.onnx'];
const voiceKey='noor-speech-v1:'+self.registration.scope;
const folder=new URL('asr/',self.registration.scope).href;
const script=folder+'recognize.js';
const assets=['index.html','quran.html','app.webmanifest','icon-192.png','icon-512.png'].map(n=>new URL(n,self.registration.scope).href);
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(version);
  await cache.addAll(assets.map(url=>new Request(url,{cache:'reload'})));
  // Refresh only the small worker for an already installed speech pack.
  // An incomplete deployment must leave the previous app and pack usable.
  if(await caches.has(voiceKey)&&(await (await caches.open(voiceKey)).match(script))){
    const req=new Request(script,{cache:'reload',integrity:'sha256-fS5QdAI9LQXz4qTTl/tlXip/js3JsXrT5GGac0PSFSg=',redirect:'error'});
    await cache.add(req);
  }
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const shell=await caches.open(version);
  if(await caches.has(voiceKey)){
    const pack=await caches.open(voiceKey),worker=await shell.match(script);
    if(worker&&await pack.match(script))await pack.put(script,worker);
    // Purge only obsolete copies of this app's own runtime assets.
    for(const request of await pack.keys()){
      const url=new URL(request.url);
      if(!url.href.startsWith(folder))continue;
      const name=url.href.slice(folder.length).split('?')[0];
      if(speechFiles.includes(name)&&url.search&&await pack.match(folder+name))await pack.delete(request);
    }
  }
  await shell.delete(script);
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==version)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin)return;
  url.search='';url.hash='';
  const key=url.href===self.registration.scope?assets[0]:url.href;
// The optional, versioned speech pack is installed explicitly. No audio is cached by this worker.
  if(key.startsWith(folder)&&!new URL(req.url).searchParams.has('voice')&&speechFiles.includes(key.slice(folder.length))){
    event.respondWith(caches.open(voiceKey).then(async pack=>(await pack.match(key))||fetch(req)));
    return;
  }
  if(!assets.includes(key))return;
  event.respondWith((async()=>{
    const cache=await caches.open(version);
    const local=await cache.match(key);
    if(req.mode!=='navigate'&&local)return local;
    try{
      const response=await fetch(req,{signal:AbortSignal.timeout(5000)});
      if(response.ok&&!response.redirected)return response;
      return local||response;
    }catch{return local||Response.error();}
  })());
});
// Only return to an open session. Never include a private invitation in a notification.
self.addEventListener('notificationclick',event=>{
  if(!event.notification.data?.live)return;
  event.notification.close();
  event.waitUntil((async()=>{
    const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const url=new URL('quran.html',self.registration.scope);
    const own=clients.filter(c=>{const u=new URL(c.url);return u.origin===url.origin&&u.pathname===url.pathname;});
    const room=own.find(c=>new URL(c.url).hash==='#live')||own[0];
    if(room)await room.focus();
  })());
});
