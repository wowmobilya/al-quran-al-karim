// Only low-resolution RGB frames enter this worker. No frames leave this device
// over the network here. The app publishes the composited camera track.
import * as ort from './ort.wasm.bundle.min.mjs';
ort.env.wasm.numThreads=1;
ort.env.wasm.proxy=false;

const side=256,count=side*side;
let session,tensor;
const rgb=new Float32Array(count*3);
let history=new Float32Array(count),nextHistory=new Float32Array(count);
const lastRGB=new Uint8ClampedArray(count*4);
const edgeWeight=new Float32Array(766);
for(let d=0;d<edgeWeight.length;d++)edgeWeight[d]=1/(1+(d/54)**2);
let warm=false,lastTime=0;

// Estimate small local displacements on uncertain edges only. A 16px cell
// uses nine RGB samples; ambiguous or nearly static cells keep zero motion.
// Offsets index the previous frame, never the partially updated new mask.
const shifts=new Int16Array(count/256);
function matchEdges(p,pixels){
  shifts.fill(0);
  for(let y=8;y<side;y+=16)for(let x=8;x<side;x+=16){
    const center=y*side+x;
    let low=1,high=0;
    for(let dy=-6;dy<=6;dy+=6)for(let dx=-6;dx<=6;dx+=6){
      const v=p[center+dy*side+dx];
      low=Math.min(low,v);high=Math.max(high,v);
    }
    if(low>.98||high<.02)continue;
    let best=Infinity,offset=0;
    for(let d=0;d<=4;d++){
      for(let v=-d;v<=d;v++)for(let u=-d;u<=d;u++){
        if(Math.abs(u)!==d&&Math.abs(v)!==d)continue;
        const delta=v*side+u;
        let cost=d*12;
        for(let row=-3;row<=3&&cost<best;row+=3)for(let col=-3;col<=3;col+=3){
          const j=(center+row*side+col)*4,k=j+delta*4;
          cost+=Math.abs(pixels[j]-lastRGB[k])+Math.abs(pixels[j+1]-lastRGB[k+1])+Math.abs(pixels[j+2]-lastRGB[k+2]);
        }
        if(cost<best){best=cost;offset=delta}
      }
      // Auto-exposure and sensor noise alone are not evidence of motion.
      if(best<64||(!d&&best<225))break;
      if(!d)best*=.75;
    }
    if(best<360)shifts[(y>>4)*16+(x>>4)]=offset;
  }
}

// Filter the matte, never the image. Give nearby pixels across a strong
// colour boundary very little weight. Stabilise uncertain, stationary edges
// without dragging a previous silhouette behind a moving hand or face.
function refine(p,pixels){
  const now=performance.now(),fresh=warm&&now-lastTime<350;
  if(fresh)matchEdges(p,pixels);
  for(let i=0,j=0;i<count;i++,j+=4){
    let alpha=Number.isFinite(p[i])?p[i]:0;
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
    if(!Number.isFinite(alpha))alpha=0;
    if(fresh&&alpha>.01&&alpha<.99){
      const x=i%side;
      const delta=shifts[(i>>12)*16+(x>>4)];
      const prior=delta&&x>=4&&x<side-4&&i>=4*side&&i<count-4*side?i+delta:i;
      const k=prior*4;
      const change=Math.abs(lastRGB[k]-red)+Math.abs(lastRGB[k+1]-green)+Math.abs(lastRGB[k+2]-blue);
      const gap=Math.abs(history[prior]-alpha);
      const retain=.81*edgeWeight[change]*Math.max(0,1-gap*gap*5);
      alpha+=retain*(history[prior]-alpha);
    }
    nextHistory[i]=alpha;
    const t=Math.max(0,Math.min(1,(alpha-.31)/.55));
    pixels[j+3]=Math.round(255*t*t*(3-2*t));
  }
  const swap=history;history=nextHistory;nextHistory=swap;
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
