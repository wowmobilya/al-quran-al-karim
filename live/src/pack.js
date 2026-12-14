// The same controls follow the user between settings and rehearsal. Preparing
// speech never initiates capture and never triggers a background download.
let voicePackReady=bundled;
const packDialog=$('tlPackDialog'),packBox=$('tlPackBox'),packHome=$('tlPackHome');
function showPackHelp(){
  if(packDialog.open)return;
  $('tlPackSlot').append(packBox);
  packDialog.showModal();
}
$('tlPackClose').onclick=$('tlPackReturn').onclick=()=>packDialog.close();
packDialog.addEventListener('close',()=>{
  if(!packDialog.open)packHome.append(packBox);
});
async function voicePack(){
  const install=$('tlPack'),note=$('tlPackNote'),bar=$('tlPackProgress'),verify=$('tlVerify');
  const folder=new URL('./',location.href).href;
  function success(){
    voicePackReady=true;install.hidden=true;bar.hidden=true;verify.hidden=bundled;
    note.textContent=bundled?'حزمة التسميع مدمجة في التطبيق.':'حزمة التسميع جاهزة على هذا الجهاز.';
    note.prepend(emote('ready'));
    if(packDialog.open){
      $('tlPackReturn').textContent='العودة للتسميع';
      checkStatus.textContent='الحزمة جاهزة. اضغط لتشغيل الميكروفون عندما تستعدّ.';
    }
  }
  if(bundled){success();return}
  if(!window.caches||!navigator.serviceWorker)throw Error('Unsupported storage');
  const [cache]=await Promise.all([caches.open('noor-speech-v1:'+folder),
    navigator.serviceWorker.register('./sw.js',{scope:'./'})]);
  const entries=Object.entries(modelHashes),total=Object.values(modelSizes).reduce((a,b)=>a+b,0);
  const mb=bytes=>(bytes/1e6).toFixed(1)+' MB';
  bar.max=total;
  const path=name=>folder+'asr/'+name;
  async function cached(name,sum){
    const found=await cache.match(path(name));
    if(!found)return false;
    if(found.headers.get('X-Tilawa-Sha256')===sum)return true;
    return name==='recognize.js'&&await sha(await found.arrayBuffer())===sum;
  }
  async function remaining(){
    const have=await Promise.all(entries.map(([n,s])=>cached(n,s)));
    return entries.filter((_,i)=>!have[i]);
  }
  let task=null;
  function ready(missing,hint=''){
    if(!missing.length){success();return}
    voicePackReady=false;install.hidden=false;verify.hidden=true;
    const left=missing.reduce((sum,[key])=>sum+modelSizes[key],0);
    bar.value=total-left;bar.hidden=left===total;
    install.disabled=false;
    install.textContent=(left<total?'متابعة التنزيل':'تنزيل حزمة التتبّع')+' · ';
    const size=el('bdi','',mb(left));size.dir='ltr';install.append(size);
    note.textContent=hint||'الصوت يُعالَج على الجهاز. يُفضّل التنزيل عبر واي فاي.';
  }
  ready(await remaining());
  // Full rehash is explicit and serial so opening settings never loads all
  // models into memory. Only remove files proven to be damaged.
  verify.onclick=async()=>{
    if(task||verify.disabled)return;
    verify.disabled=true;
    try{
      for(const [index,[name,sum]] of entries.entries()){
        note.textContent='فحص ملفات التسميع · '+num(index+1)+' من '+num(entries.length);
        const file=await cache.match(path(name));
        if(file&&await sha(await file.arrayBuffer())!==sum){
          await cache.delete(path(name));voicePackReady=false;
        }
      }
      const missing=await remaining();
      ready(missing,'هناك ملفات ناقصة أو تالفة. أكمل التنزيل لإصلاح الحزمة.');
      if(!missing.length)note.textContent='فُحصت الملفات على جهازك. حزمة التسميع سليمة.';
    }catch{
      ready(await remaining().catch(()=>entries),'تعذّر إتمام الفحص. أعد المحاولة من الإعدادات.');
    }finally{verify.disabled=false}
  };
  install.onclick=async()=>{
    if(verify.disabled)return;
    if(task){task.abort();return}
    if(!navigator.onLine){note.textContent='اتصل بالإنترنت لإكمال التنزيل. يمكنك القراءة الآن.';return}
    task=new AbortController();
    const {signal}=task;
    install.textContent='إلغاء التنزيل';
    let timeout,timedOut=false;
    const watch=()=>{clearTimeout(timeout);timeout=setTimeout(()=>{timedOut=true;task?.abort()},30000)};
    try{
      const missing=await remaining();
      let completed=total-missing.reduce((n,[key])=>n+modelSizes[key],0);
      let percent=-1;
      const update=bytes=>{
        const value=completed+bytes,pct=Math.min(99,Math.floor(100*value/total));
        if(pct===percent)return;
        percent=pct;bar.hidden=false;bar.value=value;
        note.textContent='جارٍ تنزيل حزمة التسميع · '+num(pct)+'٪';
      };
      for(const [name,sum] of missing){
        update(0);watch();
        const response=await fetch(path(name)+'?voice=1',{cache:'no-store',redirect:'error',signal});
        if(!response.ok)throw Error('download');
        // Fixed allocation avoids holding another full copy of the model.
        const reader=response.body?.getReader();
        const data=reader?new Uint8Array(modelSizes[name]):new Uint8Array(await response.arrayBuffer());
        if(reader){
          let offset=0;
          for(;;){
            const {done,value}=await reader.read();
            if(done)break;
            if(offset+value.length>data.length){await reader.cancel();throw Error('size')}
            data.set(value,offset);offset+=value.length;watch();update(offset);
          }
          if(offset!==data.length)throw Error('incomplete');
        }
        clearTimeout(timeout);
        if(data.length!==modelSizes[name]||await sha(data)!==sum)throw Error('checksum');
        if(signal.aborted)throw new DOMException('Aborted','AbortError');
        await cache.put(path(name),new Response(data,{headers:{'Content-Type':response.headers.get('Content-Type')||'application/octet-stream','X-Tilawa-Sha256':sum}}));
        completed+=data.length;
      }
      success();
    }catch(error){
      clearTimeout(timeout);
      const hint=timedOut?'توقّف وصول البيانات. تحقّق من الاتصال وأعد المحاولة.':
        signal.aborted?'توقّف التنزيل. احتُفظ بالملفات المكتملة.':
        error.name==='QuotaExceededError'?'المساحة غير كافية. حرّر مساحة ثم أكمل التنزيل.':'تعذّر إكمال التنزيل. تحقّق من الإنترنت ثم حاول مجددًا.';
      ready(await remaining().catch(()=>entries),hint);
    }finally{clearTimeout(timeout);task=null}
  };
}
voicePack().catch(()=>{
  $('tlPack').hidden=true;
  packDialog.querySelector('p').textContent='القراءة متاحة الآن دون ميكروفون.';
  $('tlPackNote').textContent='تخزين حزمة الصوت غير متاح. جرّب متصفحًا يدعم التخزين أو تطبيق أندرويد.';
});
