/* Offline shell, scoped to this project. Never cache audio, requests to other sites, or personal data. */
const prefix='tilawa-live:'+self.registration.scope+':';
const version=prefix+'f4ac4618d202566df8390795';
const speechFiles=['cam.onnx','split.onnx','recognize.js','ort.wasm.bundle.min.mjs','ort-wasm-simd-threaded.wasm','model.int8.onnx'];
const voiceKey='noor-speech-v1:'+self.registration.scope;
const folder=new URL('asr/',self.registration.scope).href;
const script=folder+'recognize.js';
const sums={"index.html":"ERWmNzuCfoqSRAlBWvh5/f4PyLMXjcQ5gwlkjMkq/3A=","quran.html":"KiUwI0XVFFLDpcB4E/MxTtuVCJRFQh/LRtm30pSaa88=","app.webmanifest":"l/KS90Akw2Tgec5uQLmN3MejW4z0h99DOX1vOo3mQWg=","icon-192.png":"zf2O82qeO6lz0TqNcksdt3diJhVnP2I5g8tfkfCvU5w=","icon-512.png":"Ip7yXgkWmixwD5ZOSveVShrRcrfgrpMNzj43jGjdGv4=","room-1.webp":"F3GB7ERZEKJIZeFU5iQG/Mk6JH2SsIFFeiviMSJRdVY=","room-2.webp":"tzeGMwLIA908b/8vPsE0YAIfmQpDzU+UjEE0+BfBX4A=","room-3.webp":"PhcBf4I0EA7m0No8wHr+DuSJs3nxXriJDNLkDnX6mek=","room-4.webp":"akFfp4Vo8gArdc5v8hf2YMVKNb7coHniqdpAmSJW2zA=","room-5.webp":"aHGakS0NpHoVii4ZzxeImYw4oosFNImYdlpiOkjD5Mk=","room-6.webp":"IVb5cFxwa880NfCG5h4BzmTbNh8CAqMFVzI9DNpu0F8=","room-7.webp":"TFTQORtzQMYIyNkGdB6VAEW4B38oE8vfQNGvc66ju7Y=","room-8.webp":"jK612LAC+SLx6cjrfM4ySPMEqhjfBu5lcrVkXfPOrPc=","room-previews.webp":"ZKCtcIl/LAH89PImyHre6f9JJgkH8s8XUbzLJxD54Gc="},release=22,speechHash="MFjVqihYyv2uzGi/GpiGHGLMtujJdBtH8DW99guIv+c=";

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
