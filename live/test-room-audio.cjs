const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'src/background.js'),'utf8');
const transform=require('./src/background.cjs');

function fixture({bundled=true,enabled=false,alerts='granted'}={}){
  const calls=[],messages=[],grants=new Map(),events=new Map();
  const reserveOption={},reserveRow={hidden:true},groupOption={},groupRow={hidden:true},steadyOption={},steadyRow={hidden:true};
  const option={},hint={textContent:'original'},row={hidden:true,querySelector:()=>hint};
  function emit(name,detail){for(const handler of events.get(name)||[])handler({detail})}
  const win={AudioEncoder:class{},AudioDecoder:class{},AudioData:class{},AudioContext:class{},
    addEventListener(name,handler){if(!events.has(name))events.set(name,[]);events.get(name).push(handler)},
    dispatchEvent(event){emit(event.type)},
    prompt(name,value){
      calls.push([name,value]);
      return name==='tilawa-access-setup'?(value==='check'?'alerts':alerts):'pending';
    }
  };
  const env={bundled,setTimeout,clearTimeout,window:win,document:{...win,body:{classList:{contains:()=>true}}},Event,
    $:id=>({tlBackgroundAudio:option,tlBackgroundRow:row,tlReserveRow:reserveRow,tlReserveAudio:reserveOption,tlGroupAudio:groupOption,tlGroupRow:groupRow,tlSteadyRow:steadyRow,tlSteadyAudio:steadyOption})[id],
    pref:key=>key==='roomAudio'&&enabled?'yes':null,
    storePref:(k,v)=>grants.set(k,v),message:m=>messages.push(m),openLesson:{end:()=>calls.push(['leave'])}};
  vm.runInNewContext(source,env);
  return {audio:env.tilawaAudio,row,option,reserveOption,reserveRow,groupOption,groupRow,steadyOption,steadyRow,hint,emit,calls,grants,env};
}

test('web never uses the native bridge, installed default is opt-in',()=>{
  const web=fixture({bundled:false});
  assert.equal(web.row.hidden,true);assert.equal(web.audio,null);
  const {audio,option,calls}=fixture();
  audio.sync('mic');assert(!audio.keepMic());assert(!option.checked);assert.deepEqual(calls,[]);
});

test('notification grant, native confirmation, mute, stop and release',()=>{
  const {audio,option,calls,emit,grants}=fixture({alerts:'pending'});
  option.checked=true;option.onchange({isTrusted:true});
  assert(option.disabled&&!option.checked);
  emit('tilawa-access-changed');assert(option.checked&&!option.disabled);
  assert.equal(grants.get('roomAudio'),'yes');
  audio.sync('mic');audio.sync('mic');assert(!audio.keepMic());
  assert.equal(calls.filter(c=>c[1]==='mic').length,1);
  emit('tilawa-audio-status','mic');assert(audio.keepMic());
  audio.sync('listen');assert(!audio.keepMic());
  emit('tilawa-audio-status','leave');assert.deepEqual(calls.at(-1),['leave']);
  audio.sync('mic');audio.reset();emit('tilawa-audio-status','mic');assert(!audio.keepMic());
  assert.deepEqual(calls.at(-1),['tilawa-room-audio','off']);
});

test('service denial stays off, no background start, no programmatic permission prompts',()=>{
  const {audio,option,calls,emit,grants}=fixture({enabled:true});
  emit('noor-native-pause');audio.sync('mic');assert.deepEqual(calls,[]);
  emit('tariq-resume');emit('tilawa-audio-status','denied');
  assert(!audio.keepMic());assert.equal(grants.get('roomAudio'),'no');
  assert(!option.checked);
  calls.length=0;option.onchange({isTrusted:false});assert.deepEqual(calls,[]);
});

test('background pause stops camera and recording, retains only authorized live microphone',()=>{
  const sample=transform('function Et(){studio?.sync();}\nfunction Ot(){resetVoice(true);stopExample();It();Ee.pause();}\nfunction Bt(){\n    for(const picture of [])picture();}');
  for(const allowed of [true,false]){
    const actions=[],s={getVideoTracks:()=>s.cameras,cameras:[{}],getAudioTracks:()=>[{readyState:'live',enabled:true}]};
    const log=verb=>()=>actions.push(verb);
    const env={tilawaAudio:{keepMic:()=>allowed,sync(){},reset(){}},o:{connected:true},s,ownBroadcasts:new Set([s]),
      canTalk:()=>true,ownLive:()=>true,resetVoice:log('voice'),stopExample:log('example'),It:log('stop'),
      jt:log('cancel'),ht:{active:()=>true,stop:log('record')},l:1,Ee:{pause:log('tracker')},studio:null,
      i:{switchSender:async stream=>{stream.cameras=[];actions.push('camera')},status(){}}};
    vm.runInNewContext(sample+';Ot()',env);
    assert.deepEqual(actions,allowed?['voice','example','cancel','record','camera','tracker']:['voice','example','stop','tracker']);
  }
});

function clock(env){
  const timers=new Map();
  let id=0;
  env.setTimeout=(fn,delay)=>{timers.set(++id,{fn,delay});return id};
  env.clearTimeout=id=>timers.delete(id);
  return {timers,tick(delay){
    const task=[...timers].find(([,task])=>task.delay===delay);
    assert.ok(task,'missing timer '+delay);
    timers.delete(task[0]);task[1].fn();
  }};
}
test('hidden listener survives replacement, bounded gap never persists after exit or disable',()=>{
  for(const finish of ['expire','leave','disable','recover']){
    const {audio,env,option,emit,calls}=fixture({enabled:true});
    const {timers,tick}=clock(env);
    audio.sync('mic');emit('tilawa-audio-status','mic');
    emit('noor-native-pause');
    audio.sync('listen',true);assert(!audio.keepMic());
    emit('tilawa-audio-status','listen');
    assert(audio.active());
    audio.sync('',true);audio.sync('',true);
    assert.equal(timers.size,1);
    assert.equal(calls.length,2);
    if(finish==='recover')audio.sync('listen',true);
    else if(finish==='expire')tick(50000);
    else if(finish==='leave')audio.reset();
    else {option.checked=false;option.onchange({isTrusted:true})}
    assert.equal(timers.size,0);
    assert.equal(audio.active(),finish==='recover');
    assert.equal(calls.at(-1)[1],finish==='recover'?'listen':'off');
  }
});
test('lost service never starts a microphone from the background or erases user choice',()=>{
  const {audio,emit,calls,option}=fixture({enabled:true});
  audio.sync('listen');emit('tilawa-audio-status','listen');emit('noor-native-pause');
  audio.sync('mic',true);assert(!audio.keepMic());
  emit('tilawa-audio-status','lost');assert(!audio.active());assert(option.checked);
  assert.deepEqual(calls.map(c=>c[1]),['listen','off']);
});
const media=['room-progress.js','media-recovery.js'].map(file=>fs.readFileSync(path.join(__dirname,'src',file),'utf8')).join('\n');
test('media-only outages are debounced, rechecked when online, and repaired at most once',()=>{
  const pc=Object.assign(new EventTarget(),{connectionState:'connected',iceConnectionState:'connected'});
  const call=new (require('node:events').EventEmitter)();
  call.peerConnection=pc;
  const env={S:false,Te:false,usageMeter:null,e:true,limitLink(){}};
  const {tick,timers}=clock(env);let repairs=0;
  vm.runInNewContext(media,env);env.watchLink(call,()=>repairs++,true);
  const track=Object.assign(new EventTarget(),{muted:false,readyState:'live'});
  call.emit('stream',{getAudioTracks:()=>[track]});
  function state(next){pc.connectionState=next;pc.dispatchEvent(new Event('connectionstatechange'))}
  track.muted=true;track.dispatchEvent(new Event('mute'));
  track.muted=false;track.dispatchEvent(new Event('unmute'));
  assert.equal(timers.size,0);
  state('disconnected');state('connected');assert.equal(timers.size,0);
  env.Te=true;state('disconnected');assert.equal(timers.size,0);
  env.Te=false;vm.runInNewContext('for(const check of mediaChecks)check()',env);
  state('disconnected');assert.equal(timers.size,1);
  tick(2400);state('failed');assert.equal(repairs,1);
});
test('reader recovery requires current admission, stops on changed turn and preserves mute',()=>{
  for(const action of ['kicked','turn','mute']){
    const track={readyState:'live',enabled:false};
    const call={close(){}},env={performance,S:false,T:true,e:false,q:call,circle:'',C:'me',x:'me',N:'offer',L:'offer',
      v:new Map([['teacher',{ready:action!=='kicked'}]]),k:'teacher',A:1,I:null,G:null,me(){assert(!track.enabled);env.q={}},
      R:{getAudioTracks:()=>[track]},Te:false,$:false};
    const {tick,timers}=clock(env);
    vm.runInNewContext(media,env);
    assert.equal(env.repairReader(call),action!=='kicked');
    if(action==='kicked'){assert.equal(timers.size,0);continue}
    if(action==='turn')env.A++;
    tick(700);
    assert.equal(!!env.q,action==='mute');
    assert(!track.enabled);
  }
});

test('route checks distinguish a silent transport from a working stream and discard obsolete samples',async()=>{
  for(const action of ['stalled','healthy','replaced','unavailable']){
    let packets=240,repairs=0;
    const pc=Object.assign(new EventTarget(),{connectionState:'connected',iceConnectionState:'connected',
      async getStats(){
        if(action==='unavailable')throw Error('closed');
        return [{type:'inbound-rtp',kind:'audio',packetsReceived:packets}];
      }});
    const call=new (require('node:events').EventEmitter)();
    call.peerConnection=pc;
    let now=0;
    const env={S:false,Te:false,usageMeter:null,e:true,limitLink(){},q:null,$:false,v:new Map(),performance:{now:()=>now}};
    const {tick,timers}=clock(env);
    vm.runInNewContext(media,env);env.watchLink(call,()=>repairs++,true);
    const track=Object.assign(new EventTarget(),{muted:false,enabled:true,readyState:'live'});
    call.emit('stream',{getAudioTracks:()=>[track]});
    vm.runInNewContext('for(const check of mediaChecks)check(true)',env);
    await new Promise(resolve=>setImmediate(resolve));
    if(action==='replaced')call.emit('close');
    else assert.equal(timers.size,1);
    while(timers.size&&now<5500){
      const {delay}=timers.values().next().value;
      now+=delay;
      if(action==='healthy')packets+=12;
      tick(delay);
      await new Promise(resolve=>setImmediate(resolve));
    }
    assert.equal(timers.size,0);
    assert.equal(repairs,action==='stalled'?1:0);
  }
});

test('a reader losing the floor while hidden downgrades before the next remote feed',()=>{
  const {audio,env,emit,calls}=fixture({enabled:true});
  const {timers,tick}=clock(env);
  const prompt=env.window.prompt;
  env.window.prompt=(key,value)=>{prompt(key,value);return value};
  audio.sync('mic');assert(audio.keepMic());
  emit('noor-native-pause');audio.sync('',true);
  assert(!audio.keepMic()&&audio.active());
  const id=[...timers.keys()][0];
  emit('tariq-resume');emit('visibilitychange');
  assert.equal([...timers.keys()][0],id);
  assert.deepEqual(calls.map(c=>c[1]),['mic','listen']);
  tick(50000);assert(!audio.active());
  assert.equal(calls.at(-1)[1],'off');
});

test('a series of immediate replacement failures cannot keep the microphone indefinitely',()=>{
  for(const teacher of [false,true]){
    const env={performance:{now:()=>100},S:false,T:true,e:teacher,circle:'',C:'student',x:'student',k:'teacher',
      v:new Map([['student',{ready:true}],['teacher',{ready:true}]]),A:3,N:'accepted',L:'accepted',
      I:null,G:null,M:null,m(){},i(){},y:new Map(),R:{getAudioTracks:()=>[{readyState:'live'}]}};
    clock(env);vm.runInNewContext(media,env);
    for(let i=0;i<4;i++)assert.equal(env.repairReader({close(){}}),true);
    assert.equal(env.repairReader({close(){}}),false);
    env.A++;env.N=env.L='new';
    assert.equal(env.repairReader({close(){}}),true);
  }
});

test('reserve is local, optional and depends on foreground audio consent',()=>{
  const {audio,option,reserveOption,reserveRow,grants}=fixture();
  assert(reserveRow.hidden&&!audio.protectedAudio());
  option.checked=true;option.onchange({isTrusted:true});
  assert(!reserveRow.hidden&&!audio.protectedAudio());
  reserveOption.checked=true;reserveOption.onchange({isTrusted:true});
  assert(audio.protectedAudio());assert.equal(grants.get('reserveAudio'),'yes');
  option.checked=false;option.onchange({isTrusted:true});
  assert(!audio.protectedAudio()&&reserveRow.hidden);
});

const reserveSource=fs.readFileSync(path.join(__dirname,'src/room-reserve.js'),'utf8');
function guarded(publish=false,group=false,steady=false){
  const key='a'.repeat(32),sent=[],stages=[],timers=new Set(),playback=[],nodes=[];
  const track={readyState:'live',enabled:true};
  const entry={ready:true,opusV1:true,opusGroup:group,conn:{peer:'remote',open:true,dataChannel:{bufferedAmount:0}}};
  let tap,ctx,now=100;
  class Codec{
    constructor(options){Object.assign(this,options)}
    configure(){}
    close(){this.closed=true}
    encode(){this.output({byteLength:1,copyTo:dest=>dest.fill(4)})}
    decode(){this.output({numberOfChannels:1,numberOfFrames:960,sampleRate:48000,copyTo(){},close(){}})}
  }
  class Context{
    constructor(){this.currentTime=0;ctx=this;this.state='running'}
    async close(){this.state='closed'}
    async resume(){}
    createBuffer(){return {copyToChannel(){}}}
    createMediaStreamSource(){return {connect(){},disconnect(){}}}
    createScriptProcessor(){return tap={connect(){},disconnect(){}}}
    createBufferSource(){
      return {connect(){},disconnect(){},playbackRate:{},start(t){nodes.push(this);playback.push(t)},stop(){playback.push('stop')}};
    }
  }
  const env={
    u:()=>key,atob,btoa,queueMicrotask,performance:{now:()=>now},bundled:true,
    T:true,S:false,O:false,L:'live',circle:'',M:{},R:{getAudioTracks:()=>[track]},
    e:true,k:'local',feeds:new Map(),x:'local',C:publish?'local':'remote',exampleData:null,
    b:new Set(),v:new Map([['remote',entry]]),g:new Set(['remote','local']),
    AudioEncoder:Codec,AudioDecoder:Codec,AudioContext:Context,AudioData:class{close(){}},
    MediaStream:class{},EncodedAudioChunk:class{},voiceFor:stream=>stream,
    addEventListener(){},removeEventListener(){},
    setInterval(cb){timers.add(cb);return cb},clearInterval(cb){timers.delete(cb)},
    tilawaAudio:{protectedAudio:()=>true,groupAudio:()=>group,steady:()=>steady,active:()=>true,keepMic:()=>publish},
    warmAudioPath(){},Y:(to,msg)=>{assert.equal(to,entry);sent.push(msg);return true},
    onProtected:on=>stages.push(on)
  };
  env.window=env;
  const guard=vm.runInNewContext(reserveSource+';reserve',env);
  return {env,guard,entry,sent,stages,timers,playback,track,nodes,key,
    advance(ms){now+=ms;if(ctx)ctx.currentTime+=ms/1000;for(const tick of timers)tick()},
    speak(level=0){tap.onaudioprocess?.({inputBuffer:{getChannelData:()=>new Float32Array(4800).fill(level)}})},
    receive:msg=>guard.receive(entry,{t:'opusWant',live:env.L,key,next:0,...msg}),
    frame(seq){this.receive({t:'opusFrame',seq,parts:Array(5).fill('BA==')})}
  };
}
test('protected playback requires approval, active consent, current floor and matching token',async()=>{
  const t=guarded();
  t.entry.ready=false;t.guard.sync();await Promise.resolve();assert.deepEqual(t.sent,[]);
  t.entry.ready=true;t.env.circle='discussion';t.guard.sync();await Promise.resolve();assert.deepEqual(t.sent,[]);
  t.env.circle='';t.guard.sync();await Promise.resolve();assert.deepEqual(t.stages,[true]);
  assert.equal(t.sent[0].t,'opusWant');
  const data={t:'opusFrame',seq:0,parts:Array(5).fill('BA==')};
  t.receive({...data,live:'other'});t.receive({...data,key:'c'.repeat(32)});
  t.env.C='elsewhere';t.receive(data);assert.deepEqual(t.playback,[]);
  t.env.C='remote';t.frame(0);assert.equal(t.playback.length,1);
  t.env.b.add('remote');t.guard.sync();await Promise.resolve();
  assert.equal(t.playback.at(-1),'stop');assert.deepEqual(t.stages,[true,false]);
  assert.equal(t.timers.size,0);t.guard.dispose();
});
test('fast start and 1.2s blackout: resume in order then absorb a second gap from the recovered reserve',async()=>{
  const t=guarded();
  t.guard.sync();await Promise.resolve();t.frame(0);t.advance(1200);
  t.guard.rebind(t.entry);assert.equal(t.sent.at(-1).next,1);
  t.frame(2);t.frame(0);assert.equal(t.playback.length,1);
  for(let seq=1;seq<=12;seq++)t.frame(seq);
  assert.equal(t.playback.length,13);assert(t.playback[0]>.05&&t.playback[0]<=.48);
  assert(t.playback[1]>1.2&&t.playback[1]<1.28);
  t.advance(1200);t.frame(13);
  for(let i=2;i<14;i++)assert(Math.abs(t.playback[i]-t.playback[i-1]-0.1)<0.003);
  t.advance(3500);assert.deepEqual(t.stages,[true,false]);
  t.guard.sync();await Promise.resolve();assert.equal(t.stages.length,2);
  assert.equal(t.timers.size,0);t.guard.dispose();
});
test('sender suppresses backpressure and gives only bounded history to an existing listener',()=>{
  const t=guarded(true);
  t.env.O=true;t.receive();assert.equal(t.timers.size,0);
  t.env.O=false;t.receive();t.speak();assert.equal(t.sent.at(-1).seq,0);
  t.entry.conn.dataChannel.bufferedAmount=50000;
  for(let i=0;i<43;i++)t.speak();
  assert.equal(t.sent.length,1);t.entry.conn.dataChannel.bufferedAmount=0;
  t.receive({next:1});assert.equal(t.sent.length,9);
  assert.deepEqual(t.sent.slice(1).map(m=>m.seq),[4,5,6,7,8,9,10,11]);
  t.track.enabled=false;t.speak();assert.equal(t.sent.length,9);
  assert.equal(t.timers.size,0);t.guard.dispose();
});
test('unsupported or untrusted peers get no audio and corrupt packets restore RTP',async()=>{
  const t=guarded();t.entry.opusV1=false;
  t.guard.sync();await Promise.resolve();assert.equal(t.sent.length,0);
  t.entry.opusV1=true;t.guard.sync();await Promise.resolve();
  t.receive({t:'opusFrame',seq:0,parts:['bad']});
  assert.deepEqual(t.stages,[true,false]);assert.equal(t.sent.at(-1).t,'opusEnd');
  assert.equal(t.timers.size,0);t.guard.dispose();
});

test('reader cue follows actual playout of a voiced segment, not receipt, noise or a stale reply',()=>{
  const t=guarded(true),cue=[];
  t.env.onTail=value=>cue.push(value);
  t.receive({played:-1});t.speak(.15);
  for(let i=0;i<4;i++)t.speak(.0002);
  t.receive({next:5,played:-1});assert.deepEqual(cue,['waiting']);
  t.receive({next:5,played:1,key:'c'.repeat(32)});
  t.receive({next:5,played:5});
  assert.deepEqual(cue,['waiting']);
  t.receive({next:5,played:0});assert.equal(cue.at(-1),'done');
  t.speak(.04);assert.equal(cue.at(-1),'waiting');
  t.guard.reset();assert.equal(cue.at(-1),'');
  assert.equal(t.timers.size,0);
});
test('playout acknowledgments do not request duplicate packets, repair on demand still works',()=>{
  const t=guarded(true);
  t.receive({played:-1});for(let i=0;i<6;i++)t.speak();
  assert.equal(t.sent.length,6);
  t.receive({next:4,played:2});assert.equal(t.sent.length,6);
  t.receive({next:4,played:2,repair:true});assert.deepEqual(t.sent.slice(-2).map(m=>m.seq),[4,5]);
  t.guard.dispose();
});
test('a brief overrun resumes at the next segment without a second startup buffer or replay',async()=>{
  const t=guarded();
  t.guard.sync();await Promise.resolve();t.frame(0);t.advance(2300);
  t.frame(1);t.frame(1);t.frame(2);
  assert.equal(t.playback.length,3);
  assert(t.playback[1]>2.3&&t.playback[1]<2.4);
  t.env.O=true;t.guard.sync();await Promise.resolve();
  assert.deepEqual(t.stages,[true,false]);assert.equal(t.timers.size,0);
});
test('a receipt reports only completed remote playback, stop cancels every queued node',async()=>{
  const t=guarded();
  t.guard.sync();await Promise.resolve();t.frame(0);t.frame(1);
  assert.equal(t.sent[0].played,-1);
  t.nodes[0].onended();
  t.guard.rebind(t.entry);assert.equal(t.sent.at(-1).played,0);
  assert.equal(t.sent.at(-1).next,2);assert(t.sent.at(-1).repair);
  t.guard.dispose();
  assert.equal(t.nodes[1].onended,null);assert.equal(t.playback.at(-1),'stop');
  assert.equal(t.timers.size,0);
});

test('group protection is separately opt-in and requires an active room audio service',()=>{
  const {audio,option,groupOption,groupRow,grants}=fixture();
  assert(groupRow.hidden&&!audio.groupAudio());
  option.checked=true;option.onchange({isTrusted:true});
  assert(!groupRow.hidden&&!audio.groupAudio());
  groupOption.checked=true;groupOption.onchange({isTrusted:true});
  assert(audio.groupAudio()&&!audio.protectedAudio());assert.equal(grants.get('groupAudio'),'yes');
  option.checked=false;option.onchange({isTrusted:true});assert(!audio.groupAudio()&&groupRow.hidden);
});

function talk(t,id){
  const feed={id,code:id+'-token',stream:id==='local'?t.env.R:{},muted:false};
  t.env.circle='session';t.env.feeds.set(id,feed);t.env.g.add(id);
  return {source:id,circle:t.env.circle,live:feed.code,key:t.key};
}
test('simultaneous group directions and independent publisher controls',async()=>{
  const t=guarded(true,true),speech=talk(t,'local'),listener=talk(t,'remote');
  t.guard.sync();await Promise.resolve();
  assert.equal(t.sent[0].source,'remote');
  const msg={...listener,t:'opusFrame',seq:0,parts:Array(5).fill('BA=='),key:t.sent[0].key};
  t.receive({...msg,circle:'other'});t.receive({...msg,live:'other'});assert.equal(t.nodes.length,0);
  t.receive(msg);assert.equal(t.nodes.length,1);
  t.receive({...speech,key:t.sent[0].key});t.speak(.2);assert.equal(t.sent.at(-1).source,'local');
  t.env.feeds.get('remote').muted=true;t.guard.sync();await Promise.resolve();
  assert.equal(t.playback.at(-1),'stop');t.speak(.2);assert.equal(t.sent.at(-1).seq,1);
  t.env.b.add('remote');t.guard.sync();await Promise.resolve();assert.equal(t.timers.size,0);
  t.guard.dispose();
});
test('teacher forwards only an authorized fresh group stream and drops stale packets on leave',async()=>{
  const t=guarded(false,true),listener=talk(t,'remote');
  const third={...t.entry,conn:{...t.entry.conn,peer:'third'}};
  t.env.v.set('third',third);t.env.g.add('third');
  const forwarded=[];
  t.env.Y=(entry,msg)=>{(entry===third?forwarded:t.sent).push(msg);return true};
  t.guard.sync();await Promise.resolve();
  const msg={...listener,t:'opusFrame',seq:0,parts:Array(5).fill('BA=='),key:t.sent[0].key};
  const want={...listener,t:'opusWant',key:'b'.repeat(32),next:0};
  t.guard.receive(third,want);t.guard.receive(third,msg);
  assert.equal(t.nodes.length,0);assert.equal(forwarded.length,0);
  t.receive(msg);t.guard.receive(third,want);assert.equal(forwarded.length,0);
  t.receive({...msg,seq:1,junk:12});assert.equal(forwarded.length,1);
  assert.equal(forwarded[0].seq,0);assert.equal(forwarded[0].key,want.key);assert(!('junk' in forwarded[0]));
  t.env.b.add('third');t.receive({...msg,seq:2});assert.equal(forwarded.length,1);
  t.env.feeds.delete('remote');t.receive({...msg,seq:3});t.guard.sync();await Promise.resolve();
  assert.equal(t.nodes.length,3);assert.equal(t.timers.size,0);
});

test('the longer reserve requires a separate choice and covers a 1.2s outage from startup',async()=>{
  const {audio,option,groupOption,steadyOption,steadyRow,grants}=fixture();
  option.checked=true;option.onchange({isTrusted:true});assert(steadyRow.hidden&&!audio.steady());
  groupOption.checked=true;groupOption.onchange({isTrusted:true});assert(!steadyRow.hidden);
  steadyOption.checked=true;steadyOption.onchange({isTrusted:true});assert.equal(grants.get('steadyAudio'),'yes');
  const t=guarded(false,false,true);
  t.guard.sync();await Promise.resolve();t.frame(0);t.advance(1200);
  t.guard.rebind(t.entry);for(let n=1;n<=12;n++)t.frame(n);
  assert.equal(t.playback[0],1.55);
  for(let i=1;i<t.playback.length;i++)assert(Math.abs(t.playback[i]-t.playback[i-1]-.1)<.002);
  t.guard.dispose();
});

test('a legacy speaker cannot cause a student to suppress native playback, a relay requires host capability',async()=>{
  const t=guarded(false,true);
  t.env.e=false;t.env.k='remote';const route=talk(t,'other');
  t.guard.sync();await Promise.resolve();assert.deepEqual(t.stages,[]);
  const f=t.env.feeds.get('other');f.protectedSource=true;
  t.guard.sync();await Promise.resolve();assert(t.guard.holding(f));assert.deepEqual(t.stages,[true]);
  t.receive({...route,t:'opusFrame',seq:0,parts:Array(5).fill('BA==')});assert.equal(t.nodes.length,1);
  f.protectedSource=false;t.guard.sync();await Promise.resolve();
  assert.deepEqual(t.stages,[true,false]);assert(!t.guard.holding(f));
  t.guard.dispose();
});

test('first late batch uses the spare without increasing the startup time or playing duplicates',async()=>{
  const t=guarded(),packets=[];
  t.entry.audioV1=true;
  const spare=t.entry.audioLink={open:true,send:p=>packets.push(p)};
  t.guard.sync();await Promise.resolve();t.frame(0);
  assert.equal(t.playback[0],.48);t.advance(190);
  assert.equal(packets.length,0);t.advance(40);
  assert.equal(packets.length,1);
  assert.equal(packets[0].next,1);assert(packets[0].repair);
  const frame={t:'opusFrame',key:t.key,live:'live',seq:1,parts:Array(5).fill('BA==')};
  t.guard.receive(t.entry,frame,{open:true});
  assert.equal(t.nodes.length,1);
  t.guard.receive(t.entry,frame,spare);t.frame(1);
  assert.equal(t.nodes.length,2);
  assert.ok(Math.abs(t.playback[1]-.58)<.002);
  t.nodes[0].onended();
  for(let i=2;i<=7;i++){
    t.advance(100);t.guard.receive(t.entry,{...frame,seq:i},spare);
  }
  assert.equal(t.sent.length,1);assert(!packets.at(-1).repair);
  t.advance(245);assert.equal(t.sent.at(-1).next,8);assert(t.sent.at(-1).repair);
  t.guard.dispose();
});
test('a delayed older receipt cannot rewind or redirect a repaired publisher',()=>{
  const t=guarded(true),frames=[];
  t.entry.audioV1=true;
  const spare=t.entry.audioLink={open:true,send:p=>frames.push(p)};
  t.receive({hop:1});t.speak();t.speak();
  const want={t:'opusWant',live:'live',key:t.key,next:1,repair:true,hop:3};
  t.guard.receive(t.entry,want,spare);
  t.receive({...want,next:0,hop:2});t.speak();
  assert.deepEqual(t.sent.map(m=>m.seq),[0,1]);
  assert.deepEqual(frames.map(m=>m.seq),[1,2]);
  t.env.b.add('remote');t.speak();
  assert.equal(frames.length,2);
  t.guard.dispose();
});

test('native handover hedges only the last admitted span once and never on a muted or revoked mic',()=>{
  const t=guarded(true),frames=[];
  t.entry.audioV1=true;
  t.entry.audioLink={open:true,send:p=>frames.push(p)};
  t.receive({hop:1});
  for(let i=0;i<10;i++){t.speak();t.advance(100)}
  t.receive({next:3,hop:2,played:1});t.guard.handover();t.guard.handover();
  assert.deepEqual(frames.map(m=>m.seq),[3,4,5,6,7,8,9]);
  t.speak();assert.equal(t.sent.at(-1).seq,10);assert.equal(frames.at(-1).seq,10);
  t.advance(1300);t.speak();
  t.track.enabled=false;t.guard.handover();
  t.track.enabled=true;t.env.b.add('remote');t.guard.handover();
  assert.equal(frames.length,8);
  t.guard.dispose();
});

test('unordered spare waits for the first approved block, holds a bounded lookahead and drains in sequence',async()=>{
  const t=guarded();
  const link=t.entry.audioLink={open:true,send(){}};
  t.entry.audioV1=true;
  t.guard.sync();await Promise.resolve();
  function advance(seq){
    t.guard.receive(t.entry,{t:'opusFrame',key:t.key,live:'live',seq,parts:Array(5).fill('BA==')},link);
  }
  advance(5);assert.equal(t.playback.length,0);
  t.frame(0);advance(4);advance(2);advance(2);advance(3);advance(10);
  assert.equal(t.playback.length,1);
  advance(1);assert.equal(t.playback.length,5);
  t.frame(2);assert.equal(t.playback.length,5);
  for(let i=5;i<=9;i++)advance(i);
  assert.equal(t.playback.length,10);
  advance(10);assert.equal(t.playback.length,11);
  t.guard.dispose();
});
