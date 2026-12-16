// Short, consent-gated Opus history for a direct reader/listener pair.
// RTP remains connected for video, recording and automatic direct fallback.
// No files, server endpoint, room-wide relay or extra microphone permission.
const reserve=(()=>{
  const config={codec:'opus',numberOfChannels:1,sampleRate:48000};
  const delay=2.05, history=40;
  const available=!!(bundled&&tilawaAudio?.protectedAudio?.()&&window.AudioEncoder&&
    window.AudioDecoder&&window.AudioContext&&window.AudioData);
  let input=null,output=null,disabled='',pending=false;
  const supported=()=>available&&tilawaAudio?.active()&&tilawaAudio.protectedAudio();
  const permitted=entry=>!!(entry?.opusV1&&entry.ready&&v.get(entry.conn.peer)===entry&&
    g.has(entry.conn.peer)&&!b.has(entry.conn.peer)&&!S&&T&&!circle&&L&&!O&&!exampleData&&supported());
  const canHear=entry=>permitted(entry)&&entry.conn.peer===C&&C!==x;
  const mic=()=>R?.getAudioTracks()[0];
  const sending=()=>!S&&T&&C===x&&R&&mic()?.enabled&&mic().readyState==='live'&&
    tilawaAudio.keepMic()&&!circle&&!O&&!exampleData&&L;
  // Only an end event from the remote playout node can complete a segment.
  // The envelope is local to the reader. No speech levels, words or voice
  // signatures are sent. A cue never blocks Stop, mute or changing turns.
  function tail(job,state){
    if(state!==job.cue){
      job.cue=state;
      if(typeof onTail==='function')onTail(state);
    }
  }
  function notify(job){
    if(job!==input)return;
    const targets=[...job.targets.values()];
    if(!targets.length||targets.some(t=>t.played==null))return tail(job,'');
    const ended=job.lastSound>=0&&job.seq>job.lastSound+3&&
      targets.every(t=>t.played>=job.lastSound&&t.first<=job.lastSound);
    tail(job,ended?'done':'waiting');
  }
  function sound(job,block,index){
    let energy=0;
    for(let i=0;i<block.length;i++)energy+=block[i]*block[i];
    const level=energy/block.length;
    job.floor=Math.min(.00007,.998*job.floor+.002*level);
    if(level>Math.max(.000004,job.floor*4)){
      job.lastSound=Math.floor(index/5);
      if(job.cue==='done')notify(job);
    }
  }
  function close(job){
    if(!job)return;
    clearInterval(job.timer);
    try{job.codec?.close()}catch{}
    detachTap(job);
    job.ctx?.close().catch(()=>{});
  }
  function stopInput(){
    const old=input;input=null;
    if(old){tail(old,'');old.targets.clear();old.frames.length=0;close(old)}
  }
  function stopOutput(failed=false){
    const old=output;output=null;
    if(!old)return;
    for(const node of old.nodes){node.onended=null;node.disconnect();node.stop()}
    close(old);onProtected(false,failed);
  }
  function reset(){
    stopOutput();stopInput();disabled='';
  }
  // Fail open to the existing RTP player. Never retry a failed codec on
  // every room snapshot. A fresh turn is required to negotiate it again.
  function fallback(job){
    if(job===output){
      disabled=L;stopOutput(true);
      if(canHear(job.entry))Y(job.entry,{t:'opusEnd',live:L,key:job.key});
    }else if(job===input){
      disabled=L;
      for(const [entry,target] of job.targets)if(permitted(entry))
        Y(entry,{t:'opusEnd',live:L,key:target.key});
      stopInput();
    }
  }
  function flush(job,entry,target){
    if(!permitted(entry)||!sending()||input!==job)return;
    // Never push a backlog into PeerJS's unbounded message queue.
    const link=entry.conn;
    if(!link.open||link.bufferSize>0)return;
    let budget=8;
    const now=performance.now();
    for(const {frame,at} of job.frames){
      if(frame.seq<target.next||now-at>=4000)continue;
      if(!budget--||link.dataChannel?.bufferedAmount>24576)return;
      if(!Y(entry,{t:'opusFrame',live:L,key:target.key,...frame}))return;
      target.next=frame.seq+1;
    }
  }
  function publish(job,chunk){
    if(job!==input||!sending()||job.track!==voiceFor(R).getAudioTracks()[0]||!job.track.enabled)return;
    if(chunk.byteLength>768)return fallback(job);
    const bytes=new Uint8Array(chunk.byteLength);chunk.copyTo(bytes);
    job.batch.push(btoa(String.fromCharCode(...bytes)));
    if(job.batch.length!==5)return;
    job.frames.push({frame:{seq:job.seq++,parts:job.batch},at:performance.now()});job.batch=[];
    if(job.frames.length>history)job.frames.shift();
    for(const [entry,target] of job.targets)flush(job,entry,target);
  }
  // Read the existing track. On WebViews that expose native PCM frames
  // this avoids the UI thread's audio graph and its occasional silent
  // callbacks under load. The fallback resamples other capture rates.
  function tapInput(job){
    const track=job.track=voiceFor(R).getAudioTracks()[0];
    let reader;
    try{
      reader=job.reader=new MediaStreamTrackProcessor({track,maxBufferSize:32}).readable.getReader();
    }catch{return graph()}
    async function drain(){
      try{
        const channels=[new Float32Array(4800),new Float32Array(4800)];
        while(input===job&&job.reader===reader){
          const {value:frame,done}=await reader.read();
          if(done)break;
          try{
            if(job!==input||reader!==job.reader)return;
            const n=frame.numberOfFrames;
            if(frame.sampleRate!==48000||n>4800||frame.numberOfChannels>2)break;
            const samples=channels[0].subarray(0,n);
            frame.copyTo(samples,{planeIndex:0,format:'f32-planar'});
            if(frame.numberOfChannels===2){
              frame.copyTo(channels[1].subarray(0,n),{planeIndex:1,format:'f32-planar'});
              for(let i=0;i<n;i++)samples[i]=(samples[i]+channels[1][i])*0.5;
            }
            job.encode(samples);
          }finally{frame.close()}
        }
      }catch{/* Audio frames are optional on some WebViews. */}
      if(job===input&&job.reader===reader){
        reader.cancel().catch(()=>{});job.reader=null;
        try{graph()}catch{fallback(job)}
      }
    }
    function graph(){
      const ctx=job.ctx??=new AudioContext({sampleRate:48000});
      job.source=ctx.createMediaStreamSource(new MediaStream([track]));
      const tap=job.node=ctx.createScriptProcessor(4096,1,1);
      tap.onaudioprocess=event=>job.encode(event.inputBuffer.getChannelData(0));
      job.source.connect(tap);tap.connect(ctx.destination);
      ctx.resume().catch(()=>fallback(job));
    }
    drain();
  }
  function detachTap(job){
    if(job.reader){job.reader.cancel().catch(()=>{});job.reader=null}
    if(job.node){job.node.onaudioprocess=null;job.node.disconnect();job.node=null}
    job.source?.disconnect();job.source=null;
  }
  function startInput(){
    const job=input={targets:new Map(),frames:[],batch:[],seq:0,lastSound:-1,floor:0,cue:''};
    try{
      const codec=job.codec=new AudioEncoder({output:chunk=>publish(job,chunk),error:()=>fallback(job)});
      codec.configure({...config,bitrate:32000,opus:{frameDuration:20000}});
      const block=new Float32Array(960);
      let offset=0,stamp=0;
      job.encode=pcm=>{
        if(input!==job)return;
        if(!sending())return stopInput();
        const current=voiceFor(R).getAudioTracks()[0];
        if(!current?.enabled||current.readyState!=='live')return fallback(job);
        if(current!==job.track){
          // An in-session studio effect changed the outgoing track.
          // Discard the previous input callback, never open a new mic.
          try{
            detachTap(job);offset=0;tapInput(job);return;
          }catch{return fallback(job)}
        }
        try{
          for(let i=0;i<pcm.length;){
            const size=Math.min(pcm.length-i,960-offset);
            block.set(pcm.subarray(i,i+size),offset);offset+=size;i+=size;
            if(offset!==960)continue;
            if(codec.encodeQueueSize>15)return fallback(job);
            sound(job,block,stamp/20000);
            const sample=new AudioData({format:'f32',numberOfChannels:1,sampleRate:48000,
              numberOfFrames:960,timestamp:stamp,data:block});
            try{codec.encode(sample)}finally{sample.close()}
            stamp+=20000;offset=0;
          }
        }catch{fallback(job)}
      };
      tapInput(job);
      job.timer=setInterval(()=>{
        if(input!==job)return;
        if(!sending())return stopInput();
        while(job.frames.length&&performance.now()-job.frames[0].at>=4000)job.frames.shift();
        if(job.track!==voiceFor(R).getAudioTracks()[0])job.encode([]);
        for(const [entry,target] of job.targets)
          if(!permitted(entry)||performance.now()-target.alive>10000)job.targets.delete(entry);
        if(!job.targets.size)stopInput();else notify(job);
      },500);
      return job;
    }catch{fallback(job);return null}
  }
  function play(job,sample){
    try{
      if(job!==output)return;
      const ctx=job.ctx;
      if(!canHear(job.entry)||ctx.state!=='running'||sample.numberOfFrames!==960||
          sample.sampleRate!==48000||sample.numberOfChannels!==1)return fallback(job);
      sample.copyTo(job.pcm.subarray(job.used),{planeIndex:0,format:'f32'});
      job.used+=960;
      if(job.used!==job.pcm.length)return;
      job.used=0;
      const now=ctx.currentTime;
      if(job.time===null)job.time=now+delay;
      // Allow two bounded late arrivals in a 30-second window. Rebase
      // only the next unplayed frame, never replay a completed syllable.
      if(job.time<now+0.005){
        if(now-job.time>.65)return fallback(job);
        if(!job.rebased||now-job.rebased>30){job.rebased=now;job.slips=0}
        if(++job.slips>2)return fallback(job);
        job.time=now+.045;
      }
      if(job.time>now+delay+1||job.nodes.size>=34)return fallback(job);
      const buffer=ctx.createBuffer(1,4800,48000);buffer.copyToChannel(job.pcm,0);
      const node=ctx.createBufferSource();node.buffer=buffer;
      node.connect(ctx.destination);job.nodes.add(node);
      const seq=job.first+job.scheduled++;
      node.onended=()=>{
        job.nodes.delete(node);node.disconnect();
        if(job===output)job.played=Math.max(job.played,seq);
      };
      // Independent mobile clocks drift. Filter short packet bursts and
      // correct small, persistent differences without duplicating a word.
      job.margin=0.96*(job.margin??delay)+0.04*(job.time-now);
      const rate=1+Math.max(-0.025,Math.min(0.025,(job.margin-delay+0.065)*0.065));
      node.playbackRate.value=rate;
      node.start(job.time);job.time+=0.1/rate;
    }catch{fallback(job)}finally{sample.close()}
  }
  function request(job,recover=false){
    if(!canHear(job.entry))return stopOutput();
    const link=job.entry.conn;
    if(link.bufferSize>0||link.dataChannel?.bufferedAmount>24576)return;
    Y(job.entry,{t:'opusWant',live:L,key:job.key,next:job.next,played:job.played,repair:recover||performance.now()-job.last>350});
    job.sent=performance.now();
  }
  function startOutput(entry){
    const job=output={entry,key:u(),time:null,next:0,nodes:new Set(),last:performance.now(),
      first:0,scheduled:0,played:-1,used:0,pcm:new Float32Array(4800)};
    try{
      const ctx=job.ctx=new AudioContext({sampleRate:48000});
      job.codec=new AudioDecoder({output:data=>play(job,data),error:()=>fallback(job)});
      job.codec.configure(config);
      ctx.resume().catch(()=>fallback(job));
      onProtected(true);request(job);
      job.timer=setInterval(()=>{
        if(output!==job)return;
        if(!canHear(entry))return stopOutput();
        const now=performance.now(),idle=now-job.last;
        if(job.time===null?idle>1250:ctx.currentTime>=job.time+.65||idle>3350||ctx.state!=='running')
          return fallback(job);
        if(now-job.sent>(idle>350?420:job.played>=0?480:1800))request(job);
      },125);
    }catch{fallback(job)}
  }
  function receive(entry,msg){
    if(!entry.ready||!entry.opusV1||!['opusFrame','opusWant','opusEnd'].includes(msg?.t))return false;
    const now=performance.now();
    if(!entry.audioRate||now-entry.audioRate.at>2000)entry.audioRate={at:now,total:0,asks:0};
    if(++entry.audioRate.total>72||!permitted(entry)||msg.live!==L||
        typeof msg.key!=='string'||!/^[a-f0-9]{32}$/.test(msg.key))return true;
    if(msg.t==='opusEnd'){
      if(output?.entry===entry&&output.key===msg.key)fallback(output);
      if(input?.targets.get(entry)?.key===msg.key){
        input.targets.delete(entry);if(!input.targets.size)stopInput();
      }
      return true;
    }
    if(msg.t==='opusWant'){
      if(++entry.audioRate.asks>8||!sending()||disabled===L||
          !Number.isSafeInteger(msg.next)||msg.next<0)return true;
      const existing=!!input;
      const job=input||startInput();
      if(!job)return true;
      let target=job.targets.get(entry);
      if(!target){
        if(msg.next){if(!existing)stopInput();return true;}
        // A new or re-admitted listener never gets pre-admission audio.
        target={key:msg.key,first:job.seq+(existing?4:0)};
        job.targets.set(entry,target);
      }
      if(target.key!==msg.key||msg.next>job.seq)return true;
      if(Number.isSafeInteger(msg.played)&&msg.played>=-1&&msg.played<msg.next&&
          (msg.played<0||msg.played<target.next))
        target.played=Math.max(target.played??-1,msg.played);
      notify(job);
      // A playout receipt is not a request to repeat in-flight data.
      // Rewind only after a link change or an explicit recovery request.
      if(target.link!==entry.conn||msg.repair===true||msg.played==null)
        target.next=Math.max(target.first,msg.next);
      target.link=entry.conn;target.alive=now;
      flush(job,entry,target);
      return true;
    }
    const job=output;
    if(!job||job.entry!==entry||job.key!==msg.key||!canHear(entry)||msg.seq>8640000||
        !Number.isSafeInteger(msg.seq)||msg.seq<job.next)return true;
    if(job.next&&msg.seq!==job.next){
      if(now-job.sent>400)request(job,true);
      return true;
    }
    try{
      if(!Array.isArray(msg.parts)||msg.parts.length!==5||
          job.codec.decodeQueueSize>170||msg.parts.some(str=>typeof str!=='string'||!str.length||str.length>1024))
        throw Error();
      if(!job.next)job.first=msg.seq;
      let stamp=msg.seq*100000;
      for(const str of msg.parts){
        const data=Uint8Array.from(atob(str),c=>c.charCodeAt(0));
        job.codec.decode(new EncodedAudioChunk({type:'key',timestamp:stamp,duration:20000,data}));
        stamp+=20000;
      }
      job.next=msg.seq+1;job.last=now;
    }catch{fallback(job)}
    return true;
  }
  function sync(){
    if(!available||pending)return;
    pending=true;
    // Wait until the authenticated state and foreground service are live.
    queueMicrotask(()=>{
      pending=false;
      if(S||!T||circle||!L||O||exampleData||!supported()){reset();return}
      if(input){
        if(!sending())stopInput();
        else{
          for(const entry of input.targets.keys())if(!permitted(entry))input.targets.delete(entry);
          if(!input.targets.size)stopInput();
        }
      }
      if(output&&!canHear(output.entry))stopOutput();
      const entry=v.get(C);
      if(M&&!output&&disabled!==L&&canHear(entry))startOutput(entry);
    });
  }
  if(available)window.addEventListener('tilawa-audio-status',sync);
  function dispose(){
    if(available)window.removeEventListener('tilawa-audio-status',sync);
    reset();
  }
  return {available,receive,sync,reset,dispose,rebind(entry){if(output?.entry===entry)request(output,true)}};
})();
