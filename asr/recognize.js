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
async function transcribe(samples){
  if(!(samples instanceof Float32Array)||samples.length<16000||samples.length>320000)throw Error('length');
  const x=features(samples),n=x.length/bins;
  const feeds={x:new ort.Tensor('float32',x,[1,n,bins]),x_lens:new ort.Tensor('int64',BigInt64Array.of(BigInt(n)),[1])};
  const {log_probs:log,log_probs_len:len}=await session.run(feeds);
  const width=log.dims[2],last=Number(len.data[0]);
  if(width!==letters.length||last>log.dims[1])throw Error([width,letters.length,last,log.dims]);
  let result='',prev=-1;
  for(let i=0;i<last;i++){
    let best=0;
    for(let j=1;j<width;j++)if(log.data[i*width+j]>log.data[i*width+best])best=j;
    if(best&&best!==prev)result+=letters[best];
    prev=best;
  }
  return result.trim().replace(/ +/g,' ');
}
self.onmessage=async({data})=>{
  try{
    if(data.load){
      const url=new URL('model.int8.onnx',self.location.href);
      const response=await fetch(url,{credentials:'omit',redirect:'error'});
      if(!response.ok)throw Error('model');
      const bytes=await response.arrayBuffer();
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
      if(digest!=='88f9df290d57b8890275d79187b77515aeeb12626a42bc76cbd0f8bfcaff00f0')throw Error('digest');
      session=await ort.InferenceSession.create(bytes,{executionProviders:['wasm']});
      postMessage({ready:true});
    }else postMessage({transcript:await transcribe(data.samples)});
  }catch(e){postMessage({error:true});}
};
