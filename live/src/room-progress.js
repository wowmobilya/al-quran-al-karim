// One bounded observation window per receiver, even if Android, the browser
// and the remote peer signal the same handover. Compare increments, never
// absolute packet counts. A last in-flight packet is not proof of recovery.
function roomProgress({read,valid,pending,failed}){
  let job=null;
  function cancel(){
    if(job)clearTimeout(job.timer);
    job=null;
  }
  function begin(){
    if(!valid()){cancel();return}
    const now=performance.now();
    if(job){
      job.until=Math.min(job.start+8000,now+4200);
      return;
    }
    const run=job={start:now,until:now+4200,last:null,changed:now,timer:null};
    async function measure(){
      if(job!==run)return;
      if(!valid()){cancel();return}
      let count;
      try{count=await read()}catch{count=null}
      if(job!==run)return;
      if(!valid()){cancel();return}
      const time=performance.now();
      if(!Number.isFinite(count)||count!==run.last){
        run.last=count;run.changed=time;
      }else if(time-run.changed>=700&&!pending()){
        cancel();failed();return;
      }
      if(time>=run.until){
        // Do not tear down a stream while a control path is still being
        // authenticated. Its completion triggers a fresh check.
        cancel();return;
      }
      run.timer=setTimeout(measure,time-run.start<1500?250:500);
    }
    measure();
  }
  return {begin,cancel};
}

// Only ask for a small playout cushion in an opted-in background session.
// Restore the receiver's exact preference as soon as the user returns.
function roomPlayout(receiver){
  if(!receiver||!('jitterBufferTarget' in receiver))return ()=>{};
  let prior,owned=false;
  function update(ended=false){
    try{
      if(ended===true||!document.hidden||!tilawaAudio?.active()){
        if(owned&&receiver.jitterBufferTarget===120)receiver.jitterBufferTarget=prior;
        owned=false;
      }else if(!owned&&(receiver.jitterBufferTarget??0)<120){
        prior=receiver.jitterBufferTarget;
        receiver.jitterBufferTarget=120;owned=true;
      }
    }catch{/* Optional in older WebViews. Leave the browser's default intact. */}
  }
  document.addEventListener('visibilitychange',update);
  update();
  return ()=>{document.removeEventListener('visibilitychange',update);update(true)};
}
