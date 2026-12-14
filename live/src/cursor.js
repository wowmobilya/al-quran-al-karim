// Recognition and rendering have separate clocks. Queue only the observed
// contiguous path. Cancelling or reassigning the reader invalidates the queue.
const pendingWords=[];
let paintTimer=null,probe=null,paintTime=-Infinity,pace=390,burstAt=0,burstSize=0;
function trackCadence(count){
  if(!count)return;
  const now=performance.now();
  if(burstAt){
    // Ignore long pauses between verses. Estimate rhythm only from observed
    // transcript changes, never invent words using the clock.
    const interval=(now-burstAt)/Math.max(burstSize,1);
    if(interval>=130&&interval<=1250)pace=.68*pace+.32*Math.min(495,interval*.65);
  }
  burstAt=now;burstSize=count;
}
function clearCursor(){
  clearTimeout(paintTimer);paintTimer=null;pendingWords.length=0;probe=null;paintTime=-Infinity;burstAt=burstSize=0;pace=390;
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
    E('');
  }finally{w=false}
  scheduleCursor();
}
function scheduleCursor(){
  if(paintTimer!==null||!pendingWords.length)return;
  const remaining=pendingWords.length;
  const period=Math.max(140,Math.min(490,pace,3200/remaining));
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
async function N(text,token,position){
  if(token!==h||position!==b||typeof text!=='string')return;
  const raw=text.trim().split(/\s+/u).slice(-18),query=raw.map(R).filter(v=>v.length);
  const ref=pendingWords.at(-1)||y;
  let hit=ref&&locate(query,ref);
  if(!hit&&ref&&query.length<=2)hit=confirmSingle(query,ref);
  else probe=null;
  if(!hit&&!x&&!guard&&query.length>=4){
    const found=await openIdentifier.match(raw.join(' '));
    if(!found||token!==h||position!==b||x)return;
    hit=locate(query,found);
    if(!hit||hit.s!==found.s||hit.a!==found.a||hit.count<4)return;
    const confirmed=C&&hit.s===C.s&&hit.a-C.a<=2&&forward(hit,C);
    C=hit;
    if(!confirmed&&hit.count<6)return;
  }else if(hit){
    if(!forward(hit,ref))return;
    const adjacent=hit.s===ref.s?hit.a<=ref.a+1:hit.s===ref.s+1&&hit.a===1;
    if(!adjacent&&hit.count<3)return;
  }
  if(!hit||token!==h||position!==b)return;
  if(hit.gap&&(guard||ref?.word||x&&ref)){E('أعِد من الكلمة المعلّمة، أو حدّد الآية من «الآيات».');return}
  const boundary=pendingWords.at(-1)||y;
  const trail=hit.path.filter(word=>!boundary||forward(word,boundary));
  trackCadence(trail.length);
  for(const word of trail)pendingWords.push({...word,token,position});
  if(pendingWords.length>5&&trail.length&&paintTimer!==null){
    clearTimeout(paintTimer);paintTimer=null;
  }
  scheduleCursor();
}
