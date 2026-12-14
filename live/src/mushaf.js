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
  if(!fullSheet||!checkRoom.open)return;
  const rows=[...passage.querySelectorAll('.tl-run')];
  const widths=rows.map(run=>run.parentElement.clientWidth/Math.max(1,run.offsetWidth));
  rows.forEach((run,i)=>run.style.transform=widths[i]<1?'scaleX('+widths[i]+')':'');
}
let fitFrame=0;
function scheduleFit(){
  if(!fullSheet||!checkRoom.open||fitFrame)return;
  fitFrame=requestAnimationFrame(()=>{fitFrame=0;fitSheet()});
}
function renderSheet(page){
  const next=page>=currentSheet;
  const content=buffered?.page===page?buffered.content:buildSheet(page);
  buffered=null;
  passage.classList.toggle('tl-opening',page<=2);
  passage.replaceChildren(content);passage.scrollTop=0;currentSheet=page;
  sheetChoice.value=String(page);
  $('tlPagePrev').disabled=page===1;$('tlPageNext').disabled=page===604;
  passage.setAttribute('aria-label','صفحة '+num(page));
  fitSheet();
  pageTurn?.cancel();
  if(passage.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    pageTurn=passage.animate([{transform:'translateX('+(next?-9:9)+'px)',opacity:.78},
      {transform:'none',opacity:1}],{duration:190,easing:'cubic-bezier(.18,.75,.2,1)'});
  }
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
function setupPages(){
  $('tlMode').onclick=()=>{
    fullSheet=!fullSheet;
    if(!sheetChoice.length)sheetChoice.replaceChildren(...madinah.map((_,p)=>new Option('صفحة '+sheetNumber(p+1)+' من ٦٠٤',p+1)));
    checkRoom.classList.toggle('tl-full',fullSheet);
    $('tlPager').hidden=!fullSheet;
    $('tlMode').setAttribute('aria-pressed',String(fullSheet));
    $('tlMode').querySelector('span').textContent=fullSheet?'آية مكبّرة':'المصحف';
    $('tlMode').setAttribute('aria-label',fullSheet?'عرض آية مكبّرة':'عرض صفحة المصحف');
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
