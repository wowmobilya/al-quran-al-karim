// Replace the transport of a CURRENT member without rejoining the room.
// Both participants prove knowledge of two random values exchanged inside
// the original authenticated DTLS channel. Bind proofs to the replacement
// DTLS fingerprints, the role, unique connection IDs and fresh challenges.
// No proof or key is placed in signaling metadata.
function eligiblePath(entry){
  return !S&&T&&!Te&&!P&&entry?.ready&&entry.routeV2&&
    v.get(entry.conn.peer)===entry&&g.has(entry.conn.peer)&&!b.has(entry.conn.peer);
}
function finishPath(entry,conn){
  const prior=entry.conn;
  clearWatch(entry);
  entry.probe=entry.probeTimer=null;
  entry.sentProbe=-Infinity;
  entry.conn=conn;
  watchDataLink(entry);
  const lost=()=>{if(entry.conn===conn)lostLink(entry)};
  conn.on('close',lost);conn.on('error',lost);
  conn.on('data',data=>{if(entry.conn===conn)entry.receive(data)});
  // Let the final confirmation traverse SCTP before closing the old link.
  setTimeout(()=>{try{prior.close()}catch{}},900);
  if(e)ee();else syncTeacherView();
  if(circle){
    for(const [id,call] of [...receivers])if(call.peer===conn.peer)call.close();
    refreshFeeds();
  }else if(!e&&C!==x&&L){
    if(q)ce(q);
    J=0;de();
  }else if(e&&C===conn.peer&&q&&N&&N===L){
    ce(q);
  }else if(!e&&C===x&&q&&R&&N&&N===L){
    ce(q);
  }
}
function attachPath(entry,conn,outgoing){
  const reject=()=>{try{conn.close()}catch{}};
  if(!eligiblePath(entry)||conn.peer!==entry.conn.peer)return reject();
  // A single host-initiated replacement wins simultaneous route changes.
  if(entry.routeAttempt){
    if(entry.routeAttempt.outgoing&&!e&&!outgoing)entry.routeAttempt.cancel();
    else return reject();
  }
  const prior=entry.conn,attempt={outgoing,cancel};
  entry.routeAttempt=attempt;
  const deadline=setTimeout(cancel,4200);
  let stage=outgoing?'opening':'hello',first='',second='';
  function valid(){
    return eligiblePath(entry)&&entry.conn===prior&&entry.routeAttempt===attempt&&conn.open;
  }
  function detach(){
    clearTimeout(deadline);
    if(entry.routeAttempt===attempt)entry.routeAttempt=null;
    conn.off('data',handle);conn.off('close',cancel);conn.off('error',cancel);
  }
  function cancel(){
    if(entry.routeAttempt!==attempt)return;
    detach();reject();
    if(attempt.lost)queueMicrotask(()=>{
      if(!S&&entry.conn===prior&&v.get(prior.peer)===entry)lostLink(entry);
    });
  }
  function adopt(){
    if(!valid())return cancel();
    detach();finishPath(entry,conn);
  }
  async function proof(label){
    const pc=conn.peerConnection;
    const fingerprint=desc=>desc?.sdp?.match(/^a=fingerprint:sha-256 ([0-9a-f:]{95})\s*$/im)?.[1]?.toUpperCase();
    const local=fingerprint(pc?.localDescription),remote=fingerprint(pc?.remoteDescription);
    if(!local||!remote||!conn.connectionId||!prior.connectionId)throw Error('missing channel binding');
    const encoder=new TextEncoder();
    const key=await crypto.subtle.importKey('raw',encoder.encode(entry.challenge+entry.nonce),
      {name:'HMAC',hash:'SHA-256'},false,['sign']);
    const text=JSON.stringify(['tilawa.route.2',k,e?conn.peer:x,prior.connectionId,conn.connectionId,
      outgoing?local:remote,outgoing?remote:local,label,first,second]);
    return d(await crypto.subtle.sign('HMAC',key,encoder.encode(text)));
  }
  function send(packet){
    if(!valid())return cancel();
    conn.send(packet);
  }
  async function handle(packet){
    try{
      if(!valid()||!packet||typeof packet!=='object')return cancel();
      const step=stage;stage='checking';
      if(step==='hello'&&typeof packet.hello==='string'&&/^[a-f0-9]{32}$/.test(packet.hello)){
        first=packet.hello;second=u();
        const signature=await proof('respond');
        stage='confirm';send({challenge:second,signature});return;
      }
      if(step==='reply'&&typeof packet.challenge==='string'&&/^[a-f0-9]{32}$/.test(packet.challenge)){
        second=packet.challenge;
        if(packet.signature!==await proof('respond'))return cancel();
        const signature=await proof('confirm');
        if(!valid())return cancel();
        // No application state until the receiver has finished its async
        // verification. SCTP ordering guarantees the ack precedes its state.
        stage='ack';send({signature});return;
      }
      if(step==='confirm'&&packet.signature===await proof('confirm')){
        if(!valid())return cancel();
        send({accepted:true});adopt();return;
      }
      if(step==='ack'&&packet.accepted===true){adopt();return}
      cancel();
    }catch{cancel()}
  }
  conn.on('close',cancel);conn.on('error',cancel);conn.on('data',handle);
  if(outgoing)conn.on('open',()=>{
    if(!valid())return cancel();
    first=u();stage='reply';try{send({hello:first})}catch{cancel()}
  });
}
function renewPaths(){
  if(S||Te||$||!T||!w?.open||!tilawaAudio?.active())return;
  androidRoute?.refresh(w);
  for(const entry of v.values()){
    if(!eligiblePath(entry)||entry.routeAttempt||!entry.probe)continue;
    if(performance.now()-(entry.lastRoute??-Infinity)<1500)continue;
    entry.lastRoute=performance.now();
    try{
      const link=w.connect(entry.conn.peer,{reliable:true,serialization:'json',metadata:{tilawaRoute:2}});
      if(link)attachPath(entry,link,true);
    }catch{/* Existing liveness probes retain the normal signed rejoin fallback. */}
  }
}
