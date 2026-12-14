// The public catalog persists names only with a separate owner opt-in.
// Live presence and admission are exclusively controlled by the lesson engine.
const catalogURL='https://sldthbnigivpsqixccah.supabase.co/functions/v1/tilawa-directory';
let publishedChannels=[],catalogState='local',catalogRequest=null,catalogTimer=0,catalogChecked=0;
const publishing=new Set();
function validChannel(row){
  return row&&typeof row.id==='string'&&/^d18f0[\da-f]{27}$/.test(row.id)&&
    typeof row.title==='string'&&row.title===classroomKeys.clean(row.title)&&
    /\p{L}/u.test(row.title)&&!/[0-9a-f]{32}|#room=|https?:|www\.|@/i.test(row.title);
}
function localCatalog(){
  if(!auto.checked)return [];
  try{
    const saved=JSON.parse(pref('catalog')||'{}');
    if(!Array.isArray(saved.items)||!(saved.until>Date.now()))return [];
    return saved.items.slice(0,1000).filter(validChannel).map(({id,title})=>({id,title}));
  }catch{return []}
}
function stopCatalog(){
  clearTimeout(catalogTimer);catalogRequest?.abort();catalogRequest=null;
  if(catalogState==='loading')catalogState='local';
}
function readCatalog(force=false){
  if(!auto.checked){
    stopCatalog();publishedChannels=[];catalogState='local';catalogChecked=0;return;
  }
  if(!publishedChannels.length&&!catalogChecked)publishedChannels=localCatalog();
  if(document.hidden||feed.hidden||activeTab!=='channels'||!navigator.onLine){
    stopCatalog();return;
  }
  if(catalogRequest)return;
  clearTimeout(catalogTimer);
  const wait=catalogChecked+90000-Date.now();
  if(!force&&wait>0){catalogTimer=setTimeout(()=>readCatalog(true),wait);return}
  const task=catalogRequest=new AbortController();
  catalogState='loading';render();
  const limit=setTimeout(()=>task.abort(),10000);
  (async()=>{
    const rows=[];
    let after='';
    for(let page=0;page<10;page++){
      const response=await fetch(catalogURL+(after?'?after='+after:''),{
        signal:task.signal,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'
      });
      if(!response.ok||Number(response.headers.get('content-length'))>40000)throw Error('directory');
      const {items,next}=await response.json();
      if(!Array.isArray(items)||items.length>100)throw Error('size');
      for(const row of items){
        if(!validChannel(row)||row.id<=after)throw Error('record');
        rows.push({id:row.id,title:row.title});after=row.id;
      }
      if(next===null)break;
      if(items.length!==100||next!==after||page===9)throw Error('cursor');
    }
    if(task!==catalogRequest||!auto.checked||task.signal.aborted)return;
    publishedChannels=rows;catalogState='ready';catalogChecked=Date.now();
    storePref('catalog',JSON.stringify({items:rows,until:Date.now()+7*86400000}));
  })().catch(()=>{
    if(task===catalogRequest)catalogState='error';
  }).finally(()=>{
    clearTimeout(limit);
    if(task!==catalogRequest)return;
    catalogRequest=null;render();
    if(catalogState==='ready')catalogTimer=setTimeout(()=>readCatalog(true),90000);
  });
}
function ownerListingButton(room){
  const listed=room.listed;
  const b=button('tlListing',listed?'إخفاء القناة':'نشر القناة',listed?'close':'radio',async()=>{
    if(publishing.has(room.id))return;
    if(!navigator.onLine){message('اتصل بالإنترنت لتعديل ظهور القناة.');return}
    if(!listed&&!validChannel(room)){message('اكتب اسمًا بالحروف دون روابط أو أرقام دعوة.');return}
    if(!window.confirm(listed?'إخفاء «'+room.title+'» من دليل القنوات؟ قد يظل الاسم محفوظًا عند من تابعها.':
      'نشر اسم «'+room.title+'» ومعرّفها في الدليل العام حتى بعد انتهاء البث؟ يبقى دخول الحلقة بإذن المعلّم.'))return;
    const card=b.closest('.tl-channel');
    if(card)card.tlStamp='';
    b.disabled=true;b.textContent='جارٍ الحفظ…';
    try{
      await setListing(room,!listed);
      message(listed?'أُخفيت القناة من الدليل.':'نُشرت القناة. فعّل ظهور البث من داخل الحلقة عند بدء اللقاء.');
    }catch(error){
      message(error.message==='clock'?'تحقّق من تاريخ الجهاز ووقته ثم أعد المحاولة.':
        error.message==='slow'?'انتظر قليلًا ثم أعد المحاولة.':'تعذّر تأكيد التعديل. تحقّق من الشبكة وأعد المحاولة.');
    }finally{
      await refreshSaved();catalogKey='';render();
    }
  });
  b.disabled=publishing.has(room.id);
  return b;
}
async function setListing(room,enabled){
  const id=room.id;
  if(!navigator.onLine||publishing.has(id))throw Error('busy');
  publishing.add(id);
  const task=new AbortController(),timeout=setTimeout(()=>task.abort(),10000);
  try{
    const owner=await classroomKeys.find(id);
    if(!owner||room.title!==owner.title)throw Error('changed');
    // Keep the local key if a network interruption could have hidden a success.
    if(enabled)await classroomKeys.update(id,old=>({...old,listed:'pending'}));
    const title=enabled?owner.title:null,issued=Date.now();
    const proof='tilawa.catalog.v1|'+JSON.stringify([id,title,issued]);
    const signed=await classroomKeys.sign(owner,'owner',proof);
    const response=await fetch(catalogURL,{method:'POST',signal:task.signal,credentials:'omit',
      redirect:'error',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({id,title,issued,...signed})});
    const {status}=await response.json();
    if(!response.ok||status!=='ok'){
      if(enabled&&!owner.listed&&[400,403,429].includes(response.status))
        await classroomKeys.update(id,old=>({...old,listed:false}));
      throw Error(status);
    }
    await classroomKeys.update(id,old=>({...old,listed:enabled}));
    stopCatalog();catalogChecked=0;
    publishedChannels=publishedChannels.filter(row=>row.id!==id);
    if(enabled&&auto.checked)publishedChannels.push({id,title});
    storePref('catalog','');
    readCatalog(true);
  }finally{clearTimeout(timeout);publishing.delete(id)}
}
async function beforeChannelChange(room,hint){
  // Never delete the sole signing key while a public listing may still exist.
  if(publishing.has(room.id)){hint.textContent='انتظر اكتمال تعديل ظهور القناة.';return false}
  const owner=await classroomKeys.find(room.id);
  if(!owner?.listed)return true;
  if(!navigator.onLine){hint.textContent='اتصل بالإنترنت لإخفاء القناة قبل تعديلها.';return false}
  if(!confirm('سنخفي القناة من الدليل قبل التعديل. يمكنك نشرها مجددًا من قنواتي.'))return false;
  try{await setListing(room,false);return true}
  catch{hint.textContent='تعذّر إخفاء القناة. احتفظنا بمفتاح إدارتها، حاول مجددًا.';return false}
}
