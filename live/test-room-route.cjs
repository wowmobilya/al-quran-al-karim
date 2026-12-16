'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {EventEmitter}=require('node:events');
const {webcrypto,randomBytes}=require('node:crypto');
const read=file=>fs.readFileSync(path.join(__dirname,'src',file),'utf8');
const roomRoute=vm.runInNewContext(read('room-route.js')+';roomRoute');
const privateA='192.168.3.10',privateB='100.70.1.13';
function mockRoute(){
  const packets=[],lookups=[],calls=new Map();
  const peer={open:true,connections:{member:[]},socket:{send:packet=>packets.push(packet)},
    getConnection:(_,id)=>calls.get(id)};
  const state={address:privateA,active:true,approved:true};
  const route=roomRoute(old=>{lookups.push(old);return state.address},()=>state.active,()=>state.approved);
  route.bind(peer);
  function offer(host,transport='udp',type='host'){
    const id='c'+calls.size;
    const call={type:'media',connectionId:id,peerConnection:{signalingState:'stable'}};
    calls.set(id,call);peer.connections.member.push(call);
    peer.socket.send({type:'CANDIDATE',dst:'member',payload:{connectionId:id,type:'media',candidate:{
      toJSON(){return {candidate:this.candidate,sdpMid:'0',sdpMLineIndex:0}},
      candidate:'candidate:29 1 '+transport+' 120 '+host+' 39144 typ '+type+' generation 0'}}});
  }
  const addresses=()=>packets.map(p=>p.payload.candidate.candidate.split(' ')[4]);
  return {peer,route,state,offer,packets,addresses,lookups};
}
test('correct only stale local UDP candidates and handle the return route without duplicates',()=>{
  const {peer,route,state,offer,packets,addresses}=mockRoute();
  offer(privateA);
  state.address=privateB;assert(route.refresh(peer));assert(!route.refresh(peer));
  offer(privateA);
  state.address=privateA;assert(route.refresh(peer));assert(!route.refresh(peer));
  assert.deepEqual(addresses(),[privateA,privateB,privateB,privateA,privateA]);
  assert.equal(packets[1].payload.candidate.sdpMid,'0');
  assert.equal(packets[1].payload.candidate.candidate,'candidate:29 1 udp 120 100.70.1.13 39144 typ host generation 0');
});
test('never expand mDNS, VPN rejection, IPv6, public addresses, TCP, relay or unapproved connections',()=>{
  const {peer,route,state,offer,addresses,lookups}=mockRoute();
  state.address=privateB;
  for(const value of ['host.local','2001:db8::2','203.0.113.1','127.0.0.1','10.0.0.999'])offer(value);
  offer(privateA,'tcp');offer(privateA,'udp','relay');offer(privateA,'udp','srflx');
  state.approved=false;offer(privateA);assert(!route.refresh(peer));
  state.approved=true;state.active=false;offer(privateA);assert(!route.refresh(peer));
  assert.deepEqual(lookups,[]);
  state.active=true;state.address='';assert(!route.refresh(peer));
  state.address='203.0.113.9';assert(!route.refresh(peer));
  assert(!addresses().includes(privateB));
});

const source=read('room-rebind.js');
function pairing({delay=false,corrupt=false,locked=false,swap=false,simultaneous=false,missed=false,standby=false}={}){
  const sides=[],trace=[];
  const fingerprint=byte=>({sdp:'a=fingerprint:sha-256 '+Array(32).fill(byte).join(':')+'\r\n'});
  const host=fingerprint('AA'),guest=fingerprint('BB');
  let release;
  const barrier=new Promise(r=>release=r);
  const challenge=randomBytes(16).toString('hex'),nonce=randomBytes(16).toString('hex');
  for(const e of [true,false]){
    const id=e?'student':'teacher';
    const prior={peer:id,connectionId:'original',close(){this.closed=true}};
    const entry={conn:prior,challenge,nonce:!e&&corrupt?'0'.repeat(32):nonce,ready:true,routeV2:true,audioV1:standby,opusV1:true,
      receive:data=>trace.push(data)};
    const conn=Object.assign(new EventEmitter(),{peer:id,open:true,connectionId:'next',
      peerConnection:{localDescription:e?host:guest,remoteDescription:e?guest:swap?fingerprint('DD'):host},
      close(){this.open=false;this.emit('close')}});
    const subtle=webcrypto.subtle;
    const env={T:true,S:false,Te:false,P:locked,e,x:e?'teacher':'student',k:'teacher',g:new Set([id]),
      v:new Map([[id,entry]]),b:new Set(),circle:false,C:'teacher',L:'',q:null,
      crypto:{subtle:{importKey:subtle.importKey.bind(subtle),async sign(...args){
        if(delay&&!e&&new TextDecoder().decode(args[2]).includes('confirm'))await barrier;
        return subtle.sign(...args);
      }}},u:()=>randomBytes(16).toString('hex'),d:b=>Buffer.from(b).toString('hex'),TextEncoder,
      tilawaAudio:{active:()=>true},
      reserve:{receive(item,msg,link){assert.equal(link,conn);assert.equal(item,entry);if(msg?.t!=='opusWant')return false;trace.push(msg.t);return true},rebind(item){assert.equal(item,entry);assert.notEqual(entry.conn,prior);entry.resumed=true}},
      confirmAudio(peer){assert.equal(peer,id);entry.checked=true},watchDataLink(){},clearWatch(item){item.routeAttempt?.cancel();item.routeIncoming?.cancel()},
      ee(){entry.conn.send('state')},syncTeacherView(){entry.conn.send('sync')},
      performance,queueMicrotask,setTimeout:(fn,ms)=>setTimeout(fn,ms).unref(),clearTimeout};
    vm.runInNewContext(source,env);
    sides.push({conn,entry,prior,env});
  }
  const [a,b]=sides;
  for(const [self,other] of [[a,b],[b,a]])self.conn.send=message=>queueMicrotask(()=>{
    if(self.conn.open&&other.conn.open)other.conn.emit('data',message);
  });
  if(simultaneous){
    for(const self of sides){
      self.reverse=Object.assign(new EventEmitter(),{peer:self.conn.peer,open:true,connectionId:'reverse',
        peerConnection:self.conn.peerConnection,close(){this.open=false;this.emit('close')}});
    }
    for(const [self,other] of [[a,b],[b,a]])self.reverse.send=message=>queueMicrotask(()=>{
      if(self.reverse.open&&other.reverse.open)other.reverse.emit('data',message);
    });
    b.env.attachPath(b.entry,b.reverse,true);a.env.attachPath(a.entry,a.reverse,false);
  }
  if(standby){
    a.env.attachPath(a.entry,a.conn,false,true);
    b.env.attachPath(b.entry,b.conn,true,true);
    b.conn.emit('open');
    return {a,b,trace,release};
  }
  if(!missed)b.env.attachPath(b.entry,b.conn,false);
  else a.conn.open=b.conn.open=false;
  a.env.attachPath(a.entry,a.conn,true);
  if(!missed)a.conn.emit('open');
  if(simultaneous)b.reverse.emit('open');
  return {a,b,trace,release};
}
async function until(check){
  for(let i=0;i<200&&!check();i++)await new Promise(r=>setTimeout(r,5));
  assert(check());
}
test('delay final verification: never forward application state until both peers finish',async()=>{
  const {a,b,trace,release}=pairing({delay:true});
  await new Promise(r=>setTimeout(r,35));
  assert.deepEqual(trace,[]);assert.equal(a.entry.conn,a.prior);
  release();await until(()=>trace.length===2);
  assert(a.entry.checked&&b.entry.checked);assert.equal(a.entry.conn,a.conn);assert.equal(b.entry.conn,b.conn);
  assert.deepEqual(trace.sort(),['state','sync']);
});
test('a different member secret, wrong DTLS binding, a lock or a removed member cannot claim a path',async()=>{
  for(const options of [{corrupt:true},{swap:true},{locked:true},{delay:true}]){
    const {a,b,release,trace}=pairing(options);
    if(options.delay)b.env.v.clear();
    release();await until(()=>!a.conn.open||!b.conn.open);
    assert.deepEqual(trace,[]);assert.equal(a.entry.conn,a.prior);assert.equal(b.entry.conn,b.prior);
    a.entry.routeAttempt?.cancel();b.entry.routeAttempt?.cancel();
  }
});

// Deterministic windows. No audio devices, real timers or network traffic.
function monitor(){
  let now=0,seq=0;
  const jobs=new Map(),state={count:10,failures:0,reads:0,valid:true,pending:false};
  const env={performance:{now:()=>now},setTimeout(fn,ms){
    jobs.set(++seq,{at:now+ms,fn});return seq;
  },clearTimeout(id){jobs.delete(id)}};
  vm.runInNewContext(read('room-progress.js'),env);
  const check=env.roomProgress({
    read:()=>{state.reads++;return state.count},valid:()=>state.valid,pending:()=>state.pending,
    failed(){state.failures++}
  });
  async function advance(ms){
    const end=now+ms;
    await new Promise(r=>setImmediate(r));
    while(jobs.size){
      assert.equal(jobs.size,1);
      const [id,job]=jobs.entries().next().value;
      if(job.at>end)break;
      now=job.at;jobs.delete(id);await job.fn();
    }
    now=end;
  }
  return {state,check,jobs,advance};
}
test('coalesces repeated hints and keeps a flowing track on its original transport',async()=>{
  const {state,check,jobs,advance}=monitor();
  for(let i=0;i<28;i++){
    state.count+=8;check.begin();await advance(125);
  }
  for(let i=0;i<26;i++){state.count+=10;await advance(250)}
  assert.equal(state.failures,0);assert.equal(jobs.size,0);assert(state.reads<=21);
});
test('one late packet cannot hide a subsequent outage, even during a control repair',async()=>{
  const {state,check,jobs,advance}=monitor();
  state.pending=true;check.begin();await advance(220);state.count++;await advance(1250);
  assert.equal(state.failures,0);
  state.pending=false;check.begin();await advance(300);
  assert.equal(state.failures,1);assert.equal(jobs.size,0);
});
test('short jitter, unsupported statistics, cancellation and leave do not replace a track',async()=>{
  const {state,check,jobs,advance}=monitor();
  check.begin();await advance(510);state.count++;await advance(260);
  state.count=null;await advance(5000);
  state.count=41;check.begin();check.cancel();await advance(5000);
  check.begin();await advance(290);state.valid=false;await advance(5000);
  assert.equal(state.failures,0);assert.equal(jobs.size,0);
});
test('background buffer is limited to an opted-in hidden receiver and restored on exit',()=>{
  const visible=new EventEmitter(),document={hidden:false,
    addEventListener:visible.on.bind(visible),removeEventListener:visible.off.bind(visible)};
  let consent=false;
  const tune=vm.runInNewContext(read('room-progress.js')+';roomPlayout',
    {document,tilawaAudio:{active:()=>consent}});
  const receiver={jitterBufferTarget:null};
  const clear=tune(receiver);
  document.hidden=true;visible.emit('visibilitychange');assert.equal(receiver.jitterBufferTarget,null);
  consent=true;visible.emit('visibilitychange');assert.equal(receiver.jitterBufferTarget,120);
  document.hidden=false;visible.emit('visibilitychange');assert.equal(receiver.jitterBufferTarget,null);
  document.hidden=true;visible.emit('visibilitychange');clear();assert.equal(receiver.jitterBufferTarget,null);
  assert.equal(visible.listenerCount('visibilitychange'),0);
  const prior={jitterBufferTarget:170};
  tune(prior)();assert.equal(prior.jitterBufferTarget,170);tune({})();
});

test('both routes change together: one verified winner even when the first host offer is lost',async()=>{
  for(const missed of [true,false]){
    const {a,b,trace}=pairing({simultaneous:true,missed});
    await until(()=>trace.length>=2);
    assert.deepEqual(trace.sort(),['state','sync']);
    assert.equal(a.entry.conn.connectionId,b.entry.conn.connectionId);
    if(missed)assert.equal(a.entry.conn.connectionId,'reverse');
    for(const side of [a,b]){
      assert(!side.entry.routeIncoming&&!side.entry.routeAttempt&&!side.entry.routeWinner);
      assert.equal(side.entry.conn.open,true);
      assert.equal(side.entry.conn===side.reverse?side.conn.open:side.reverse.open,false);
    }
  }
});
test('no more than three transport attempts and no retry after leave, block or path recovery',()=>{
  for(const event of ['none','left','blocked','recovered','inactive']){
    let attempts=0;
    const pending=[],entry={ready:true,routeV2:true,probe:'unanswered',conn:{peer:'student'}};
    const env={T:true,S:false,Te:false,P:false,$:false,androidRoute:null,
      v:new Map([['student',entry]]),g:new Set(['student']),b:new Set(),tilawaAudio:{active:()=>true},
      w:{open:true,connect(){attempts++;return null}},setTimeout:fn=>pending.push(fn)};
    vm.runInNewContext(source,env);
    env.renewPaths();env.renewPaths();assert.equal(attempts,1);
    if(event==='left')env.S=true;
    if(event==='blocked')env.b.add('student');
    if(event==='recovered')entry.probe=null;
    if(event==='inactive')env.tilawaAudio.active=()=>false;
    while(pending.length&&attempts<6)pending.shift()();
    assert.equal(attempts,event==='none'?3:1);
  }
});

test('a previously recovered student can keep reading, but stale reports never replenish retries',async()=>{
  for(const scenario of ['flow','stale','wrong-epoch','too-early','left','other-peer']){
    const call=Object.assign(new EventEmitter(),{peer:'student'});
    const track=Object.assign(new EventTarget(),{enabled:true,readyState:'live',muted:false});
    let reads=0;
    call.peerConnection=Object.assign(new EventTarget(),{connectionState:'connected',
      getReceivers:()=>[{track}],getStats:async()=>{
        reads++;
        return [{type:'inbound-rtp',kind:'audio',packetsReceived:scenario==='too-early'?3:71}];
      }});
    const env={e:true,q:scenario==='stale'?null:call,usageMeter:null,N:'turn',L:'turn',
      A:scenario==='wrong-epoch'?2:1,S:false,Te:false,limitLink(){},clearTimeout,setTimeout,performance};
    vm.runInNewContext(read('room-progress.js')+'\n'+read('media-recovery.js')+
      '\nrepairBudget={offer:"turn",epoch:1,attempts:4};this.remaining=()=>repairBudget;',env);
    env.watchLink(call,()=>assert.fail('unexpected recovery'),true);
    call.emit('stream',{getAudioTracks:()=>[track]});
    env.confirmAudio(scenario==='other-peer'?'other':'student');
    if(scenario==='left')call.emit('close');
    await new Promise(resolve=>setImmediate(resolve));
    call.emit('close');env.confirmAudio('student');
    assert.equal(reads,scenario==='other-peer'?0:1);
    assert.equal(!env.remaining(),scenario==='flow');
  }
});

function controlledLink(){
  const jobs=new Set(),events=new EventEmitter(),receiver={jitterBufferTarget:null};
  const document={hidden:false,addEventListener:events.on.bind(events),removeEventListener:events.off.bind(events)};
  let reports=[],enc={maxBitrate:395000,maxFramerate:17},big=false;
  const sender={track:{kind:'video',readyState:'live',enabled:true},
    getParameters:()=>({encodings:[{...enc}]}),setParameters:async p=>{enc={...p.encodings[0]}}};
  const pc={connectionState:'connected',iceConnectionState:'connected',getSenders:()=>[sender],getStats:()=>reports};
  const env={performance,document,tilawaAudio:{active:()=>true},setTimeout(fn){jobs.add(fn);return fn},clearTimeout:fn=>jobs.delete(fn)};
  vm.runInNewContext(read('room-progress.js'),env);
  const link=env.roomQuality(pc,true,()=>true,()=>big);
  link.watch(env.roomPlayout(receiver));
  async function tick(rows){
    reports=rows;
    assert.equal(jobs.size,1);
    const run=jobs.values().next().value;jobs.delete(run);
    await run();await new Promise(resolve=>setImmediate(resolve));
  }
  return {link,events,document,receiver,tick,jobs,sender,get caps(){return enc},big(){big=true}};
}
const uplinkLoss=fractionLost=>({type:'remote-inbound-rtp',kind:'audio',fractionLost});
const audioStats=(n,lost=0,jitter=0)=>({type:'inbound-rtp',kind:'audio',ssrc:2,id:'rx',
  packetsReceived:n,totalSamplesReceived:960*n,concealedSamples:lost,jitter});
test('uplink pressure reduces only the affected video, requires three good readings, respects external caps',async()=>{
  const a=controlledLink(),b=controlledLink();
  await new Promise(resolve=>setImmediate(resolve));
  await a.tick([uplinkLoss(.06)]);assert.equal(a.caps.maxBitrate,395000);
  await a.tick([uplinkLoss(.06)]);
  assert.equal(a.caps.maxBitrate,165000);assert.equal(a.caps.maxFramerate,10);
  assert.equal(b.caps.maxBitrate,395000);
  await a.tick([uplinkLoss(0)]);await a.tick([uplinkLoss(0)]);
  assert.equal(a.caps.maxBitrate,165000);
  a.caps.maxFramerate=8;a.big();
  await a.tick([uplinkLoss(0)]);
  assert.deepEqual(a.caps,{maxBitrate:210000,maxFramerate:8});
  a.link.close();b.link.close();assert.equal(a.jobs.size+b.jobs.size,0);
});
test('jitter and changes in concealed samples adapt the receiver, never stale totals across routes',async()=>{
  const a=controlledLink(),pair=id=>({type:'transport',selectedCandidatePairId:id});
  await a.tick([pair('wifi'),audioStats(100,20000)]);
  assert.equal(a.receiver.jitterBufferTarget,null);
  await a.tick([pair('wifi'),audioStats(200,23000)]);
  assert.equal(a.receiver.jitterBufferTarget,65);
  await a.tick([pair('wifi'),audioStats(300,23000,.065)]);
  assert.equal(a.receiver.jitterBufferTarget,100);
  await a.tick([pair('cell'),audioStats(400,82000)]);
  assert.equal(a.receiver.jitterBufferTarget,null);
  await a.tick([pair('cell'),audioStats(500,90000)]);
  assert.equal(a.receiver.jitterBufferTarget,100);
  for(let n=600;n<=800;n+=100)await a.tick([pair('cell'),audioStats(n,90000)]);
  assert.equal(a.receiver.jitterBufferTarget,null);
  a.document.hidden=true;a.events.emit('visibilitychange');assert.equal(a.receiver.jitterBufferTarget,120);
  a.receiver.jitterBufferTarget=155;a.link.close();assert.equal(a.receiver.jitterBufferTarget,155);
  assert.equal(a.events.listenerCount('visibilitychange'),0);
});
test('late samples after a handover or closure cannot throttle a new sender',async()=>{
  const a=controlledLink();let resolve;
  await a.tick([uplinkLoss(.2)]);
  const late=a.tick(new Promise(r=>resolve=r));
  a.link.forget();a.link.link();resolve([uplinkLoss(.2)]);await late;
  await a.tick([uplinkLoss(.2)]);assert.equal(a.caps.maxBitrate,395000);
  const closing=a.tick(new Promise(r=>resolve=r));
  a.link.close();resolve([uplinkLoss(.2)]);await closing;
  assert.equal(a.caps.maxBitrate,395000);assert.equal(a.jobs.size,0);
});

test('standby requires reciprocal proof, stays audio-only and never becomes the room connection',async()=>{
  const {a,b,trace,release}=pairing({standby:true,delay:true});
  await new Promise(r=>setTimeout(r,20));
  assert.ok(!a.entry.audioLink&&!b.entry.audioLink);
  release();
  await until(()=>a.entry.audioLink&&b.entry.audioLink);
  for(const side of [a,b]){
    assert.equal(side.entry.conn,side.prior);
    assert.equal(side.entry.audioLink,side.conn);
    assert(!side.entry.resumed);
  }
  b.conn.send({t:'opusWant'});await until(()=>trace.length===1);
  b.conn.send({t:'state'});await until(()=>!a.conn.open);
  assert.deepEqual(trace,['opusWant']);
  a.env.clearAudioPath(a.entry);
  b.env.clearAudioPath(b.entry);
  assert(!a.entry.audioLink&&!b.entry.audioLink);
});
test('a rejected or removed member cannot obtain a warm link',async()=>{
  for(const options of [{corrupt:true},{swap:true},{locked:true},{delay:true}]){
    const {a,b,trace,release}=pairing({...options,standby:true});
    if(options.delay)a.env.g.clear();
    release();await until(()=>!a.conn.open||!b.conn.open);
    assert(!a.entry.audioLink&&!b.entry.audioLink);assert.deepEqual(trace,[]);
    a.env.clearAudioPath(a.entry);b.env.clearAudioPath(b.entry);
  }
});
