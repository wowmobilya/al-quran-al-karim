// A saved teacher room is a durable channel. Only opt-in directory entries
// may be followed. Never add students, transient sessions or invitations.
const catalog=$('tlCatalog'),list=$('tlList'),followed=new Map();
let channelFilter='every',catalogKey='',lastPublished;
try{
  const stored=JSON.parse(pref('follow')||'[]');
  for(const item of stored.slice(0,200)){
    if(item&&/^d18f0[a-f0-9]{27}$/.test(item.id))followed.set(item.id,'قناة أتابعها');
  }
  if(stored.some(item=>item?.title))saveFollowing();
}catch{}
function saveFollowing(){
  const data=JSON.stringify(Array.from(followed.keys(),id=>({id})));
  storePref('follow',data);
  if(pref('follow')!==data)message('المتابعة متاحة لهذه الجلسة فقط.');
}
function follow(room){
  if(followed.has(room.id))followed.delete(room.id);
  else if(publicRooms.some(v=>v.id===room.id)||publishedChannels.some(v=>v.id===room.id)){
    if(followed.size>=200){message('وصلت إلى حد المتابعة على هذا الجهاز.');return}
    followed.set(room.id,room.title);
  }else return;
  saveFollowing();
  render();
}
function followButton(room){
  const selected=followed.has(room.id);
  const b=button('tl-follow',selected?'أتابعها':'متابعة',selected?'check':'bookmark',()=>follow(room));
  b.setAttribute('aria-pressed',String(selected));
  b.setAttribute('aria-label',(selected?'إلغاء متابعة ':'متابعة ')+room.title);
  return b;
}
async function shareChannel(room){
  const url=siteRoot+'quran.html#room='+room.id;
  try{
    if(navigator.share){await navigator.share({title:'تلاوة لايف',text:room.title,url});return}
    await navigator.clipboard.writeText(url);message('نُسخ رابط القناة.');
  }catch(error){if(error.name!=='AbortError')message('تعذّرت المشاركة. استخدم زر الدعوة داخل الحلقة.')}
}
function liveLabel(label){
  const mark=el('span','tl-air',label),wave=el('span','tl-wave');
  wave.setAttribute('aria-hidden','true');
  wave.append(el('i'),el('i'),el('i'),el('i'),el('i'));mark.prepend(wave);
  return mark;
}
function channelStatus(count,terms,offline){
  if(terms.length&&!count)return 'لا توجد نتائج في القنوات المعروضة. جرّب اسمًا آخر.';
  if(channelFilter==='mine')return count?'قنوات تديرها بمفتاحك.':'أنشئ قناة باسمها لتجدها هنا بعد كل لقاء.';
  if(offline)return 'اتصل بالإنترنت لتحديث دليل القنوات.';
  if(channelFilter==='following'&&!count)return 'تابع قناة لتجدها هنا حتى بعد انتهاء البث.';
  if(phase==='connecting'||catalogState==='loading')return 'جارٍ تحديث القنوات…';
  if(phase==='error')return 'تعذّر التحقّق من البثوث المباشرة. حاول مجددًا.';
  if(channelFilter==='onAir')return count?'':'لا توجد قنوات تبثّ علنًا الآن.';
  if(catalogState==='error')return 'تعذّر تحديث الدليل العام. قد لا تظهر بعض القنوات.';
  if(!count)return 'لم تظهر قنوات بعد.';
  if(catalogState==='local')return 'تظهر قنواتك ومتابعاتك والبثوث العامة المتاحة.';
  return '';
}
// Search and filters always use the whole catalog. Mount the first screen
// and a few more rows, then extend ahead of the user's scroll. The control
// is also a keyboard/touch fallback on browsers without IntersectionObserver.
const channelBatch=24;
let channelLimit=channelBatch;
const moreChannels=$('tlMoreChannels');
function extendChannels(){
  if(moreChannels.hidden||catalog.hidden||!catalog.getClientRects().length)return;
  const focus=document.activeElement===moreChannels;
  const before=list.childElementCount;
  channelLimit+=channelBatch;
  render();
  if(focus)list.children[before]?.querySelector('button')?.focus({preventScroll:true});
}
moreChannels.onclick=extendChannels;
if(typeof IntersectionObserver==='function'){
  const onApproach=new IntersectionObserver(entries=>{
    if(entries.some(e=>e.isIntersecting)&&document.activeElement!==moreChannels)extendChannels();
  },{root:catalog,rootMargin:'0px 0px 480px'});
  onApproach.observe(moreChannels);
}
function renderChannels(terms,reset){
  if(reset)channelLimit=channelBatch;
  const offline=!navigator.onLine||phase==='offline';
  const liveKnown=!offline&&auto.checked&&(phase==='ready'||phase==='empty');
  // Preserve live order and take ownership only from this device's vault.
  // Do not place private owner titles in public records or subscriptions.
  const live=new Map((liveKnown?publicRooms:[]).map(({id,title})=>[id,title]));
  const published=new Map(publishedChannels.map(({id,title})=>[id,title]));
  const mine=new Map(own.map(({id,title})=>[id,title]));
  const cloud=new Set(own.filter(r=>r.cloud).map(r=>r.id));
  const photos=new Map(publishedChannels.filter(r=>r.photo).map(r=>[r.id,r.photo]));
  const listed=new Set(own.filter(r=>r.listed).map(r=>r.id));
  const ids=new Set([...live.keys(),...mine.keys(),...published.keys(),...followed.keys()]);
  const entries=[];
  for(const id of ids){
    const publicTitle=live.get(id)||published.get(id);
    if(publicTitle&&followed.has(id)&&followed.get(id)!==publicTitle){
      followed.set(id,publicTitle);
    }
    if(channelFilter==='mine'&&!mine.has(id)||channelFilter==='following'&&!followed.has(id)||
      channelFilter==='onAir'&&!live.has(id))continue;
    const room={id,cloud:cloud.has(id),photo:photos.get(id),title:mine.get(id)||publicTitle||followed.get(id),local:mine.has(id),listed:listed.has(id)};
    if(matchesTitle(room,terms))entries.push(room);
  }
  const key=JSON.stringify([channelLimit,entries,[...live.keys()],[...published.keys()],[...followed],catalogState,phase,channelFilter,terms,auto.checked,scanning,offline]);
  if(catalogKey===key&&!reset)return;
  catalogKey=key;
  if(reset)catalog.scrollTop=0;
  const focus=document.activeElement,focused=focus?.closest('.tl-channel')?.dataset.room;
  const action=focus?.dataset.action;

  const browse=$('tlBrowse'),status=$('tlChannelStatus');
  browse.hidden=offline||channelFilter==='mine'||(auto.checked&&scanning&&phase!=='error'&&catalogState!=='error');
  if(!browse.hidden){
    browse.textContent=auto.checked?'تحديث القنوات':'استكشاف البث المباشر';
    browse.prepend(icon(auto.checked?'repeat':'radio'));
  }
  const hint=channelStatus(entries.length,terms,offline);
  status.textContent=!auto.checked&&!browse.hidden?(hint?hint+' ':'')+directoryNotice:hint;
  status.hidden=!status.textContent;
  $('tlInbox').hidden=own.length===0;
  status.parentElement.hidden=status.hidden&&browse.hidden&&$('tlInbox').hidden;
  // Keep buttons and focus alive across directory heartbeats. Replace
  // only rows whose contents or permissions changed, never the whole list.
  moreChannels.hidden=entries.length<=channelLimit;
  const oldRows=new Map(Array.from(list.children,n=>[n.dataset.room,n]));
  let anchor=list.firstElementChild;
  for(const room of entries.slice(0,channelLimit)){
    const onAir=live.has(room.id);
    const stamp=JSON.stringify([room.title,room.cloud,room.photo,room.local,room.listed,onAir,liveKnown,
      published.has(room.id),followed.has(room.id),offline,publishing.has(room.id)]);
    const prev=oldRows.get(room.id);
    oldRows.delete(room.id);
    if(prev&&prev.tlStamp===stamp){
      if(prev!==anchor)list.insertBefore(prev,anchor);
      anchor=prev.nextElementSibling;
      continue;
    }
    const card=el('article','tl-channel'),badge=el('span','tl-monogram');
    card.dataset.room=room.id;badge.setAttribute('aria-hidden','true');
    card.classList.toggle('tl-on-air',onAir);
    card.classList.toggle('tl-owner',room.local);
    const shortName=room.title.replace(/[\p{M}ـ]/gu,'').trim().replace(/^(?:حلقة|قناة)\s+/u,'').replace(/^ال(?=\p{L})/u,'');
    badge.textContent=shortName.match(/[\p{L}\p{N}]/u)?.[0]||'ت';
    if(room.photo)channelPicture(badge,room.id,room.photo);
    badge.style.setProperty('--tl-hue',String(150+parseInt(room.id.slice(-2),16)%33));
    const name=el('div','tl-channel-name'),title=el('h2');title.append(el('bdi','',room.title));
    const state=room.local?'قناتك':published.has(room.id)?'قناة عامة':'محفوظة في المتابعات';
    name.append(title,onAir?liveLabel(room.local?'قناتك · مباشر الآن':'مباشر الآن'):el('small','',liveKnown?state+' · لا يوجد بث عام الآن':state));
    const row=el('div','tl-row');row.append(badge,name);
    const actions=el('div','tl-buttons');
    if(room.local){
      actions.append(button('tl-watch tl-manage','إدارة القناة','sliders',()=>openForm(true,room.id)),room.cloud?
        button('tl-local','مشاركة','share',()=>shareChannel(room)):ownerListingButton(room));
    }else if(onAir){
      row.append(titled(button('tl-share','','share',()=>shareChannel(room)),'مشاركة قناة '+room.title));
      actions.append(button('tl-watch','طلب الانضمام','headphones',()=>{
        if(navigator.onLine&&publicRooms.some(item=>item.id===room.id))openForm(false,room.id);
      }),followButton(room));
    }else{
      row.append(followButton(room));
      if(published.has(room.id))actions.append(button('tlAsk tl-local','طلب الانضمام','headphones',()=>roomInbox.ask(room)));
    }
    card.append(row);
    if(actions.childElementCount)card.append(actions);
    for(const control of card.querySelectorAll('button')){
      control.dataset.action=control.classList[0];
    }
    card.tlStamp=stamp;
    if(prev===anchor)anchor=prev.nextElementSibling;
    prev?.remove();
    list.insertBefore(card,anchor);
  }
  for(const obsolete of oldRows.values())obsolete.remove();
  if(focused){
    const card=Array.from(list.children).find(n=>n.dataset.room===focused);
    const equivalent=card&&Array.from(card.querySelectorAll('button')).find(b=>b.dataset.action===action&&!b.hidden);
    (equivalent||card?.querySelector('button:not([hidden])')||one('.tl-filters [aria-pressed=true]')).focus({preventScroll:true});
  }
}
function notifyReturning(rooms){
  const currentIds=new Set(rooms.map(r=>r.id));
  if(lastPublished){
    const started=rooms.find(r=>followed.has(r.id)&&!lastPublished.has(r.id));
    if(started&&!document.hidden&&!feed.hidden)message('بدأ بث «'+started.title+'»');
  }
  lastPublished=currentIds;
}
for(const [id,mode] of [['tlEvery','every'],['tlFollowing','following'],['tlOnAir','onAir'],['tlMine','mine']]){
  $(id).onclick=()=>{
    if(mode==='mine'&&!tilawaAccess.canHost())return;
    channelFilter=mode;
    for(const b of document.querySelectorAll('.tl-filters button'))b.setAttribute('aria-pressed',String(b.id===id));
    render(true);
  };
}
$('tlNewChannel').onclick=()=>openForm(true,'',true);
$('tlBrowse').onclick=()=>discover();
