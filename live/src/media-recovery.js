// Scoped to one room. A handover may affect a media connection without
// affecting its separate control connection. Never replace a healthy call.
const mediaChecks=new Set();
function confirmAudio(peer){
  for(const check of mediaChecks)if(check.peer===peer)check(true);
}
function watchLink(call,done,receiving=false){
  usageMeter?.wake();
  const pc=call.peerConnection;
  if(!pc?.addEventListener)return;
  let timer=null,track=null,stopped=false;
  const quality=roomQuality(pc,receiving,()=>!S&&!Te&&!stopped,()=>g.size>4);
  const progress=roomProgress({
    valid:()=>!S&&!Te&&!stopped&&track?.readyState==='live'&&track.enabled,
    pending:()=>{
      const entry=v.get(call.peer);
      return !!entry?.routeAttempt||!!entry?.routeIncoming||!!entry?.probe||$;
    },
    read:async()=>{
      const stats=await pc.getStats();
      for(const report of stats.values()){
        if(report.type==='inbound-rtp'&&(report.kind||report.mediaType)==='audio'&&
            Number.isFinite(report.packetsReceived)){
          // A successful student stream must not use up the next outage's
          // retry budget. Only count packets from the current accepted call.
          if(!stopped&&e&&q===call&&N&&N===L&&report.packetsReceived>=60&&
              repairBudget?.offer===N&&repairBudget.epoch===A)repairBudget=null;
          return report.packetsReceived;
        }
      }
      return null;
    },
    failed:()=>fault(true)
  });
  function clean(){
    if(stopped)return;
    stopped=true;progress.cancel();quality.close();clearTimeout(timer);mediaChecks.delete(check);
    pc.removeEventListener('connectionstatechange',check);
    pc.removeEventListener('iceconnectionstatechange',check);
    track?.removeEventListener('mute',check);
    track?.removeEventListener('unmute',check);
  }
  function fault(starved=false){
    if(stopped)return;
    clean();if(!S)done(starved);
  }
  function stalled(){
    return pc.connectionState==='disconnected'||pc.iceConnectionState==='disconnected'||
      (track?.muted&&track.readyState==='live');
  }
  function check(handover=false){
    if(stopped||S){clean();return}
    if(pc.connectionState==='failed'||pc.iceConnectionState==='failed'||pc.connectionState==='closed'){
      fault();return;
    }
    if(Te||handover===true||stalled())quality.forget();
    if(Te)progress.cancel();
    else if(handover===true&&receiving)progress.begin();
    if(!stalled()||Te){
      clearTimeout(timer);timer=null;
      if(pc.connectionState==='connected'){
        if(!e&&q===call&&C===x&&L===N)clearTimeout(I);
        quality.link();
      }
      return;
    }
    if(timer===null)timer=setTimeout(()=>{
      timer=null;
      if(!S&&!Te&&stalled())fault();
    },track?.muted&&pc.connectionState==='connected'?5000:2400);
  }
  check.peer=call.peer;
  mediaChecks.add(check);
  pc.addEventListener('connectionstatechange',check);
  pc.addEventListener('iceconnectionstatechange',check);
  call.on('close',clean);call.on('error',clean);
  if(receiving)call.on('stream',stream=>{
    if(stopped||track)return;
    track=stream.getAudioTracks()[0];
    quality.watch(roomPlayout(pc.getReceivers?.().find(r=>r.track===track)));
    track?.addEventListener('mute',check);
    track?.addEventListener('unmute',check);
    check();
  });
  check();
}

// Preserve only a previously accepted, still-current solo offer across a
// media-only failure. Reuse the exact same track (including its mute state).
// ne() clears both timers on stop, removal, loss of admission or turn change.
let repairBudget;
function repairReader(call,starved=false){
  if(!T||circle||!N||L!==N||!v.get(e?C:k)?.ready||(!e&&C!==x))return false;
  const offer=N,epoch=A;
  if(!e&&!R?.getAudioTracks().some(track=>track.readyState==='live'))return false;
  const now=performance.now();
  if(!repairBudget||repairBudget.offer!==offer||repairBudget.epoch!==epoch||now-repairBudget.start>=30000)
    repairBudget={offer,epoch,start:now,attempts:0};
  if(++repairBudget.attempts>4)return false;
  q=null;clearTimeout(I);clearTimeout(G);
  try{call.close()}catch{}
  const current=()=>!S&&T&&!circle&&A===epoch&&N===offer&&L===offer&&v.get(e?C:k)?.ready;
  if(e){
    const stale=M;M=null;m(stale);i(null);
    for(const peer of [...y.keys()])te(peer);
  }
  I=setTimeout(()=>{
    if(!current())return;
    if(e){ne();ee()}else le();
  },e?26000:18000);
  function retry(){
    if(!current()||q)return;
    if(!Te&&!$){
      if(e)Y(v.get(C),{t:'ready',offer,epoch,replaceCall:call.connectionId});
      else {me();return}
    }
    G=setTimeout(retry,1700);
  }
  G=setTimeout(retry,starved&&e?30:e?350:700);
  return true;
}
