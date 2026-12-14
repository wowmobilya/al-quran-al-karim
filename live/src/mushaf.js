// Each QPC line stores its cell count, including ayah numbers. Negative
// counts centre the line. All displayed words come from the checked local Q.
const sheetNumber=value=>String(value).replace(/[0-9]/g,n=>'٠١٢٣٤٥٦٧٨٩'[n]);
function practiceWord(s,a,position,text){
  const button=el('button','tl-word',text);
  button.type='button';
  button.dataset.index=position;button.dataset.ref=s+':'+a;
  button.setAttribute('aria-label','ابدأ من كلمة '+text);
  return button;
}
function buildSheet(page){
  const cells=[],result=document.createDocumentFragment(),start=[];
  for(const {surah:s,ayah:a} of H.pageVerses(page)){
    let previous=null,basmala='';
    for(const part of parts(Q[s-1].ayahs[a-1],s,a)){
      if(!part.ayah){basmala+=part.text;continue}
      if(!part.word){
        if(previous&&part.text.trim())previous.append(' ',part.text);
        else if(!previous&&basmala)basmala+=part.text;
        continue;
      }
      const glyph=practiceWord(s,a,part.position,part.text);
      if(!previous&&a===1)start.push({s,basmala:basmala.trim()});
      cells.push(glyph);previous=glyph;
    }
    const marker=el('span','tl-verse-end',sheetNumber(a));
    marker.setAttribute('aria-label','الآية '+num(a));cells.push(marker);
  }
  let at=0;
  for(const spec of madinah[page-1].slice(2)){
    if(typeof spec==='string'&&spec.startsWith('s')){
      // A heading may be the final line on the preceding page.
      result.append(el('strong','tl-heading','سورة '+Q[Number(spec.slice(1))-1].name.replace(/^سورة\s*/,'')));
    }else if(spec==='b'){
      const s=Number(cells[at].dataset.ref.split(':')[0]);
      const line=start.find(item=>item.s===s)?.basmala;
      if(!line||s===1||s===9)throw Error('Missing basmala on page '+page);
      result.append(el('div','tl-bismillah',line));
    }else{
      const line=el('div',spec<0?'tl-row tl-centred':'tl-row');
      const run=el('div','tl-run');
      const n=Math.abs(spec);
      run.append(...cells.slice(at,at+n));at+=n;
      line.append(run);result.append(line);
    }
  }
  if(at!==cells.length)throw Error('Madinah layout mismatch '+page);
  return result;
}

// A single layout read per row when the page, font or viewport changes.
// Never rebuild a page, fetch a font or measure every line on each word.
function fitSheet(){
  if(!fullSheet||!checkRoom.open||passage.classList.contains('tl-reflow'))return;
  const rows=[...passage.querySelectorAll('.tl-run')];
  const widths=rows.map(run=>run.parentElement.clientWidth/Math.max(1,run.offsetWidth));
  rows.forEach((run,i)=>run.style.transform=widths[i]<1?'scaleX('+widths[i]+')':'');
}
function turnLeaf(box,page){
  const previous=Number(box.dataset.leaf);
  box.dataset.leaf=String(page);
  box.getAnimations?.().forEach(effect=>effect.cancel());
  if(!box.animate||reduced())return;
  const dir=page<previous?-1:1;
  return box.animate([
    {transform:'perspective(1000px) translateX('+(-10*dir)+'px) rotateY('+(dir*4)+'deg)',opacity:.81},
    {transform:'perspective(1000px) translateX(0) rotateY(0)',opacity:1}
  ],{duration:215,easing:'cubic-bezier(.18,.75,.2,1)'});
}
let fitFrame=0;
function scheduleFit(){
  if(!checkRoom.open||fitFrame)return;
  fitFrame=requestAnimationFrame(()=>{
    fitFrame=0;
    fitSheet();
    if(checkRoom.open)revealPracticeWord(checkWord);
  });
}
function renderSheet(page){
  const content=buffered?.page===page?buffered.content:buildSheet(page);
  buffered=null;
  passage.classList.toggle('tl-opening',page<=2);
  passage.replaceChildren(content);passage.scrollTop=0;currentSheet=page;
  sheetChoice.value=String(page);
  $('tlPagePrev').disabled=page===1;$('tlPageNext').disabled=page===604;
  passage.setAttribute('aria-label','صفحة '+num(page));
  fitSheet();
  pageTurn=turnLeaf(passage,page);
  if(page<604){
    clearTimeout(warmPage);
    warmPage=setTimeout(()=>{
      if(checkRoom.open&&fullSheet&&page===currentSheet)buffered={page:page+1,content:buildSheet(page+1)};
    },180);
  }
}
function resetSheet(){
  clearTimeout(warmPage);cancelAnimationFrame(fitFrame);fitFrame=0;
  pageTurn?.cancel();pageTurn=null;buffered=null;currentSheet=0;
  passage.classList.remove('tl-opening');
  passage.removeAttribute('aria-label');
}
function openSheet(page){
  if(!Number.isInteger(page)||page<1||page>604)return;
  const {surah,ayah}=H.pageVerses(page)[0];
  selectPractice(surah,ayah);pointCheck();
}
function setPracticeView(page){
  fullSheet=page;
  if(fullSheet&&!sheetChoice.length)sheetChoice.replaceChildren(...madinah.map((_,p)=>new Option('صفحة '+sheetNumber(p+1)+' من ٦٠٤',p+1)));
  checkRoom.classList.toggle('tl-full',fullSheet);
  $('tlPager').hidden=!fullSheet;
  $('tlMode').setAttribute('aria-pressed',String(fullSheet));
  $('tlMode').querySelector('span').textContent=fullSheet?'آية مكبّرة':'المصحف';
  $('tlMode').setAttribute('aria-label',fullSheet?'عرض آية مكبّرة':'عرض صفحة المصحف');
}
// Keep the native list and add direct entry, including on Arabic keypads.
function setupPageJump(){
  const pager=$('tlPager'),jump=el('button'),form=el('form'),input=el('input');
  const go=el('button','','انتقل'),cancel=el('button','','إلغاء');
  jump.id='tlJump';jump.type=cancel.type='button';
  jump.title='اكتب رقم الصفحة';jump.setAttribute('aria-label',jump.title);
  jump.innerHTML='<svg class="icon" aria-hidden="true"><use href="#i-pen"/></svg>';
  sheetChoice.after(jump);
  form.id='tlJumpForm';form.hidden=true;
  input.inputMode='numeric';input.enterKeyHint='go';input.autocomplete='off';
  input.setAttribute('aria-label','رقم الصفحة من ١ إلى ٦٠٤');input.placeholder='١ – ٦٠٤';
  form.append(input,go,cancel);pager.after(form);
  function end(focus=true){
    if(form.hidden)return;
    form.hidden=true;pager.hidden=!fullSheet;
    if(focus&&fullSheet)jump.focus({preventScroll:true});
  }
  jump.onclick=()=>{
    pager.hidden=true;form.hidden=false;
    input.setCustomValidity('');input.value=sheetNumber(currentSheet);input.focus();input.select();
  };
  cancel.onclick=()=>end();
  input.oninput=()=>input.setCustomValidity('');
  form.onsubmit=event=>{
    event.preventDefault();
    const value=input.value.trim().replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)%16));
    const page=Number(value);
    if(!/^\d{1,3}$/.test(value)||page<1||page>604){
      input.setCustomValidity('أدخل رقم صفحة من ١ إلى ٦٠٤');input.reportValidity();input.select();return;
    }
    end();
    if(page!==currentSheet)openSheet(page);
  };
  checkRoom.addEventListener('cancel',event=>{
    if(!form.hidden){event.preventDefault();end()}
  });
  checkRoom.addEventListener('close',()=>end(false));
  return ()=>end(false);
}
function setupPages(){
  const dismissJump=setupPageJump();
  $('tlMode').onclick=()=>{
    dismissJump();
    setPracticeView(!fullSheet);
    const at=Number(checkWord?.dataset.index)||0;
    resetSheet();checkPosition='';
    showRehearsal(+surahSelect.value,+ayahSelect.value,at);
  };
  $('tlPagePrev').onclick=()=>openSheet(currentSheet-1);
  $('tlPageNext').onclick=()=>openSheet(currentSheet+1);
  sheetChoice.onchange=()=>openSheet(Number(sheetChoice.value));
  if(window.ResizeObserver)new ResizeObserver(scheduleFit).observe(passage);
  else window.addEventListener('resize',scheduleFit);
  document.fonts?.addEventListener('loadingdone',scheduleFit);
}

// Keep the selected word (or the word between the fingers) in view.
// Reflow only above printed-page size to avoid squeezing wider glyphs.
function setupPracticeZoom(){
  const control=$('tlZoom');
  const stored=Number(pref('practiceZoom'));
  let zoom=100,pinch=null,frame=0,suppressUntil=0;
  const persist=()=>storePref('practiceZoom',String(zoom));
  function resize(value){
    const next=Math.round(Math.max(80,Math.min(200,value)));
    if(next===zoom)return;
    const area=passage.getBoundingClientRect();
    const focus=pinch?.word||checkWord;
    const anchor=focus?.isConnected?focus.getBoundingClientRect():null;
    const visible=anchor&&anchor.bottom>=area.top&&anchor.top<=area.bottom;
    const ratio=passage.scrollTop/Math.max(1,passage.scrollHeight-passage.clientHeight);
    zoom=next;
    passage.style.setProperty('--tl-zoom',String(zoom/100));
    passage.classList.toggle('tl-reflow',zoom>100);
    fitSheet();
    if(visible){
      const after=focus.getBoundingClientRect(),box=passage.getBoundingClientRect();
      const offset=Math.max(0,Math.min(box.height-after.height-6,anchor.top-area.top));
      passage.scrollTop+=after.top-box.top-offset;
    }else passage.scrollTop=ratio*(passage.scrollHeight-passage.clientHeight);
    grip.update();
  }
  const grip=bindGrip(control,'حجم خط المصحف',ev=>({
    value:zoom,min:80,max:200,rate:Math.max(.6,100/Math.max(64,(ev?.clientY||180)-12))
  }),
    resize,()=>{resize(100);persist()},persist);
  grip.update();
  if(Number.isInteger(stored)&&stored>=80&&stored<=200)resize(stored);
  function span([a,b]){return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)}
  function draw(){
    frame=0;
    if(pinch)resize(pinch.next);
  }
  function end(){
    if(!pinch)return;
    if(frame){cancelAnimationFrame(frame);draw()}
    pinch=null;suppressUntil=performance.now()+350;
    passage.classList.remove('tl-pinching');
    persist();
  }
  passage.addEventListener('touchstart',event=>{
    if(event.touches.length!==2){end();return}
    const [a,b]=event.touches;
    if(!passage.contains(a.target)||!passage.contains(b.target))return;
    const distance=span(event.touches);
    if(distance<12)return;
    if(event.cancelable)event.preventDefault();
    grip.finish();
    const center=document.elementFromPoint((a.clientX+b.clientX)/2,(a.clientY+b.clientY)/2);
    const word=center?.closest('.tl-word')||a.target.closest?.('.tl-word');
    pinch={distance,start:zoom,next:zoom,word};
    passage.classList.add('tl-pinching');
  },{passive:false});
  passage.addEventListener('touchmove',event=>{
    if(!pinch||event.touches.length!==2)return;
    if(event.cancelable)event.preventDefault();
    pinch.next=pinch.start*span(event.touches)/pinch.distance;
    if(!frame)frame=requestAnimationFrame(draw);
  },{passive:false});
  for(const n of ['touchend','touchcancel'])passage.addEventListener(n,end,{passive:true});
  function release(){grip.finish();end()}
  checkRoom.addEventListener('close',release);
  window.addEventListener('blur',release);
  window.addEventListener('pagehide',release);
  return ev=>ev.detail!==0&&(pinch||performance.now()<suppressUntil);
}
