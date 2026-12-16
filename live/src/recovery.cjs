// Adapt only the standalone app. Fail the build if the shared room changes.
module.exports=function recovery(source,media,rebind){
  function edit(before,after){
    if(source.split(before).length!==2)throw Error('Review connection adapter: '+before);
    source=source.replace(before,()=>after);
  }
  edit('}catch{ie();return}w=t;const n=()=>!S&&w===t;',`}catch{ie();return}
    w=t;androidRoute?.bind(t);
    const n=()=>!S&&w===t;`);
  const start=source.indexOf('  function limitLink(pc){');
  if(source.split('limitLink(').length!==3)throw Error('Review sender policy callers');
  const end=source.indexOf('  function sendFeed(',start);
  if(start<0||end<start)throw Error('Missing media link hook');
  edit(source.slice(start,end),media+'\n'+rebind+'\n');
  edit('t.on("connection",(t=>n()&&e&&T?we(t):t.close()))',`t.on("connection",conn=>{
    if(!n()||!T){conn.close();return}
    if(conn.metadata?.tilawaRoute===3){attachPath(v.get(conn.peer),conn,false,true);return}
    if(conn.metadata?.tilawaRoute===2){attachPath(v.get(conn.peer),conn,false);return}
    if(e)we(conn);else conn.close()
  })`);
  edit('    clearTimeout(entry.probeTimer);\n    entry.conn.peerConnection?',`    clearAudioPath(entry);
    entry.routeAttempt?.cancel();entry.routeIncoming?.cancel();
    clearTimeout(entry.routeRetry);entry.routeRetry=null;
    clearTimeout(entry.probeTimer);
    entry.conn.peerConnection?`);
  edit('  function lostLink(entry){\n    const id=entry.conn.peer;',`  function lostLink(entry){
    const id=entry.conn.peer;
    const flight=entry.routeAttempt||entry.routeIncoming;
    if(flight&&eligiblePath(entry)){
      // Only defer transport failures until this in-flight proof times out.
      // An explicit kick, block, leave or stop still removes the entry now.
      flight.lost=true;
      return;
    }`);
  edit('watchDataLink(i);n.on("close",(()=>lostLink(i)));n.on("error",(()=>lostLink(i)));',
    'watchDataLink(i);const lost=()=>{if(i.conn===n)lostLink(i)};n.on("close",lost);n.on("error",lost);');
  edit('n.on("data",(async t=>{try{if(!a())return;', 'i.receive=async t=>{try{if(!a()||reserve.receive(i,t))return;');
  edit('else se(i)}catch{se(i)}}))}let ke=0', 'else se(i)}catch{se(i)}};n.on("data",t=>{if(i.conn===n)i.receive(t)})}let ke=0');
  edit('value:i.challenge,netV1:true','value:i.challenge,netV1:true,routeV2:true,audioV1:!!(reserve.available||reserve.group),opusV1:reserve.available,opusGroup:reserve.group');
  edit('i.netV1=t.netV1===true;i.phase="proof"', 'i.routeV2=t.routeV2===true;i.audioV1=t.audioV1===true;i.opusV1=reserve.available&&t.opusV1===true;i.opusGroup=reserve.group&&t.opusGroup===true;i.netV1=t.netV1===true;i.phase="proof"');
  edit('netV1:true,...credentials', 'netV1:true,routeV2:true,audioV1:!!(reserve.available||reserve.group),opusV1:reserve.available,opusGroup:reserve.group,...credentials');
  edit('i.portraitV1=t.portraitV1===true;i.netV1=t.netV1===true;', 'i.portraitV1=t.portraitV1===true;i.netV1=t.netV1===true;i.routeV2=t.routeV2===true;i.audioV1=t.audioV1===true;i.opusV1=reserve.available&&t.opusV1===true;i.opusGroup=reserve.group&&t.opusGroup===true;');
  // Only the receiver can tell whether new audio reaches it. A route hint
  // rides an existing authenticated ping and carries no network details.
  edit('clearTimeout(entry.probeTimer);entry.probeTimer=null;entry.probe=null;',`clearTimeout(entry.probeTimer);entry.probeTimer=null;entry.probe=null;
      clearTimeout(entry.routeRetry);entry.routeRetry=null;`);
  edit('Y(entry,{t:"pathPing",id});','Y(entry,{t:"pathPing",id,audioCheck:entry.routeV2===true});');
  edit('        Y(entry,{t:"pathPong",id:msg.id});',`        Y(entry,{t:"pathPong",id:msg.id});
        if(msg.audioCheck===true&&entry.routeV2&&g.has(entry.conn.peer)&&!b.has(entry.conn.peer)){
          if(now-(entry.lastAudioCheck??-Infinity)>=1250){
            entry.lastAudioCheck=now;confirmAudio(entry.conn.peer);
          }
        }`);
  // A sleeping peer may be waiting for Android to validate a new default
  // route. Only a ping timeout on an open, admitted link gets this grace.
  // Kicks, actual closes, revocations and explicit exits remain immediate.
  edit('      if(again)lostLink(entry);',`      if(again&&e&&eligiblePath(entry)&&entry.conn.open){
        entry.probeTimer=setTimeout(()=>{
          entry.probeTimer=null;
          if(!S&&!Te&&entry.probe===id&&v.get(entry.conn.peer)===entry)lostLink(entry);
        },22000);
      }else if(again)lostLink(entry);`);
  edit('if(n.t==="ready"&&R&&!q&&n.offer===N&&n.epoch===A&&C===x)me();',`if(n.t==="ready"&&R&&N&&n.offer===N&&n.epoch===A&&C===x){
    // A receiver-only media stall can leave the sender perfectly healthy.
    // Replace only the exact upstream call the teacher stopped receiving.
    if(q&&L===N&&typeof n.replaceCall==="string"&&n.replaceCall===q.connectionId){
      const previous=q;q=null;clearTimeout(G);clearTimeout(I);
      try{previous.close()}catch{}
    }
    if(!q&&!Te&&!$)me();
  }`);
  // Like the call manager in WOW Chat, retain the admitted participant and
  // their healthy audio path while replacing only the broken media call.
  // A feed token, explicit stop, kick or mute still takes precedence.
  edit('map(({id,code,muted,hidden,recording})=>({id,code,muted,hidden,recording}));',
    'map(({id,code,muted,hidden,recording})=>({id,code,muted,hidden,recording,protectedSource:!!(reserve.group&&(id===x||v.get(id)?.opusGroup))}));');
  edit('f.hidden=!!packet.hidden;f.muted=!!packet.muted;', 'f.protectedSource=packet.protectedSource===true;f.hidden=!!packet.hidden;f.muted=!!packet.muted;');
  edit('    clearTimeout(feed?.retry);','    clearTimeout(feed?.retry);clearTimeout(feed?.hold);');
  edit('      m(feed.stream);feed.stream=null;\n      if(S||!T||feeds.get(id)!==feed)return;\n      ee();\n      feed.retry=setTimeout(()=>requestFeed(feed),450);',`      if(S||!T||feeds.get(id)!==feed)return;
      if(feed.stream&&reserve.holding(feed)){
        // Never remove this feed from group snapshots on an RTP-only
        // interruption. Its independent Opus path may still be healthy.
        if(!feed.hold)feed.hold=setTimeout(()=>{
          feed.hold=null;
          if(S||!T||feeds.get(id)!==feed)return;
          m(feed.stream);feed.stream=null;ee();refreshFeeds();
        },6200);
        feed.retry=setTimeout(()=>requestFeed(feed),40);
      }else{
        clearTimeout(feed.hold);feed.hold=null;
        m(feed.stream);feed.stream=null;ee();
        feed.retry=setTimeout(()=>requestFeed(feed),350);
      }`);
  edit('      feed.stream=stream;feed.attempts=0;',`      clearTimeout(feed.hold);feed.hold=null;
      const stale=feed.stream;
      feed.stream=stream;feed.attempts=0;
      if(stale){
        // Reattach the teacher's downlinks without opening a microphone.
        for(const [key,out] of senders)if(out.publisher===id){
          const giveUp=()=>{if(feeds.get(id)===feed&&feed.stream===stream&&senders.get(key)===out)unhook(senders,key)};
          try{
            for(const sender of out.peerConnection.getSenders()){
              const track=stream.getTracks().find(t=>t.kind===sender.track?.kind);
              if(track)Promise.resolve(sender.replaceTrack(track)).catch(giveUp);
              else if(sender.track)giveUp();
            }
          }catch{giveUp()}
        }
        m(stale);
      }`);
  edit('for(const feed of feeds.values())if(!feed.stream&&feed.id!==x&&!receivers.has(feed.id)){',
    'for(const feed of feeds.values())if((!feed.stream||feed.hold)&&feed.id!==x&&!receivers.has(feed.id)){');
  edit('call.answer();watchLink(call,done)','call.answer();watchLink(call,done,true)');
  edit('q=t;clearTimeout(G);I=setTimeout((()=>ce(t))','q=t;clearTimeout(G);clearTimeout(I);I=setTimeout((()=>ce(t))');
  edit('t.answer();usageMeter?.wake()', 't.answer();watchLink(t,starved=>ce(t,starved),true)');
  edit('function ce(t){if(S||t!==q)return;', 'function ce(t,starved=false){if(S||!t||t!==q||repairReader(t,starved))return;');
  edit('J=r;G=setTimeout(de,500)','J=r;G=setTimeout(de,starved?30:500)');
  edit('q=e;e.on("close",(()=>ce(e)));e.on("error",(()=>ce(e)))',
       'q=e;e.on("close",(()=>ce(e)));e.on("error",(()=>ce(e)));watchLink(e,()=>ce(e))');
  edit('J=0;ue(n);if(e){L=N;ee()}',`J=0;ue(n);if(e){
    const resuming=L===N;L=N;ee();
    if(resuming)for(const id of g.keys())if(id!==x&&id!==C)fe(id);
  }`);
  edit('if(S||e||!T||$||!L||C===x||q)return;', 'if(S||e||!T||Te||$||!L||C===x||q)return;');
  edit('    if((feed.attempts||0)>=5)', '    if(Te||$){feed.retry=null;return}\n    if((feed.attempts||0)>=5)');
  edit('    syncTeacherView();\n    if(!e)de();','    syncTeacherView();refreshFeeds();\n    if(!e)de();');
  edit('if(S||Te||document.hidden||v.get(entry.conn.peer)!==entry)return;',
       'if(S||Te||(document.hidden&&!tilawaAudio?.active())||v.get(entry.conn.peer)!==entry)return;');
  edit('const r=n.peer;if(S||P||!p(r)',`const r=n.peer;
    // An incumbent data link may be half-open. Verify it independently;
    // the new connection must still go through normal admission.
    if(!S&&e&&T&&!P&&v.get(r)?.ready)probe(v.get(r));
    if(S||P||!p(r)`);
  edit('  function networkHint(){\n    if(S||networkTick)return;\n    networkTick=setTimeout(()=>{networkTick=null;if(navigator.onLine!==false)Ee()},300);',
  `  let nativeLost=false,routeTimer=null,routePending=false;
  const androidRoute=bundled?roomRoute(
    address=>window.prompt('tilawa-room-audio','route:'+address),
    ()=>!S&&!Te&&!!tilawaAudio?.active(),
    id=>T&&v.get(id)?.ready&&g.has(id)&&!b.has(id)
  ):null;
  function resumeRoute(){
    if(!androidRoute||!T||!tilawaAudio?.active())return;
    clearTimeout(routeTimer);
    routePending=true;
    // A pre-handover WebSocket can appear open for many seconds. Keep all
    // WebRTC calls, and refresh only signaling if the control path is stale.
    if($||!w?.open)return;
    // Publish the new address over a still-usable signaling socket first.
    // Only restart signaling for a link whose continuity check is pending.
    androidRoute.refresh(w);
    routeTimer=setTimeout(()=>{
      routeTimer=null;
      if(S||Te||!T||!routePending||$||!w?.open||!tilawaAudio?.active())return;
      if(Array.from(v.values()).some(item=>item.ready&&item.probe)){
        try{w.disconnect()}catch{}
        oe();
      }else{
        routePending=false;androidRoute.refresh(w);
      }
    },135);
  }
  function networkHint(event){
    if(S)return;
    const native=event?.type==='tariq-network';
    if(native){
      if(event.detail==='available')reserve.handover();
      nativeLost=event.detail==='lost';
      clearTimeout(networkTick);networkTick=null;
      if(nativeLost){Me();return}
    }
    if(nativeLost||networkTick)return;
    const validated=native&&event.detail==='available';
    networkTick=setTimeout(()=>{
      networkTick=null;
      if(validated||navigator.onLine!==false)Ee(validated||event?.type==='change');
      if(validated)resumeRoute();
    },validated?30:300);`);
  edit('},delays[F]+Math.random()*150);','},routePending&&F===0?20:delays[F]+Math.random()*150);');
  edit('    clearTimeout(W);W=null;F=0;$=false;',`    clearTimeout(W);W=null;F=0;$=false;
    if(routePending){routePending=false;renewPaths()}`);
  edit('    Te=true;\n    clearTimeout(W);',`    Te=true;
    clearTimeout(routeTimer);routePending=false;
    for(const entry of v.values()){
      clearTimeout(entry.probeTimer);entry.probeTimer=entry.probe=null;
      clearTimeout(entry.routeRetry);entry.routeRetry=null;
      entry.sentProbe=-Infinity;
    }
    for(const check of mediaChecks)check();
    clearTimeout(W);`);
  edit('  function Ee(){\n    if(S)return;\n    Te=false;clearTimeout(Ce);',`  function Ee(handover){
    if(S)return;
    const changed=Te||handover===true;
    Te=false;clearTimeout(Ce);
    for(const check of mediaChecks)check(changed);`);
  edit('    X();refreshFeeds();syncTeacherView();',`    X();refreshFeeds();syncTeacherView();
    if(!e&&!circle&&L&&!q&&C!==x&&!$){J=0;de()}`);
  edit('    transientAdmissions.clear();','    transientAdmissions.clear();clearTimeout(routeTimer);routePending=false;\n    for(const check of mediaChecks)check();');
  edit('if(!o.connected||!i){Ee.setStream(null);return}',`if(!o.connected||!i){
    tilawaAudio?.sync('',o.reconnecting);Ee.setStream(null);return
  }`);
  edit('S=true;T=false;changeCircle(\'\');stopNetwork();',"S=true;T=false;reserve.dispose();changeCircle('');stopNetwork();");
  edit('onVoice=()=>{},onState:r','onVoice=()=>{},onProtected=()=>{},onTail=()=>{},onState:r');
  edit('function X(){if(!S)r({group:', 'function X(){reserve.sync();if(!S)r({group:');
  edit('function ne(){studioTrack=null;', 'function ne(keep=false){if(!keep)reserve.reset();studioTrack=null;');
  edit('const n=L,r=J;ne();L=n;', 'const n=L,r=J;ne(true);L=n;');
  edit('i(e)}function fe(t)', 'i(e);reserve.sync()}function fe(t)');
  edit('player.muted=!!activeExample?.playing||!!feed.muted;', `player.muted=!!activeExample?.playing||!!feed.muted;
        player.volume=protectedFeeds.has(id)?0:1;`);
  edit('function Mt(){if(o?.group)', `  let tailNoted=false;
  const protectedFeeds=new Set();
  function readerTail(state){
    const ready=state==='done';
    ce.querySelector('use')?.setAttribute('href',ready?'#i-check':'#i-stop');
    if(state){
      ce.setAttribute('aria-description',ready?'اكتمل تشغيل آخر مقطع مرصود':'ما زال الصوت قيد الوصول');
      if(!tailNoted){
        tailNoted=true;
        message('بعد آخر كلمة انتظر علامة الصح على زر الإيقاف حتى يكتمل تشغيل المقطع.');
      }
    }else{ce.removeAttribute('aria-description');tailNoted=false}
  }
  function protectedAudio(on,failed,id){
    if(id!==undefined){
      if(on)protectedFeeds.add(id);else protectedFeeds.delete(id);
      const player=players.get(id);
      if(player)player.volume=on?0:1;
      return;
    }
    S.volume=on?0:1;
    if(on)message('حماية التلاوة مفعّلة. يتكيّف الصوت مع الاتصال.');
    else if(failed)message('تعذّرت الحماية. عُدنا إلى مسار الصوت المباشر.');
  }
  function Mt(){if(o?.group)`);
  edit('onStream:qt,onChat:St,','onStream:qt,onProtected:protectedAudio,onTail:readerTail,onChat:St,');
  edit('onStream:c(W.onStream),','onStream:c(W.onStream),onProtected:c(W.onProtected),onTail:c(W.onTail),');
  edit('tilawaAudio?.reset();','readerTail(\'\');protectedFeeds.clear();protectedAudio(false);tilawaAudio?.reset();');
  return source;
};
