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
  const start=tracker.indexOf('async function N(text,token,position)');
  const stop=tracker.indexOf('function P(keep=false',start);
  if(start<0||stop<=start)throw Error('cursor boundary');
  tracker=tracker.slice(0,start)+cursor+'\n'+tracker.slice(stop);
  edit('armed=keep;h++;b++;','clearCursor();armed=keep;h++;b++;');
  edit('y={s:e,a:t,word};b++;','clearCursor();y={s:e,a:t,word};b++;');
  edit('clearTimeout(d);v=false;E("بانتظار صوت الطالب المختار…")','clearCursor();clearTimeout(d);v=false;E("بانتظار صوت الطالب المختار…")');
  edit('if(k===b&&n.transcript)await N(n.transcript,e,k);','if(k===b&&n.transcript)await N(n.transcript,e,k);else probe=null;');
  // Limit CTC context and avoid running a second inference concurrently. Keep
  // the full six-second speaker enrollment window unchanged.
  edit('Math.max(T,A+1920));o.set(S.subarray(0,A))','Math.max(T,Math.min(A,65536)+1920));o.set(S.subarray(Math.max(0,A-65536),A))');
  edit('A<12800||L<hop','A<10240||L<hop');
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
    p.onaudioprocess=e=>{e.outputBuffer.getChannelData(0).fill(0);try{collect(e.inputBuffer.getChannelData(0))}`);
  return source.slice(0,begin)+tracker+source.slice(end);
};
