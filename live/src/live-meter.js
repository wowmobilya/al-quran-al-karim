// One meter per host room. Supply that room's media PCs, including an empty
// iterable when idle. Local RTP payload counters exclude transport overhead.
function makeLiveMeter({now=()=>performance.now()}={}){
  const bytes={audioSent:0,audioReceived:0,videoSent:0,videoReceived:0};
  const counters=new WeakMap();
  const add=(a,b)=>Math.min(Number.MAX_SAFE_INTEGER,a+b);
  let elapsed=0,video=0,lastTime=null,previous=new WeakSet(),pending=Promise.resolve();
  function read(){
    return {...bytes,seconds:Math.floor(elapsed/1000),videoSeconds:Math.floor(video/1000)};
  }
  async function collect(pc){
    let timeout;
    try{
      const report=await Promise.race([pc.getStats(),new Promise(resolve=>{
        timeout=setTimeout(()=>resolve(null),3000);
      })]);
      if(!report)return null;
      const totals=new Map();
      report.forEach(row=>{
        const outgoing=row.type==='outbound-rtp',kind=row.kind||row.mediaType;
        if(row.isRemote||(!outgoing&&row.type!=='inbound-rtp')||(kind!=='audio'&&kind!=='video'))return;
        const value=outgoing?row.bytesSent:row.bytesReceived;
        if(!Number.isSafeInteger(value)||value<0)return;
        const field=kind+(outgoing?'Sent':'Received');
        const key=field+':'+(row.ssrc??row.id);
        totals.set(key,{field,value});
      });
      return totals;
    }catch{return null}
    finally{clearTimeout(timeout)}
  }
  function sample(pcs){
    const at=now(),active=[];
    for(const pc of new Set(pcs)){
      if(!pc||typeof pc.getStats!=='function')continue;
      if(pc.connectionState?pc.connectionState!=='connected':
        !['connected','completed'].includes(pc.iceConnectionState))continue;
      active.push(pc);
    }
    // Capture promptly even if an earlier sample is slow, commit in call order.
    const reports=Promise.all(active.map(collect));
    pending=pending.then(async()=>{
      const rows=await reports,current=new WeakSet();
      let continuous=false,movingVideo=false;
      active.forEach((pc,index)=>{
        const totals=rows[index],known=counters.get(pc)||new Map();
        if(!totals?.size&&!known.size)return;
        current.add(pc);
        const same=previous.has(pc);
        continuous||=same;
        if(!totals)return;
        for(const [key,{field,value}] of totals){
          const before=known.get(key)??0;
          // A new SSRC or a reset starts its own counter at zero.
          const delta=value>=before?value-before:value;
          known.set(key,value);
          bytes[field]=add(bytes[field],delta);
          if(same&&delta>0&&field.startsWith('video'))movingVideo=true;
        }
        counters.set(pc,known);
      });
      // Time is a room interval, never the sum of recipients. Keep actual
      // byte deltas after a suspension without guessing how long it lasted.
      const gap=at-lastTime;
      if(continuous&&lastTime!==null&&gap>0&&gap<=45000){
        elapsed=add(elapsed,gap);
        if(movingVideo)video=add(video,gap);
      }
      previous=current;
      lastTime=Number.isFinite(at)?at:null;
      return read();
    });
    return pending;
  }
  return {sample,read};
}
