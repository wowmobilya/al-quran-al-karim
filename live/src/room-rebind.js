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
  // A control-only outage must not interrupt the microphone, audio element
  // or the other members' feeds. The receiver requests repair only on proof
  // of packet loss, including when only the publisher changed networks.
  reserve.rebind(entry);
  confirmAudio(conn.peer);
  if(circle)refreshFeeds();
  else if(!e&&C!==x&&L&&!q){J=0;de()}
}
function attachPath(entry,conn,outgoing){
  const reject=()=>{try{conn.close()}catch{}};
  if(!eligiblePath(entry)||conn.peer!==entry.conn.peer)return reject();
  // Simultaneous handover: each endpoint may have missed the other's
  // first offer while its signaling socket was offline. Keep at most one
  // candidate per direction. Only the teacher commits a winner, after
  // cryptographic verification, before sending its confirmation or ack.
  const slot=outgoing?'routeAttempt':'routeIncoming';
  if(entry[slot]||entry.routeWinner)return reject();
  const prior=entry.conn,attempt={cancel};
  entry[slot]=attempt;
  const deadline=setTimeout(cancel,4200);
  const opening=outgoing?setTimeout(()=>{if(!conn.open)cancel()},1400):null;
  let stage=outgoing?'opening':'hello',first='',second='';
  function valid(){
    return eligiblePath(entry)&&entry.conn===prior&&entry[slot]===attempt&&conn.open&&
      (!entry.routeWinner||entry.routeWinner===attempt);
  }
  function choose(){
    if(!valid())return false;
    if(e)entry.routeWinner=attempt;
    return true;
  }
  function detach(){
    clearTimeout(deadline);clearTimeout(opening);
    if(entry[slot]===attempt)entry[slot]=null;
    if(entry.routeWinner===attempt)entry.routeWinner=null;
    conn.off('data',handle);conn.off('close',cancel);conn.off('error',cancel);
  }
  function cancel(){
    if(entry[slot]!==attempt)return;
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
        if(!choose())return cancel();
        // No application state until the receiver has finished its async
        // verification. SCTP ordering guarantees the ack precedes its state.
        stage='ack';send({signature});return;
      }
      if(step==='confirm'&&packet.signature===await proof('confirm')){
        if(!choose())return cancel();
        send({accepted:true});adopt();return;
      }
      if(step==='ack'&&packet.accepted===true){adopt();return}
      cancel();
    }catch{cancel()}
  }
  conn.on('close',cancel);conn.on('error',cancel);conn.on('data',handle);
  if(outgoing)conn.on('open',()=>{
    clearTimeout(opening);
    if(!valid())return cancel();
    first=u();stage='reply';try{send({hello:first})}catch{cancel()}
  });
}
function renewPaths(){
  if(S||Te||$||!T||!w?.open||!tilawaAudio?.active())return;
  androidRoute?.refresh(w);
  for(const entry of v.values()){
    if(!eligiblePath(entry)||entry.routeRetry||!entry.probe)continue;
    const prior=entry.conn;
    let remaining=3;
    function retry(){
      entry.routeRetry=null;
      if(!eligiblePath(entry)||entry.conn!==prior||!entry.probe||$||!w?.open||!tilawaAudio?.active())return;
      // A missed offer is safe to retry only for the same admitted member
      // on the same control link. Never replay a room join or a floor grant.
      if(--remaining)entry.routeRetry=setTimeout(retry,remaining===2?1600:2900);
      if(entry.routeAttempt||entry.routeWinner)return;
      try{
        const link=w.connect(prior.peer,{reliable:true,serialization:'json',metadata:{tilawaRoute:2}});
        if(link)attachPath(entry,link,true);
      }catch{/* Fall back to the bounded signed rejoin if the route stays unavailable. */}
    }
    retry();
  }
}
