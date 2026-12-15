const directory=lessonDirectory(),rail=$('tlRail'),pane=$('livePane');
let activeTab='all',phase='',publicRooms=[],own=[],scanning=false,revision=0,signature='',restoreButton=null;
const night=$('tlNight'),auto=$('tlAuto'),query=$('tlQuery'),filter=$('tlFilter');
const nightMedia=matchMedia('(prefers-color-scheme: dark)');
const directoryNotice='عند الاستكشاف قد يظهر عنوان شبكتك لمضيف البث.';
// Room names are multilingual. The recitation normalizer deliberately ignores
// other scripts and digits, so keep text search independent of it.
function searchKey(text){
  return text.normalize('NFKD').toLowerCase().replace(/[\p{M}ـ]/gu,'')
    .replace(/[٠-٩۰-۹]/g,d=>d.charCodeAt(0)&15).replace(/[ٱأإآ]/g,'ا').replace(/[ىی]/g,'ي')
    .replace(/ة/g,'ه').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
function matchesTitle(room,terms){
  if(!terms.length)return true;
  const key=searchKey(room.title);
  return terms.every(term=>key.includes(term));
}
function discover(){
  if(!navigator.onLine){scan();return}
  catalogChecked=0;auto.checked=true;consent();
}
function theme(value){
  document.body.classList.toggle('theme-light',!value);
  document.documentElement.classList.toggle('dawn-dark',value);
  one('meta[name="theme-color"]').content=value?'#101114':'#f6fbf9';
  night.checked=value;
}
theme(pref('mode')===null?nightMedia.matches:pref('mode')==='night');
night.onchange=()=>{theme(night.checked);storePref('mode',night.checked?'night':'day')};
nightMedia.addEventListener?.('change',()=>{if(!pref('mode'))theme(nightMedia.matches)});
auto.checked=pref('public')==='yes';
function stopScan(){
  stopCatalog();directory.stop();scanning=false;revision++;lastPublished=null;
}
function scan(){
  stopScan();readCatalog();
  if(document.hidden||feed.hidden||activeTab==='saved')return;
  if(!auto.checked){phase='';publicRooms=[];render();return}
  if(!navigator.onLine){publicRooms=[];phase='offline';render();return}
  scanning=true;
  const mine=revision;
  directory.browse(state=>{
    if(mine!==revision)return;
    phase=state.status;
    if(state.ended)scanning=false;
    // A heartbeat must not move the room being read or tapped.
    const order=new Map(publicRooms.map((r,i)=>[r.id,i]));
    publicRooms=state.rooms.slice().sort((a,b)=>(order.get(a.id)??Infinity)-(order.get(b.id)??Infinity));if(!['connecting','error'].includes(phase))notifyReturning(publicRooms);render();
  });
}
function consent(){
  storePref('public',auto.checked?'yes':'no');
  if(!auto.checked){stopScan();readCatalog();phase='';publicRooms=[];render(true)}
  else scan();
}
auto.onchange=consent;
let shelfRev=0;
async function refreshSaved(){
  const ticket=++shelfRev;
  try{const list=await classroomKeys.list();if(ticket===shelfRev){own=tilawaAccess.canHost()?list.filter(room=>room.title).map(({id,title,listed,cloud})=>({id,title,listed,cloud,local:true})):[];
    if(!catalogChecked&&catalogState==='local'&&list.some(room=>room.cloud))readCatalog(false,true);
    tilawaAccess.refreshCount();render()}}
  catch{if(activeTab==='saved')message('تعذّر فتح الحلقات المحفوظة على هذا الجهاز.')}
}
function empty(){
  const searching=!!query.value.trim();
  const noMatches=['لم نجد حلقة بهذا الاسم','جرّب كلمة أقصر أو عد إلى كل الحلقات.','مسح البحث','search',clearQuery];
  if(activeTab==='saved'&&searching)return noMatches;
  if(activeTab==='saved')return ['حلقاتي','سمِّ حلقتك عند إنشائها لتجدها هنا في اللقاء القادم.','إنشاء حلقة','radio',()=>openForm(true)];
  if(!navigator.onLine||phase==='offline')return ['أنت غير متصل','تعود الحلقات عند الاتصال. يمكنك فتح المصحف الآن.','المصحف والتسميع','book',openCheck];
  if(!auto.checked)return [searching?'ابحث في الحلقات العامة':'حلقات التلاوة',searching?'فعّل الاستكشاف للبحث عن البثوث المباشرة.':'استمع للقرّاء أو سمّع لمعلّمك.','استكشاف الحلقات','headphones',discover,directoryNotice];
  if(phase==='connecting'||!phase)return ['نبحث عن حلقات مباشرة…','يمكنك الدخول برمز الدعوة في أي وقت.','دخول بدعوة','share',()=>openForm()];
  if(phase==='error')return ['تعذّر الاتصال بالدليل','يمكنك استخدام رابط المعلّم أو رمز الحلقة.','إعادة المحاولة','repeat',scan];
  if(searching)return noMatches;
  return ['لا توجد حلقات عامة الآن','ادخل بدعوة من المعلّم أو استكشف القنوات.','تحديث الحلقات','repeat',scan];
}
function current(){
  // The snap rail's rows can differ in height with large text.
  // Find the nearest start without reading every room on every scroll.
  let low=0,high=rail.children.length-1;
  if(high<=0)return 0;
  const top=rail.offsetTop+rail.scrollTop;
  while(low<high){
    const mid=(low+high)>>1;
    const boundary=(rail.children[mid].offsetTop+rail.children[mid+1].offsetTop)/2;
    if(top<=boundary)high=mid;else low=mid+1;
  }
  return low;
}
// A rapid sequence of arrows starts from the last requested slide, not
// whichever intermediate slide happens to be painted this frame.
let slideGoal=null;
function go(i,instant=false){
  const item=rail.children[i];if(!item)return;
  const smooth=!instant&&!reduced();
  slideGoal=smooth?i:null;
  rail.scrollTo({top:item.offsetTop-rail.offsetTop,behavior:smooth?'smooth':'instant'});
}
function steps(){
  if(rail.hidden||feed.hidden){$('tlSteps').hidden=true;return}
  const n=rail.children.length,i=current();
  if(i===slideGoal)slideGoal=null;
  const step=$('tlStep'),label=num(i+1)+' / '+num(n);
  // Leave the accessibility tree alone between successive room boundaries.
  if(step.textContent!==label)step.textContent=label;
  const target=slideGoal??i;
  const previous=$('tlPrev'),next=$('tlNext'),controls=$('tlSteps');
  if(controls.hidden!==(n<2))controls.hidden=n<2;
  if(previous.disabled!==(target===0))previous.disabled=target===0;
  if(next.disabled!==(target===n-1))next.disabled=target===n-1;
}
let frame=0;
rail.addEventListener('scroll',()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;steps()})},{passive:true});
for(const name of ['pointerdown','wheel','scrollend']){
  rail.addEventListener(name,()=>{if(slideGoal!==null){slideGoal=null;steps()}},{passive:true});
}
window.addEventListener('resize',steps);
function moveSlide(dir,focus=false){
  const n=(slideGoal??current())+dir;
  if(!rail.children[n])return;
  go(n);steps();
  if(focus)rail.children[n].querySelector('button')?.focus({preventScroll:true});
}
$('tlPrev').onclick=()=>moveSlide(-1);$('tlNext').onclick=()=>moveSlide(1);
rail.addEventListener('keydown',e=>{
  const dir={ArrowDown:1,PageDown:1,ArrowUp:-1,PageUp:-1}[e.key];
  if(!dir||rail.children.length<2)return;
  e.preventDefault();moveSlide(dir,true);
});
// Only keep positions in this document. Never store search terms, room
// names or join links in browser history or persistent preferences.
const tabPositions=new Map();
let restoreFrame=0;
function stopRestore(){cancelAnimationFrame(restoreFrame);restoreFrame=0}
for(const name of ['pointerdown','wheel','keydown','touchstart']){
  document.addEventListener(name,stopRestore,{capture:true,passive:true});
}
function rememberTab(){
  stopRestore();
  if(!filter.hidden)return;
  if(activeTab==='channels'){
    // Anchor to the first visible row. A raw scrollTop drifts as lazy
    // off-screen cards exchange their estimated heights for actual ones.
    const top=catalog.getBoundingClientRect().top;
    let lo=0,hi=list.children.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(list.children[mid].getBoundingClientRect().top<top)lo=mid+1;
      else hi=mid;
    }
    const row=list.children[lo];
    tabPositions.set(activeTab,{top:catalog.scrollTop,limit:channelLimit,mode:channelFilter,
      id:row?.dataset.room,offset:row?.getBoundingClientRect().top-top});
  }else{
    const slide=rail.children[slideGoal??current()];
    tabPositions.set(activeTab,{id:slide?.dataset.room});
  }
}
function restoreTab(){
  const saved=tabPositions.get(activeTab);
  if(activeTab==='channels'){
    const same=saved?.mode===channelFilter;
    if(same)channelLimit=saved.limit;
    render();
    if(same){
      catalog.scrollTop=saved.top;
      const row=Array.prototype.find.call(list.children,n=>n.dataset.room===saved.id);
      if(!row||!saved.top)return;
      // WebKit resolves lazy rows over multiple frames after a deep jump.
      // Bound the correction and yield immediately on the next input.
      let remaining=8;
      function align(){
        if(feed.hidden||catalog.hidden||!row.isConnected)return;
        const drift=row.getBoundingClientRect().top-catalog.getBoundingClientRect().top-saved.offset;
        if(Math.abs(drift)>1)catalog.scrollTop+=drift;
        if(--remaining)restoreFrame=requestAnimationFrame(align);
      }
      align();
    }
    return;
  }
  render();
  const index=saved?.id?Array.prototype.findIndex.call(rail.children,node=>node.dataset.room===saved.id):-1;
  go(Math.max(0,index),true);steps();
}
function render(reset=false){
  if(feed.hidden)return;
  const terms=searchKey(query.value).split(' ').filter(Boolean);
  if(activeTab==='channels'){renderChannels(terms,reset);return}
  const ids=new Set(publicRooms.map(r=>r.id));
  const rooms=(activeTab==='saved'?own:[...publicRooms,...own.filter(r=>!ids.has(r.id))])
    .filter(room=>matchesTitle(room,terms));
  const rows=rooms.length?rooms:[null];
  const next=JSON.stringify([activeTab,rooms,[...followed],phase,auto.checked,scanning,!rooms.length&&empty()[0]]);
  if(next===signature){
    if(reset)go(0,true);
    return;
  }
  const prior=rail.children[current()]?.dataset.room,focused=rail.contains(document.activeElement);
  signature=next;
  const frag=document.createDocumentFragment();
  for(const room of rows){
    const slide=el('article','tl-slide'),art=el('div','tl-art'),caption=el('div','tl-caption');
    art.append(createEmblem(!!room),el('i'),el('i'));
    if(room){
      slide.dataset.room=room.id;
      const type=room.local?el('span','tl-type',room.cloud?'قناتك العامة':'حلقتك'):liveLabel('حلقة عامة · مباشر');
      if(room.local)type.prepend(icon(room.cloud?'radio':'bookmark'));
      const title=el('h2');title.append(el('bdi','',room.title));
      const action=button('tl-action '+(room.local?'tl-manage':'tl-enter'),room.local?'إدارة الحلقة':'طلب الانضمام',room.local?'sliders':'headphones',()=>{
        if(!room.local&&!publicRooms.some(item=>item.id===room.id))return;
        openForm(!!room.local,room.id);
      });
      caption.append(type,title,el('p','',room.local?'افتح حلقتك أو عدّل إعداداتها.':'تدخل مستمعًا بعد موافقة المعلّم.'),action);
      if(room.local&&activeTab==='all'&&!publicRooms.length){
        if(!navigator.onLine)caption.append(el('small','','أنت غير متصل. المصحف متاح من زر التسميع.'));
        else if(!auto.checked)caption.append(button('tl-local','استكشاف الحلقات العامة','radio',discover),el('small','',directoryNotice));
        else if(!scanning)caption.append(button('tl-local','تحديث الحلقات العامة','repeat',scan));
      }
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
      if(glyph==='book')cta.classList.add('tl-local');
      const kind=activeTab==='saved'?'saved':glyph==='book'?'book':glyph==='search'?'search':glyph==='headphones'?'listen':glyph==='share'?'invite':'radio';
      cta.querySelector('svg').replaceWith(emote(kind));
      caption.setAttribute('aria-live','polite');
      caption.append(el('h1','',title),el('p','',desc),cta);
      if(note)caption.append(el('small','',note));
    }
    slide.append(art,caption);frag.append(slide);
  }
  rail.replaceChildren(frag);
  const dest=reset?0:Math.max(0,rooms.findIndex(r=>r.id===prior));
  go(dest,true);steps();
  if(focused)rail.children[dest].querySelector('button').focus({preventScroll:true});
}
function clearQuery(){query.value='';render(true);query.focus()}
// The bottom tabs share one entry above the feed. A history traversal is
// asynchronous, so keep rendering taps immediately and reconcile the latest
// visible layers on popstate. Never put invitation codes or queries in history.
let returning=false;
function syncFeedHistory(practicing=$('tlCheck').open){
  if(returning)return;
  const screens=['feed'];
  const tabURL=baseURL+(activeTab==='all'?'':'#'+activeTab);
  if(activeTab!=='all')screens.push(activeTab);
  if(!filter.hidden)screens.push('search');
  if(tilawaAccess.inProfile())screens.push('account');
  if(tilawaAccess.inEditor())screens.push('profile-edit');
  if(!pane.hidden)screens.push('room');
  if($('tlRoomInbox')?.open)screens.push('inbox');
  if(practicing)screens.push('check');
  else if(settings.open||$('updateDialog')?.open)screens.push('settings');
  const depth=history.state?.depth||0;
  if(depth>=screens.length){
    returning=true;
    history.go(screens.length-1-depth);
    return;
  }
  for(let i=depth;i<screens.length;i++){
    const screen=screens[i];
    if(i===depth&&history.state?.screen===screen)continue;
    const url=screen==='account'?'#account':screen==='profile-edit'?'#account/edit':
      screen==='check'||screen==='room'||(screen==='settings'&&!pane.hidden)?'#live':tabURL;
    history[i===depth?'replaceState':'pushState']({screen,depth:i},'',url);
  }
}
function search(value,fromBack=false){
  if(value)rememberTab();
  filter.hidden=!value;$('tlSearch').setAttribute('aria-expanded',String(value));
  if(!fromBack)syncFeedHistory();
  if(value)query.focus();else{query.value='';restoreTab();$('tlSearch').focus({preventScroll:true})}
}
let tabAnimation;
function enterSection(node){
  tabAnimation?.cancel();
  feed.classList.add('tl-navigated');
  if(reduced()||typeof node.animate!=='function')return;
  // Animate the content only. Buttons keep their hit boxes while tapping.
  tabAnimation=node.animate([{opacity:.72},{opacity:1}],{duration:155,easing:'ease-out'});
}
function setNav(){
  const current=tilawaAccess.inProfile()?'account':activeTab;
  for(const key of ['All','Channels','Saved','Account']){
    $('tl'+key).setAttribute('aria-pressed',String(key.toLowerCase()===current));
  }
}
let selectedOnce=false;
function select(tab,fromBack=false){
  if(tab==='saved'&&!tilawaAccess.canHost())tab='channels';
  const changed=tab!==activeTab;
  if(selectedOnce&&!changed&&filter.hidden&&!fromBack){
    // A repeat tap brings the list home without another network request.
    if(tab==='channels')catalog.scrollTo({top:0,behavior:reduced()?'instant':'smooth'});
    else go(0);
    return;
  }
  const returningToTab=selectedOnce;
  if(selectedOnce)rememberTab();
  selectedOnce=true;slideGoal=null;
  rail.hidden=tab==='channels';catalog.hidden=!rail.hidden;
  if(changed)enterSection(rail.hidden?catalog:rail);
  activeTab=tab;query.value='';filter.hidden=true;$('tlSearch').setAttribute('aria-expanded','false');
  if(!fromBack)syncFeedHistory();
  query.placeholder=tab==='channels'?'ابحث باسم القناة':tab==='saved'?'ابحث في حلقاتي':'ابحث باسم الحلقة';
  query.setAttribute('aria-label',query.placeholder);
  setNav();
  if(tab==='saved'){stopScan();publicRooms=[]}else if(!scanning)scan();else readCatalog();
  if(returningToTab)restoreTab();else render();
  refreshSaved();steps();
}
$('tlInbox').onclick=()=>{if(tilawaAccess.canHost())roomInbox.open()};
$('tlChannels').onclick=()=>select('channels');
$('tlAll').onclick=()=>select('all');$('tlSaved').onclick=()=>select('saved');
$('tlSearch').onclick=()=>search(filter.hidden);$('tlClear').onclick=()=>search(false);query.oninput=()=>render(true);
query.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();query.blur()}};
$('tlOptions').onclick=()=>openPreferences();$('tlClose').onclick=()=>settings.close();
$('tlHost').onclick=()=>openForm(true);$('tlJoin').onclick=()=>openForm();
const baseURL=location.pathname+location.search;
const roomName=$('lessonRoomName'),roomHint=roomName.placeholder;
const patterns=$('tlPatterns');
patterns.checked=pref('patterns')!=='off';
feed.classList.toggle('tl-plain',!patterns.checked);
patterns.onchange=()=>{
  feed.classList.toggle('tl-plain',!patterns.checked);storePref('patterns',patterns.checked?'on':'off');
};
function preferencePage(tab,animate=true){
  const panel=$(tab.getAttribute('aria-controls'));
  for(const item of $('tlPreferences').querySelectorAll('button')){
    item.setAttribute('aria-pressed',String(tab===item));
    $(item.getAttribute('aria-controls')).hidden=tab!==item;
  }
  if(bundled&&tab.id==='tlBroadcastTab'){
    const grants=$('tlAccessSetup');
    $('tlGrantSlot').append(grants);grants.hidden=false;
    permissionSetup(false);
  }
  settings.scrollTop=0;settings.querySelector('.dialog-body').scrollTop=0;
  if(animate)enterSection(panel);
}
for(const tab of $('tlPreferences').querySelectorAll('button'))tab.onclick=()=>preferencePage(tab);
function openPreferences(guide=false){
  if(settings.open)return;
  $('tlGuide').open=guide;
  $('tlTry').hidden=!!openLesson.layer();
  preferencePage($(guide?'tlPracticeTab':'tlGeneralTab'),false);
  settings.showModal();settings.scrollTop=0;
  syncFeedHistory();
}
for(const dialog of [settings,$('updateDialog')])dialog?.addEventListener('close',()=>{
  if(!dialog.open&&history.state?.screen==='settings')syncFeedHistory();
});
function enterPractice(){
  if(!feed.hidden)restoreButton=history.state?.screen==='settings'?$('tlOptions'):document.activeElement;
  syncFeedHistory(true);
}
$('tlRead').onclick=openCheck;
$('tlCheck').addEventListener('close',()=>{
  if(!pane.hidden&&history.state?.screen==='check')syncFeedHistory();
});
let formVisit=0;
const saveChannel=button('tl-local','إنشاء ونشر','radio',async()=>{
  if(saveChannel.disabled||roomName.disabled||!roomName.required||openLesson.layer())return;
  const title=classroomKeys.clean(roomName.value),visit=formVisit;
  if(!title){
    roomName.setAttribute('aria-invalid','true');
    $('lessonStatus').textContent='اكتب اسم القناة لنشرها.';
    roomName.focus();return;
  }
  saveChannel.disabled=true;roomName.readOnly=true;
  try{
    $('lessonStatus').textContent='جارٍ النشر…';saveChannel.setAttribute('aria-busy','true');
    await createPublishedChannel(title);
    if(visit!==formVisit||!feed.hidden){refreshSaved();return}
    roomName.value='';
    if(roomName.required){showFeed();$('tlMine').click()}
    message('نُشرت قناتك. يمكنك بدء البث في أي وقت.');
  }catch(error){
    if(visit===formVisit)$('lessonStatus').textContent=publishError(error);
  }finally{saveChannel.removeAttribute('aria-busy');saveChannel.disabled=false;roomName.readOnly=false}
});
saveChannel.id='tlSaveChannel';$('lessonStart').after(saveChannel);
roomName.addEventListener('input',()=>{
  if(roomName.hasAttribute('aria-invalid')){
    roomName.removeAttribute('aria-invalid');$('lessonStatus').textContent='';
  }
});
function openForm(host=false,id='',channel=false){
  if(feed.hidden||tilawaAccess.isOpen()||host&&!tilawaAccess.canHost())return;
  formVisit++;clearDraftPhoto();roomName.value='';
  restoreButton=document.activeElement;
  roomName.toggleAttribute('data-channel',channel);
  roomName.placeholder=channel?'اكتب اسم القناة العامة':roomHint;
  stopScan();feed.hidden=true;pane.hidden=false;
  syncFeedHistory();
  enterSection(pane);
  if(host&&id)openLesson.manage(id);else openLesson.invite(id,host);
  $('lessonName').value=tilawaAccess.name();
  if(channel)roomName.focus();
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
  pane.hidden=true;feed.hidden=false;formVisit++;clearDraftPhoto();
  syncFeedHistory();
  // Browser Back already restored the previous tab, hash and search state.
  enterSection(rail.hidden?catalog:rail);
  refreshSaved();scan();steps();
  (restoreButton?.isConnected?restoreButton:$('tlAll')).focus({preventScroll:true});
  document.dispatchEvent(new Event('quran:view'));
}
function back(){
  const dialog=$('tlCrop')?.open?$('tlCrop'):$('tlPackDialog').open?$('tlPackDialog'):one('dialog[open]');
  if(dialog){
    if(dialog.dispatchEvent(new Event('cancel',{cancelable:true})))dialog.close();
    return;
  }
  if(feed.hidden){
    if(openLesson.back())return;
    if(openLesson.layer())openLesson.end('');else showFeed();
  }else if(tilawaAccess.isOpen())tilawaAccess.goBack();
  else if(!filter.hidden)search(false);
  else if(activeTab!=='all')select('all');
  else if(bundled)$('tlExit').showModal();
}
$('tlStay').onclick=()=>$('tlExit').close();
$('tlLeave').onclick=()=>{if(bundled&&safeToRestart())window.prompt('tariq-app-exit','')};
window.addEventListener('tariq-back',e=>{e.preventDefault();back()});
window.addEventListener('popstate',()=>{
  if(returning){returning=false;syncFeedHistory();return}
  if($('tlCrop')?.open){back();syncFeedHistory();return}
  if($('tlRoomInbox')?.open){back();return}
  if(checkRoom.open){back();if(checkRoom.open)syncFeedHistory();return}
  if(settings.open||$('updateDialog')?.open){back();return}
  const screen=history.state?.screen;
  if(screen==='settings'){openPreferences();return}
  if(screen==='check'){openCheck();return}
  if(feed.hidden){
    if(screen==='room')return;
    if(!openLesson.layer()&&!one('dialog[open]')){showFeed();return}
    // Retain the live entry until the participant confirms leaving.
    syncFeedHistory();back();return;
  }
  if(tilawaAccess.isOpen()&&!tilawaAccess.inProfile())return;
  if(screen==='account'||screen==='profile-edit'){
    if(!tilawaAccess.inProfile())tilawaAccess.view(true);
    if(screen==='profile-edit')tilawaAccess.editProfile(true);
    else if(tilawaAccess.inEditor())tilawaAccess.goBack(true);
    return;
  }
  if(tilawaAccess.inProfile()){tilawaAccess.goBack(true);return}
  // Forward may restore the lobby but must never reconnect automatically.
  if(screen==='room'){openForm();return}
  const tab=location.hash==='#channels'?'channels':location.hash==='#saved'?'saved':'all';
  if(tab!==activeTab)select(tab,true);
  if((screen==='search')===filter.hidden)search(screen==='search',true);
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!e.defaultPrevented&&!one('dialog[open]')&&!openLesson.layer()){e.preventDefault();back()}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopScan();else if(!scanning)scan()});
window.addEventListener('pagehide',stopScan);
window.addEventListener('pageshow',e=>{if(e.persisted&&!checkRoom.open){if(feed.hidden)showFeed();else scan()}});
window.addEventListener('online',scan);
window.addEventListener('tariq-network',event=>{if(event.detail!=='lost'&&(!scanning||phase==='error'))scan()});
window.addEventListener('offline',()=>{stopScan();publicRooms=[];phase='offline';render()});
function startFeed(sessionIntro=true){
history.replaceState({screen:'feed',depth:0},'',baseURL);
const invite=initialHash.match(/^#room=([a-f0-9]{32})$/i);
if(invite||initialHash==='#host'&&tilawaAccess.canHost())openForm(!invite,invite?.[1]?.toLowerCase()||'');
else{
  select(initialHash==='#channels'?'channels':initialHash==='#saved'&&tilawaAccess.canHost()?'saved':'all');
  if(initialHash==='#account'||initialHash==='#account/edit')tilawaAccess.view();
  if(!initialHash&&sessionIntro)openMushaf(false,bundled);
}
}
