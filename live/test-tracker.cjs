// Deterministic acoustic-window replay using the actual local tracker, without a microphone.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'quran.html'),'utf8');
const Q=JSON.parse(html.match(/<script id="quran-data" type="application\/json">(.*?)<\/script>/)[1]).surahs;
const ref=html.slice(html.indexOf('const LETTER='),html.indexOf('function intervalIndex('));
const begin=html.indexOf('function lessonTracker(');
const impl=html.slice(begin,html.indexOf('function liveArchive(',begin)).replace('return{protect,setStream:H',
  'return{voiceCandidate,feed:text=>N(text,h,b),reject:waitForSpeaker,stale:()=>((t,p)=>text=>N(text,t,p))(h,b),protect,setStream:H');
const events=[],timers=new Map(),status={textContent:''};
let now=1,id=0;
const fixture={Q,status,document:{hidden:false,removeEventListener(){}},window:{removeEventListener(){}},
  performance:{now:()=>now},button:()=>({dataset:{},lastChild:{},setAttribute(){}}),titled(){},
  setTimeout(fn,delay){timers.set(++id,{fn,time:now+delay});return id},clearTimeout(k){timers.delete(k)},
  emit(s,a,w){events.push([s,a,w,now]);return true}};
vm.runInNewContext(ref+';window.QuranLearningCore={parts,variants,equalWord};'+impl+
  ';globalThis.track=lessonTracker(status,emit,()=>{},()=>true);',fixture);
const tr=fixture.track;
function advance(ms){
  const end=now+ms;
  for(;;){
    const entry=[...timers].sort((a,b)=>a[1].time-b[1].time)[0];
    if(!entry||entry[1].time>end)break;
    timers.delete(entry[0]);now=entry[1].time;entry[1].fn();
  }
  now=end;
}
function beginAt(s,a,w=0){events.length=0;tr.setReference(s,a,true,w)}
function words(){return events.map(([s,a,w])=>[s,a,w].join('.'))}
async function repeatWindows(text,count){
  for(let j=0;j<count;j++){advance(370);await tr.feed(text)}
}
// Simulate mobile audio interruptions in the actual tracker lifecycle. The
// worker and audio inputs are local test doubles, including delayed replies.
async function checkInterruptions(voiced){
  let ctx,worker,failures=0;
  const turn=()=>new Promise(resolve=>setImmediate(resolve));
  const track={enabled:true,readyState:'live',addEventListener(){},removeEventListener(){}};
  const stream={getAudioTracks:()=>[track]};
  class AudioContext{
    constructor(){ctx=this;this.state='running';this.sampleRate=16000;this.resumes=0}
    createMediaStreamSource(){return {connect(){},disconnect(){}}}
    createScriptProcessor(){return this.p={connect(){},disconnect(){}}}
    change(state){this.state=state;this.onstatechange?.()}
    async resume(){this.resumes++;if(this.block)return new Promise(()=>{});this.change('running')}
    async close(){this.change('closed')}
    feed(chunk){
      this.p.onaudioprocess({inputBuffer:{getChannelData:()=>chunk},outputBuffer:{getChannelData:()=>new Float32Array(512)}});
    }
  }
  class Worker{
    constructor(){worker=this;this.sent=[]}
    postMessage(message){this.sent.push(message)}
    reply(data){return this.onmessage({data})}
    terminate(){this.terminated=true}
  }
  Object.assign(fixture,{Worker,AudioContext,MediaStream:class{},location:{origin:'https://appassets.androidplatform.net'}});
  Object.assign(fixture.window,{Worker,AudioContext,addEventListener(){}});
  fixture.document.addEventListener=()=>{};
  const local=fixture.lessonTracker(status,fixture.emit,()=>{},reason=>{if(reason==='failed')failures++;return true});
  events.length=0;
  local.setReference(96,1,true);
  local.setStream(stream);local.toggle();await turn();
  await worker.reply({ready:true});
  ctx.feed(voiced);
  assert(worker.sent.at(-1).samples);
  ctx.change('interrupted');await turn();
  assert.equal(ctx.state,'running','resume a temporary mobile audio interruption');
  await worker.reply({transcript:'اقرأ باسم ربك'});
  advance(1800);
  assert.deepEqual(words(),[],'do not emit a pre-interruption response');
  ctx.feed(voiced);
  assert.equal(worker.sent.at(-1).samples.length,voiced.length+1920,'fresh audio only');
  await worker.reply({transcript:'اقرأ باسم ربك'});
  advance(1200);
  assert.deepEqual(words(),['96.1.1'],'a single CTC prediction must never play a whole phrase');
  ctx.feed(voiced);await worker.reply({transcript:'اقرأ باسم ربك'});
  advance(200);ctx.feed(voiced);await worker.reply({transcript:'اقرأ باسم ربك'});
  assert.deepEqual(words(),['96.1.1','96.1.2','96.1.3']);
  // A real local CTC replay of Al-Fatiha stopped before "المغضوب" but
  // the recognizer returned all nine words. Capture goes quiet while the
  // last response is in flight. No timer or stale result may finish it.
  const full='صرط الذين انعمت عليهم غير المغضوب عليهم ولا الضالين';
  events.length=0;local.setReference(1,7,true);
  for(let j=0;j<5;j++){
    advance(190);ctx.feed(j?voiced.subarray(0,3072):voiced);
    await worker.reply({transcript:full});
    assert.equal(events.length,j+1);
  }
  ctx.feed(voiced.subarray(0,3072));
  const requests=worker.sent.length;
  for(let j=0;j<7;j++){advance(32);ctx.feed(new Float32Array(512))}
  await worker.reply({transcript:full});
  for(let j=0;j<64;j++){advance(32);ctx.feed(new Float32Array(512))}
  assert.equal(worker.sent.length,requests,'no extra inference during silence');
  assert.deepEqual(words(),[1,2,3,4,5].map(w=>'1.7.'+w),'stop at the spoken prefix');
  ctx.feed(voiced);await worker.reply({transcript:'غير المغضوب عليهم'});
  assert.equal(words().at(-1),'1.7.6','continue on a fresh spoken phrase');
  advance(200);ctx.feed(voiced.subarray(0,3072));
  for(let j=0;j<2;j++){advance(32);ctx.feed(new Float32Array(512))}
  await worker.reply({transcript:full});
  assert.equal(words().at(-1),'1.7.6','silence in the tail vetoes a late response even before the voice gate closes');
  // The last measured word can arrive just after capture goes quiet.
  // A dense predicted suffix has much shorter acoustic support.
  const timed={transcript:full,duration:4140,spans:[[120,690],[740,1430],[1480,2010],[2050,2334],
    [2374,2536],[2576,2940],[2980,3224],[3264,3386],[3426,3710]]};
  events.length=0;local.setReference(1,7,true,3);
  advance(500);ctx.feed(voiced);await worker.reply(timed);
  advance(190);ctx.feed(voiced.subarray(0,4096));await worker.reply(timed);
  assert.deepEqual(words(),['1.7.4']);
  advance(190);ctx.feed(voiced.subarray(0,4096));
  for(let i=0;i<5;i++){advance(32);ctx.feed(new Float32Array(512))}
  await worker.reply(timed);
  for(let i=0;i<60;i++){advance(32);ctx.feed(new Float32Array(512))}
  assert.deepEqual(words(),['1.7.4','1.7.5'],'retain last supported word and reject completions');
  // A second reciter stopped before a long word. Two consecutive CTC
  // windows agreed on all nine tokens, but fitted a long suffix in 1.34 s.
  const forced={transcript:full,duration:4216,spans:[[41,365],[527,1176],[1378,1986],[2149,2473],
    [2554,2797],[2878,3365],[3405,3689],[3730,3851],[3932,4216]]};
  events.length=0;local.setReference(1,7,true,5);
  advance(700);ctx.feed(voiced);await worker.reply(forced);
  advance(180);ctx.feed(voiced.subarray(0,4096));await worker.reply(forced);
  assert.deepEqual(words(),[],'a compressed run cannot confirm a long word by repetition alone');
  advance(200);ctx.feed(voiced.subarray(0,4096));
  for(let n=0;n<5;n++){advance(32);ctx.feed(new Float32Array(512))}
  await worker.reply(forced);
  assert.deepEqual(words(),[],'do not add a predicted long word on a breath');
  advance(450);ctx.feed(voiced);
  await worker.reply({transcript:'غير المغضوب عليهم',duration:2700,spans:[[100,540],[590,1740],[1800,2580]]});
  assert.deepEqual(words(),['1.7.6'],'accept the next word once it is actually supported');
  // An isolated stop can leave just one word. It must be independently
  // timed in both the previous and outstanding windows, with no extrapolation.
  const isolated={transcript:'الحمد',duration:1750,spans:[[340,830]]};
  local.setReference(1,2,true);events.length=0;
  advance(700);ctx.feed(voiced);await worker.reply(isolated);
  assert.deepEqual(words(),[],'first isolated word needs confirmation');
  advance(200);ctx.feed(voiced.subarray(0,4096));
  for(let i=0;i<5;i++){advance(32);ctx.feed(new Float32Array(512))}
  await worker.reply(isolated);
  advance(1800);
  assert.deepEqual(words(),['1.2.1'],'confirmed isolated last word is not lost on a breath');
  local.setReference(1,2,true);events.length=0;
  advance(700);ctx.feed(voiced);await worker.reply(isolated);
  advance(200);ctx.feed(voiced.subarray(0,4096));
  for(let i=0;i<5;i++){advance(32);ctx.feed(new Float32Array(512))}
  await worker.reply({...isolated,spans:[[30,75]]});
  assert.deepEqual(words(),[],'a compressed terminal hallucination is not confirmation');
  local.setReference(1,6,true,3);events.length=0;
  const newLine={transcript:'صرط دين',duration:3600,spans:[[1770,2280],[3390,3520]]};
  for(let n=0;n<2;n++){advance(250);ctx.feed(voiced);await worker.reply(newLine)}
  assert.deepEqual(words(),['1.7.1'],'pick up a repeated exact onset after a completed ayah');
  local.setReference(96,1,true,3);events.length=0;
  local.protect(true,7);await turn();await worker.reply({ready:true});
  for(let n=0;n<7;n++)ctx.feed(voiced);
  assert(worker.sent.at(-1).liveEnroll);
  await worker.reply({liveEnrolled:true});
  ctx.feed(voiced);ctx.feed(voiced);
  assert(worker.sent.at(-1).liveWindow);
  ctx.change('suspended');await turn();
  await worker.reply({speaker:'match',transcript:'الذي خلق'});advance(1000);
  assert.equal(words().length,0,'old guarded audio cannot advance after resume');
  ctx.feed(voiced);ctx.feed(voiced);
  assert(worker.sent.at(-1).liveWindow);
  await worker.reply({speaker:'unclear',transcript:'الذي خلق'});advance(1000);
  assert.equal(words().length,0,'keep speaker verification after resume');
  ctx.block=true;const attempts=ctx.resumes;
  ctx.change('suspended');ctx.change('interrupted');advance(6000);await turn();
  assert.equal(ctx.resumes,attempts+1,'one resume attempt per interruption');
  assert.equal(failures,1,'an interrupted guarded stream must fail closed');
  assert(worker.terminated);
  assert.equal(local.button.dataset.state,'off');
  local.toggle();await turn();await worker.reply({ready:true});
  local.protect(true,8);await turn();await worker.reply({ready:true});
  ctx.feed(voiced);ctx.change('interrupted');await turn();
  assert.equal(failures,2,'interrupted enrollment needs fresh consent');
  assert(!worker.sent.some(message=>message.liveEnroll));
  assert.equal(local.button.dataset.state,'off');
  local.toggle();await turn();await worker.reply({ready:true});
  const start=ctx.resumes;track.enabled=false;ctx.change('suspended');
  assert.equal(ctx.resumes,start,'never resume a muted reader');
  assert(worker.terminated);
  track.enabled=true;local.setStream(stream);await turn();await worker.reply({ready:true});
  ctx.block=true;ctx.change('suspended');local.reset();advance(9000);
  assert.equal(timers.size,0,'stop clears the recovery timeout');
  assert.equal(status.textContent,'');
}
(async()=>{
  const signal=fn=>Float32Array.from({length:16000},(_,j)=>fn(j,Math.PI*2*j/16000));
  let seed=23;
  for(const sample of [
    signal(()=>0),signal(()=>.4),signal(j=>j===12200?1:0),
    signal((j,t)=>.15*Math.sin(60*t)),signal((j,t)=>.15*Math.sin(440*t)),
    signal(()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32-.5)*.3)
  ])assert.equal(tr.voiceCandidate(sample,sample.length),false,'skip silence, offsets, clicks, steady tones and white noise');
  const voiced=signal((j,t)=>.055*Math.sin(168*t)+.035*Math.sin(672*t)+.01*Math.sin(1512*t));
  assert(tr.voiceCandidate(voiced,voiced.length));
  const bad=voiced.slice();bad[9309]=NaN;assert(!tr.voiceCandidate(bad,bad.length));
  beginAt(96,1);
  await tr.feed('تعال إلى الغرفة ثم اسمع اقرأ باسم');advance(1600);
  assert.equal(events.length,0,'casual speech with isolated matching pair');
  beginAt(1,7);
  const early='صرط الذين انعم عي غي المغضوب عليهم لا الضالين';
  await repeatWindows(early,4);
  assert.deepEqual(words(),['1.7.1'],'an incomplete third word can support the first but cannot advance on its own');
  beginAt(1,2);
  await tr.feed('الحمد');advance(300);
  assert.equal(events.length,0,'a single isolated ASR hypothesis is tentative');
  tr.reject();await tr.feed('الحمد');advance(200);
  assert.equal(events.length,0,'no confirmation across uncertain voices');
  await tr.feed('الحمد');advance(500);assert.deepEqual(words(),['1.2.1']);
  beginAt(96,1);
  await tr.feed('اقرأ باسم ربك مقطع غير مكتمل');
  assert.deepEqual(words(),['96.1.1']);
  advance(1400);
  assert.deepEqual(words(),['96.1.1'],'silence never advances the cursor');
  await repeatWindows('اقرأ باسم ربك',2);
  assert.deepEqual(words(),['96.1.1','96.1.2','96.1.3']);
  await tr.feed('اقرأ باسم ربك');
  advance(3500);
  await tr.feed('اقرأ باسم ربك');
  assert.equal(status.textContent,'','ordinary pauses and repeated words stay quiet');
  for(let j=0;j<9;j++){advance(500);await tr.feed('مقطع آخر')}
  assert.match(status.textContent,/الموضع المحدّد/);
  assert.equal(events.length,3);
  await tr.feed('ربك الذي خلق');
  tr.reject();
  advance(1500);
  assert.deepEqual(words(),['96.1.1','96.1.2','96.1.3','96.1.4'],'no advancement while the speaker is uncertain');
  assert.match(status.textContent,/بانتظار/);
  beginAt(96,1);
  await tr.feed('الذي خلق');advance(5000);
  assert.equal(events.length,0,'never invent skipped words');
  await tr.feed('اقرأ باسم ربك الذي خلق');
  const stale=tr.stale();
  beginAt(112,1);
  await stale('اقرأ باسم ربك الذي خلق');advance(4000);
  assert.equal(events.length,0,'old selection invalidated');
  await repeatWindows('قل هو الله أحد الله الصمد لم يلد ولم يولد',10);
  advance(5000);
  assert.deepEqual(words(),[4,2,4].flatMap((n,a)=>Array.from({length:n},(_,w)=>'112.'+(a+1)+'.'+(w+1))));
  assert(events.every((r,j)=>!j||r[3]-events[j-1][3]>=89),'one visible word per step');
  await tr.feed('ولم يكن له كفوا أحد');
  tr.reset();advance(5000);
  assert.equal(events.length,11,'stop cancels the remaining trail');
  beginAt(112,1);
  await tr.feed('قل');advance(200);assert.equal(events.length,0);
  await tr.feed('قل');advance(200);assert.deepEqual(words(),['112.1.1']);
  beginAt(96,1,2);
  await repeatWindows('باسم ربك الذي خلق',3);advance(2000);
  assert.deepEqual(words(),['96.1.3','96.1.4','96.1.5']);
  for(const spelling of ['أرأيت','أَرَءَيْتَ']){
    beginAt(96,12);
    await repeatWindows('أو أمر بالتقوى '+spelling+' إن كذب وتولى',7);advance(4000);
    assert.deepEqual(words(),['96.12.1','96.12.2','96.12.3','96.13.1','96.13.2','96.13.3','96.13.4']);
  }
  tr.reset();await checkInterruptions(voiced);
  console.log('PASS ordered phrases, incomplete suffix, repetition, silence, voice gate, audio interruptions, resume, stop, manual handoff and stale results');
})().catch(e=>{console.error(e);process.exitCode=1});
