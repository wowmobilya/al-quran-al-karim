// Practice tools only hold references into the bundled Quran. Never save
// audio, the masked state or a preference to restart the microphone.
let practiceMasked=false;
function practiceHint(){
  if(practiceMasked)return 'المس كلمة لكشفها أو إخفائها. اختر «إظهار الكل» للعودة إلى النص.';
  return checkWord?'ابدأ من «'+checkWord.textContent+'» أو المس كلمة أخرى.':'المس كلمة لتحديد موضعك. لن يُبثّ صوتك أو يُسجّل.';
}
function setPracticeCover(word,covered){
  word.classList.toggle('tl-covered',covered);
  const label=practiceMasked?(covered?'كشف الكلمة '+num(+word.dataset.index):'إخفاء كلمة '+word.textContent):'ابدأ من كلمة '+word.textContent;
  word.setAttribute('aria-label',label);
}
function maskPracticeWords(){
  passage.querySelectorAll('.tl-word').forEach(word=>setPracticeCover(word,practiceMasked));
}
function togglePracticeWord(word){setPracticeCover(word,!word.classList.contains('tl-covered'))}
function setupPracticeTools(){
  const trigger=$('tlPracticeToggle'),panel=$('tlPracticeTools'),mask=$('tlMask'),reveal=$('tlReveal');
  const list=$('tlMarks'),note=$('tlMarksNote'),save=$('tlSaveMark');
  const key='practiceMarks',limit=100;
  function read(){
    const marks=new Map();
    try{
      const rows=JSON.parse(pref(key));
      if(Array.isArray(rows))for(const row of rows.slice(0,limit)){
        if(!Array.isArray(row)||row.length!==3||!row.every(Number.isInteger))continue;
        const [s,a,w]=row,text=Q[s-1]?.ayahs[a-1];
        if(!text||w<1||!parts(text,s,a).some(p=>p.word&&p.ayah&&p.position===w))continue;
        marks.set(row.join(':'),row);
      }
    }catch{}
    return marks;
  }
  function write(marks){
    const json=JSON.stringify([...marks.values()]);
    storePref(key,json);
    if(pref(key)===json)return true;
    note.textContent='تعذّر حفظ التغيير. تحقّق من مساحة التخزين وأذونات المتصفّح.';
    return false;
  }
  function setPanel(open,focus=true){
    if(open===!panel.hidden)return;
    panel.hidden=!open;passage.hidden=open;
    trigger.setAttribute('aria-expanded',String(open));
    if(open){
      render(read());panel.scrollTop=0;motion(panel,6);
    }else scheduleFit();
    if(focus)(open?mask:trigger).focus({preventScroll:true});
  }
  function setMask(on){
    practiceMasked=on;
    mask.setAttribute('aria-pressed',String(on));
    mask.querySelector('span').textContent=on?'إظهار الكلمات':'إخفاء الكلمات';
    mask.querySelector('use').setAttribute('href',on?'#i-view':'#i-view-off');
    $('tlCheckLabel').hidden=on;reveal.hidden=!on;maskPracticeWords();
    if(!checkStream&&!checkStart.disabled)checkStatus.textContent=practiceHint();
    setPanel(false,false);
    (on?reveal:trigger).focus({preventScroll:true});
  }
  function render(marks,message=''){
    list.replaceChildren();
    note.textContent=message||(marks.size?'اختر علامة للعودة إلى كلمتها.':'حدّد كلمة ثم احفظ موضعها هنا.');
    for(const [id,[s,a,w]] of [...marks].reverse()){
      const title=Q[s-1].name+' · الآية '+num(a)+' · الكلمة '+num(w);
      const row=el('li'),go=el('button','tl-mark-go',title),remove=el('button','tl-mark-remove','حذف');
      remove.setAttribute('aria-label','حذف علامة '+title);
      go.onclick=()=>{
        setPanel(false,false);selectPractice(s,a);pointCheck(w);
        checkWord?.focus({preventScroll:true});scheduleFit();
      };
      remove.onclick=()=>{
        const current=read(),index=[...list.children].indexOf(row);
        current.delete(id);
        if(!write(current))return;
        render(current,'حُذفت العلامة.');
        (list.children[Math.min(index,list.children.length-1)]?.firstChild||save).focus();
      };
      row.append(go,remove);list.append(row);
    }
  }
  save.onclick=()=>{
    const place=[+surahSelect.value,+ayahSelect.value,checkAnchor||1],id=place.join(':');
    const marks=read();
    if(marks.has(id)){render(marks,'هذا الموضع محفوظ.');return}
    if(marks.size>=limit){note.textContent='احذف علامة لإضافة موضع جديد.';return}
    marks.set(id,place);
    if(write(marks))render(marks,checkAnchor?'حُفظ موضع الكلمة.':'حُفظت بداية الآية.');
  };
  trigger.onclick=()=>{
    if(!$('tlJumpForm').hidden)$('tlJumpForm').querySelector('[type=button]').click();
    setPanel(panel.hidden);
  };
  mask.onclick=()=>setMask(!practiceMasked);
  reveal.onclick=()=>setMask(false);
  for(const control of [surahSelect,ayahSelect,sheetChoice,$('tlPagePrev'),$('tlPageNext'),$('tlJump'),$('tlMode')]){
    control.addEventListener(control.tagName==='SELECT'?'change':'click',()=>setPanel(false,false),true);
  }
  checkRoom.addEventListener('cancel',event=>{
    if(!panel.hidden){event.preventDefault();setPanel(false)}
  });
  checkRoom.addEventListener('close',()=>{
    setPanel(false,false);
    if(practiceMasked)setMask(false);
  });
  return read;
}
const readSavedMarks=setupPracticeTools();
