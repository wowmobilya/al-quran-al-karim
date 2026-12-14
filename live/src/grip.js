// One pointer controls the local split or zoom. No writes to the room,
// tracker, or storage while dragging. A tap restores automatic sizing.
function bindGrip(node, label, read, apply, reset, commit) {
  let drag=null, frame=0, blockClick=false;
  node.tabIndex=0;
  node.setAttribute('role','slider');
  node.setAttribute('aria-orientation','vertical');
  node.setAttribute('aria-label',label);
  node.title='اسحب لأعلى للتكبير أو لأسفل للتصغير، واضغط لاستعادة الحجم التلقائي';
  node.setAttribute('aria-description',node.title);
  function update(){
    const state=read();
    if(!state)return;
    const {min,max,value}=state;
    node.setAttribute('aria-valuemin',min);
    node.setAttribute('aria-valuemax',max);
    node.setAttribute('aria-valuenow',value);
    node.setAttribute('aria-valuetext',num(value)+'٪');
    node.dataset.value=num(value)+'٪';
  }
  function draw(){
    frame=0;
    if(!drag||!drag.moved)return;
    const {min,max,next}=drag;
    apply(Math.max(min,Math.min(max,next)));
    update();
  }
  function finish(event){
    if(!drag||event?.pointerId!=null&&event.pointerId!==drag.id)return;
    if(frame){cancelAnimationFrame(frame);draw()}
    const {moved,id}=drag;
    drag=null;
    node.classList.remove('tl-dragging');
    if(node.hasPointerCapture(id))node.releasePointerCapture(id);
    blockClick=moved||event?.type!=='pointerup';
    if(moved)commit();
  }
  function move(ev){
    if(!drag||ev.pointerId!==drag.id)return;
    const dy=drag.y-ev.clientY;
    if(!drag.moved&&Math.abs(dy)<4)return;
    drag.moved=true;
    node.classList.add('tl-dragging');
    // Reset the origin on hitting a limit so reversing is immediate.
    const target=drag.value+dy*drag.rate;
    drag.next=Math.max(drag.min,Math.min(drag.max,target));
    if(target!==drag.next){drag.y=ev.clientY;drag.value=drag.next}
    if(!frame)frame=requestAnimationFrame(draw);
  }
  node.addEventListener('pointerdown',ev=>{
    if(drag||!ev.isPrimary||ev.button!==0)return;
    const state=read(ev);
    if(!state)return;
    node.setPointerCapture(ev.pointerId);
    drag={...state,id:ev.pointerId,y:ev.clientY,moved:false};
  });
  node.addEventListener('pointermove',move);
  node.addEventListener('pointerup',ev=>{move(ev);finish(ev)});
  node.addEventListener('pointercancel',finish);
  node.addEventListener('lostpointercapture',finish);
  // Touch browsers hit-test the follow-up click after pointerup. Only
  // change layout on click so a peer underneath cannot receive that tap.
  node.addEventListener('click',ev=>{
    ev.stopPropagation();
    if(!blockClick||ev.detail===0){reset();update()}
    blockClick=false;
  });
  node.addEventListener('keydown',ev=>{
    if(drag||ev.altKey||ev.ctrlKey||ev.metaKey)return;
    const state=read();
    if(!state)return;
    const {min,max,value}=state;
    const next={ArrowUp:value+5,ArrowRight:value+5,ArrowDown:value-5,ArrowLeft:value-5,
      PageUp:value+15,PageDown:value-15,Home:min,End:max}[ev.key];
    if(next!==undefined){apply(Math.max(min,Math.min(max,next)));commit()}
    else if(ev.key==='Enter'||ev.key===' ')reset();
    else return;
    ev.preventDefault();update();
  });
  window.addEventListener('blur',finish);
  window.addEventListener('pagehide',finish);
  return {finish,update};
}

function roomGrip(stage,upper,card,title,workspace,keepWord){
  const storedKey='tilawa.split.v1';
  const slot=el('div','tl-slot'),handle=el('div','tl-grip');
  handle.id='lessonGrip';handle.hidden=true;
  card.id='lessonMushaf';
  handle.setAttribute('aria-controls',card.id);
  title.replaceWith(slot);slot.append(title,handle);
  const guide=el('details','tl-room-guide');
  guide.append(el('summary',null,'كيف أضبط الحلقة على جهازي؟'),
    el('p',null,'اسحب عنوان السورة لأعلى أو لأسفل لتغيير مساحة المصحف. المسه مرّة لإعادة الضبط. قرّب إصبعين على الآيات أو باعد بينهما لتغيير حجم الخط.'),
    el('p',null,'اضغط السهم في الأعلى لطيّ الأدوات وتكبير دوائر الطلاب على جهازك فقط. يمكنك طلب التلاوة أو قبول الطلب والأدوات مطويّة. اضغط السهم مرّة أخرى لإظهارها.'),
    el('p',null,'يختار المعلّم القارئ من الحضور، ويشغّل الطالب ميكروفونه بنفسه. للتشجيع والنقاط افتح قائمة الحضور.'));
  workspace.querySelector('#lessonSizesPanel').append(guide);
  let saved={},lastMode='',bounds=null;
  try{
    const data=JSON.parse(localStorage.getItem(storedKey));
    for(const k of ['page','verse','gallery'])if(Number.isFinite(data?.[k])&&data[k]>=0&&data[k]<=100)saved[k]=data[k];
  }catch{}
  const save=()=>{try{localStorage.setItem(storedKey,JSON.stringify(saved))}catch{}};
  const mode=()=>!workspace.classList.contains('ls-reading')?'verse':
    workspace.classList.contains('ls-quiet')?'gallery':'page';
  function clear(){
    upper.style.removeProperty('--rack');
    card.style.removeProperty('--tl-verse-size');
    card.classList.remove('tl-manual');
  }
  function measure(){
    const h=stage.clientHeight;
    const page=lastMode!=='verse';
    const header=upper.querySelector('.ls-top').offsetHeight;
    const seats=Math.max(1,Number(upper.dataset.seats)||1);
    upper.querySelector('.ls-peers').style.setProperty('--slots',seats);
    const multiple=seats>3;
    const tools=upper.querySelector('.ls-rail').offsetHeight;
    const margins=getComputedStyle(card);
    const room=h-parseFloat(margins.marginBottom)-parseFloat(margins.marginTop);
    const min=page?148:118;
    // Protect both the verse controls and the real participant toolbar.
    const reserve=page?Math.max(multiple?(lastMode==='gallery'?106:136):78,tools+6):Math.min(260,Math.max(136,h*.33));
    const max=Math.floor(room-header-reserve);
    bounds={room,min,max};
    const sideBySide=lastMode==='gallery'&&getComputedStyle(stage).flexDirection==='row';
    handle.hidden=sideBySide||max-min<14;
    if(lastMode==='gallery'){
      const rows=multiple&&!(h<410&&upper.clientWidth>=seats*59)?2:1,cols=Math.ceil(seats/rows);
      upper.style.setProperty('--tl-cols',cols);
      upper.style.setProperty('--tl-rows',rows);
      const ideal=rows*Math.min((upper.clientWidth-12)/cols,Math.max(132,h*.27));
      const rack=Math.max(rows===2?106:68,Math.min(ideal,h*(multiple ? .43 : .31),room-header-min));
      upper.style.setProperty('--rack',(sideBySide?Math.max(0,h-header):rack)+'px');
    }
  }
  function read(){
    if(!bounds)return null;
    const {room,min,max}=bounds;
    const value=Math.round(100*card.offsetHeight/room);
    return {min:Math.min(value,Math.floor(100*min/room)),max:Math.max(value,Math.ceil(100*max/room)),value,rate:100/room};
  }
  function apply(percent){
    const {room,min,max}=bounds;
    const height=Math.min(max,Math.max(min,room*percent/100));
    if(lastMode!=='verse'){
      upper.style.setProperty('--rack','calc('+ (room-height).toFixed(2)+'px - var(--header))');
    }else{
      card.style.setProperty('--tl-verse-size',height.toFixed(2)+'px');
      card.classList.add('tl-manual');
    }
    keepWord();
  }
  function reset(){
    delete saved[mode()];save();clear();measure();keepWord();
  }
  const grip=bindGrip(handle,'مساحة المصحف',read,apply,reset,()=>{
    saved[lastMode]=Math.max(0,Math.min(100,read().value));save();
  });
  const tools=upper.querySelector('#lessonClean');
  function refresh(){
    grip.finish();
    clear();lastMode=mode();
    tools.setAttribute('aria-description',workspace.classList.contains('ls-quiet')
      ?'إعادة أدوات الحلقة والدردشة':'طيّ الأدوات وتوسيع صور المشاركين');
    if(!stage.clientHeight||card.hidden)return;
    measure();
    if(handle.hidden){keepWord();return}
    if(saved[lastMode]!=null)apply(saved[lastMode]);
    else keepWord();
    grip.update();
  }
  let pending=0;
  function schedule(){
    if(!pending)pending=requestAnimationFrame(()=>{pending=0;refresh()});
  }
  if(window.ResizeObserver)new ResizeObserver(schedule).observe(stage);
  else window.addEventListener('resize',schedule);
  // An identical attribute can be re-sent on every verse or peer update.
  // Do not interrupt the finger or clear styles when nothing has changed.
  const observer=new MutationObserver(changes=>{
    if(changes.some(c=>c.oldValue!==c.target.getAttribute(c.attributeName)))schedule();
  });
  const watch=(node,attributeFilter)=>observer.observe(node,{attributeFilter,attributeOldValue:true});
  watch(upper,['data-seats']);
  watch(card,['hidden']);
  watch(workspace,['class','data-host','data-circle-step','hidden']);
  schedule();
  return {reset};
}
