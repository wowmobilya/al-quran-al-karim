// A protected stream is scoped to an admitted publisher and a fresh live
// token. The teacher can forward authenticated group frames, never a mix
// of microphones. No extra capture, recording or media server.
const reserve=(()=>{
  const config={codec:'opus',numberOfChannels:1,sampleRate:48000};
  const delay=bundled&&tilawaAudio?.steady?.()?1.55:.48, history=40;
  const codecs=!!(bundled&&window.AudioEncoder&&window.AudioDecoder&&window.AudioContext&&window.AudioData);
  const available=!!(codecs&&tilawaAudio?.protectedAudio?.());
  const group=!!(codecs&&tilawaAudio?.groupAudio?.());
  const channels=new Map();
  const audioTypes=new Set(['opusFrame','opusWant','opusEnd']);
  let pending=false,disposed=false;
  const allowed=()=>!disposed&&!S&&T&&!exampleData&&tilawaAudio?.active();
  const admitted=entry=>!!(entry?.ready&&v.get(entry.conn.peer)===entry&&
    g.has(entry.conn.peer)&&!b.has(entry.conn.peer));
  function channel(feed=null){
    const token=circle;
    const id=feed?.id;
    const live=()=>feed?feed.code:L;
    const relaying=!!feed&&e&&id!==x;
    let input=null,output=null,disabled='';
    const supported=()=>allowed()&&circle===token&&(feed?
      group&&(e||id===x||feed.protectedSource===true)&&tilawaAudio.groupAudio()&&feeds.get(id)===feed&&!!feed.stream&&!feed.muted&&g.has(id)&&!b.has(id):
      available&&tilawaAudio.protectedAudio()&&!!L&&!O);
    const permitted=entry=>!!(admitted(entry)&&supported()&&(feed?entry.opusGroup:entry.opusV1));
    const upstream=()=>feed?(e?id:k):C;
    const canHear=entry=>permitted(entry)&&entry.conn.peer===upstream()&&
      (feed?id!==x:C!==x);
    const canSend=entry=>permitted(entry)&&(!feed||(e?entry.conn.peer!==id:id===x&&entry.conn.peer===k));
    const mic=()=>R?.getAudioTracks()[0];
    const sending=()=>supported()&&(relaying?!!output&&output.next>0&&canHear(output.entry):
      (feed?id===x&&feed.stream===R:C===x)&&mic()?.enabled&&mic().readyState==='live'&&tilawaAudio.keepMic());
    const writable=link=>link?.open&&!(link.bufferSize>0||link.dataChannel?.bufferedAmount>24576);
    function post(entry,msg,link=entry.conn){
      const packet=feed?{...msg,circle:token,source:id}:msg;
      if(link===entry.conn)return Y(entry,packet);
      if(!entry.audioV1||link!==entry.audioLink||!writable(link)||!permitted(entry))return false;
      try{link.send(packet);return true}catch{return false}
    }
    const protect=(on,failed=false)=>onProtected(on,failed,id);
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
      if(feed||job!==input)return;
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
      close(old);protect(false,failed);
      if(relaying)stopInput();
    }
    function reset(){
      stopOutput();stopInput();disabled='';
    }
    // Fail open to the existing RTP player. Never retry a failed codec on
    // every room snapshot. A fresh turn is required to negotiate it again.
    function fallback(job){
      if(job===output){
        disabled=live();stopOutput(true);
        if(canHear(job.entry))post(job.entry,{t:'opusEnd',live:live(),key:job.key});
      }else if(job===input){
        disabled=live();
        for(const [entry,target] of job.targets)if(permitted(entry))
          post(entry,{t:'opusEnd',live:live(),key:target.key});
        stopInput();
      }
    }
    function flush(job,entry,target){
      if(!canSend(entry)||!sending()||input!==job)return;
      // Never push a backlog into PeerJS's unbounded message queue.
      const link=target.link&&target.link===entry.audioLink&&writable(target.link)?target.link:entry.conn;
      if(!writable(link))return;
      let budget=8;
      const now=performance.now();
      for(const {frame,at} of job.frames){
        if(frame.seq<target.next||now-at>=4000)continue;
        if(!budget--||link.dataChannel?.bufferedAmount>24576)return;
        if(!post(entry,{t:'opusFrame',live:live(),key:target.key,...frame},link))return;
        // For one short handover window continue the hedge into fresh
        // audio. A single repaired batch must not leave the next one stuck.
        const spare=entry.audioLink;
        if(target.raceUntil>now&&spare!==link&&writable(spare)&&frame.seq>=target.raceFrom)
          post(entry,{t:'opusFrame',live:live(),key:target.key,...frame},spare);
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
        if(!relaying){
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
        }
        job.timer=setInterval(()=>{
          if(input!==job)return;
          if(!sending())return stopInput();
          while(job.frames.length&&performance.now()-job.frames[0].at>=4000)job.frames.shift();
          if(!relaying&&job.track!==voiceFor(R).getAudioTracks()[0])job.encode([]);
          for(const [entry,target] of job.targets)
            if(!canSend(entry)||performance.now()-target.alive>10000)job.targets.delete(entry);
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
        // Allow bounded late arrivals in a 30-second window. Rebase
        // only the next unplayed frame, never replay a completed syllable.
        if(job.time<now+0.005){
          if(now-job.time>3.2)return fallback(job);
          if(!job.rebased||now-job.rebased>30){job.rebased=now;job.slips=0}
          if(++job.slips>4)return fallback(job);
          // Keep the restored burst intact. The reserve grows only after
          // a real outage. It is released during subsequent quiet periods.
          job.recovered=now;
          // The arriving backlog is itself a buffer. Do not wait for
          // the startup target again when the first missing frame arrives.
          job.time=now+.020;
          job.margin=delay;
        }
        if(job.time>now+3.75||job.nodes.size>=40)return fallback(job);
        const seq=job.first+job.scheduled++;
        let silent=true;
        for(const value of job.pcm)if(Math.abs(value)>.0004){silent=false;break}
        job.quiet=silent?(job.quiet||0)+1:0;
        // Only reclaim digital silence, never skip a voiced block or speed
        // through a backlog. Keep the start of each pause and a jitter margin.
        if(job.quiet>=4&&job.time-now>delay+.13&&now-(job.recovered??0)>3)return;
        const buffer=ctx.createBuffer(1,4800,48000);buffer.copyToChannel(job.pcm,0);
        const node=ctx.createBufferSource();node.buffer=buffer;
        node.connect(ctx.destination);job.nodes.add(node);
        node.onended=()=>{
          job.nodes.delete(node);node.disconnect();
          if(job===output)job.played=Math.max(job.played,seq);
        };
        // Independent mobile clocks drift. Filter short packet bursts and
        // correct small, persistent differences without duplicating a word.
        job.margin=0.96*(job.margin??delay)+0.04*(job.time-now);
        // Keep a learned reserve across closely spaced route changes.
        const target=job.recovered&&now-job.recovered<30?Math.min(1.65,Math.max(delay,job.margin+.05)):delay;
        const rate=1+Math.max(-.004,Math.min(.004,(job.margin-target+.05)*.035));
        node.playbackRate.value=rate;
        node.start(job.time);job.time+=0.1/rate;
      }catch{fallback(job)}finally{sample.close()}
    }
    function request(job,recover=false,switchPath=false){
      const entry=job.entry;
      if(!canHear(entry))return stopOutput();
      if(entry.audioV1)warmAudioPath(entry);
      const main=entry.conn,spare=entry.audioLink;
      let link=job.link&&job.link===spare?spare:main;
      if(switchPath||!writable(link)){
        const other=link===main?spare:main;
        if(writable(other))link=other;
      }
      if(!writable(link))return;
      const now=performance.now();
      // A delayed receipt from a former path must never reclaim the stream.
      const packet={t:'opusWant',live:live(),key:job.key,next:job.next,played:job.played,
        repair:recover||link!==job.link||now-job.last>350};
      if(entry.audioV1)packet.hop=++job.hop;
      if(post(entry,packet,link)){
        job.sent=now;job.link=link;
        if(recover)job.retry=now;
      }
    }
    function startOutput(entry){
      const job=output={entry,key:u(),time:null,next:0,hop:0,future:new Map(),retry:-Infinity,jitter:0,nodes:new Set(),last:performance.now(),
        first:0,scheduled:0,played:-1,used:0,pcm:new Float32Array(4800)};
      try{
        const ctx=job.ctx=new AudioContext({sampleRate:48000});
        job.codec=new AudioDecoder({output:data=>play(job,data),error:()=>fallback(job)});
        job.codec.configure(config);
        ctx.resume().catch(()=>fallback(job));
        protect(true);request(job);
        job.timer=setInterval(()=>{
          if(output!==job)return;
          if(!canHear(entry))return stopOutput();
          const now=performance.now(),idle=now-job.last;
          if(job.time===null?idle>(relaying?1250:feed?1650:1250):idle>3350||ctx.state!=='running')
            return fallback(job);
          // Use real inter-arrival variation, never a longer startup buffer.
          // After a missed batch ask on the other link before the scheduled
          // samples run out. Keep using the winner instead of racing copies.
          const threshold=Math.min(285,205+job.jitter*2);
          if(job.next&&entry.audioV1&&writable(entry.audioLink)&&idle>threshold&&now-job.retry>230)
            request(job,true,true);
          else if(now-job.sent>(job.time===null?245:idle>250?360:job.played>=0?480:600))request(job);
        },entry.audioV1?60:125);
      }catch{fallback(job)}
    }
    const traffic=new WeakMap();
    function receive(entry,msg,link){
      if(!permitted(entry))return true;
      const now=performance.now();
      let rate=traffic.get(entry);
      if(!rate||now-rate.at>=2000)traffic.set(entry,rate={at:now,total:0,asks:0});
      if(++rate.total>72||msg.live!==live()||
          typeof msg.key!=='string'||!/^[a-f0-9]{32}$/.test(msg.key))return true;
      if(msg.t==='opusEnd'){
        if(output?.entry===entry&&output.key===msg.key)fallback(output);
        if(input?.targets.get(entry)?.key===msg.key){
          input.targets.delete(entry);if(!input.targets.size)stopInput();
        }
        return true;
      }
      if(msg.t==='opusWant'){
        if(++rate.asks>10||!canSend(entry)||!sending()||disabled===live()||
            !Number.isSafeInteger(msg.next)||msg.next<0)return true;
        if(entry.audioV1&&(!Number.isSafeInteger(msg.hop)||msg.hop<=0))return true;
        const existing=!!input;
        const job=input||startInput();
        if(!job)return true;
        let target=job.targets.get(entry);
        if(target&&target.key!==msg.key&&!msg.next&&feed&&now-target.alive>400){
          job.targets.delete(entry);target=null;
        }
        if(!target){
          if(msg.next||relaying&&now-output.last>300){if(!existing)stopInput();return true;}
          // A new or re-admitted listener never gets pre-admission audio.
          target={key:msg.key,first:job.seq+(existing?4:0)};
          job.targets.set(entry,target);
        }
        if(target.key!==msg.key||msg.next>job.seq)return true;
        if(entry.audioV1){
          if(msg.hop<=(target.hop||0))return true;
          target.hop=msg.hop;
          warmAudioPath(entry);
        }
        if(Number.isSafeInteger(msg.played)&&msg.played>=-1&&msg.played<msg.next&&
            (msg.played<0||msg.played<target.next))
          target.played=Math.max(target.played??-1,msg.played);
        notify(job);
        // A playout receipt is not a request to repeat in-flight data.
        // Rewind only after a link change or an explicit recovery request.
        target.ack=msg.next;
        if(target.link!==link||msg.repair===true||msg.played==null)
          target.next=Math.max(target.first,msg.next);
        target.link=link;target.alive=now;
        flush(job,entry,target);
        return true;
      }
      const job=output;
      if(!job||job.entry!==entry||job.key!==msg.key||!canHear(entry)||msg.seq>8640000||
          !Number.isSafeInteger(msg.seq)||msg.seq<job.next)return true;
      if(!Array.isArray(msg.parts)||msg.parts.length!==5||
         msg.parts.some(str=>typeof str!=='string'||!str.length||str.length>1024)){
        fallback(job);return true;
      }
      // The spare is unordered. Limit reordering to eight batches and
      // retain only the approved voice payload, never a whole peer message.
      // First admission always starts on ordered control, never on a hedge.
      if(!job.next&&link!==entry.conn)return true;
      if(job.next&&msg.seq!==job.next){
        if(entry.audioV1&&msg.seq-job.next<=8&&!job.future.has(msg.seq))
          job.future.set(msg.seq,msg.parts.slice());
        if(now-job.sent>240)request(job,true);
        return true;
      }
      decode(job,msg,now);
      while(job===output&&job.future.has(job.next)){
        const seq=job.next,parts=job.future.get(seq);
        job.future.delete(seq);decode(job,{seq,parts},now);
      }
      return true;
    }
    function decode(job,msg,now){
      try{
        if(job.codec.decodeQueueSize>170)throw Error();
        if(!job.next)job.first=msg.seq;
        let stamp=msg.seq*100000;
        for(const str of msg.parts){
          const data=Uint8Array.from(atob(str),c=>c.charCodeAt(0));
          job.codec.decode(new EncodedAudioChunk({type:'key',timestamp:stamp,duration:20000,data}));
          stamp+=20000;
        }
        if(job.next){
          const delta=now-job.last;
          if(delta>30&&delta<245)job.jitter=.875*job.jitter+.125*Math.abs(delta-100);
        }
        job.next=msg.seq+1;job.last=now;
        // Forward only newly verified publisher frames. A new listener cannot
        // rewind the teacher's queue. Never forward extra message properties.
        if(relaying&&input&&sending()){
          const relay=input;
          relay.frames.push({frame:{seq:relay.seq++,parts:msg.parts.slice()},at:now});
          if(relay.frames.length>history)relay.frames.shift();
          for(const [to,target] of relay.targets)flush(relay,to,target);
        }
      }catch{fallback(job)}
    }
    function reconcile(){
      if(!supported()){reset();return}
      if(input){
        if(!sending())stopInput();
        else{
          for(const entry of input.targets.keys())if(!canSend(entry))input.targets.delete(entry);
          if(!input.targets.size)stopInput();
        }
      }
      if(output&&!canHear(output.entry))stopOutput();
      const entry=v.get(upstream());
      if((feed?feed.stream:M)&&!output&&disabled!==live()&&canHear(entry))startOutput(entry);
    }
    function handover(){
      // The publisher knows about a local route change even if the receiver
      // cannot get a request through. Race a bounded, admitted span once,
      // with the original sequence numbers. Never move the sender cursor.
      const now=performance.now(),job=input;
      if(output?.next&&now-output.last>135&&writable(output.entry.audioLink)){
        // Ask again once the route is validated. A pre-switch request
        // may still be in flight on the former network.
        request(output,true,output.link!==output.entry.audioLink);
      }
      if(!job||!sending())return;
      for(const [entry,target] of job.targets){
        const other=entry.audioLink;
        if(!target.ack||!canSend(entry)||!entry.audioV1||!writable(other)||
           now-(target.lastBurst??-Infinity)<1200||now-target.alive>2200)continue;
        target.lastBurst=now;
        target.raceUntil=now+800;
        target.raceFrom=job.seq;
        for(const {frame,at} of job.frames.slice(-7)){
          if(frame.seq<target.first||now-at>720)continue;
          if(!writable(other)||!post(entry,{t:'opusFrame',live:live(),key:target.key,...frame},other))break;
        }
      }
    }
    return {receive,reconcile,reset,handover,holding:()=>!!output&&canHear(output.entry),rebind(entry){if(output?.entry===entry)request(output,true)}};
  }
  let solo;
  function reset(){
    solo?.reset();solo=null;
    for(const engine of channels.values())engine.reset();
    channels.clear();
  }
  function sync(){
    if(disposed||pending||!available&&!group)return;
    pending=true;
    queueMicrotask(()=>{
      pending=false;
      if(!allowed()){reset();return}
      if(!circle){
        if(channels.size)reset();
        if(available)(solo??=channel()).reconcile();
        return;
      }
      if(solo)reset();
      if(!group||!tilawaAudio.groupAudio())return reset();
      for(const [feed,engine] of channels){
        if(feeds.get(feed.id)!==feed||!feed.stream||feed.muted||!g.has(feed.id)||b.has(feed.id)){
          engine.reset();channels.delete(feed);
        }
      }
      for(const feed of feeds.values()){
        if(!feed.stream||feed.muted||!g.has(feed.id)||b.has(feed.id))continue;
        if(!channels.has(feed)&&channels.size<7)channels.set(feed,channel(feed));
        channels.get(feed)?.reconcile();
      }
    });
  }
  function receive(entry,msg,link=entry?.conn){
    if(!audioTypes.has(msg?.t))return false;
    if(!allowed()||!admitted(entry)||link!==entry.conn&&(!entry.audioV1||!link||link!==entry.audioLink))return true;
    if(!circle){
      if(!msg.circle&&!msg.source&&available&&entry.opusV1)(solo??=channel()).receive(entry,msg,link);
      return true;
    }
    if(group&&entry.opusGroup&&msg.circle===circle&&typeof msg.source==='string'){
      const feed=feeds.get(msg.source);
      if(feed&&msg.live===feed.code)channels.get(feed)?.receive(entry,msg,link);
    }
    return true;
  }
  if(available||group)window.addEventListener('tilawa-audio-status',sync);
  function dispose(){
    disposed=true;
    if(available||group)window.removeEventListener('tilawa-audio-status',sync);
    reset();
  }
  return {available,group,receive,sync,reset,dispose,handover(){
    if(!allowed())return;
    solo?.handover();
    for(const engine of channels.values())engine.handover();
  },holding:feed=>!!channels.get(feed)?.holding(),rebind(entry){
    solo?.rebind(entry);
    for(const engine of channels.values())engine.rebind(entry);
  }};
})();
