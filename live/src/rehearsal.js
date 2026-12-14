// A private pre-broadcast check: no directory, peer, recording or upload.
const checkRoom=$('tlCheck');
const surahSelect=$('tlCheckSurah'),ayahSelect=$('tlCheckAyah'),passage=$('tlPassage');
const checkStatus=$('tlCheckStatus'),checkStart=$('tlCheckStart'),checkClose=$('tlCheckClose');
let checkStream=null,checkRev=0,checkWord=null,checkPosition='',checkAnchor=0;
const sheetChoice=$('tlSheet');
let fullSheet=false,currentSheet=0,buffered=null,pageTurn=null,warmPage=0;
// Keep one local reading reference, never a stream or a listening preference.
// Periodic writes keep synchronous storage off the per-word paint path.
let bookmark=null,bookmarkTimer=0;
function readBookmark(){
  if(bookmark)return bookmark;
  try{
    const {s,a,word,page}=JSON.parse(pref('practicePosition'));
    if(![s,a,word].every(Number.isInteger)||s<1||s>Q.length||a<1||a>Q[s-1].ayahs.length)return;
    const valid=!word||parts(Q[s-1].ayahs[a-1],s,a).some(part=>part.word&&part.ayah&&part.position===word);
    return {s,a,word:valid?word:0,page:page===true};
  }catch{}
}
function saveBookmark(){
  clearTimeout(bookmarkTimer);bookmarkTimer=0;
  if(bookmark)storePref('practicePosition',JSON.stringify(bookmark));
}
function selectPractice(s,a){
  if(surahSelect.value!==String(s)){surahSelect.value=String(s);fillAyahs(s)}
  ayahSelect.value=String(a);
}
function fillAyahs(s){
  ayahSelect.replaceChildren(...Q[s-1].ayahs.map((_,i)=>new Option('آية '+num(i+1),String(i+1))));
}
function showRehearsal(s,a,word=0){
  if(!checkRoom.open)return false;
  const key=s+':'+a;
  if(checkPosition!==key){
    selectPractice(s,a);
    if(fullSheet){
      const page=H.pageFor(s,a);
      if(page!==currentSheet){
        renderSheet(page);
        if(practiceMasked)maskPracticeWords();
      }
    }else{
      const frag=document.createDocumentFragment();
      for(const part of parts(Q[s-1].ayahs[a-1],s,a)){
        if(part.word&&part.ayah)frag.append(practiceWord(s,a,part.position,part.text));
        else frag.append(document.createTextNode(part.text));
      }
      passage.replaceChildren(frag);passage.scrollTop=0;
      if(practiceMasked)maskPracticeWords();
    }
    checkPosition=key;
  }
  if(checkWord){
    checkWord.classList.remove('tl-lit');checkWord.removeAttribute('aria-current');
  }
  checkWord=word?passage.querySelector('[data-ref="'+key+'"][data-index="'+word+'"]'):null;
  if(checkWord){
    checkWord.classList.add('tl-lit');checkWord.setAttribute('aria-current','true');
  }
  checkAnchor=Number(checkWord?.dataset.index)||0;
  bookmark={s,a,word:checkAnchor,page:fullSheet};
  if(!bookmarkTimer)bookmarkTimer=setTimeout(saveBookmark,900);
  revealPracticeWord(checkWord||(fullSheet&&passage.querySelector('[data-ref="'+key+'"]')));
  return true;
}
function revealPracticeWord(target){
  if(!target||passage.classList.contains('tl-pinching'))return;
  const box=target.getBoundingClientRect(),area=passage.getBoundingClientRect();
  if(box.top<area.top+6||box.bottom>area.bottom-6)passage.scrollTop+=box.top-area.top-area.height*.32;
}
const rehearsal=lessonTracker(checkStatus,showRehearsal,()=>{},()=>false);
function stopCheck(text=''){
  checkRev++;checkRoom.classList.remove('tl-listening');
  rehearsal.reset();
  checkStream?.getTracks().forEach(t=>t.stop());checkStream=null;
  checkStart.disabled=false;checkStart.replaceChildren(icon('mic'),'تشغيل الميكروفون للتجربة');
  if(text)checkStatus.textContent=text;
}
const watchCheck=new MutationObserver(()=>{
  if(checkStream&&rehearsal.button.dataset.state==='off')stopCheck(checkStatus.textContent||'توقّف الميكروفون.');
});
watchCheck.observe(rehearsal.button,{attributes:true,attributeFilter:['data-state']});
// Start at the tapped word, not one word later. If recognition is
// active, setReference also invalidates queued text and old audio.
function pointCheck(anchor=0){
  const s=Number(surahSelect.value),a=Number(ayahSelect.value);
  checkAnchor=Number.isInteger(anchor)?anchor:0;
  rehearsal.setReference(s,a,true,Math.max(0,checkAnchor-1));showRehearsal(s,a,checkAnchor);
  if(checkStream)checkStatus.textContent='';
  else checkStatus.textContent=practiceHint();
}
passage.onclick=event=>{
  if(ignoreZoomTap(event))return;
  const choice=event.target.closest('button[data-index]');
  if(!choice)return;
  if(practiceMasked)togglePracticeWord(choice);
  selectPractice(...choice.dataset.ref.split(':').map(Number));
  pointCheck(Number(choice.dataset.index));
};
function openCheck(){
  if(checkRoom.open||feed.hidden&&(pane.hidden||openLesson.layer()))return;
  if(settings.open)settings.close();
  enterPractice();
  stopScan();feed.hidden=true;
  checkRoom.showModal();
  if(!surahSelect.length){
    Q.forEach((s,i)=>surahSelect.add(new Option(num(i+1)+' · '+s.name,i+1)));
    fillAyahs(1);
  }
  const last=readBookmark();
  if(last){selectPractice(last.s,last.a);setPracticeView(last.page)}
  pointCheck(last?.word||0);
}
surahSelect.onchange=()=>{fillAyahs(Number(surahSelect.value));pointCheck()};
ayahSelect.onchange=()=>pointCheck();
checkClose.onclick=()=>checkRoom.close();
checkRoom.addEventListener('close',()=>{
  saveBookmark();stopCheck();resetSheet();checkPosition='';checkWord=null;passage.replaceChildren();
  if(pane.hidden)showFeed();
});
checkStart.onclick=async()=>{
  if(checkStream){stopCheck('توقّف الميكروفون.');return}
  if(!bundled&&!voicePackReady){showPackHelp();return}
  if(!bundled&&!navigator.serviceWorker?.controller){
    checkStatus.textContent='أعد فتح التطبيق لتفعيل التتبّع. يمكنك القراءة الآن.';return;
  }
  if(!navigator.mediaDevices?.getUserMedia){checkStatus.textContent='لا يتوفّر الميكروفون في هذا المتصفّح.';return}
  const rev=++checkRev;
  checkStart.disabled=true;checkStatus.textContent='بانتظار إذن الميكروفون…';
  try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:H.micConstraints(),video:false});
    if(rev!==checkRev||!checkRoom.open||document.hidden){stream.getTracks().forEach(t=>t.stop());return}
    checkStream=stream;checkRoom.classList.add('tl-listening');
    stream.getAudioTracks()[0].addEventListener('ended',()=>{if(rev===checkRev)stopCheck('انقطع الميكروفون. يمكنك المحاولة مجددًا.')},{once:true});
    checkStart.replaceChildren(icon('stop'),'إيقاف الميكروفون');checkStart.disabled=false;
    pointCheck(checkAnchor);rehearsal.setStream(stream);rehearsal.toggle();
    if(rehearsal.button.dataset.state==='off')stopCheck(checkStatus.textContent);
  }catch{if(rev===checkRev)stopCheck('تعذّر تشغيل الميكروفون. راجع إذن الصوت وحاول مجددًا.')}
};
setupPages();
const ignoreZoomTap=setupPracticeZoom();
$('tlTry').onclick=openCheck;
function pausePractice(){
  if(!checkRoom.open)return;
  if(bookmarkTimer)saveBookmark();
  if(checkStream||checkStart.disabled)stopCheck('توقّف الميكروفون عند مغادرة التطبيق.');
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pausePractice()});
window.addEventListener('pagehide',pausePractice);
window.addEventListener('noor-native-pause',pausePractice);
