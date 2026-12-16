// One bounded observation window per receiver, even if Android, the browser
// and the remote peer signal the same handover. Compare increments, never
// absolute packet counts. A last in-flight packet is not proof of recovery.
function roomProgress({read,valid,pending,failed}){
  let job=null;
  function cancel(){
    if(job)clearTimeout(job.timer);
    job=null;
  }
  function begin(){
    if(!valid()){cancel();return}
    const now=performance.now();
    if(job){
      job.until=Math.min(job.start+8000,now+4200);
      return;
    }
    const run=job={start:now,until:now+4200,last:null,changed:now,timer:null};
    async function measure(){
      if(job!==run)return;
      if(!valid()){cancel();return}
      let count;
      try{count=await read()}catch{count=null}
      if(job!==run)return;
      if(!valid()){cancel();return}
      const time=performance.now();
      if(!Number.isFinite(count)||count!==run.last){
        run.last=count;run.changed=time;
      }else if(time-run.changed>=700&&!pending()){
        cancel();failed();return;
      }
      if(time>=run.until){
        // Do not tear down a stream while a control path is still being
        // authenticated. Its completion triggers a fresh check.
        cancel();return;
      }
      run.timer=setTimeout(measure,time-run.start<1500?250:500);
    }
    measure();
  }
  return {begin,cancel};
}

// Keep the engine's original target, including null, and release only
// hints still owned by this receiver. Three clean windows prevent flapping.
function roomPlayout(receiver){
  if(!receiver||!('jitterBufferTarget' in receiver))return ()=>{};
  let prior,owned=null,quality=0,clean=0,overridden=false;
  function update(ended=false){
    try{
      if(overridden)return;
      const target=ended===true?0:document.hidden&&tilawaAudio?.active()?120:quality;
      if(owned!==null&&receiver.jitterBufferTarget!==owned){
        overridden=true;return;
      }
      if(owned===null)prior=receiver.jitterBufferTarget;
      if(!target||prior!=null&&(!Number.isFinite(prior)||prior>=target)){
        if(owned!==null)receiver.jitterBufferTarget=prior;
        owned=null;
      }else if(owned!==target){
        receiver.jitterBufferTarget=target;owned=target;
      }
    }catch{/* Unsupported WebView. */}
  }
  document.addEventListener('visibilitychange',update);
  update();
  const release=()=>{document.removeEventListener('visibilitychange',update);update(true)};
  release.tune=(hint,reset=false)=>{
    if(reset){clean=quality=0}
    else if(hint){quality=Math.max(quality,hint);clean=0}
    else if(++clean>=3)quality=0;
    update();
  };
  return release;
}

// Per-call policy adapted from the WOW Chat call manager. No IPs, peer IDs
// or audio samples leave the device. Never let one weak path slow the room.
function roomQuality(pc,receiving,alive,large){
  let playout,probe,closed=false,epoch=0,pair='',previous=null,inflight=0;
  let uplink=null;
  const seen=new WeakSet();
  const current=()=>!closed&&alive()&&pc.connectionState==='connected'&&
    !['closed','failed','disconnected','checking'].includes(pc.iceConnectionState);
  function forget(){
    epoch++;pair='';previous=null;playout?.tune?.(0,true);
    if(uplink)uplink.bad=uplink.good=0;
    clearTimeout(probe);probe=null;
  }
  function setSender(sender,initial,congested){
    if(!sender.getParameters||!sender.setParameters)return;
    try{
      const params=sender.getParameters(),enc=params.encodings;
      if(!enc?.length)return;
      const video=sender.track?.kind==='video';
      if(!video){
        for(const row of enc)row.maxBitrate=Math.min(row.maxBitrate??40000,40000);
        Promise.resolve(sender.setParameters(params)).catch(()=>{});
        return;
      }
      if(uplink?.sender!==sender||uplink.track!==sender.track)
        uplink={sender,track:sender.track,bad:0,good:0,busy:false,caps:null};
      const link=uplink;
      if(link.busy||enc.length!==1||enc[0].active===false)return;
      const row=enc[0],caps={};
      const defaults={maxBitrate:large()?210000:420000,maxFramerate:18};
      for(const key of Object.keys(defaults)){
        const original=row[key];
        if(initial){
          row[key]=Math.min(original??Infinity,defaults[key]);
        }else if(congested){
          const value=Math.min(defaults[key],key==='maxBitrate'?165000:10);
          if(original!=null&&original<=value)continue;
          caps[key]={original,value};row[key]=value;
        }else{
          // A newer camera policy or a stricter limit always wins.
          const saved=link.caps?.[key];
          if(saved&&original===saved.value)row[key]=Math.min(saved.original??Infinity,defaults[key]);
        }
      }
      if(congested&&!Object.keys(caps).length)return;
      link.busy=true;
      Promise.resolve(sender.setParameters(params)).then(()=>{
        if(!closed&&link===uplink&&link.track===sender.track)link.caps=congested?caps:null;
      }).catch(()=>{}).finally(()=>{link.busy=false});
    }catch{if(uplink?.sender===sender)uplink.busy=false}
  }
  function link(){
    if(!current())return;
    for(const sender of pc.getSenders?.()||[]){
      if(!sender.track||seen.has(sender.track))continue;
      seen.add(sender.track);setSender(sender,true,false);
    }
    if(pc.getStats&&!probe&&(uplink||receiving&&playout?.tune))schedule(2600);
  }
  function tune(stats){
    const rows=Array.from(stats.values());
    const selected=rows.find(r=>r.type==='transport'&&r.selectedCandidatePairId)?.selectedCandidatePairId;
    const route=rows.find(r=>r.type==='candidate-pair'&&r.state==='succeeded'&&(selected?r.id===selected:r.nominated));
    const next=selected||route?.id||'';
    if(pair!==next){
      previous=null;pair=next;playout?.tune?.(0,true);
      if(uplink)uplink.bad=uplink.good=0;
    }
    const kind=row=>row.kind||row.mediaType;
    if(receiving){
      const row=rows.find(r=>r.type==='inbound-rtp'&&kind(r)==='audio');
      const last=previous;
      previous=row;
      if(row&&last&&row.id===last.id&&row.ssrc===last.ssrc&&row.packetsReceived>last.packetsReceived){
        const count=row.totalSamplesReceived-last.totalSamplesReceived;
        const missing=row.concealedSamples-last.concealedSamples;
        const ratio=count>=800&&missing>=0&&missing<=count?missing/count:null;
        const jitter=Number.isFinite(row.jitter)&&row.jitter>=0?row.jitter:null;
        if(jitter!=null||ratio!=null)
          playout?.tune?.(jitter>=.055||ratio>=.06?100:jitter>=.025||ratio>=.025?65:0);
      }
    }
    const video=uplink;
    if(!video||video.busy||video.sender.track!==video.track||
        !pc.getSenders().includes(video.sender))return;
    const track=video.track;
    const rtt=route?.currentRoundTripTime;
    const far=rows.filter(r=>r.type==='remote-inbound-rtp'&&Number.isFinite(r.fractionLost)&&r.fractionLost>=0);
    if(!track.enabled||track.muted||track.readyState==='ended'||(!Number.isFinite(rtt)&&!far.length)){
      video.good=video.bad=0;return;
    }
    const bad=rtt>.6||far.some(r=>r.fractionLost>=(kind(r)==='audio'?.04:.08));
    const good=(!Number.isFinite(rtt)||rtt<.25)&&far.every(r=>r.fractionLost<.03);
    video.bad=bad?video.bad+1:0;video.good=good?video.good+1:0;
    if(video.caps?video.good>=3:video.bad>=2){
      video.good=video.bad=0;setSender(video.sender,false,!video.caps);
    }
  }
  function schedule(ms){
    probe=setTimeout(async()=>{
      probe=null;
      if(!current())return;
      schedule(3600);
      const id=++epoch;
      if(inflight>=2)return;
      const started=performance.now();inflight++;
      try{
        const stats=await pc.getStats();
        if(id===epoch&&current()&&performance.now()-started<3500)tune(stats);
      }catch{/* Leave native behavior alone on unavailable stats. */}
      finally{inflight--}
    },ms);
  }
  return {link,watch(fn){playout=fn;link()},forget,close(){closed=true;forget();playout?.()}};
}
