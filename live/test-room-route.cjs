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
function pairing({delay=false,corrupt=false,locked=false,swap=false}={}){
  const sides=[],trace=[];
  const fingerprint=byte=>({sdp:'a=fingerprint:sha-256 '+Array(32).fill(byte).join(':')+'\r\n'});
  const host=fingerprint('AA'),guest=fingerprint('BB');
  let release;
  const barrier=new Promise(r=>release=r);
  const challenge=randomBytes(16).toString('hex'),nonce=randomBytes(16).toString('hex');
  for(const e of [true,false]){
    const id=e?'student':'teacher';
    const prior={peer:id,connectionId:'original',close(){this.closed=true}};
    const entry={conn:prior,challenge,nonce:!e&&corrupt?'0'.repeat(32):nonce,ready:true,routeV2:true,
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
      watchDataLink(){},clearWatch(){},ee(){conn.send('state')},syncTeacherView(){conn.send('sync')},
      performance,queueMicrotask,setTimeout:(fn,ms)=>setTimeout(fn,ms).unref(),clearTimeout};
    vm.runInNewContext(source,env);
    sides.push({conn,entry,prior,env});
  }
  const [a,b]=sides;
  for(const [self,other] of [[a,b],[b,a]])self.conn.send=message=>queueMicrotask(()=>{
    if(self.conn.open&&other.conn.open)other.conn.emit('data',message);
  });
  b.env.attachPath(b.entry,b.conn,false);a.env.attachPath(a.entry,a.conn,true);
  a.conn.emit('open');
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
  assert.equal(a.entry.conn,a.conn);assert.equal(b.entry.conn,b.conn);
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
