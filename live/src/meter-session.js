// The only persistent value is the device's on/off preference. No media,
// account, room, signing key or counters are written to storage here.
const meterPolicy=(()=>{
  const key='tilawa.live.usage-sharing-v1',listeners=new Set();
  const capable=!!globalThis.crypto?.subtle&&!!globalThis.crypto.randomUUID;
  let blocked=false,notice=null,epoch=0;
  function canReport(){
    if(!notice||!capable||blocked)return false;
    try{return ['auto','on'].includes(localStorage.getItem(key))}catch{return false}
  }
  function sync(){
    const enabled=canReport();
    if(!enabled)epoch++;
    if(notice){
      notice.input.checked=enabled;
      notice.input.disabled=!capable;
      notice.status.textContent=explanation();
    }
    for(const listener of listeners)listener(enabled);
  }
  function explanation(){
    if(!capable)return 'المشاركة الآمنة غير متاحة هنا. القياس على جهازك فقط.';
    if(blocked)return 'تعذّر حفظ الإعداد. الإرسال متوقف هنا، تحقّق من الخيار بعد إعادة الفتح.';
    return '';
  }
  function choose(on){
    // Disable the current session even if the device refuses the write.
    blocked=true;
    try{
      const value=on?'on':'off';
      localStorage.setItem(key,value);
      blocked=localStorage.getItem(key)!==value;
    }catch{}
    sync();
  }
  function prompt(node){
    if(!notice){
      const label=el('label','tl-usage-choice'),input=el('input'),status=el('span','tl-usage-help');
      input.type='checkbox';input.id='tlUsageShare';input.autocomplete='off';
      input.onchange=()=>choose(input.checked);
      status.setAttribute('role','status');
      label.append(input,el('span','','إرسال إجمالي استهلاك الصوت والفيديو ومدّته تلقائيًا للإدارة دون اسم أو محتوى'));
      notice={label,input,status};
      // Auto reporting can only be initialized through the host notice.
      if(capable)try{
        if(localStorage.getItem(key)===null){
          localStorage.setItem(key,'auto');
          blocked=localStorage.getItem(key)!=='auto';
        }
      }catch{blocked=true}
    }
    node.replaceChildren('القناة المسمّاة عامّة والدخول بإذنك.',notice.label,notice.status);
    sync();
  }
  window.addEventListener('storage',event=>{
    if(event.key!==key&&event.key!==null)return;
    if(event.newValue==='off'||event.newValue===null)epoch++;
    sync();
  });
  return {prompt,canReport,choose,explanation,capable,
    epoch:()=>epoch,subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)}};
})();

// Each time reporting starts, take a fresh baseline and generate a new
// non-exportable signing key. Counters stay local until a media link is active.
function startMeterSession(panel,peers){
  if(!panel)return;
  const meter=makeLiveMeter(),target='https://sldthbnigivpsqixccah.supabase.co/functions/v1/tilawa-meter';
  const fields=['audioSent','audioReceived','videoSent','videoReceived','seconds','videoSeconds'];
  const box=el('details','tl-meter'),title=el('summary','','استهلاك البث على جهازي');
  const reading=el('p'),label=el('label'),share=el('input'),status=el('p','helper');
  const note=el('p','helper','تُرسل المدة وحجم الصوت والفيديو فقط، بتوقيع مؤقت مستقل عن حسابك وحلقتك. يُحفظ اختيارك على هذا الجهاز. إيقاف الإرسال لا يمحو الإجماليات السابقة. الأرقام تقديرية وقد تختلف عن الفاتورة.');
  share.type='checkbox';share.autocomplete='off';share.disabled=!meterPolicy.capable;
  status.setAttribute('role','status');
  label.append(share,'إرسال أرقام الاستهلاك تلقائيًا للإدارة');
  box.append(title,reading,note,label,status);panel.append(box);
  const number=new Intl.NumberFormat('ar',{maximumFractionDigits:2}).format;
  function size(bytes){
    if(bytes<1000)return number(bytes)+' بايت';
    return bytes<1e6?number(bytes/1000)+' كيلوبايت':number(bytes/1e6)+' ميغابايت';
  }
  function render(r){
    reading.textContent='اتصال '+number(r.seconds)+' ث · فيديو '+number(r.videoSeconds)+' ث\n'+
      'الصوت ↑ '+size(r.audioSent)+' ↓ '+size(r.audioReceived)+'\n'+
      'الفيديو ↑ '+size(r.videoSent)+' ↓ '+size(r.videoReceived);
  }
  render(meter.read());
  let stopped=false,timer,consent=null;
  const b64=buffer=>btoa(String.fromCharCode(...new Uint8Array(buffer)));
  async function identity(){
    const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
    return {key:pair.privateKey,pub:b64(await crypto.subtle.exportKey('raw',pair.publicKey))};
  }
  function allowed(c){
    return c===consent&&c.epoch===meterPolicy.epoch()&&meterPolicy.canReport();
  }
  async function send(c,sample,final){
    if(!allowed(c)||navigator.onLine===false)return;
    const values=fields.map(k=>sample[k]-c.baseline[k]);
    if(values.some(n=>!Number.isSafeInteger(n)||n<0)||!values[4])return;
    // The two cumulative timers are independently rounded to whole seconds.
    values[5]=Math.min(values[4],values[5]);
    const text=JSON.stringify([c.session,...values]);
    if(c.last===text)return;
    const bytes=new TextEncoder().encode(text);
    const sig=b64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},c.key,bytes));
    if(!allowed(c)||navigator.onLine===false)return;
    const body=JSON.stringify({session:c.session,...Object.fromEntries(fields.map((k,i)=>[k,values[i]])),pub:c.pub,sig});
    const controller=c.controller=new AbortController(),limit=setTimeout(()=>controller.abort(),7000);
    try{
      const response=await fetch(target,{method:'POST',body,headers:{'Content-Type':'application/json'},
        signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',keepalive:final});
      if(!response.ok)throw Error();
      c.last=text;
      if(!stopped&&consent===c)status.textContent='تم إرسال آخر قراءة.';
    }finally{clearTimeout(limit);c.controller=null;}
  }
  function report(sample,final=false){
    const c=consent;
    if(!c||!c.baseline||!allowed(c)||navigator.onLine===false||sample.seconds<=c.baseline.seconds||!final&&performance.now()<c.next)return;
    if(!final)c.next=performance.now()+60000;
    c.queue=c.queue.then(()=>c===consent&&send(c,sample,final)).catch(()=>{
      if(!stopped&&c===consent)status.textContent='تعذّر إرسال القراءة. القياس المحلي مستمر.';
    });
  }
  function revoke(){
    const old=consent;consent=null;old?.controller?.abort();
    share.checked=false;status.textContent=meterPolicy.explanation()||'القياس على جهازك فقط.';
  }
  share.onchange=()=>{if(!stopped)meterPolicy.choose(share.checked)};
  async function apply(enabled){
    if(!enabled){revoke();return}
    if(stopped||consent&&allowed(consent))return;
    if(consent)revoke();
    share.checked=true;
    const c=consent={epoch:meterPolicy.epoch(),next:performance.now()+10000,queue:Promise.resolve()};
    status.textContent='بانتظار قراءة اتصال نشط.';
    try{
      c.session=crypto.randomUUID();
      const [baseline,keys]=await Promise.all([meter.sample(peers()),identity()]);
      if(!allowed(c)||stopped)return;
      Object.assign(c,keys,{baseline:Object.freeze(baseline)});wake();
    }catch{
      if(c===consent){revoke();status.textContent='تعذّر بدء المشاركة. القياس على جهازك فقط.';}
    }
  }
  const watching=new Set();
  function stateChanged(){
    if(!stopped){clearTimeout(timer);tick();}
  }
  function tick(){
    if(stopped)return;
    const pcs=new Set(peers().filter(pc=>pc&&pc.connectionState!=='closed'&&pc.connectionState!=='failed'));
    for(const pc of watching)if(!pcs.has(pc)){
      pc.removeEventListener?.('connectionstatechange',stateChanged);watching.delete(pc);
    }
    for(const pc of pcs)if(!watching.has(pc)){
      pc.addEventListener?.('connectionstatechange',stateChanged);watching.add(pc);
    }
    timer=[...pcs].some(pc=>!pc.connectionState||pc.connectionState==='connected')?setTimeout(tick,5000):null;
    meter.sample(pcs).then(r=>{
      if(!stopped){render(r);report(r);}
    }).catch(()=>{});
  }
  function wake(){stateChanged();}
  function offline(){
    if(consent&&!stopped)status.textContent='انقطع الاتصال. يستمر القياس محليًا.';
  }
  const unsubscribe=meterPolicy.subscribe(apply);
  window.addEventListener('online',wake);
  window.addEventListener('offline',offline);
  void apply(meterPolicy.canReport());
  function stop(){
    if(stopped)return;
    stopped=true;clearTimeout(timer);share.onchange=null;box.remove();
    for(const pc of watching)pc.removeEventListener?.('connectionstatechange',stateChanged);
    watching.clear();
    window.removeEventListener('online',wake);
    window.removeEventListener('offline',offline);
    const c=consent;
    if(!c?.baseline||!allowed(c)){unsubscribe();return}
    // Snapshot before links are closed. Keep listening for opt-out until
    // queued signatures / the bounded final upload have settled.
    meter.sample(peers()).then(r=>{report(r,true);return c.queue}).catch(()=>{}).finally(unsubscribe);
  }
  return {wake,stop};
}
