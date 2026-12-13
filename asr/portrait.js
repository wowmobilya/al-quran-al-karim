// Only low-resolution RGB frames enter this worker. No frames leave this device
// over the network here. The app publishes the composited camera track.
import * as ort from './ort.wasm.bundle.min.mjs';
ort.env.wasm.numThreads=1;
ort.env.wasm.proxy=false;

const side=256,count=side*side;
let session,tensor;
const rgb=new Float32Array(count*3);
const history=new Float32Array(count);
let warm=false;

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
    // Smooth only uncertain edges. Follow movement quickly, and avoid a long ghost.
    for(let i=0,j=3;i<count;++i,j+=4){
      const value=p[i],diff=Math.abs(value-history[i]);
      const a=history[i]=!warm||diff>.33?value:history[i]*.38+value*.62;
      const t=Math.max(0,Math.min(1,(a-.34)/.53));
      pixels[j]=Math.round(255*t*t*(3-2*t));
    }
    warm=true;
    matte.dispose();
    self.postMessage({mask:data},[data]);
  }catch{self.postMessage({error:true})}
};
loadPortrait().catch(()=>self.postMessage({error:true}));
