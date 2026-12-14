// A saved teacher room is a durable channel. Only opt-in directory entries
// may be followed. Never add students, transient sessions or invitations.
const catalog=$('tlCatalog'),list=$('tlList'),followed=new Map();
let channelFilter='every',catalogKey='',lastPublished;
try{
  const stored=JSON.parse(pref('follow')||'[]');
  for(const item of stored.slice(0,200)){
    if(item&&/^d18f0[a-f0-9]{27}$/.test(item.id)&&classroomKeys.clean(item.title))followed.set(item.id,classroomKeys.clean(item.title));
  }
}catch{}
function follow(room){
  if(followed.has(room.id))followed.delete(room.id);
  else if(publicRooms.some(v=>v.id===room.id)){
    if(followed.size>=200){message('وصلت إلى حد المتابعة على هذا الجهاز.');return}
    followed.set(room.id,room.title);
  }
  const data=JSON.stringify(Array.from(followed,([id,title])=>({id,title})));
  storePref('follow',data);
  if(pref('follow')!==data)message('المتابعة متاحة لهذه الجلسة فقط.');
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
function renderChannels(terms,reset){
  const onAir=new Set(publicRooms.map(room=>room.id));
  const all=[...publicRooms,...Array.from(followed,([id,title])=>({id,title})).filter(v=>!onAir.has(v.id))];
  const entries=all.filter(v=>(channelFilter==='every'||(channelFilter==='onAir'?onAir.has(v.id):followed.has(v.id)))&&terms.every(w=>normalize(v.title).includes(w)));
  const key=JSON.stringify([entries,[...onAir],[...followed],phase,channelFilter,terms,auto.checked]);
  if(catalogKey===key&&!reset)return;
  catalogKey=key;
  if(reset)catalog.scrollTop=0;
  const focused=document.activeElement?.closest('.tl-channel')?.dataset.room;
  const frag=document.createDocumentFragment();
  let status=entries.length?'':'لا توجد قنوات مطابقة.';
  if(!terms.length){
    if(channelFilter==='following')status=entries.length?'محفوظة على هذا الجهاز.':'تابع قناة من القائمة لتجدها هنا بعد انتهاء البث.';
    else if(!auto.checked)status='تظهر القنوات التي يختار معلّموها نشرها. قد يظهر عنوان شبكتك لمُضيف الدليل.';
    else if(phase==='offline')status='أنت غير متصل. تبقى القنوات التي تتابعها محفوظة هنا.';
    else if(phase==='connecting')status='جارٍ تحديث القنوات…';
    else if(phase==='error')status='تعذّر تحديث دليل القنوات.';
    else if(!entries.length)status='لا توجد قنوات تبثّ علنًا الآن.';
    else status='تظهر القنوات العامة أثناء البث. تبقى القنوات التي تتابعها هنا.';
  }
  $('tlChannelStatus').textContent=status;
  if(channelFilter!=='following'&&(!auto.checked||phase==='error'||phase==='offline')){
    const enable=button('tl-action',auto.checked?'إعادة المحاولة':'عرض القنوات العامة','radio',()=>{auto.checked=true;consent()});
    frag.append(enable);
  }
  for(const room of entries){
    const live=onAir.has(room.id);
    const card=el('article','tl-channel'),badge=el('span','tl-monogram');
    card.dataset.room=room.id;badge.setAttribute('aria-hidden','true');
    badge.textContent=Array.from(room.title.replace(/^حلقة\s+|^قناة\s+/u,'').trim())[0]||'ت';
    badge.style.setProperty('--tl-hue',String(150+parseInt(room.id.slice(-2),16)%33));
    const name=el('div','tl-channel-name'),title=el('h2');title.append(el('bdi','',room.title));
    name.append(title,live?liveLabel('مباشر الآن'):el('small','','لا يوجد بث عام حاليًا'));
    const row=el('div','tl-row');row.append(badge,name);
    const actions=el('div','tl-buttons');
    if(live){
      row.append(titled(button('tl-share','','share',()=>shareChannel(room)),'مشاركة قناة '+room.title));
      actions.append(button('tl-watch','دخول الحلقة','headphones',()=>openForm(false,room.id)));
    }
    actions.append(followButton(room));card.append(row,actions);frag.append(card);
  }
  list.replaceChildren(frag);
  if(focused)Array.from(list.querySelectorAll('.tl-channel')).find(n=>n.dataset.room===focused)?.querySelector('.tl-follow')?.focus({preventScroll:true});
}
function notifyReturning(rooms){
  const currentIds=new Set(rooms.map(r=>r.id));
  if(lastPublished){
    const started=rooms.find(r=>followed.has(r.id)&&!lastPublished.has(r.id));
    if(started&&!document.hidden&&!feed.hidden)message('بدأ بث «'+started.title+'»');
  }
  lastPublished=currentIds;
}
for(const [id,mode] of [['tlEvery','every'],['tlFollowing','following'],['tlOnAir','onAir']]){
  $(id).onclick=()=>{
    channelFilter=mode;
    for(const b of document.querySelectorAll('.tl-filters button'))b.setAttribute('aria-pressed',String(b.id===id));
    render(true);
  };
}
$('tlNewChannel').onclick=()=>{
  openForm(true);
  const name=$('lessonRoomName');
  if(name){name.focus();name.placeholder='اسم قناتك للحفظ والعودة إليها'}
};