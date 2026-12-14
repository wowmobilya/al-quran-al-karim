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
  voiced[9309]=NaN;assert(!tr.voiceCandidate(voiced,voiced.length));
  beginAt(96,1);
  await tr.feed('تعال إلى الغرفة ثم اسمع اقرأ باسم');advance(1600);
  assert.equal(events.length,0,'casual speech with isolated matching pair');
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
  assert.deepEqual(words(),['96.1.1','96.1.2','96.1.3']);
  await tr.feed('اقرأ باسم ربك');
  advance(3500);
  await tr.feed('اقرأ باسم ربك');
  assert.equal(status.textContent,'','ordinary pauses and repeated words stay quiet');
  for(let j=0;j<9;j++){advance(500);await tr.feed('مقطع آخر')}
  assert.match(status.textContent,/الموضع المحدّد/);
  assert.equal(events.length,3);
  await tr.feed('ربك الذي خلق');
  tr.reject(); // later speaker mismatch cannot discard approved words
  advance(1500);
  assert.deepEqual(words(),['96.1.1','96.1.2','96.1.3','96.1.4','96.1.5']);
  assert.match(status.textContent,/بانتظار/);
  beginAt(96,1);
  await tr.feed('الذي خلق');advance(5000);
  assert.equal(events.length,0,'never invent skipped words');
  await tr.feed('اقرأ باسم ربك الذي خلق');
  const stale=tr.stale();
  beginAt(112,1);
  await stale('اقرأ باسم ربك الذي خلق');advance(4000);
  assert.equal(events.length,0,'old selection invalidated');
  await tr.feed('قل هو الله أحد الله الصمد لم يلد ولم يولد');
  await tr.feed('قل هو الله أحد الله الصمد لم يلد ولم يولد');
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
  await tr.feed('باسم ربك الذي خلق');advance(2000);
  assert.deepEqual(words(),['96.1.3','96.1.4','96.1.5']);
  for(const spelling of ['أرأيت','أَرَءَيْتَ']){
    beginAt(96,12);
    await tr.feed('أو أمر بالتقوى '+spelling+' إن كذب وتولى');advance(4000);
    assert.deepEqual(words(),['96.12.1','96.12.2','96.12.3','96.13.1','96.13.2','96.13.3','96.13.4']);
  }
  console.log('PASS ordered phrases, incomplete suffix, repetition, silence, voice gate, resume, stop, manual handoff and stale results');
})().catch(e=>{console.error(e);process.exitCode=1});
