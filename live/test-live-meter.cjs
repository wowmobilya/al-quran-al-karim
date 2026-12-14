'use strict';
// Run with node --test live/test-live-meter.cjs. No signaling service or real media.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync(require.resolve('./src/live-meter.js'),'utf8');
const create=Function(source+'\nreturn makeLiveMeter;')();
const zero={audioSent:0,audioReceived:0,videoSent:0,videoReceived:0,seconds:0,videoSeconds:0};
function peer(rows){
  return {rows,connectionState:'connected',calls:0,async getStats(){this.calls++;return this.rows}};
}
const out=(ssrc,bytesSent,kind='audio')=>({type:'outbound-rtp',kind,ssrc,bytesSent});
const incoming=(id,bytesReceived,mediaType='audio')=>({type:'inbound-rtp',mediaType,id,bytesReceived});

test('host measures each media payload once and room duration once across recipients',async()=>{
  let t=0;
  const m=create({now:()=>t}),a=peer([out(0,4),out(0,4),out(1,6),incoming('a',15),out(2,30,'video')]);
  const b=peer([out(0,7),incoming('v',10,'video')]);
  b.connectionState=undefined;b.iceConnectionState='completed';
  const data=peer([{type:'data-channel',bytesSent:600}]);
  assert.deepEqual(m.read(),zero);
  assert.deepEqual(await m.sample([a,b,a,data,null]),{...zero,audioSent:17,audioReceived:15,videoSent:30,videoReceived:10});
  assert.equal(a.calls,1);
  t=1600;a.rows=[out(0,10),out(2,42,'video')];b.rows=[out(0,10),incoming('v',30,'video')];
  await m.sample(new Set([a,b]));
  t=2200;a.rows=[out(1,8),out(2,42,'video')];
  const result=await m.sample([a,b]);
  assert.deepEqual(result,{audioSent:28,audioReceived:15,videoSent:42,videoReceived:30,seconds:2,videoSeconds:1});
  result.audioSent=0;
  assert.equal(m.read().audioSent,28);
  t=6000;await m.sample([data]);t=7000;await m.sample([data]);
  assert.equal(m.read().seconds,2);
});

test('resets, missing reports, disconnects, replacements and long gaps do not inflate time',async()=>{
  let t=0;
  const m=create({now:()=>t}),a=peer([out(1,80)]),bad=peer([]);
  bad.getStats=()=>{throw Error('unavailable')};
  await m.sample([a,bad]);t=2000;a.rows=[out(1,5)];
  await m.sample([a,bad]);t=3000;a.rows=null;await m.sample([a]);
  t=4000;a.rows=[out(1,15)];await m.sample([a]);
  t=5000;a.connectionState='disconnected';await m.sample([a]);
  t=10000;a.connectionState='connected';await m.sample([a]);
  t=11000;await m.sample([]);
  t=15000;await m.sample([a]);
  t=90000;a.rows=[out(1,27)];await m.sample([a]);
  t=91000;await m.sample([peer([out(1,10)])]);
  assert.deepEqual(m.read(),{...zero,audioSent:117,seconds:4});
});

test('overlapping samples preserve order, exclude remote and transport rows, and bound totals',async()=>{
  let t=0,finish;
  const m=create({now:()=>t}),a=peer([]);
  a.getStats=()=>new Promise(resolve=>{finish=resolve});
  const first=m.sample([a]);
  t=2000;
  a.getStats=async()=>[out(1,40),{...out(2,50),isRemote:true},{...out(3,60),type:'remote-outbound-rtp'},
    {type:'candidate-pair',bytesSent:99},incoming('a',NaN),out(4,-1),out(5,1.3),out(6,77,'text')];
  const second=m.sample([a]);
  finish([out(1,20)]);
  assert.deepEqual(await first,{...zero,audioSent:20});
  assert.deepEqual(await second,{...zero,audioSent:40,seconds:2});
  a.getStats=async()=>[out(2,Number.MAX_SAFE_INTEGER)];
  assert.equal((await m.sample([a])).audioSent,Number.MAX_SAFE_INTEGER);
});

test('Chromium local WebRTC audio and video with synthetic tracks',async()=>{
  const {chromium}=require('playwright');
  const browser=await chromium.launch({args:['--autoplay-policy=no-user-gesture-required','--disable-background-networking']});
  try{
    const page=await browser.newPage();
    await page.route('**/*',route=>route.abort());
    await page.addScriptTag({content:source});
    const result=await page.evaluate(async()=>{
      const audio=new AudioContext(),output=audio.createMediaStreamDestination(),tone=audio.createOscillator();
      tone.connect(output);tone.start();await audio.resume();
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
      const stream=canvas.captureStream(15);
      stream.addTrack(output.stream.getAudioTracks()[0]);
      const a=new RTCPeerConnection({iceServers:[]}),b=new RTCPeerConnection({iceServers:[]});
      const left=makeLiveMeter(),right=makeLiveMeter();
      const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      const gather=async pc=>{
        await pc.setLocalDescription();
        for(let n=0;n<50&&pc.iceGatheringState!=='complete';n++)await sleep(50);
        return pc.localDescription;
      };
      try{
        for(const track of stream.getTracks())a.addTrack(track,stream);
        await b.setRemoteDescription(await gather(a));
        await a.setRemoteDescription(await gather(b));
        for(let n=0;n<80;n++){
          ctx.fillStyle=n%2?'red':'blue';ctx.fillRect(0,0,300,150);
          await sleep(100);
          const [sent,received]=await Promise.all([left.sample([a,a]),right.sample([b])]);
          if(sent.videoSeconds&&received.videoSeconds&&sent.audioSent&&received.audioReceived)break;
        }
        return [left.read(),right.read()];
      }finally{
        a.close();b.close();tone.stop();stream.getTracks().forEach(track=>track.stop());await audio.close();
      }
    });
    const [sent,received]=result;
    assert.ok(sent.audioSent>0&&sent.videoSent>0&&sent.videoSeconds>0,JSON.stringify(sent));
    assert.ok(received.audioReceived>0&&received.videoReceived>0&&received.videoSeconds>0,JSON.stringify(received));
    assert.equal(sent.audioReceived+sent.videoReceived+received.audioSent+received.videoSent,0);
    for(const item of result)assert.ok(item.videoSeconds<=item.seconds);
  }finally{await browser.close()}
});
