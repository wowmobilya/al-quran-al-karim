// Host-only, local by default. A new opt-in starts a new anonymous stream.
function startMeterSession(panel,peers){
  if(!panel)return;
  const meter=makeLiveMeter(),target='https://sldthbnigivpsqixccah.supabase.co/functions/v1/tilawa-meter';
  const fields=['audioSent','audioReceived','videoSent','videoReceived','seconds','videoSeconds'];
  const box=el('details','tl-meter'),title=el('summary','','استهلاك البث على جهازي');
  const reading=el('p'),label=el('label'),share=el('input'),status=el('p','helper');
  const note=el('p','helper','تقدير محلي لحركة الصوت والفيديو، ولا يمثّل فاتورة المزوّد. عند الموافقة نرسل أرقام الاستهلاك فقط مع معرّف وتوقيع عشوائيين لهذه الجلسة إلى إدارة التطبيق. هذه القياسات منفصلة عن بيانات الحساب الإدارية ولا تتضمن أسماءً أو وسائط أو عنوان اتصال. يمكنك إيقاف الإرسال في أي وقت.');
  share.type='checkbox';share.autocomplete='off';share.checked=false;
  share.disabled=!globalThis.crypto?.subtle||!crypto.randomUUID;
  if(share.disabled)status.textContent='المشاركة الآمنة غير متاحة هنا. القياس على جهازك فقط.';
  status.setAttribute('role','status');
  label.append(share,'مشاركة الأرقام من الآن حتى مغادرة الحلقة');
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
  async function send(c,sample,final){
    const values=fields.map(k=>sample[k]-c.baseline[k]);
    if(values.some(n=>!Number.isSafeInteger(n)||n<0)||!values[4])return;
    // The two cumulative timers are independently rounded to whole seconds.
    values[5]=Math.min(values[4],values[5]);
    const text=JSON.stringify([c.session,...values]);
    if(c.last===text)return;
    c.last=text;
    const bytes=new TextEncoder().encode(text);
    const sig=b64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},c.key,bytes));
    if(c!==consent||navigator.onLine===false)return;
    const body=JSON.stringify({session:c.session,...Object.fromEntries(fields.map((k,i)=>[k,values[i]])),pub:c.pub,sig});
    const controller=c.controller=new AbortController(),limit=setTimeout(()=>controller.abort(),7000);
    try{
      const response=await fetch(target,{method:'POST',body,headers:{'Content-Type':'application/json'},
        signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',keepalive:final});
      if(!response.ok)throw Error();
      if(!stopped&&consent===c)status.textContent='تم إرسال آخر قراءة.';
    }finally{clearTimeout(limit);c.controller=null;}
  }
  function report(sample,final=false){
    const c=consent;
    if(!c||!c.baseline||sample.seconds<=c.baseline.seconds||!final&&performance.now()<c.next)return;
    if(!final)c.next=performance.now()+60000;
    c.queue=c.queue.then(()=>c===consent&&send(c,sample,final)).catch(()=>{
      if(!stopped&&c===consent)status.textContent='تعذّر إرسال القراءة. القياس المحلي مستمر.';
    });
  }
  function revoke(){
    const old=consent;consent=null;old?.controller?.abort();
    share.checked=false;status.textContent='القياس على جهازك فقط.';
  }
  share.onchange=async()=>{
    if(stopped)return;
    if(!share.checked){revoke();return;}
    const c=consent={next:performance.now()+10000,queue:Promise.resolve()};
    status.textContent='بانتظار قراءة اتصال نشط.';
    try{
      c.session=crypto.randomUUID();
      const [baseline,keys]=await Promise.all([meter.sample(peers()),identity()]);
      if(c!==consent||stopped)return;
      Object.assign(c,keys,{baseline:Object.freeze(baseline)});wake();
    }catch{
      if(c===consent){revoke();status.textContent='تعذّر بدء المشاركة. القياس على جهازك فقط.';}
    }
  };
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
  function stop(){
    if(stopped)return;
    stopped=true;clearTimeout(timer);share.onchange=null;box.remove();
    for(const pc of watching)pc.removeEventListener?.('connectionstatechange',stateChanged);
    watching.clear();
    if(consent?.baseline)meter.sample(peers()).then(r=>report(r,true)).catch(()=>{});
  }
  return {wake,stop};
}
