// A CTC model can complete an entire familiar verse before it is spoken.
// A fresh capture and a new inference may each support at most one step.
// A foreground phone call or audio-route change may suspend capture even
// while the track is live. Resume only this context, never a replacement
// track, and never drop the worker's enrolled-speaker gate.
let resumeTimer=null;
function stopRecovery(){
  clearTimeout(resumeTimer);resumeTimer=null;
  if(u)u.onstatechange=null;
}
function watchCapture(context,token,discardFraction){
  function changed(){
    if(token!==h||context!==u)return;
    if(context.state==='running'){
      clearTimeout(resumeTimer);resumeTimer=null;
      return;
    }
    if(!armed||document.hidden){D();return}
    if(!a?.enabled||a.readyState!=='live'){readerEnded();return}
    function failed(){
      if(token!==h||context!==u)return;
      P(false,'failed');
      E('انقطع صوت التتبّع. اضغط زرّ التتبّع للمحاولة مجددًا.');
    }
    if(context.state==='closed'){failed();return}
    // Never extend or restart an interrupted speaker sample without consent.
    if(phase==='enroll'){
      P(false,'failed');
      E('انقطع الصوت أثناء أخذ العيّنة. أعد تفعيل تمييز الصوت مع الطالب.');
      return;
    }
    if(resumeTimer!==null)return;
    // Invalidate in-flight results and do not splice two microphone windows.
    b++;clearCursor();forgetCut();discardFraction();
    C=null;A=L=0;S?.fill(0);
    const retry=resumeTimer=setTimeout(failed,4000);
    try{
      context.resume().then(()=>{
        if(resumeTimer===retry&&context.state==='running')changed();
      },()=>{if(resumeTimer===retry)failed()});
    }catch{failed()}
  }
  context.onstatechange=changed;
  changed();
}
// The microphone has already been downsampled to 16 kHz. Examine at most
// 800 ms in-place, with no FFT, network request or additional audio buffer.
// This is only a cheap exclusion test. A voice-like sound still has to pass
// the recognizer and text check, and (if armed) the separate speaker check.
function voiceCandidate(pcm,end,span=12800){
  let frames=0,peak=0;
  for(let stop=end;stop>=320&&stop>end-span;stop-=320){
    let mean=0,energy=0,diff=0,delta2=0,crossings=0,inner=0,bend=0;
    let a=pcm[stop-320],b=a;
    for(let j=stop-320;j<stop;j++){
      const v=pcm[j];
      if(!Number.isFinite(v))return false;
      peak=Math.max(peak,Math.abs(v));
      mean+=v;energy+=v*v;
      if(j>stop-320){
        diff+=(v-a)*(v-a);
        if((a>=0)!==(v>=0))crossings++;
      }
      if(j>stop-319){
        const d=v-2*a+b;
        inner+=a*a;bend+=d*a;delta2+=d*d;
      }
      b=a;a=v;
    }
    energy-=mean*mean/320;
    // Discard DC, inaudible frames, isolated taps, broadband hiss and
    // nearly sinusoidal tones. Natural vowels contain several harmonics.
    if(energy<320*.00038**2||diff<.00085*energy||diff>1.58*energy||crossings>111)continue;
    // The discrete second derivative of a single tone is proportional
    // to its centre sample, even for a non-integer number of cycles.
    if(bend*bend>=.985*delta2*inner)continue;
    frames++;
  }
  return peak>=.002&&frames>=3;
}
// Fraction of recognized words supported by a contiguous Quranic phrase.
// This is evidence from the text, not a calibrated classifier probability.
function supportedPhrase(hit,query){
  if(hit.count===1)return query.length<=2;
  if(hit.count>=query.length*.70)return true;
  // The last CTC word may be cut off. A strong opening can also survive
  // several unstable suffixes, but never a conversational preamble.
  const start=hit.anchor||hit.path[0];
  return !hit.gap&&start&&i.equalWord(start.forms,query[0])&&
    (hit.count>=3||hit.count===2&&(query.length===3||hit.verifiedPrefix));
}
let probe=null,paintTime=-Infinity,heardAt=-Infinity,observed=0,runLength=0;
let stalledAt=null,lastMismatch=0,waitingForReader=false,watchdogRetried=false;
function observeCapture(length){
  observed+=length;
  if(observed<512)return;
  observed=0;
  // Use a shorter window than the recognizer. Invalidate even a busy
  // worker's result when the reader has stopped or taken a breath.
  if(voiceCandidate(S,A,2880))heardAt=performance.now();
  else if(heardAt!==-Infinity){
    heardAt=-Infinity;probe=C=stalledAt=null;b++;
  }
}
function clearCursor(){
  probe=null;paintTime=heardAt=-Infinity;observed=runLength=0;
  waitingForReader=false;stalledAt=null;
}
// The voice detector tolerates consonants and short gaps. A completely
// quiet tail, however, must veto a result arriving just after a hard stop.
function audibleTail(){
  const length=Math.min(A,640);
  if(!length)return false;
  let sum=0,squares=0;
  for(let j=A-length;j<A;j++){sum+=S[j];squares+=S[j]*S[j]}
  return squares-sum*sum/length>=length*.00028**2;
}
function paintNext(next,token,position){
  const now=performance.now();
  // Allow brief catch-up after a long inference. Sustained rapid results
  // often repeat a predicted verse ending. Require a later fresh window
  // instead of letting a fast device outrun the recitation.
  const gap=now-paintTime;
  if(!next||token!==h||position!==b||document.hidden||gap<(runLength>=5?340:130))return;
  if(m&&(!a?.enabled||a.readyState!=='live'||a.muted||now-heardAt>(p?200:1150)||!audibleTail()))return;
  w=true;
  try{
    if(t(next.s,next.a,next.word)===false||token!==h||position!==b){clearCursor();return}
    y={s:next.s,a:next.a,word:next.word};
    runLength=gap>600?1:runLength+1;
    paintTime=performance.now();C=null;
    if(next.s!==1||next.a!==1)x=true;
    if(!waitingForReader)E('');
  }finally{w=false}
}
// Very short words must be confirmed in two successive acoustic windows.
// Never advance an ambiguous repeated token just because time passed.
function confirmSingle(query,ref){
  const {words,first}=vicinity(ref),cursor=first+(ref.word||0),next=words[cursor];
  const last=query.at(-1);
  if(!last||!next||!i.equalWord(next.forms,last)||words.slice(Math.max(0,cursor-3),cursor).some(w=>i.equalWord(w.forms,last))){
    probe=null;return null;
  }
  if(query.length>1&&(!ref.word||!i.equalWord(words[cursor-1].forms,query.at(-2)))){
    probe=null;return null;
  }
  const now=performance.now(),previous=probe;
  probe={next,at:now};
  if(previous?.next!==next||now-previous.at>1650)return null;
  probe=null;
  return {...next,count:1,path:[next],gap:false};
}
// An unstable suffix can hide a valid phrase at the cursor. Keep only
// the uninterrupted, locally unique part that begins AT the next word.
// No fuzzy substitutions, filling gaps, changing chapters or guessing on time.
function connectedPhrase(query,ref){
  if(query.length<2)return null;
  const {words,first}=vicinity(ref),start=first+(ref.word||0);
  const same=(pos,j)=>!!words[pos]&&i.equalWord(words[pos].forms,query[j]);
  let best=null;
  for(let j=0;j<query.length-1;j++){
    if(!same(start,j)||!same(start+1,j+1))continue;
    let count=2;
    while(j+count<query.length&&same(start+count,j+count))count++;
    // The same opening formula may have been heard just before a surah.
    if(ref.s!==1&&j===0&&opening.every((v,n)=>query[n]?.includes(v)))continue;
    // Include a verified preceding prefix in the support score, but do
    // not move back to paint it. This lets a rolling window confirm the
    // next word while the recognizer is still revising its ending.
    let before=0;
    while(before<j&&before<start&&same(start-before-1,j-before-1))before++;
    if(best&&best.count>=count+before)continue;
    if(count===2&&query[j][0].length+query[j+1][0].length<7)continue;
    if(words.some((_,pos)=>{
      if(pos===start||!same(pos,j))return false;
      for(let k=1;k<count;k++)if(!same(pos+k,j+k))return false;
      return true;
    }))continue;
    const path=words.slice(start,start+count);
    // Two locally unique complete words followed by all but one letter
    // of a long third word can establish the first word. The partial word
    // never enters the path or gets highlighted without a later exact match.
    const verifiedPrefix=j===0&&count===2&&query[2]?.some(part=>part.length>=4&&
      words[start+2]?.forms.some(form=>form.length===part.length+1&&form.startsWith(part)));
    best={...path.at(-1),count:count+before,anchor:words[start-before],path,verifiedPrefix,gap:false};
  }
  return best;
}
function uncertain(){
  if(waitingForReader)return;
  const now=performance.now();
  // Silence and repeats are normal between verses. Only signal uncertainty
  // after continued, unmatched speech, never on a timer during a pause.
  if(stalledAt===null||now-lastMismatch>(guard?1800:900))stalledAt=now;
  lastMismatch=now;
  if(now-stalledAt>=3600)E('أستمع من الموضع المحدّد…');
}
// Never carry a tentative word across a gap in voice verification.
function waitForSpeaker(){
  probe=null;C=null;stalledAt=null;waitingForReader=true;
  E('بانتظار صوت الطالب المختار…');
}
async function N(text,token,position){
  if(token!==h||position!==b||typeof text!=='string')return;
  const raw=text.trim().split(/\s+/u).slice(-18),query=raw.map(R).filter(v=>v.length);
  const ref=y;
  let hit=ref&&locate(query,ref);
  if(ref&&(!hit||hit.gap||!forward(hit,ref)))hit=connectedPhrase(query,ref)||hit;
  if((!hit||hit.count===1)&&ref&&query.length<=2)hit=confirmSingle(query,ref);
  else probe=null;
  if(!hit&&!x&&!guard&&query.length>=4){
    const found=await openIdentifier.match(raw.join(' '));
    if(!found||token!==h||position!==b||x)return;
    hit=locate(query,found);
    if(!hit||hit.s!==found.s||hit.a!==found.a||hit.count<4||!supportedPhrase(hit,query)){C=null;return}
    const confirmed=C&&hit.s===C.s&&hit.a-C.a<=2&&forward(hit,C);
    C=hit;
    if(!confirmed&&hit.count<6)return;
  }else if(hit){
    if(!forward(hit,ref)){stalledAt=null;return}
    const adjacent=hit.s===ref.s?hit.a<=ref.a+1:hit.s===ref.s+1&&hit.a===1;
    if(!adjacent&&hit.count<3)return;
  }
  if(token!==h||position!==b)return;
  if(!hit||!supportedPhrase(hit,query)||hit.gap&&(guard||ref?.word||x&&ref)){
    if(query.length>=2)uncertain();
    return;
  }
  stalledAt=null;
  paintNext(hit.path.find(word=>!y||forward(word,y)),token,position);
}
