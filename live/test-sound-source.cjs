'use strict';
// Exercise the shipped classroom closures, including the real Alafasy timing
// decoder. The media clock and peer transport are local doubles. No network,
// microphone, permission prompts or sleeps are needed.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'quran.html'),'utf8');
function section(start,end){
  const left=html.indexOf(start),right=html.indexOf(end,left+start.length);
  assert(left>=0&&right>left,'Missing classroom code at '+start);
  return html.slice(left,right);
}
function data(id){
  const start='<script id="'+id+'" type="application/json">';
  return section(start,'</script>').slice(start.length);
}
const Q=JSON.parse(data('quran-data')).surahs,timing=data('timing-data');
const stream=()=>{const track={enabled:true,readyState:'live'};return {track,getAudioTracks:()=>[track]}};
const local=stream(),pupil=stream(),other=stream();
const o={connected:true,live:true,group:false,me:'host',speaker:'host',
  people:[{id:'host'},{id:'first',name:'أحمد'},{id:'second',name:'أنس'}],
  feeds:new Map([['first',{stream:pupil}],['second',{stream:other}]])};
let activeSource,armed=false,marker,reference,cursor,now=0,example;
const ticks=new Set(),messages=[];
class Audio{
  constructor(){this.duration=50;this.currentTime=0}
  async play(){this.onplaying()}
  pause(){this.paused=true}
  removeAttribute(){}
  load(){}
}
const ctx={
  Q,o,a:true,s:local,S:{},players:new Map(),Audio,AbortController,
  navigator:{onLine:false},window:{},document:{hidden:false,getElementById(id){
    assert.equal(id,'timing-data');return {textContent:timing};
  }},
  performance:{now:()=>now},setTimeout(){},clearTimeout(){},
  setInterval(f){ticks.add(f);return f},clearInterval(f){ticks.delete(f)},
  exampleControl:{},Se:{value:'1'},Ae:{value:'2'},Le:{disabled:false},
  pickNumber:el=>Number(el.value),w:text=>messages.push(text),b(){},wt(){},canTalk:()=>false,
  xt(s,a,n=0){marker=[s,a,n]},
  i:{
    reference(s,a,n=0){reference=[s,a,n];return true},
    setExample(clip){example=clip;reference=clip?[clip[0],clip[1],0]:reference.slice(0,2);return true},
    grant(id){o.speaker=id;return true}
  },
  Ee:{button:{getAttribute:()=>String(armed)},setReference(s,a,manual,word=0){cursor=[s,a,manual,word]},
    setStream(source){activeSource=source},toggle(){armed=!armed}}
};
vm.runInNewContext([
  section('const LETTER=','function loadPeer('),
  'window.QuranLearningCore={validateTimings};',
  section('let activeExample=null','const exampleButton='),
  section('const playbackUrl=id=>','function syncExample()'),
  section('function assignTracker(','function grantHand('),
  section('function toggleTracking()','function receivePosition('),
  section('function trackerSource()','function Tt(e)'),
  'globalThis.job=()=>activeExample;'
].join('\n'),ctx);

async function play(){
  ctx.startAyahExample();
  await new Promise(resolve=>setImmediate(resolve));
  const job=ctx.job();
  assert(job,'the bundled timing record must decode offline');
  assert.equal(job.audio.src,'https://server8.mp3quran.net/afs/001.mp3');
  assert.equal(ctx.trackerSource(),null);
  assert.equal(activeSource,null);
  job.audio.onloadedmetadata();
  assert(example&&job.playing);
  assert.equal(ticks.size,1);
  return job;
}
function tick(job,ms){
  job.audio.currentTime=ms/1000;
  for(const fn of ticks)fn();
}
// Exercise the real room pause and tracker teardown, without opening media.
function checkRoomPause(){
  const stage={
    Q,u:{s:1,a:2,word:3},t:{},clearTimeout,
    window:{removeEventListener(){}},document:{removeEventListener(){}},
    button:()=>({dataset:{},lastChild:{},setAttribute(){}}),titled(){},
    resetVoice(){},stopExample(){},It(){},guestControl(){},trackerSource:()=>null
  };
  vm.runInNewContext([
    section('function lessonTracker(','function liveArchive(').replace(
      'return{protect,setStream:H','return{inspect:()=>[y?.word,armed,b],protect,setStream:H'),
    'const Ee=globalThis.tracker=lessonTracker(t,()=>true,()=>{},()=>{});',
    'const tilawaAudio=null;', // default web and Android without background audio
    section('function Ot(){','function Bt(){')
  ].join('\n'),stage);
  for(const word of [2,3]){
    stage.tracker.setReference(1,2,true,word);
    const epoch=stage.tracker.inspect()[2];
    stage.Ot();
    const [saved,armed,after]=stage.tracker.inspect();
    assert.equal(saved,word,'backgrounding must keep the exact reading anchor');
    assert(!armed&&after>epoch,'pause must disarm and invalidate stale recognition');
  }
  stage.tracker.reset();
  assert.equal(stage.tracker.inspect()[0],undefined,'full exit clears the reference');
}
(async()=>{
  checkRoomPause();
  assert.equal(ctx.trackerSource(),local);
  ctx.s=pupil;
  assert.equal(ctx.trackerSource(),pupil,'individual student stream');
  ctx.s=local;o.group=true;o.speaker='first';
  assert.equal(ctx.trackerSource(),pupil,'never use the host mix for a group student');
  for(const [obj,key,value] of [[o,'connected',false],[o,'reconnecting',true],
    [ctx,'a',false],[o,'speaker','absent'],[o.feeds.get('first'),'muted',true],
    [pupil.track,'enabled',false],[pupil.track,'readyState','ended']]){
    const prior=obj[key];obj[key]=value;
    assert.equal(ctx.trackerSource(),null,'no fallback when '+key+' changes');
    obj[key]=prior;
  }
  const job=await play();
  assert.equal(job.words.length,4);
  for(const [idx,row] of job.words.entries()){
    tick(job,(row[2]+row[3])/2);
    assert.deepEqual(marker,[1,2,idx+1]);assert.deepEqual(reference,marker);
  }
  tick(job,job.end+1);
  assert.equal(ctx.job(),null);assert.equal(example,null);
  assert.equal(ticks.size,0);assert.equal(activeSource,pupil);
  assert.deepEqual(marker,[1,2,4]);assert.deepEqual(reference,marker,'peers keep the last word too');
  assert.deepEqual(cursor,[1,2,true,4],'the live reader resumes after the last recorded word');

  const interrupted=await play(),lateTick=interrupted.tick;
  tick(interrupted,interrupted.words[1][2]+1);
  ctx.assignTracker('second');
  assert(interrupted.audio.paused&&interrupted.controller.signal.aborted);
  assert.equal(ticks.size,0);assert.equal(activeSource,other);assert(armed);
  assert.deepEqual(reference,[1,2,2]);
  assert.deepEqual(cursor,[1,2,true,2],'reader handoff must not restart the verse');
  assert(ctx.Ct(1,2,3));
  interrupted.audio.currentTime=interrupted.end/1000;lateTick();
  assert.deepEqual(marker,[1,2,3],'a cancelled example may never overwrite the student');
  ctx.toggleTracking();assert(!armed);assert.deepEqual(marker,[1,2,3]);
  await play();ctx.toggleTracking();
  assert(armed);assert.equal(activeSource,other);assert.equal(ctx.job(),null);

  const corrected=await play(),cancelledClock=corrected.tick;
  tick(corrected,corrected.words[0][2]+1);
  ctx.pointReader({s:1,a:2},3);
  assert(corrected.audio.paused&&corrected.controller.signal.aborted);
  assert.equal(ctx.job(),null);assert.equal(example,null);
  assert.equal(activeSource,other);assert.equal(ticks.size,0);
  corrected.audio.currentTime=corrected.words[3][2]/1000;cancelledClock();
  assert.deepEqual(marker,[1,2,3]);assert.deepEqual(reference,marker);
  assert.deepEqual(cursor,[1,2,true,2],'a tap selects the next word to read, not a completed word');
  ctx.pointReader({s:1,a:3},1);
  assert.deepEqual(cursor,[1,3,true,0]);assert.deepEqual(reference,[1,3,1]);
  ctx.a=false;ctx.pointReader({s:1,a:4},2);ctx.a=true;
  assert.deepEqual(cursor,[1,3,true,0],'guest cannot move the room cursor');
  assert.deepEqual(reference,[1,3,1]);

  const stalled=await play();
  tick(stalled,stalled.start+1);
  now+=13000;tick(stalled,stalled.start+1);
  assert.equal(ctx.job(),null);assert.equal(activeSource,other);assert.equal(ticks.size,0);
  assert(messages.at(-1).includes('العفاسي'));
  console.log('PASS local/solo/group audio source, Alafasy clock, final marker, reader handoff and stalled playback');
})().catch(e=>{console.error(e);process.exitCode=1});
