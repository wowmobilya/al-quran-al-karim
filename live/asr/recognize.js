// Local inference only. Audio remains in this short-lived worker.
import * as ort from './ort.wasm.bundle.min.mjs';
ort.env.wasm.numThreads=1;
ort.env.wasm.proxy=false;
let session;
const letters=Array.from('_ءابتثجحخدذرزسشصضطظعغفقكلمنهوي ');
const N=512, bins=80, mel=f=>1127*Math.log1p(f/700);
const win=Float32Array.from({length:400},(_,i)=>Math.pow(.5-.5*Math.cos(2*Math.PI*i/399),.85));
const reversed=Uint16Array.from({length:N},(_,i)=>parseInt(i.toString(2).padStart(9,'0').split('').reverse().join(''),2));
const cos=Float32Array.from({length:256},(_,i)=>Math.cos(-2*Math.PI*i/N));
const sin=Float32Array.from({length:256},(_,i)=>Math.sin(-2*Math.PI*i/N));
const weights=Array.from({length:bins},(_,b)=>{
  const w=[];
  for(let i=1;i<256;i++){
    const pos=(mel(i*16000/N)-mel(20))*81/(mel(8000)-mel(20));
    const gain=1-Math.abs(pos-b-1);
    if(gain>0)w.push([i,gain]);
  }
  return w;
});
// 25 ms frames, 10 ms shift, DC removal, pre-emphasis, Povey window, log mel energy.
function features(samples){
  const frames=Math.floor((samples.length-400)/160)+1;
  const out=new Float32Array(frames*bins),re=new Float32Array(N),im=new Float32Array(N);
  for(let t=0;t<frames;t++){
    const start=160*t;
    let mean=0;
    for(let j=0;j<400;j++)mean+=samples[start+j];
    mean/=400;
    im.fill(0);re.fill(0);
    let previous=samples[start]-mean;
    for(let j=0;j<400;j++){
      const x=samples[start+j]-mean;
      re[reversed[j]]=(x-.97*previous)*win[j];previous=x;
    }
    for(let size=2;size<=N;size*=2){
      const half=size/2;
      for(let j=0;j<N;j+=size)for(let k=0;k<half;k++){
        const i=j+k,r=i+half,p=k*N/size;
        const a=cos[p]*re[r]-sin[p]*im[r],b=sin[p]*re[r]+cos[p]*im[r];
        re[r]=re[i]-a;im[r]=im[i]-b;re[i]+=a;im[i]+=b;
      }
    }
    for(let i=0;i<256;i++)re[i]=re[i]*re[i]+im[i]*im[i];
    for(let b=0;b<bins;b++){
      let energy=0;
      for(const [i,gain] of weights[b])energy+=re[i]*gain;
      out[t*bins+b]=Math.log(Math.max(1.1920929e-7,energy));
    }
  }
  return out;
}
async function transcribe(samples,timed=false){
  if(!(samples instanceof Float32Array)||samples.length<16000||samples.length>320000)throw Error('length');
  const x=features(samples),n=x.length/bins;
  const feeds={x:new ort.Tensor('float32',x,[1,n,bins]),x_lens:new ort.Tensor('int64',BigInt64Array.of(BigInt(n)),[1])};
  const {log_probs:log,log_probs_len:len}=await session.run(feeds);
  const width=log.dims[2],last=Number(len.data[0]);
  if(width!==letters.length||last>log.dims[1])throw Error([width,letters.length,last,log.dims]);
  let result='',prev=-1;
  const words=[];
  for(let i=0;i<last;i++){
    let best=0;
    for(let j=1;j<width;j++)if(log.data[i*width+j]>log.data[i*width+best])best=j;
    if(best&&best!==prev){
      const c=letters[best];
      if(timed&&c!==' '){
        if(!result||result.endsWith(' '))words.push({text:'',start:i/last});
        const word=words.at(-1);
        word.text+=c;word.end=(i+1)/last;
      }
      result+=c;
    }
    prev=best;
  }
  return timed?words:result.trim().replace(/ +/g,' ');
}
// Speaker selection is optional. Keep the reference and audio inside the
// local view and its worker. No templates are stored or sent to a server.
const checksums={
  'model.int8.onnx':'88f9df290d57b8890275d79187b77515aeeb12626a42bc76cbd0f8bfcaff00f0',
  'cam.onnx':'1068e4ac3a76bb9c769e6816ef30bf89363f6e966f1d938210cb8ed4038f8e93',
  'split.onnx':'3dd8ec15dbfe53049bddcd2c5550ce0ed1fd0c41d21f17e0302890c9113d5239'
};
async function model(name){
  const response=await fetch(new URL(name,self.location.href),{credentials:'omit',redirect:'error'});
  if(!response.ok)throw Error('model');
  const bytes=await response.arrayBuffer();
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(digest!==checksums[name])throw Error('digest');
  return ort.InferenceSession.create(bytes,{executionProviders:['wasm']});
}
let encoder,separator,reference;
function dot(a,b){
  let total=0;
  for(let i=0;i<a.length;i++)total+=a[i]*b[i];
  return total;
}
const rms=x=>Math.sqrt(dot(x,x)/x.length);
function unit(v){
  const n=Math.sqrt(dot(v,v));
  if(!Number.isFinite(n)||n<1e-8)throw Error('vector');
  return v.map(x=>x/n);
}
async function vector(pcm){
  // WeSpeaker uses scaled Kaldi filterbanks with utterance mean subtraction.
  const f=features(pcm.map(x=>x*32768)),n=f.length/bins;
  const means=new Float64Array(bins);
  for(let i=0;i<f.length;i++)means[i%bins]+=f[i]/n;
  for(let i=0;i<f.length;i++)f[i]-=means[i%bins];
  const {embs}=await encoder.run({feats:new ort.Tensor('float32',f,[1,n,bins])});
  return unit(embs.data);
}
async function enroll(samples){
  if(!(samples instanceof Float32Array)||samples.length!==96000)return null;
  const floor=Math.max(.001,rms(samples)*.12);
  let active=0;
  for(let i=0;i<samples.length;i+=1600)if(rms(samples.subarray(i,i+1600))>floor)active++;
  if(active<26||!Number.isFinite(floor))return null;
  if(!encoder)encoder=await model('cam.onnx');
  const a=await vector(samples.subarray(0,48000)),b=await vector(samples.subarray(48000));
  const agreement=dot(a,b);
  if(agreement<.18)return null;
  // The middle often contains the clearest sustained speech, with neither
  // the microphone's startup transient nor the pause before stopping. Give
  // it a vote only when the two disjoint halves both support it.
  const center=await vector(samples.subarray(24000,72000));
  const supported=Math.min(dot(center,a),dot(center,b))>=.32;
  // An unfortunate cut at a breath can make the two halves disagree.
  // Recheck the existing recording, without reopening the microphone.
  // All three disjoint sections must agree, not just the loudest two.
  if(agreement<.24){
    if(!supported)return null;
    const first=await vector(samples.subarray(0,32000));
    const last=await vector(samples.subarray(64000));
    if(dot(first,last)<.30)return null;
    const mid=await vector(samples.subarray(32000,64000));
    if(Math.min(dot(first,mid),dot(last,mid))<.30)return null;
  }
  const full=await vector(samples);
  return unit(full.map((x,i)=>x*2+a[i]+b[i]+(supported?center[i]:0)));
}
// A shared, energetic 1.6 s overlap can sustain a match but cannot start
// one. Never adapt the reference itself to the bystander's voice.
let overlap=null,anchor=null,age=0,preceding=null,deferred=null;
function accept(samples,embedding,strong){
  // An auxiliary anchor expires after 6.4 s. Weak matches can never
  // refresh it or change the enrolled speaker.
  if(strong){anchor=embedding;age=0;}
  return {speaker:'match',samples};
}
function continues(x){
  if(!overlap)return false;
  const a=x.subarray(0,25600);
  return rms(a)>.0015&&dot(a,overlap)>.85*Math.sqrt(dot(a,a)*dot(overlap,overlap));
}
// A masked start may be clearer at the next hop. Revisit it just once.
// Check time, the actual shared waveform and the speaker independently.
// Never let this provisional source train the anchor or sustain a chain.
function corroborates(prior,best,other,start){
  if(!prior||prior.next!==start||!other||best.score<.37||
     best.score-other.score<.12||dot(prior.embedding,best.embedding)<.55)return false;
  const a=prior.samples.subarray(-25600),b=best.samples.subarray(0,25600);
  if(rms(a)<.0015||rms(b)<.0015)return false;
  return dot(a,b)>.84*Math.sqrt(dot(a,a)*dot(b,b));
}
// A missed onset may become clear when another hop arrives. Compare two
// views of the same separated channel. Do not chain a weak recovery into
// the normal speaker gate or merge words from different channels.
async function recover(mix,best,other,start){
  const single=best.ratio>.965;
  const distinct=!single&&other&&best.score>=.31&&other.score<=.22&&
    best.score-other.score>=.15&&Number.isSafeInteger(start)&&start>=0;
  if(!distinct&&(best.score<.38||(!single&&(!other||best.score-other.score<.12))))return {speaker:'unclear'};
  const samples=single?mix:best.samples;
  const score=single?dot(reference,await vector(samples)):best.score;
  if(!distinct&&score<.40)return {speaker:'other'};
  const left=await vector(samples.subarray(0,51200)),right=await vector(samples.subarray(-51200));
  const a=dot(reference,left),b=dot(reference,right),same=dot(left,right);
  // A competing reader can mask the leading edge of the long retry.
  // Demand agreement with the fixed enrollment, a recent strong *separated*
  // match, and a fresh section of this very channel. Do not train the
  // anchor or carry the voice forward from a recovered window.
  if(!single&&anchor&&age<=4&&other&&score>=.44&&score-other.score>=.115&&
      best.ratio>.55&&dot(anchor,best.embedding)>=.50&&
      dot(anchor,best.embedding)-dot(anchor,other.embedding)>=.20&&
      a>=.28&&same>=.45&&b>=.365&&dot(anchor,right)>=.43&&dot(right,best.embedding)>=.55){
    return {speaker:'match',samples,recovered:true};
  }
  const hold=()=>{
    if(distinct&&a>=.16&&b>=.35&&same>=.50){
      deferred={samples,embedding:best.embedding,next:start+51200};
    }
    return {speaker:'unclear'};
  };
  // A much quieter or less similar competitor lets us check the source
  // across both longer views even if the masked onset lowered its score.
  const clearTail=distinct&&score>=.38&&score-other.score>=.24&&
    a>=.18&&b>=.38&&same>=.55;
  if(score<.40&&!clearTail)return hold();
  const stable=same>=.45&&a>=.32&&b>=.32&&(score>=.45||(a>=.36&&b>=.36&&same>=.60));
  if(!stable){
    // An onset masked by another reader can make the first 3.2 s
    // unreliable. Require a distinct winner, a stable source through
    // the overlap, and agreement across two longer views. Do not stitch
    // the beginning of one source onto the end of the other.
    if(!clearTail&&(same<.50||b<.34||a<.15||
       (!single&&(b<.39||best.score-other.score<.18))))return hold();
    const front=await vector(samples.subarray(0,64000));
    const back=await vector(samples.subarray(-64000));
    const minScore=Math.min(dot(reference,front),dot(reference,back));
    const consistency=dot(front,back);
    if(!(score>=.40&&minScore>=.355&&consistency>=.73)&&
       !(clearTail&&minScore>=.32&&consistency>=.80))return hold();
  }
  return {speaker:'match',samples,recovered:true};
}
async function focus(mix,data,early,start){
  const prior=deferred;
  deferred=null;
  if(!early&&++age>4)anchor=null;
  const n=mix.length,energy=rms(mix);
  if(!Number.isFinite(energy)||energy<.0008)return {speaker:'quiet'};
  if(!(data instanceof Float32Array)||data.length!==2*n)throw Error('shape');
  // The network estimates sources up to an arbitrary gain and sign. Recover
  // the scale by projection before computing identity, energy and ASR.
  const sources=[];
  for(const wave of [data.subarray(0,n),data.subarray(n)]){
    const gain=dot(mix,wave)/Math.max(1e-10,dot(wave,wave));
    const samples=wave.map(x=>x*gain),level=rms(samples);
    if(level<energy*.1||!Number.isFinite(level))continue;
    const embedding=await vector(samples);
    sources.push({samples,embedding,ratio:level/energy,score:dot(reference,embedding)});
  }
  sources.sort((a,b)=>b.score-a.score);
  const [best,other]=sources;
  if(!best)return {speaker:'unclear'};
  if(n===76800){
    const result=await recover(mix,best,other,start);
    if(result.samples){
      // A previously trusted speaker can re-establish continuity after
      // a pause only with independent evidence on the new end of the clip.
      if(anchor&&best.score>=.48&&(!other||best.score-other.score>.14)&&dot(anchor,best.embedding)>.54){
        const fresh=await vector(result.samples.subarray(-51200));
        if(dot(reference,fresh)>.44&&dot(anchor,fresh)>.50&&dot(fresh,best.embedding)>.55){
          anchor=fresh;age=0;
        }
      }
      return result;
    }
    if(!anchor||!other||best.score<.32||
       best.score-other.score<.09||dot(anchor,best.embedding)<.43)return result;
    const tail=best.samples.subarray(25600);
    const emb=await vector(tail);
    const otherTail=await vector(other.samples.subarray(25600));
    if(dot(reference,emb)<.45||dot(anchor,emb)<.48||
       dot(reference,emb)-dot(reference,otherTail)<.14||dot(emb,best.embedding)<.55)return result;
    deferred=null;
    return {speaker:'match',samples:tail,recovered:true,tailOnly:true};
  }
  if(n===51200&&corroborates(prior,best,other,start)){
    return {speaker:'match',samples:prior.samples,recovered:true,delayed:true};
  }
  if(best.ratio>.965){
    // Near-unity correlation means there was very little to separate.
    const embedding=await vector(mix),clean=dot(reference,embedding);
    // A single familiar phrase from a stranger must not establish an
    // anchor after mismatches. Require a stronger cold match, or several
    // agreeing probes in the first short window. Weak matches cannot
    // renew a trusted anchor.
    const strong=clean>=.54&&best.score>=.50;
    const initial=early&&onsetChecks>=2&&clean>=.445&&best.score>=.455;
    const known=anchor&&dot(anchor,embedding)>.31;

    // Independently check the tail of a solo recording whose separated
    // copy scored poorly at a breath. Require waveform continuity as well.
    if(!early&&known&&clean>=.36&&best.ratio>.97&&best.score<.28&&continues(mix)&&
       dot(anchor,embedding)>.45&&(!other||other.score<.23)){
      const tail=await vector(mix.subarray(12800));
      if(dot(reference,tail)>.37&&dot(anchor,tail)>.38&&dot(tail,embedding)>.53)
        return {speaker:'match',samples:mix,recovered:true};
    }
    if(initial||strong||(clean>=.34&&best.score>=.28&&(known||continues(mix))))return accept(mix,embedding,strong);
    return {speaker:'other'};
  }
  const known=anchor&&dot(anchor,best.embedding)>.31;
  const strong=best.score>=.44;
  // Recheck a borderline split at a different duration. A tiny shift in
  // alignment used to discard both the end of a word and the next onset.
  // Only a separated channel may pass, never the raw mix. Both views must
  // beat the competing channel and agree with a prior strong speaker.
  if(!early&&known&&!strong&&other&&best.score>=.335&&other.score<=.29&&
     best.score-other.score>=.055&&best.ratio>.55&&
     dot(anchor,best.embedding)>.44&&dot(anchor,best.embedding)-dot(anchor,other.embedding)>.21){
    const tail=await vector(best.samples.subarray(12800));
    if(dot(reference,tail)>=.415&&dot(anchor,tail)>.41&&dot(tail,best.embedding)>.58){
      return {speaker:'match',samples:best.samples,recovered:true};
    }
  }
  if(other&&best.score-other.score<.07)return {speaker:'unclear'};
  if(!strong&&(!(known||continues(best.samples))||best.score<.32)){
    // Short phrases give less context to the separator. A dominant source
    // must win by a clear margin AND match independently in the raw signal.
    // Require matching CTC output from both signals below. This route
    // cannot start an anchor, alter the profile or extend speaker history.
    if(early&&onsetChecks>=2&&best.ratio>.80&&best.score>=.32&&other&&other.score<=.28&&
       best.score-other.score>=.08&&dot(reference,await vector(mix))>=.40){
      return {speaker:'match',samples:best.samples,corroborate:true};
    }
    return {speaker:'other'};
  }
  return accept(best.samples,best.embedding,strong);
}
// Separation runs in its own worker. The speaker and CTC models are
// singletons in the other worker, which serializes preview and confirmation.
async function separate(samples){
  if(!(samples instanceof Float32Array)||![24576,28672,51200,76800].includes(samples.length))throw Error('length');
  if(rms(samples)<.0008)return new Float32Array();
  const mix=new ort.Tensor('float32',samples,[1,1,samples.length]);
  const result=await separator.run({mix});
  // Only transfer owned buffers, never a view into the inference heap.
  return result[separator.outputNames[0]].data.slice();
}
let lastProbe,onsetChecks=0;
async function preview(pcm,end){
  if(!(pcm instanceof Float32Array)||pcm.length<12288||pcm.length>35840)throw Error('preview');
  if(rms(pcm.subarray(-5600))<.001){lastProbe=null;return postMessage({preview:[]});}
  const embedding=await vector(pcm);
  const score=dot(reference,embedding);
  // A fast observation is never a committed match. Do not let tentative
  // hits train the speaker gate or feed the continuous separation history.
  const recent=anchor&&age<=1&&dot(anchor,embedding)>.40;
  const stable=lastProbe&&end>lastProbe.end&&end-lastProbe.end<=4608&&
      lastProbe.score>=.32&&dot(embedding,lastProbe.embedding)>.70;
  if(end>=16384&&end<=24576)onsetChecks=score>=.40?onsetChecks+1:0;
  lastProbe={end,score,embedding};
  const threshold=pcm.length<16384 ? .44 : recent ? .355 : stable ? .38 : .405;
  if(score<threshold)return postMessage({preview:[]});
  // A small zero tail lets the CTC decoder finalize a boundary without
  // waiting for the next block of live audio. Keep real sample coordinates.
  const padded=new Float32Array(Math.max(16000,pcm.length+1920));
  padded.set(pcm);
  const words=await transcribe(padded,true);
  const scale=padded.length/pcm.length;
  for(const word of words){
    word.start*=scale;word.end=Math.min(1,word.end*scale);
  }
  while(words.length&&words.at(-1).start>=1)words.pop();
  postMessage({preview:words});
}

// Only the selected, consenting reader's track enters this short-lived worker.
// A rejected or ambiguous overlap never falls through to mixed-audio ASR.
let liveGuard=false;
// Keep at most four seconds of accepted speech. A rejected window, a
// manual change of verse or a non-overlapping chunk breaks continuity.
let verified=null,verifiedAt=null;
// Report the CTC boundaries of this inference only. A token can be
// predicted before it is spoken. The UI treats these as hints, never
// enough evidence on their own to skip a word or extrapolate a verse.
async function timedTranscript(pcm){
  const words=await transcribe(pcm,true);
  const duration=pcm.length/16;
  const spans=words.map(w=>[Math.round(w.start*duration),Math.round(w.end*duration)]);
  return {transcript:words.map(w=>w.text).join(' '),spans,duration};
}
async function decodeReader(signal,step,position){
  let lead=0;
  if(verified&&verified.length>=signal.length&&Number.isInteger(step)&&step>0&&step<=signal.length-3200&&position===verifiedAt){
    const overlap=signal.length-step;
    const left=verified.subarray(-overlap),right=signal.subarray(0,overlap);
    const strength=Math.sqrt(dot(left,left)*dot(right,right));
    if(strength>1e-6&&dot(left,right)>.65*strength)lead=Math.min(64000-signal.length,verified.length-overlap);
  }
  const pcm=new Float32Array(lead+signal.length+1920);
  if(lead)pcm.set(verified.subarray(verified.length-(signal.length-step)-lead,verified.length-(signal.length-step)));
  pcm.set(signal,lead);
  verified=pcm.subarray(0,lead+signal.length);verifiedAt=position;
  return timedTranscript(pcm);
}
async function liveWindow(mix,step,position){
  if(!reference||!liveGuard||!(mix instanceof Float32Array)||![28672,51200].includes(mix.length))throw Error('guard');
  const energy=rms(mix);
  if(!Number.isFinite(energy)||energy<.0008||rms(mix.subarray(-8000))<.0006)return {speaker:'quiet',transcript:''};
  const split=await separate(mix);
  if(split.length!==mix.length*2)return {speaker:'unclear',transcript:''};
  const choices=[];
  for(const wave of [split.subarray(0,mix.length),split.subarray(mix.length)]){
    const scale=dot(wave,mix)/Math.max(1e-10,dot(wave,wave));
    const signal=wave.map(x=>x*scale);
    const ratio=rms(signal)/energy;
    if(!Number.isFinite(ratio)||ratio<.12)continue;
    const score=dot(reference,await vector(signal));
    choices.push({signal,score,ratio});
  }
  choices.sort((a,b)=>b.score-a.score);
  const [best,next]=choices;
  if(!best||!Number.isFinite(best.score))return {speaker:'other',transcript:''};
  const margin=best.score-(next?.score??-1);
  const clean=best.ratio>.96&&(!next||next.ratio<.34);
  if(margin<.105&&!(clean&&margin>.07))return {speaker:'unclear',transcript:''};
  if(best.score<.39){
    if(!clean||best.score<.32||margin<.12)return {speaker:'other',transcript:''};
    const confirmation=await vector(mix);
    if(dot(reference,confirmation)<.36)return {speaker:'other',transcript:''};
  }
  return {speaker:'match',...await decodeReader(best.signal,step,position)};
}
self.onmessage=async({data})=>{
  try{
    if(data.liveEnroll){
      if(!liveGuard||reference)throw Error('guard');
      reference=await enroll(data.liveEnroll);
      data.liveEnroll.fill(0);
      postMessage(reference?{liveEnrolled:true}:{retry:true});
    }else if(data.liveWindow){
      const result=await liveWindow(data.liveWindow,data.step,data.position);
      if(result.speaker!=='match')verified=null;
      data.liveWindow.fill(0);
      postMessage(result);
    }else if(data.splitOnly){
      separator=await model('split.onnx');
      postMessage({splitReady:true});
    }else if(data.separate){
      const samples=data.separate,channels=await separate(samples);
      postMessage({samples,channels},[samples.buffer,channels.buffer]);
    }else if(data.preview&&reference){
      await preview(data.preview,data.end);
    }else if(data.enroll){
      const profile=await enroll(data.enroll);
      data.enroll.fill(0);
      if(profile)postMessage({profile},[profile.buffer]);
      else postMessage({retry:true});
    }else if(data.load){
      if(data.liveGuard){
        liveGuard=true;
        encoder=await model('cam.onnx');
        separator=await model('split.onnx');
      }else if(data.profile){
        if(!(data.profile instanceof Float32Array)||data.profile.length!==512)throw Error('profile');
        reference=unit(data.profile);
        // An enrollment worker can be handed directly to the first session.
        if(!encoder)encoder=await model('cam.onnx');
        if(!data.pipeline)separator=await model('split.onnx');
      }
      session=await model('model.int8.onnx');
      postMessage({ready:true,personal:!!reference,pipeline:!!data.pipeline});
    }else if(reference){
      const early=[24576,28672].includes(data.samples?.length);
      if(!(data.samples instanceof Float32Array)||(!early&&![51200,76800].includes(data.samples.length)))throw Error('window');
      const {speaker,samples,corroborate,recovered,delayed,tailOnly}=await focus(data.samples,data.channels||await separate(data.samples),early,data.start);
      let words=[],context=[],retryWords=[];
      if(samples){
        // Re-decode clipped words with preceding audio only when the same
        // waveform continues through the overlap. Both paths are acoustic.
        words=await transcribe(samples,true);
        if(corroborate){
          const raw=await transcribe(data.samples,true);
          // Only the contiguous common prefix is eligible for confirmation.
          let n=0;
          while(n<words.length&&words[n].text===raw[n]?.text&&
                Math.abs(raw[n].start-words[n].start)<.18&&
                Math.abs(raw[n].end-words[n].end)<.18)n++;
          words.length=n;
          return postMessage({speaker:n?'match':'unclear',early,words,context,transcript:words.map(w=>w.text).join(' ')});
        }
        const previous=!recovered&&preceding&&continues(samples)?preceding:null;
        const lead=previous?.length||2400;
        const extended=new Float32Array(samples.length+lead+1600);
        if(previous)extended.set(previous);
        extended.set(samples,lead);
        context=await transcribe(extended,true);
        for(const w of context){
          w.start=(w.start*extended.length-lead)/samples.length;
          w.end=(w.end*extended.length-lead)/samples.length;
        }
        // Separation can clip the first consonant. Recheck only a verified
        // recovered phrase, at a bounded gain and a different CTC offset.
        if(recovered){
          const pad=3200,recheck=new Float32Array(samples.length+pad+2400);
          const scale=Math.min(4,.05/rms(samples));
          for(let i=0;i<samples.length;i++)recheck[pad+i]=samples[i]*scale;
          retryWords=(await transcribe(recheck,true)).filter(w=>
            w.end*recheck.length>pad&&w.start*recheck.length<pad+samples.length);
          for(const w of retryWords){
            w.start=Math.max(0,(w.start*recheck.length-pad)/samples.length);
            w.end=Math.min(1,(w.end*recheck.length-pad)/samples.length);
          }
        }
        if(tailOnly)for(const word of [...words,...context,...retryWords]){
          word.start=(word.start*samples.length+25600)/data.samples.length;
          word.end=(word.end*samples.length+25600)/data.samples.length;
        }
        // Translate the earlier clip back onto the current job's clock.
        if(delayed)for(const w of [...words,...context,...retryWords]){
          w.start=(w.start*samples.length-51200)/data.samples.length;
          w.end=(w.end*samples.length-51200)/data.samples.length;
        }
      }
      if(!early){
        overlap=samples&&!recovered?samples.slice(25600):null;
        preceding=samples&&!recovered?samples.slice(0,25600):null;
      }
      postMessage({speaker,early,words,context,retryWords,transcript:words.map(w=>w.text).join(' ')});
    }else postMessage(await timedTranscript(data.samples));
  }catch{postMessage({error:true});}
};
