// Live presence and admission are exclusively controlled by the lesson engine.
const catalogURL='https://sldthbnigivpsqixccah.supabase.co/functions/v1/tilawa-directory';
let publishedChannels=[],catalogState='local',catalogRequest=null,catalogTimer=0,catalogChecked=0;
const publishing=new Set();
function validChannel(row){
  return row&&typeof row.id==='string'&&/^d18f0[\da-f]{27}$/.test(row.id)&&
    typeof row.title==='string'&&row.title===classroomKeys.clean(row.title)&&
    /\p{L}/u.test(row.title)&&!/[0-9a-f]{32}|#room=|https?:|www\.|@/i.test(row.title);
}
// No persistent catalog. The signed owner capability is the only way to
// recover a new channel on this installation, including after a lost reply.
try{localStorage.removeItem('tilawa.live.catalog')}catch{}
let creatingChannel=false;
function publishError(error){
  if(!navigator.onLine)return 'اتصل بالإنترنت لنشر القناة.';
  return ({title:'اكتب اسمًا بحروف دون رابط أو رمز دعوة.',slow:'انتظر قليلًا قبل إعادة المحاولة.',
    clock:'تحقّق من وقت الجهاز وتاريخه.',busy:'انتظر اكتمال النشر.',storage:'تعذّر إنشاء مفتاح الإدارة. راجع مساحة الجهاز.',
    changed:'تغيّرت القناة. حدّث القائمة.',photo:'تعذّر معالجة الصورة. جرّب صورة أخرى.'})[error.message]||
    'تعذّر تأكيد النشر. تحقّق من الشبكة ثم أعد المحاولة.';
}
function forgetChannel(id){
  stopCatalog();catalogChecked=0;
  classroomKeys.remember(id,'');
  publishedChannels=publishedChannels.filter(row=>row.id!==id);
  if(followed.delete(id))saveFollowing();
  own=own.filter(row=>row.id!==id);
  catalogKey='';
}
function publicRecord(id,title,photo){
  const row={id,title};
  if(/^[a-f0-9]{64}$/.test(photo))row.photo=photo;
  return row;
}
async function publishOwner(owner,title,photo,resume=false){
  if(!owner||publishing.has(owner.id))throw Error('busy');
  const {id}=owner;
  if(!validChannel({id,title}))throw Error('title');
  if(!navigator.onLine)throw Error('offline');
  publishing.add(id);
  try{
    if(owner.cloud&&!await classroomKeys.find(id))throw Error('changed');
    if(!owner.roomToken){
      if(!await roomInbox.register(owner))throw Error('unavailable');
      owner=await classroomKeys.find(id);
    }
    const values=[title,await classroomKeys.digest(owner.roomToken)];
    if(photo!==undefined)values.push(photo);
    let reply;
    if(resume){
      // Reconcile even across an app restart before repeating a possibly committed write.
      try{reply=await roomInbox.command(owner,'profile',id)}
      catch(check){if(check.message!=='missing')throw check}
      if(reply&&reply.title!==title)throw Error('changed');
      if(reply&&photo&&reply.photo!==await classroomKeys.digest(photo))reply=null;
    }
    try{reply??=await roomInbox.command(owner,'publish',id,JSON.stringify(values))}
    catch(error){
      if(['clock','slow','invalid','forbidden','stale','limit'].includes(error.message))throw error;
      reply=await roomInbox.command(owner,'profile',id);
      if(reply.title!==title||photo!==undefined&&(reply.photo||null)!==(photo?await classroomKeys.digest(photo):null))throw error;
    }
    classroomKeys.remember(id,title);
    const saved=await classroomKeys.update(id,row=>({...row,title,cloud:true,listed:true,roomRegistered:true}));
    stopCatalog();catalogState='ready';
    const prior=publishedChannels.find(row=>row.id===id);
    const record=publicRecord(id,title,reply.photo===undefined?prior?.photo:reply.photo);
    publishedChannels=[record,...publishedChannels.filter(row=>row.id!==id)];
    void roomInbox.syncAlerts();void refreshSaved();
    return saved;
  }finally{publishing.delete(id)}
}
async function createPublishedChannel(title){
  if(creatingChannel)throw Error('busy');
  if(!navigator.onLine)throw Error('offline');
  if(!validChannel({id:'d18f0'+'0'.repeat(27),title}))throw Error('title');
  creatingChannel=true;
  const visit=formVisit,photo=draftPhoto;
  try{
    const key=await classroomKeys.digest('pending|'+title);
    const prior=await classroomKeys.pending(key);
    const owner=prior||await classroomKeys.create(title,true,key);
    const saved=await publishOwner(owner,title,photo||undefined,!!prior);
    if(visit===formVisit)clearDraftPhoto();
    return saved;
  }finally{creatingChannel=false}
}
async function restorePublished(task,rows){
  const map=new Map(rows.map(row=>[row.id,row]));
  let recovered=false;
  for(const room of await classroomKeys.list(true)){
    if(task!==catalogRequest)return;
    if(!room.cloud||publishing.has(room.id))continue;
    const record=map.get(room.id);
    if(!record){classroomKeys.remember(room.id,'');continue}
    classroomKeys.remember(room.id,record.title);
    if(room.listed==='pending'){
      await classroomKeys.update(room.id,row=>({...row,listed:true,roomRegistered:true}));
      recovered=true;
    }
  }
  if(recovered)void roomInbox.syncAlerts();
}
function stopCatalog(){
  clearTimeout(catalogTimer);catalogRequest?.abort();catalogRequest=null;
  if(catalogState==='loading')catalogState='local';
}
function readCatalog(force=false,owner=false){
  if(document.hidden||feed.hidden||!navigator.onLine)return;
  if(!owner&&!['channels','saved'].includes(activeTab))return;
  if(catalogRequest)return;
  clearTimeout(catalogTimer);
  const wait=catalogChecked+20000-Date.now();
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
        rows.push(publicRecord(row.id,row.title,row.photo));after=row.id;
      }
      if(next===null)break;
      if(items.length!==100||next!==after||page===9)throw Error('cursor');
    }
    if(task!==catalogRequest||task.signal.aborted)return;
    await restorePublished(task,rows).catch(()=>{});
    if(task!==catalogRequest||task.signal.aborted)return;
    publishedChannels=rows;catalogState='ready';catalogChecked=Date.now();
    await refreshSaved();
  })().catch(()=>{
    if(task===catalogRequest)catalogState='error';
  }).finally(()=>{
    clearTimeout(limit);
    if(task!==catalogRequest)return;
    catalogRequest=null;render();
    if(catalogState==='ready')catalogTimer=setTimeout(()=>readCatalog(true),20000);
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
      message(listed?'أُخفيت القناة من الدليل.':'نُشرت القناة. سيظهر بثّك عند بدء اللقاء.');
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
    if(enabled)publishedChannels.push({id,title});
    readCatalog(true);
  }finally{clearTimeout(timeout);publishing.delete(id)}
}
async function beforeChannelChange(room,hint){
  // Never delete the sole signing key while a public listing may still exist.
  if(publishing.has(room.id)){hint.textContent='انتظر اكتمال تعديل ظهور القناة.';return false}
  const owner=await classroomKeys.find(room.id);
  if(!owner?.listed)return true;
  if(!navigator.onLine){hint.textContent='اتصل بالإنترنت لإخفاء القناة قبل تعديلها.';return false}
  try{await setListing(room,false);return true}
  catch{hint.textContent='تعذّر إخفاء القناة. احتفظنا بمفتاح إدارتها، حاول مجددًا.';return false}
}
