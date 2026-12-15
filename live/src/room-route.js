// WebView can keep announcing the previous network's private host address
// after a validated Android handover, even for newly created connections.
// Correct only the literal address in our own UDP host candidates. A relay,
// public address, IPv6, anonymised mDNS candidate or VPN is never rewritten.
function roomRoute(resolve,active,admitted){
  const hosts=new WeakMap();
  function privateV4(value){
    if(typeof value!=='string'||!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value))return false;
    const bytes=value.split('.').map(Number),[a,b]=bytes;
    if(bytes.join('.')!==value||bytes.some(n=>n>255))return false;
    return a===10||a===172&&b>=16&&b<32||a===192&&b===168||a===100&&b>=64&&b<128;
  }
  function update(info){
    if(!active())return null;
    let address;
    try{address=resolve(info.sent)}catch{return null}
    if(!privateV4(address)||info.sent===address)return null;
    const fields=info.candidate.candidate.split(' ');
    fields[4]=address;
    return {...info.candidate,candidate:fields.join(' ')};
  }
  function bind(peer){
    const socket=peer.socket;
    if(!socket||typeof socket.send!=='function')return;
    const send=socket.send.bind(socket);
    socket.send=packet=>{
      if(packet?.type!=='CANDIDATE')return send(packet);
      const {payload,dst}=packet;
      const local=payload?.candidate;
      if(typeof local?.candidate!=='string')return send(packet);
      const fields=local.candidate.split(' ');
      if(fields[2]?.toLowerCase()!=='udp'||fields[6]!=='typ'||fields[7]!=='host'||
         !privateV4(fields[4]))return send(packet);
      const call=peer.getConnection(dst,payload.connectionId);
      if(!call)return send(packet);
      const candidate=typeof local.toJSON==='function'?local.toJSON():{...local};
      const info={sent:fields[4],candidate};
      hosts.set(call,info);
      // Let the normal join/authentication path decide admission. Do not
      // disclose an updated route to a new or pending participant.
      if(!admitted(dst))return send(packet);
      const fixed=update(info);
      if(!fixed)return send(packet);
      info.sent=fixed.candidate.split(' ')[4];
      return send({...packet,payload:{...payload,candidate:fixed}});
    };
  }
  function refresh(peer){
    if(!peer?.open||peer.disconnected||peer.destroyed||!active())return false;
    let changed=false;
    // Trickling the new route to an existing connection preserves the
    // original DTLS session, mute state, floor grants and local tracks.
    for(const [id,calls] of Object.entries(peer.connections||{})){
      if(!admitted(id))continue;
      for(const call of calls){
        const info=hosts.get(call),pc=call.peerConnection;
        if(!info||!pc||pc.signalingState==='closed')continue;
        const candidate=update(info);
        if(!candidate)continue;
        try{
          peer.socket.send({type:'CANDIDATE',dst:id,payload:{type:call.type,connectionId:call.connectionId,candidate}});
          info.sent=candidate.candidate.split(' ')[4];changed=true;
        }catch{/* Let the existing bounded signaling retry handle it. */}
      }
    }
    return changed;
  }
  return {bind,refresh};
}
