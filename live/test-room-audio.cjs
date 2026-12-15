const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'src/background.js'),'utf8');
const transform=require('./src/background.cjs');

function fixture({bundled=true,enabled=false,alerts='granted'}={}){
  const calls=[],messages=[],grants=new Map(),events=new Map();
  const option={},hint={textContent:'original'},row={hidden:true,querySelector:()=>hint};
  function emit(name,detail){for(const handler of events.get(name)||[])handler({detail})}
  const win={
    addEventListener(name,handler){if(!events.has(name))events.set(name,[]);events.get(name).push(handler)},
    dispatchEvent(event){emit(event.type)},
    prompt(name,value){
      calls.push([name,value]);
      return name==='tilawa-access-setup'?(value==='check'?'alerts':alerts):'pending';
    }
  };
  const env={bundled,setTimeout,clearTimeout,window:win,document:{...win,body:{classList:{contains:()=>true}}},Event,
    $:id=>id==='tlBackgroundAudio'?option:row,pref:()=>enabled?'yes':null,
    storePref:(k,v)=>grants.set(k,v),message:m=>messages.push(m),openLesson:{end:()=>calls.push(['leave'])}};
  vm.runInNewContext(source,env);
  return {audio:env.tilawaAudio,row,option,hint,emit,calls,grants,env};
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
