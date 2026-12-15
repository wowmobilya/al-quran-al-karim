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
  const env={bundled,window:win,document:{...win,body:{classList:{contains:()=>true}}},Event,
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
