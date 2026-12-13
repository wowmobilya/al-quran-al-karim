// Only low-resolution RGB frames enter this worker. No frames leave this device
// over the network here. The app publishes the composited camera track.
import * as ort from './ort.wasm.bundle.min.mjs';
ort.env.wasm.numThreads=1;
ort.env.wasm.proxy=false;

const side=256,count=side*side;
let session,tensor;
const rgb=new Float32Array(count*3);
const history=new Float32Array(count);
const lastRGB=new Uint8ClampedArray(count*4);
const edgeWeight=new Float32Array(766);
for(let d=0;d<edgeWeight.length;d++)edgeWeight[d]=1/(1+(d/54)**2);
let warm=false,lastTime=0;

// Filter the matte, never the image. Give nearby pixels across a strong
// colour boundary very little weight. Stabilise uncertain, stationary edges
// without dragging a previous silhouette behind a moving hand or face.
function refine(p,pixels){
  const now=performance.now(),fresh=warm&&now-lastTime<350;
  for(let i=0,j=0;i<count;i++,j+=4){
    let alpha=p[i];
    const red=pixels[j],green=pixels[j+1],blue=pixels[j+2];
    if(alpha>.012&&alpha<.988&&i>=side&&i<count-side&&(i%side)!==0&&(i%side)!==side-1){
      let weight=2,sum=alpha*2;
      for(let dy=-side;dy<=side;dy+=side){
        for(let dx=-1;dx<=1;dx++){
          if(!dx&&!dy)continue;
          const n=i+dx+dy,k=n*4;
          const distance=Math.abs(pixels[k]-red)+Math.abs(pixels[k+1]-green)+Math.abs(pixels[k+2]-blue);
          const w=edgeWeight[distance]*(dx && dy ? .64 : 1);
          weight+=w;sum+=w*p[n];
        }
      }
      alpha=sum/weight;
    }
    if(fresh){
      const change=Math.abs(lastRGB[j]-red)+Math.abs(lastRGB[j+1]-green)+Math.abs(lastRGB[j+2]-blue);
      const gap=Math.abs(history[i]-alpha);
      const retain=.68*Math.max(0,1-change/92)*Math.max(0,1-gap*gap*6);
      alpha+=retain*(history[i]-alpha);
    }
    history[i]=alpha;
    const t=Math.max(0,Math.min(1,(alpha-.31)/.55));
    pixels[j+3]=Math.round(255*t*t*(3-2*t));
  }
  lastRGB.set(pixels);lastTime=now;warm=true;
}

async function loadPortrait(){
  const response=await fetch(new URL('person.onnx',import.meta.url),{credentials:'omit',redirect:'error'});
  if(!response.ok)throw Error('model');
  const bytes=await response.arrayBuffer();
  const sha=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  if(Array.from(sha,b=>b.toString(16).padStart(2,'0')).join('')!=='3241ac4ad8aa35bdaf33946776db29f7c283a413aa0b0dacb9483594b4531aad')throw Error('integrity');
  session=await ort.InferenceSession.create(new Uint8Array(bytes),{executionProviders:['wasm'],graphOptimizationLevel:'all'});
  tensor=new ort.Tensor('float32',rgb,[1,3,side,side]);
  self.postMessage({ready:true});
}
self.onmessage=async ({data})=>{
  try{
    if(!session||data.byteLength!==4*count)throw Error('input');
    const pixels=new Uint8ClampedArray(data);
    for(let j=0,i=0;j<count;++j,i+=4){
      rgb[j]=pixels[i]/255;
      rgb[j+count]=pixels[i+1]/255;
      rgb[j+count*2]=pixels[i+2]/255;
    }
    const result=await session.run({[session.inputNames[0]]:tensor});
    const matte=result[session.outputNames[0]],p=matte.data;
    if(p.length!==count)throw Error('shape');
    refine(p,pixels);
    matte.dispose();
    self.postMessage({mask:data},[data]);
  }catch{self.postMessage({error:true})}
};
loadPortrait().catch(()=>self.postMessage({error:true}));
