// Recognition and rendering have separate clocks. Queue only the observed
// contiguous path. Cancelling or reassigning the reader invalidates the queue.
const pendingWords=[];
// The microphone has already been downsampled to 16 kHz. Examine at most
// 800 ms in-place, with no FFT, network request or additional audio buffer.
// This is only a cheap exclusion test. A voice-like sound still has to pass
// the recognizer and text check, and (if armed) the separate speaker check.
function voiceCandidate(pcm,end){
  let frames=0,peak=0;
  for(let stop=end;stop>=320&&stop>end-12800;stop-=320){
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
  const start=hit.path[0];
  return !hit.gap&&start&&i.equalWord(start.forms,query[0])&&
    (hit.count>=3||hit.count===2&&query.length===3);
}
let paintTimer=null,probe=null,paintTime=-Infinity,pace=330,burstAt=0,burstSize=0,period=330;
let stalledAt=null,lastMismatch=0,waitingForReader=false,watchdogRetried=false;
function trackCadence(count){
  if(!count)return;
  const now=performance.now();
  if(burstAt){
    // Ignore long pauses between verses. Estimate rhythm only from observed
    // transcript changes, never invent words using the clock.
    const interval=(now-burstAt)/Math.max(burstSize,1);
    if(interval>=130&&interval<=1250)pace=.68*pace+.32*Math.max(180,Math.min(405,interval*.68));
  }
  burstAt=now;burstSize=count;
  // Faster catch-up after large acoustic windows. Never reset the time of
  // the last paint when another inference finishes while the queue drains.
  const backlog=pendingWords.length+count;
  const budget=guard?980:2450;
  period=Math.max(90,Math.min(guard?260:405,pace,budget/Math.max(1,backlog-1)));
}
function clearCursor(){
  clearTimeout(paintTimer);paintTimer=null;pendingWords.length=0;probe=null;paintTime=-Infinity;burstAt=burstSize=0;pace=period=330;
  waitingForReader=false;stalledAt=null;
}
function paintNext(){
  paintTimer=null;
  const next=pendingWords.shift();
  if(!next||next.token!==h||next.position!==b||document.hidden){clearCursor();return}
  w=true;
  try{
    if(t(next.s,next.a,next.word)===false||next.token!==h||next.position!==b){clearCursor();return}
    y={s:next.s,a:next.a,word:next.word};
    paintTime=performance.now();C=null;
    if(next.s!==1||next.a!==1)x=true;
    if(!waitingForReader)E('');
  }finally{w=false}
  scheduleCursor();
}
function scheduleCursor(){
  if(paintTimer!==null||!pendingWords.length)return;
  const wait=period-(performance.now()-paintTime);
  if(wait<=0)paintNext();
  else paintTimer=setTimeout(paintNext,wait);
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
    if(best&&best.count>=count)continue;
    if(count===2&&query[j][0].length+query[j+1][0].length<7)continue;
    if(words.some((_,pos)=>{
      if(pos===start||!same(pos,j))return false;
      for(let k=1;k<count;k++)if(!same(pos+k,j+k))return false;
      return true;
    }))continue;
    const path=words.slice(start,start+count);
    best={...path.at(-1),count,path,gap:false};
  }
  return best;
}
function uncertain(){
  if(waitingForReader||pendingWords.length)return;
  const now=performance.now();
  // Silence and repeats are normal between verses. Only signal uncertainty
  // after continued, unmatched speech, never on a timer during a pause.
  if(stalledAt===null||now-lastMismatch>(guard?1800:900))stalledAt=now;
  lastMismatch=now;
  if(now-stalledAt>=3600)E('أستمع من الموضع المحدّد…');
}
// Words already accepted from a matching speaker can finish painting.
// Never carry a tentative word across a gap in voice verification.
function waitForSpeaker(){
  probe=null;C=null;stalledAt=null;waitingForReader=true;
  E('بانتظار صوت الطالب المختار…');
}
async function N(text,token,position){
  if(token!==h||position!==b||typeof text!=='string')return;
  const raw=text.trim().split(/\s+/u).slice(-18),query=raw.map(R).filter(v=>v.length);
  const ref=pendingWords.at(-1)||y;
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
  const boundary=pendingWords.at(-1)||y;
  const trail=hit.path.filter(word=>!boundary||forward(word,boundary));
  trackCadence(trail.length);
  for(const word of trail)pendingWords.push({...word,token,position});
  if(pendingWords.length>2&&trail.length&&paintTimer!==null){
    clearTimeout(paintTimer);paintTimer=null;
  }
  scheduleCursor();
}
