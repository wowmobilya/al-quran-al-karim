// Apply the live-only voice scheduler inside the source-locked classroom.
module.exports=function upgrade(source,cursor){
  const begin=source.indexOf('function lessonTracker(');
  const end=source.indexOf('function liveArchive(',begin);
  if(begin<0||end<=begin)throw Error('tracker boundary');
  let tracker=source.slice(begin,end);
  function edit(old,next){
    if(tracker.split(old).length!==2)throw Error('Tracker changed: '+old.slice(0,80));
    tracker=tracker.replace(old,()=>next);
  }
  // Uthmani standalone hamza and the usual ASR spelling of رأيت.
  // Add comparison aliases only, never edit display text or word offsets.
  edit("if(value.includes('ءا'))",`if(value.includes('رءيت'))forms.push(value.replace('رءيت','رايت'));
      if(value.includes('ءا'))`);
  const start=tracker.indexOf('async function N(text,token,position)');
  const stop=tracker.indexOf('function P(keep=false',start);
  if(start<0||stop<=start)throw Error('cursor boundary');
  tracker=tracker.slice(0,start)+cursor+'\n'+tracker.slice(stop);
  edit('armed=keep;h++;b++;','clearCursor();armed=keep;h++;b++;');
  edit('y={s:e,a:t,word};b++;','clearCursor();y={s:e,a:t,word};b++;');
  edit('clearTimeout(d);v=false;E("بانتظار صوت الطالب المختار…")','clearTimeout(d);v=false;waitForSpeaker()');
  edit('E("");\n    }try{const cost=', 'if(waitingForReader)E("");waitingForReader=false;\n    }try{const cost=');
  // A stuck local inference gets one bounded restart on the same live track.
  // Never restart a protected session as ordinary recognition.
  edit('const n=()=>{clearTimeout(d);d=setTimeout(t,45e3)};',`function expire(){
    if(e!==h)return;
    if(!guard&&g&&v&&armed&&!watchdogRetried&&!document.hidden&&a?.enabled&&a.readyState==="live"){
      watchdogRetried=true;
      P(true);
      startReader();
    }else t();
  }
  const n=()=>{clearTimeout(d);d=setTimeout(expire,g&&v&&!guard?8000:45000)};`);
  edit('  armed=true;', '  watchdogRetried=false;armed=true;');
  edit('if(k===b&&n.transcript)await N(n.transcript,e,k);','if(k===b&&n.transcript)await N(n.transcript,e,k,n);else if(k===b){probe=null;C=recentEvidence=edgeProbe=null}');
  // Keep an alternate cut of the same consented sample. An unfortunate
  // boundary at a breath can fail the two-half consistency check. Retry
  // once, without recording longer or lowering the verification threshold.
  edit('let armed=false,guard=0,phase="",elapsed=0;',`let armed=false,guard=0,phase="",elapsed=0,otherCut=null;
function forgetCut(){otherCut?.fill(0);otherCut=null}`);
  edit('clearCursor();armed=keep;', 'stopRecovery();forgetCut();clearCursor();armed=keep;');
  edit('clearCursor();y={s:e,a:t,word};','forgetCut();clearCursor();y={s:e,a:t,word};');
  edit('elapsed+=t.length;',`elapsed+=t.length;
      if(!otherCut&&elapsed>=6.5*T&&elapsed<7*T&&A===S.length)otherCut=S.slice();`);
  edit('if(n.retry){P(false,"failed");',`if(phase==="active"&&k!==b){clearTimeout(d);v=false;return}
      if(n.retry&&phase==="checking"&&otherCut){
        const liveEnroll=otherCut;otherCut=null;
        s.postMessage({liveEnroll},[liveEnroll.buffer]);
        return;
      }
      if(n.retry){P(false,"failed");`);
  edit('if(n.liveEnrolled){','if(n.liveEnrolled){forgetCut();');
  // A separation boundary may cut through a syllable. On ambiguity only,
  // replay one slightly earlier cut of the existing local ring through
  // exactly the same speaker checks. Never retry a different speaker.
  edit('let armed=false,guard=0,','let replayAllowed=true;let armed=false,guard=0,');
  edit('if(n.liveEnrolled){forgetCut();','if(n.liveEnrolled){replayAllowed=true;forgetCut();');
  edit('if(phase!=="active"||n.speaker!=="match"){',`if(phase==="active"&&k===b&&n.speaker==="unclear"&&replayAllowed&&L+56320<=A){
        replayAllowed=false;
        probe=null;
        const end=A-L-5120,liveWindow=S.slice(end-51200,end);
        L+=5120;
        s.postMessage({liveWindow,step:0,position:b},[liveWindow.buffer]);
        return;
      }
      if(n.speaker==="match")replayAllowed=true;
      if(phase!=="active"||n.speaker!=="match"){`);
  // Limit CTC context and avoid running a second inference concurrently. Keep
  // the full six-second speaker enrollment window unchanged.
  edit('A+=t.length;L+=t.length;', 'A+=t.length;L+=t.length;if(!guard||phase==="active")observeCapture(t.length);');
  edit('if(phase!=="active"||A<28672','if(phase!=="active"||heardAt===-Infinity||A<28672');
  edit('Math.max(T,A+1920));o.set(S.subarray(0,A))','Math.max(T,Math.min(A,65536)+1920));o.set(S.subarray(Math.max(0,A-65536),A))');
  edit('const o=new Float32Array(Math.max(T,Math.min(A,65536)+1920));o.set(S.subarray(Math.max(0,A-65536),A))',
    'const size=phraseWindow(),o=new Float32Array(Math.max(T,size+1920));o.set(S.subarray(A-size,A))');
  edit('A<12800||L<hop','A<10240||L<hop');
  edit('L=0;let i=0;for(let e=Math.max(0,A-T);e<A;e++)i=Math.max(i,Math.abs(S[e]));if(i<.002)return;',`L=0;
    if(heardAt===-Infinity){
      // Discard stale speech before a fresh utterance. Keep the recent
      // unvoiced onset so an initial consonant is never intentionally cut.
      probe=null;C=null;stalledAt=null;
      if(A>12800&&!voiceCandidate(S,A)){S.copyWithin(0,A-12800,A);S.fill(0,12800,A);A=12800}
      return;
    }
    `);
  edit('n.stop()}),2200)','n.stop()}),1150)');
  // On devices that do not accept a 16k AudioContext, use the native
  // device sample rate. Area-weighted downsampling carries fractional samples
  // across callbacks. Avoid starting/stopping a recorder between phrases.
  edit('u=new AudioContext({sampleRate:T});if(u.sampleRate!==T||!u.createScriptProcessor)',
    'try{u=new AudioContext({sampleRate:T})}catch{u=new AudioContext()}if(u.sampleRate<T||!u.createScriptProcessor)');
  edit('if(p){p.onaudioprocess=e=>{e.outputBuffer.getChannelData(0).fill(0);try{r(e.inputBuffer.getChannelData(0))}',`if(p){
    const ratio=u.sampleRate/T;
    let mass=0,total=0;
    function collect(input){
      if(ratio===1){r(input);return}
      const out=new Float32Array(Math.ceil(input.length/ratio)+1);
      let count=0;
      for(const sample of input){
        const step=Math.min(1,ratio-mass);
        total+=step*sample;mass+=step;
        if(mass>=ratio-1e-8){
          out[count++]=total/ratio;
          mass=1-step;total=mass*sample;
        }
      }
      r(out.subarray(0,count));
    }
    p.onaudioprocess=e=>{e.outputBuffer.getChannelData(0).fill(0);if(resumeTimer!==null)return;try{collect(e.inputBuffer.getChannelData(0))}`);
  edit('p=u.createScriptProcessor(512,1,1);await u.resume();if(e!==h)return',`p=u.createScriptProcessor(512,1,1);
      clearTimeout(d);
      d=setTimeout(()=>{if(e===h){P(false,"failed");E("اضغط زر التتبّع مجددًا للسماح بتشغيل الصوت.")}},4000);
      await u.resume();if(e!==h)return;n()`);
  edit('p.connect(u.destination)','p.connect(u.destination);watchCapture(u,e,()=>{mass=total=0})');
  // A guard is never bypassed, and all replies stay in their capture epoch.
  edit('Math.ceil(cost*T/840)','Math.ceil(cost*T/1020)');
  return source.slice(0,begin)+tracker+source.slice(end);
};
