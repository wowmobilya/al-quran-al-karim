const directory=lessonDirectory(),rail=$('tlRail'),pane=$('livePane');
let activeTab='all',phase='',publicRooms=[],own=[],scanning=false,revision=0,signature='',restoreButton=null;
const night=$('tlNight'),auto=$('tlAuto'),query=$('tlQuery'),filter=$('tlFilter');
const nightMedia=matchMedia('(prefers-color-scheme: dark)');
function theme(value){
  document.body.classList.toggle('theme-light',!value);
  document.documentElement.classList.toggle('dawn-dark',value);
  one('meta[name="theme-color"]').content=value?'#102522':'#f6fbf9';
  night.checked=value;
}
theme(pref('mode')===null?nightMedia.matches:pref('mode')==='night');
night.onchange=()=>{theme(night.checked);storePref('mode',night.checked?'night':'day')};
nightMedia.addEventListener?.('change',()=>{if(!pref('mode'))theme(nightMedia.matches)});
auto.checked=pref('public')==='yes';
function stopScan(){
  directory.stop();scanning=false;revision++;lastPublished=null;
}
function scan(){
  stopScan();
  if(document.hidden||feed.hidden||activeTab==='saved')return;
  if(!auto.checked){phase='';publicRooms=[];render();return}
  if(!navigator.onLine){publicRooms=[];phase='offline';render();return}
  scanning=true;
  const mine=revision;
  directory.browse(state=>{
    if(mine!==revision)return;
    phase=state.status;
    // A heartbeat must not move the room being read or tapped.
    const order=new Map(publicRooms.map((r,i)=>[r.id,i]));
    publicRooms=state.rooms.slice().sort((a,b)=>(order.get(a.id)??Infinity)-(order.get(b.id)??Infinity));if(!['connecting','error'].includes(phase))notifyReturning(publicRooms);render();
  });
}
function consent(){
  storePref('public',auto.checked?'yes':'no');
  if(!auto.checked){stopScan();phase='';publicRooms=[];render(true)}
  else scan();
}
auto.onchange=consent;
let shelfRev=0;
async function refreshSaved(){
  const ticket=++shelfRev;
  try{const list=await classroomKeys.list();if(ticket===shelfRev){own=list.map(({id,title})=>({id,title,local:true}));render()}}
  catch{if(activeTab==='saved')message('تعذّر فتح الحلقات المحفوظة على هذا الجهاز.')}
}
function empty(){
  if(query.value.trim())return ['لم نجد حلقة بهذا الاسم','جرّب كلمة أقصر أو عد إلى كل الحلقات.','مسح البحث','search',()=>search(false)];
  if(activeTab==='saved')return ['حلقاتي','سمِّ حلقتك عند إنشائها لتجدها هنا في اللقاء القادم.','إنشاء حلقة','radio',()=>openForm(true)];
  if(!navigator.onLine||phase==='offline')return ['أنت غير متصل','تحتاج حلقات البث إلى الإنترنت. يمكنك تجربة التسميع على جهازك.','إعادة المحاولة','repeat',scan];
  if(!auto.checked)return ['حلقات التلاوة','استمع للقرّاء أو سمّع لمعلّمك دون حساب.','استكشاف الحلقات','headphones',()=>{auto.checked=true;consent()},'قد يظهر عنوان شبكتك لمُضيف الدليل. أوقف الفتح التلقائي في الإعدادات.'];
  if(phase==='connecting'||!phase)return ['نبحث عن حلقات مباشرة…','يمكنك الدخول برمز الدعوة في أي وقت.','دخول بدعوة','share',()=>openForm()];
  if(phase==='error')return ['تعذّر الاتصال بالدليل','يمكنك استخدام رابط المعلّم أو رمز الحلقة.','إعادة المحاولة','repeat',scan];
  return ['لا توجد حلقات عامة الآن','سيظهر البث هنا عند نشره. يمكنك بدء حلقة أو الدخول بدعوة.','بدء حلقة','radio',()=>openForm(true)];
}
function current(){
  let best=0,distance=Infinity;
  for(let i=0;i<rail.children.length;i++){
    const d=Math.abs(rail.children[i].offsetTop-rail.offsetTop-rail.scrollTop);
    if(d<distance){distance=d;best=i}
  }
  return best;
}
function go(i,instant=false){
  const item=rail.children[i];if(!item)return;
  rail.scrollTo({top:item.offsetTop-rail.offsetTop,behavior:instant||reduced()?'instant':'smooth'});
}
function steps(){
  if(rail.hidden){$('tlSteps').hidden=true;return}
  const n=rail.children.length,i=current();
  $('tlSteps').hidden=n<2;$('tlStep').textContent=num(i+1)+' / '+num(n);
  $('tlPrev').disabled=i===0;$('tlNext').disabled=i===n-1;
}
let frame=0;
rail.addEventListener('scroll',()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;steps()})},{passive:true});
window.addEventListener('resize',steps);
$('tlPrev').onclick=()=>go(current()-1);$('tlNext').onclick=()=>go(current()+1);
rail.addEventListener('keydown',e=>{
  const dir={ArrowDown:1,PageDown:1,ArrowUp:-1,PageUp:-1}[e.key];
  if(!dir||rail.children.length<2)return;
  e.preventDefault();const n=current()+dir;
  go(n);rail.children[n]?.querySelector('button')?.focus({preventScroll:true});
});
function render(reset=false){
  if(feed.hidden)return;
  const terms=query.value.trim().split(/\s+/).map(normalize).filter(Boolean);
  if(activeTab==='channels'){renderChannels(terms,reset);return}
  const ids=new Set(publicRooms.map(r=>r.id));
  const rooms=(activeTab==='saved'?own:[...publicRooms,...own.filter(r=>!ids.has(r.id))])
    .filter(room=>terms.every(word=>normalize(room.title).includes(word)));
  const rows=rooms.length?rooms:[null];
  const next=JSON.stringify([activeTab,rooms,[...followed],!rooms.length&&empty()[0]]);
  if(next===signature&&!reset)return;
  const prior=rail.children[current()]?.dataset.room,focused=rail.contains(document.activeElement);
  signature=next;
  const frag=document.createDocumentFragment();
  for(const room of rows){
    const slide=el('article','tl-slide'),art=el('div','tl-art'),caption=el('div','tl-caption');
    const img=el('img');img.src='./icon-512.png';img.width=img.height=512;img.alt='';
    art.setAttribute('aria-hidden','true');art.append(img,el('i'),el('i'));decorateEmblem(art);
    if(room){
      slide.dataset.room=room.id;
      const type=room.local?el('span','tl-type','محفوظة على هذا الجهاز'):liveLabel('حلقة عامة · مباشر');
      if(room.local)type.prepend(icon('bookmark'));
      const title=el('h2');title.append(el('bdi','',room.title));
      const action=button('tl-action '+(room.local?'tl-manage':'tl-enter'),room.local?'إدارة الحلقة':'طلب الانضمام',room.local?'sliders':'headphones',()=>{
        if(!room.local&&!publicRooms.some(item=>item.id===room.id))return;
        openForm(!!room.local,room.id);
      });
      caption.append(type,title,el('p','',room.local?'افتح حلقتك أو عدّل إعداداتها.':'تدخل مستمعًا بعد موافقة المعلّم.'),action);
      if(!room.local){
        const actions=el('div','tl-buttons');
        actions.append(followButton(room),titled(button('tl-share','','share',()=>shareChannel(room)),'مشاركة القناة'));
        caption.append(actions);
      }
      if(rows.length>1)caption.append(el('small','','اسحب لتصفّح الحلقات'));
    }else{
      const [title,desc,text,glyph,run,note]=empty();
      const cta=button('tl-action',text,glyph,run);
      if(note)cta.id='tlDiscover';
      caption.setAttribute('aria-live','polite');
      caption.append(el('h1','',title),el('p','',desc),cta);
      if(note)caption.append(el('small','',note));
    }
    if(!room&&(!navigator.onLine||phase==='offline')&&activeTab==='all'&&!query.value.trim()){
      caption.append(button('tl-local','تجربة التسميع بلا إنترنت','wave',openCheck));
    }
    slide.append(art,caption);frag.append(slide);
  }
  rail.replaceChildren(frag);
  const dest=reset?0:Math.max(0,rooms.findIndex(r=>r.id===prior));
  go(dest,true);steps();
  if(focused)rail.children[dest].querySelector('button').focus({preventScroll:true});
}
function search(value){
  filter.hidden=!value;$('tlSearch').setAttribute('aria-expanded',String(value));
  if(value)query.focus();else{query.value='';render(true);$('tlSearch').focus({preventScroll:true})}
}
function select(tab,fromBack=false){
  const changed=tab!==activeTab;
  if(changed&&!fromBack){
    const hash=tab==='channels'?'#channels':tab==='saved'?'#saved':'';
    if(activeTab==='all'&&history.state?.screen!=='all')history.pushState({screen:tab},'',baseURL+hash);
    else history.replaceState({screen:tab},'',baseURL+hash);
  }
  rail.hidden=tab==='channels';catalog.hidden=!rail.hidden;
  $('tlChannels').setAttribute('aria-pressed',String(tab==='channels'));
  if(changed)motion(rail.hidden?catalog:rail,9);
  activeTab=tab;query.value='';filter.hidden=true;$('tlSearch').setAttribute('aria-expanded','false');
  $('tlAll').setAttribute('aria-pressed',String(tab==='all'));$('tlSaved').setAttribute('aria-pressed',String(tab==='saved'));
  if(tab==='saved'){stopScan();publicRooms=[]}else if(!scanning)scan();
  render(true);refreshSaved();steps();
}
$('tlChannels').onclick=()=>select('channels');
$('tlAll').onclick=()=>select('all');$('tlSaved').onclick=()=>select('saved');
$('tlSearch').onclick=()=>search(filter.hidden);$('tlClear').onclick=()=>search(false);query.oninput=()=>render(true);
$('tlOptions').onclick=()=>settings.showModal();$('tlClose').onclick=()=>settings.close();
$('tlHost').onclick=()=>openForm(true);$('tlJoin').onclick=()=>openForm();
const baseURL=location.pathname+location.search;
function openForm(host=false,id=''){
  if(feed.hidden)return;
  restoreButton=document.activeElement;
  stopScan();feed.hidden=true;pane.hidden=false;
  history.pushState({screen:'room'},'','#live');
  if(host&&id)openLesson.manage(id);else openLesson.invite(id,host);
  if(id&&!host){
    const title=publicRooms.find(r=>r.id===id)?.title;
    if(title)$('lessonStatus').textContent='طلب الانضمام إلى «'+title+'»';
  }
  document.dispatchEvent(new Event('quran:view'));
}
function roomOpened(){stopScan();$('lessonWorkspace').focus({preventScroll:true})}
function showFeed(){
  if(!feed.hidden)return;
  document.dispatchEvent(new Event('quran:before-view'));
  pane.hidden=true;feed.hidden=false;
  if(['room','check'].includes(history.state?.screen))history.back();
  else history.replaceState({screen:'feed'},'',baseURL);
  refreshSaved();scan();steps();
  (restoreButton?.isConnected?restoreButton:$('tlAll')).focus({preventScroll:true});
  document.dispatchEvent(new Event('quran:view'));
}
function back(){
  const dialog=one('dialog[open]');
  if(dialog){
    if(dialog.dispatchEvent(new Event('cancel',{cancelable:true})))dialog.close();
    return;
  }
  if(feed.hidden){
    if(openLesson.back())return;
    if(openLesson.layer())openLesson.end('');else showFeed();
  }else if(!filter.hidden)search(false);
  else if(activeTab!=='all')select('all');
  else if(bundled)$('tlExit').showModal();
}
$('tlStay').onclick=()=>$('tlExit').close();
$('tlLeave').onclick=()=>{if(bundled&&safeToRestart())window.prompt('tariq-app-exit','')};
window.addEventListener('tariq-back',e=>{e.preventDefault();back()});
window.addEventListener('popstate',()=>{
  if(checkRoom.open){checkRoom.close();return}
  if(feed.hidden){
    if(!openLesson.layer()&&!one('dialog[open]')){showFeed();return}
    history.pushState({screen:'room'},'','#live');back();
  }else if(location.hash==='#live')history.replaceState({screen:'feed'},'',baseURL);
  else{
    const tab=location.hash==='#channels'?'channels':location.hash==='#saved'?'saved':'all';
    if(tab!==activeTab)select(tab,true);
  }
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!e.defaultPrevented&&!one('dialog[open]')&&!openLesson.layer()){e.preventDefault();back()}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopScan();else if(!scanning)scan()});
window.addEventListener('pagehide',stopScan);
window.addEventListener('pageshow',e=>{if(e.persisted){if(feed.hidden)showFeed();else scan()}});
window.addEventListener('online',scan);
window.addEventListener('tariq-network',()=>{if(!scanning||phase==='error')scan()});
window.addEventListener('offline',()=>{stopScan();publicRooms=[];phase='offline';render()});
history.replaceState({screen:'feed'},'',baseURL);
const invite=initialHash.match(/^#room=([a-f0-9]{32})$/i);
if(invite||initialHash==='#host')openForm(!invite,invite?.[1]?.toLowerCase()||'');
else select(initialHash==='#channels'?'channels':initialHash==='#saved'?'saved':'all');

async function voicePack(){
  const install=$('tlPack'),note=$('tlPackNote'),folder=new URL('./',location.href).href;
  if(bundled){
    install.hidden=true;note.textContent='حزمة التتبّع مدمجة في التطبيق. البث المباشر يحتاج إلى الإنترنت.';return;
  }
  if(!window.caches||!navigator.serviceWorker){
    install.hidden=true;note.textContent='حفظ حزمة التتبّع غير مدعوم في هذا المتصفّح.';return;
  }
  const registration=navigator.serviceWorker.register('./sw.js',{scope:'./'});
  const cache=await caches.open('noor-speech-v1:'+folder),entries=Object.entries(modelHashes);
  const path=name=>folder+'asr/'+name;
  async function cached(name,sum){
    const found=await cache.match(path(name));
    if(!found)return false;
    if(found.headers.get('X-Tilawa-Sha256')===sum)return true;
    return name==='recognize.js'&&await sha(await found.arrayBuffer())===sum;
  }
  function success(){
    install.hidden=true;note.textContent='حزمة التتبّع جاهزة على هذا الجهاز. تحتاج إلى اتصال أثناء البث.';
  }
  note.textContent='تُعالج التلاوة محليًا على جهاز المعلّم. استخدم شبكة واي فاي للتنزيل.';
  let task=null;
  install.onclick=async()=>{
    if(task){task.abort();return}
    task=new AbortController();
    install.textContent='إلغاء التنزيل';
    try{
      await registration;
      for(const [i,[name,sum]] of entries.entries()){
        if(await cached(name,sum))continue;
        note.textContent='تنزيل ملف '+num(i+1)+' من '+num(entries.length);
        const response=await fetch(path(name)+'?voice=1',{cache:'no-store',redirect:'error',signal:task.signal});
        if(!response.ok)throw Error('download');
        const data=await response.arrayBuffer();
        if(await sha(data)!==sum)throw Error('checksum');
        if(task.signal.aborted)throw new DOMException('Aborted','AbortError');
        await cache.put(path(name),new Response(data,{headers:{'Content-Type':response.headers.get('Content-Type')||'application/octet-stream','X-Tilawa-Sha256':sum}}));
      }
      success();
    }catch(error){
      note.textContent=error.name==='AbortError'?'توقّف التنزيل. يمكنك المتابعة لاحقًا.':'تعذّر حفظ الحزمة. تحقّق من الإنترنت ومساحة الجهاز.';
      install.textContent='متابعة التنزيل';
    }finally{task=null}
  };
  await registration;
  if((await Promise.all(entries.map(([n,s])=>cached(n,s)))).every(Boolean))success();
}
voicePack().catch(()=>{$('tlPack').hidden=true;$('tlPackNote').textContent='تعذّر تشغيل التخزين المحلي. افتح التطبيق من رابط آمن.'});
