// Scoped to one room. A handover may affect a media connection without
// affecting its separate control connection. Never replace a healthy call.
const mediaChecks=new Set();
function watchLink(call,done,receiving=false){
  usageMeter?.wake();
  const pc=call.peerConnection;
  if(!pc?.addEventListener)return;
  let timer=null,track=null,stopped=false,sampleTimer=null,route=0;
  function cancelSample(){
    ++route;clearTimeout(sampleTimer);sampleTimer=null;
  }
  // Read only the local inbound audio counter twice after a route change.
  // No audio, addresses or network statistics leave this device.
  async function received(){
    try{
      const stats=await pc.getStats();
      for(const report of stats.values()){
        if(report.type==='inbound-rtp'&&(report.kind||report.mediaType)==='audio'&&
            Number.isFinite(report.packetsReceived))return report.packetsReceived;
      }
    }catch{/* A closed connection is handled by its own events. */}
    return null;
  }
  async function sample(){
    cancelSample();
    const ticket=route;
    const valid=()=>!S&&!Te&&!stopped&&ticket===route&&track?.readyState==='live'&&track.enabled;
    if(!valid())return;
    const first=await received();
    if(!valid()||first===null)return;
    sampleTimer=setTimeout(async()=>{
      sampleTimer=null;
      if(!valid())return;
      const last=await received();
      if(valid()&&last===first)fault();
    },3200);
  }
  function clean(){
    if(stopped)return;
    stopped=true;cancelSample();clearTimeout(timer);mediaChecks.delete(check);
    pc.removeEventListener('connectionstatechange',check);
    pc.removeEventListener('iceconnectionstatechange',check);
    track?.removeEventListener('mute',check);
    track?.removeEventListener('unmute',check);
  }
  function fault(){
    if(stopped)return;
    clean();if(!S)done();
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
    if(Te)cancelSample();
    else if(handover===true&&receiving)sample();
    if(!stalled()||Te){
      clearTimeout(timer);timer=null;
      if(pc.connectionState==='connected'){
        if(!e&&q===call&&C===x&&L===N)clearTimeout(I);
        limitLink(pc);
      }
      return;
    }
    if(timer===null)timer=setTimeout(()=>{
      timer=null;
      if(!S&&!Te&&stalled())fault();
    },track?.muted&&pc.connectionState==='connected'?5000:2400);
  }
  mediaChecks.add(check);
  pc.addEventListener('connectionstatechange',check);
  pc.addEventListener('iceconnectionstatechange',check);
  call.on('close',clean);call.on('error',clean);
  if(receiving)call.on('stream',stream=>{
    if(stopped||track)return;
    track=stream.getAudioTracks()[0];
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
function repairReader(call){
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
  },18000);
  function retry(){
    if(!current()||q)return;
    if(!Te&&!$){
      if(e)Y(v.get(C),{t:'ready',offer,epoch});
      else {me();return}
    }
    G=setTimeout(retry,1700);
  }
  G=setTimeout(retry,e?350:700);
  return true;
}
