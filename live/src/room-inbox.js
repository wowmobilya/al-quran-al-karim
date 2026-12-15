// The listener signs with the same per-lesson key as the live handshake.
// Neither the invitation nor the read-only notification token grants admission.
const roomInbox=(()=>{
  const endpoint='https://sldthbnigivpsqixccah.supabase.co/functions/v1/tilawa-rooms';
  const valid=id=>typeof id==='string'&&/^d18f0[a-f0-9]{27}$/.test(id);
  const tokenOK=t=>typeof t==='string'&&/^[a-f0-9]{64}$/.test(t);
  const usable=name=>typeof name==='string'&&name.length<=24&&classroomKeys.clean(name)===name&&
    /[\p{L}\p{N}]/u.test(name)&&!/[\x7f-\x9f<>\ud800-\udfff]|#room=|https?:|www\.|@/iu.test(name);
  // Other clients may submit 32 code points. Match the live join's 24-unit
  // limit without splitting a supplementary code point or hiding other rows.
  function joinName(name){
    if(typeof name!=='string'||Array.from(name).length>32)return '';
    const clipped=classroomKeys.clean(name).slice(0,24).replace(/[\ud800-\udbff]$/,'').trim();
    return usable(clipped)?clipped:'';
  }
  const waiting=new Map(),removing=new Set();
  async function command(actor,action,id,value=''){
    if(!navigator.onLine)throw Error('offline');
    const issued=Date.now(),role=action==='request'||action==='status'?'listener':'owner';
    const proof='tilawa.rooms.v1|'+JSON.stringify([action,id,issued,value]);
    const signed=await classroomKeys.sign(actor,role,proof);
    const teacher=['register','publish','host','request'].includes(action)?
      await tilawaAccess.proof(action,id,issued,signed.pub):undefined;
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),9000);
    try{
      const reply=await fetch(endpoint,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',
        redirect:'error',cache:'no-store',signal:controller.signal,headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action,id,issued,value,...signed,teacher})});
      if(Number(reply.headers.get('content-length'))>48000)throw Error('size');
      const result=await reply.json();
      if(!reply.ok||result.status!=='ok'){
        if(result.status==='forbidden'&&teacher&&action!=='request')tilawaAccess.revoke();
        if(['blocked','deleted'].includes(result.status))tilawaAccess.banned(result.status);
        throw Error(result.status);
      }
      return result;
    }finally{clearTimeout(timer)}
  }
  function explanation(err){
    if(!navigator.onLine)return 'اتصل بالإنترنت لمتابعة الطلبات.';
    return ({clock:'تحقّق من تاريخ الجهاز والوقت.',slow:'طلبات كثيرة. انتظر دقيقة وحاول مجددًا.',
      missing:'الطلب أو القناة غير متاح الآن.',stale:'تغيّر الطلب. حدّث القائمة.',
      blocked:'هذا الحساب محظور. لا يمكن قبول الطلب.',limit:'بلغت قائمة المسموح لهم حدّها الأقصى.',
      storage:'تعذّر حفظ الإذن على الجهاز. راجع قائمة المسموح لهم.'})[err.message]||'تعذّر الاتصال. حاول مجددًا.';
  }

  let alertState='disabled',syncVersion=0,tokenList=[];
  const alerts=button('tl-inbox-toggle','','bell',()=>toggleAlerts());
  alerts.id='tlRoomAlerts';
  function paintAlerts(state){
    alertState=state;
    alerts.hidden=!bundled;
    alerts.setAttribute('aria-pressed',String(state==='enabled'));
    alerts.disabled=state==='pending'||(state!=='enabled'&&!tokenList.length);
    alerts.replaceChildren(icon('bell'),state==='enabled'?'إيقاف تنبيهات الطلبات':
      state==='pending'?'بانتظار الإذن…':state==='failed'?'إعادة تفعيل التنبيهات':'تفعيل تنبيهات الطلبات');
  }
  function bridge(enabled,sync){
    if(!bundled||!sync&&!['#channels','#live'].includes(location.hash))return 'failed';
    try{
      const result=window.prompt('tilawa-room-alerts',JSON.stringify({enabled,tokens:enabled?tokenList:[],sync}));
      return ['pending','enabled','disabled'].includes(result)?result:'failed';
    }catch{return 'failed'}
  }
  async function syncAlerts(omit=''){
    if(!bundled||!tilawaAccess.canHost())return;
    const ticket=++syncVersion;
    try{
      const rooms=(await classroomKeys.list()).filter(r=>r.id!==omit&&!removing.has(r.id)).slice(0,30);
      const records=await Promise.all(rooms.map(r=>classroomKeys.find(r.id)));
      if(ticket!==syncVersion)return;
      tokenList=records.filter(r=>r?.roomRegistered&&tokenOK(r.roomToken)).map(r=>r.roomToken);
      if(alertState!=='pending')paintAlerts(bridge(tokenList.length>0,true));
    }catch{if(ticket===syncVersion)paintAlerts('failed')}
  }
  function toggleAlerts(){
    if(alerts.disabled)return;
    paintAlerts(bridge(alertState!=='enabled',false));
    if(alertState==='failed')note.textContent='تعذّر تفعيل التنبيهات. افتح الطلبات من قسم القنوات وحاول مجددًا.';
  }
  window.addEventListener('tilawa-room-alerts-status',event=>{
    if(!bundled||!['enabled','disabled','failed'].includes(event.detail))return;
    paintAlerts(event.detail);
    if(event.detail==='enabled')void syncAlerts();
  });
  // Serialize registration per channel, including reconnect and simultaneous
  // creation. Keep the same capability after an uncertain network write.
  function register(room,batch=false){
    const id=room?.id;
    if(!valid(id)||!navigator.onLine||removing.has(id))return Promise.resolve(false);
    if(waiting.has(id))return waiting.get(id);
    const job=(async()=>{
      let owner=await classroomKeys.find(id);
      if(!owner||removing.has(id)||owner.cloud&&!owner.roomRegistered)return false;
      if(owner.roomRegistered&&tokenOK(owner.roomToken))return true;
      if(!tokenOK(owner.roomToken)){
        const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
        owner=await classroomKeys.update(id,row=>({...row,roomToken:tokenOK(row.roomToken)?row.roomToken:token,roomRegistered:false,updated:owner.updated}));
      }
      // The RPC accepts the digest. Only the read-only poll carries a raw token.
      await command(owner,'register',id,await classroomKeys.digest(owner.roomToken));
      await classroomKeys.update(id,row=>{
        if(row.roomToken!==owner.roomToken)throw Error('stale');
        return {...row,roomRegistered:true,updated:owner.updated};
      });
      return true;
    })().catch(()=>false).finally(()=>{
      waiting.delete(id);
      if(!batch)void syncAlerts();
    });
    waiting.set(id,job);
    return job;
  }
  async function remove(room){
    const id=room?.id;
    if(!valid(id)||removing.has(id))return false;
    removing.add(id);
    try{
      await waiting.get(id);
      const owner=await classroomKeys.find(id);
      if(!owner)return false;
      if(owner.roomToken||owner.listed){
        try{await command(owner,'delete',id)}
        catch(error){
          if(!owner.cloud)throw error;
          // Only a confirmed missing owner record makes discarding the key safe.
          let missing=false;
          try{await command(owner,'profile',id)}catch(check){missing=check.message==='missing'}
          if(!missing)throw error;
        }
      }
      await syncAlerts(id);
      return true;
    }catch{
      message('تعذّر حذف طلبات القناة. اتصل بالإنترنت وأعد المحاولة.');
      return false;
    }finally{removing.delete(id)}
  }
  async function eachRoom(rooms,work){
    let next=0;
    await Promise.all(Array.from({length:Math.min(3,rooms.length)},async()=>{
      while(next<rooms.length)await work(rooms[next++]);
    }));
  }
  async function connect(){
    if(!tilawaAccess.canHost())return;
    try{
      if(navigator.onLine)await eachRoom(await classroomKeys.list(),room=>register(room,true));
      await syncAlerts();
    }catch{/* Never interfere with offline reading or private local storage. */}
  }

  const dialog=el('dialog'),head=el('div','dialog-header'),title=el('h2'),body=el('div','dialog-body');
  dialog.id='tlRoomInbox';title.id='tlInboxTitle';dialog.setAttribute('aria-labelledby',title.id);
  const close=button('','','close',()=>dialog.close());
  close.setAttribute('aria-label','إغلاق الطلبات');
  const note=el('p','helper');note.setAttribute('role','status');
  head.append(title,close);dialog.append(head,body);document.body.append(dialog);
  let visit=0;
  function show(label){
    if(dialog.open||one('dialog[open]'))return 0;
    title.textContent=label;note.textContent='';body.replaceChildren();
    dialog.showModal();dialog.scrollTop=0;syncFeedHistory();
    return ++visit;
  }
  dialog.addEventListener('close',()=>{
    if(dialog.open)return;
    ++visit;body.replaceChildren();
    if(history.state?.screen==='inbox')syncFeedHistory();
  });
  const current=ticket=>dialog.open&&ticket===visit;
  async function ask(room){
    if(!valid(room?.id)||room.local)return;
    const ticket=show('طلب الانضمام');
    if(!ticket)return;
    const name=el('input'),form=el('form'),label=el('label','','اسمك في الحلقة (اختياري)');
    name.id='tlAskName';name.maxLength=24;name.dir='auto';name.autocomplete='off';
    name.placeholder='طالب';name.value=tilawaAccess.name();label.htmlFor=name.id;
    const submit=el('button','tl-inbox-main','إرسال طلب الانضمام');
    submit.type='submit';submit.id='tlAskSubmit';submit.prepend(icon('stage-send'));
    const about=el('p','helper','يرى المعلّم اسمك المستعار فقط في الطلب. يُرسل معه معرّف خاص بهذه القناة لمدة سبعة أيام. استخدم الجهاز والاسم نفسيهما عند الدخول.');
    form.append(label,name,about,submit);form.hidden=true;
    const retry=button('tl-local','تحديث الحالة','repeat',()=>status());
    retry.hidden=true;
    body.append(el('bdi','tl-inbox-room',room.title),note,form,retry);
    let identity;
    async function status(sending=false){
      if(!current(ticket)||submit.disabled)return;
      const nick=name.value.trim()||'طالب';
      if(sending&&!usable(nick)){note.textContent='اكتب اسمًا مختصرًا دون روابط أو رموز دعوة.';name.focus();return}
      submit.disabled=retry.disabled=name.readOnly=true;
      note.textContent=sending?'جارٍ إرسال الطلب…':'جارٍ التحقّق من طلباتك…';
      try{
        if(!navigator.onLine)throw Error('offline');
        if(await classroomKeys.find(room.id))throw Error('owner');
        const channel='td-'+(await classroomKeys.digest('lesson|'+room.id)).slice(0,32);
        identity=identity||await classroomKeys.listener(channel);
        if(!current(ticket))return;
        const {state}=await command(identity,sending?'request':'status',room.id,sending?nick:'');
        if(!current(ticket))return;
        const messages={none:'اختر اسمًا يعرفك به المعلّم.',pending:'طلبك بانتظار موافقة المعلّم.',
          approved:'وافق المعلّم. عند بدء البث ادخل من هذا الجهاز بالاسم نفسه.',denied:'لم يوافق المعلّم على الطلب.'};
        if(!Object.hasOwn(messages,state))throw Error('state');
        form.hidden=state!=='none';retry.hidden=!form.hidden;
        note.textContent=messages[state];
        if(form.hidden&&sending)retry.focus();
      }catch(error){
        if(current(ticket)){
          note.textContent=explanation(error);
          form.hidden=true;retry.hidden=false;
        }
      }finally{
        submit.disabled=retry.disabled=name.readOnly=false;
      }
    }
    form.onsubmit=event=>{event.preventDefault();void status(true)};
    await status();
  }
  const blocked=(room,key)=>room.blocked.some(item=>item.key===key);
  async function decide(id,item,approve){
    const key=await classroomKeys.digest(item.pub);
    const owner=await classroomKeys.find(id);
    if(!owner||removing.has(id))throw Error('missing');
    if(approve&&blocked(owner,key))throw Error('blocked');
    if(approve&&(owner.allowed||[]).filter(row=>row.key!==key).length>=100)throw Error('limit');
    await command(owner,'decide',id,(approve?'approve:':'deny:')+item.pub);
    if(!approve)return;
    try{
      // Access is granted by the local handshake only. Re-check the block list
      // and limit in the same IndexedDB transaction that grants permission.
      await classroomKeys.update(id,row=>{
        const allowed=(row.allowed||[]).filter(entry=>entry.key!==key);
        if(blocked(row,key)||allowed.length>=100||removing.has(id))throw Error('blocked');
        allowed.push({key,name:item.name});
        return {...row,allowed};
      });
    }catch{
      // A raced block or storage failure must never unlock this participant.
      await command(owner,'decide',id,'deny:'+item.pub).catch(()=>{});
      throw Error('storage');
    }
  }
  function requestCard(owner,item,isBlocked){
    const row=el('article','tl-inbox-card'),buttons=el('div','tl-inbox-actions');
    const who=el('bdi','',item.name);
    const yes=button('tl-inbox-main','قبول','check',()=>submit(true));
    const no=button('tl-inbox-no','رفض','close',()=>submit(false));
    for(const [control,label] of [[yes,'قبول'],[no,'رفض']]){
      control.setAttribute('aria-label',label+' طلب '+item.name+' في '+owner.title);
    }
    yes.disabled=isBlocked;
    buttons.append(yes,no);row.append(who);
    if(isBlocked)row.append(el('small','','محظور في هذه القناة'));
    row.append(buttons);
    async function submit(approve){
      if(no.disabled||approve&&yes.disabled)return;
      yes.disabled=no.disabled=true;
      const ticket=visit;
      try{
        await decide(owner.id,item,approve);
        if(!current(ticket)||!row.isConnected)return;
        const next=row.nextElementSibling?.querySelector('button:enabled')||close;
        const group=row.parentElement;
        row.remove();
        if(!group.querySelector('article'))group.remove();
        next.focus();
        note.textContent=(approve?'قُبل طلب ':'رُفض طلب ')+item.name+' في '+owner.title+'.';
      }catch(error){
        if(current(ticket)&&row.isConnected){
          note.textContent=explanation(error);no.disabled=false;yes.disabled=isBlocked||error.message==='blocked';
        }
      }
    }
    return row;
  }

  function open(){
    if(dialog.open||one('dialog[open]')||feed.hidden)return;
    if(activeTab!=='channels')select('channels');
    const ticket=show('طلبات الانضمام');
    if(!ticket)return;
    const refresh=button('tl-local','تحديث','repeat',load);
    const bar=el('div','tl-inbox-actions'),list=el('div','tl-inbox-list');
    bar.append(refresh,alerts);paintAlerts(alertState);
    body.append(bar,note,list);
    async function load(){
      if(refresh.disabled||!current(ticket))return;
      refresh.disabled=true;
      note.textContent='جارٍ جلب الطلبات…';
      list.replaceChildren();
      let errors=0,firstError,count=0;
      try{
        const rooms=await classroomKeys.list();
        if(!current(ticket))return;
        if(!rooms.length){note.textContent='عند إنشاء قناة ستجد طلبات الانضمام إليها هنا.';return}
        if(!navigator.onLine)throw Error('offline');
        await eachRoom(rooms,async room=>{
          if(!current(ticket))return;
          try{
            if(!await register(room,true))throw Error('register');
            const owner=await classroomKeys.find(room.id);
            if(!owner||!current(ticket))return;
            const {items}=await command(owner,'inbox',room.id);
            if(!Array.isArray(items)||items.length>100)throw Error('invalid');
            if(!items.length)return;
            const group=el('section');
            group.append(el('h3','',owner.title));
            for(const item of items){
              const name=joinName(item?.name);
              if(!name||typeof item.pub!=='string'||!/^04[a-f0-9]{128}$/.test(item.pub)){
                errors++;firstError??=Error('invalid');continue;
              }
              const key=await classroomKeys.digest(item.pub);
              group.append(requestCard(owner,{pub:item.pub,name},blocked(owner,key)));
            }
            if(current(ticket)&&group.childElementCount>1){list.append(group);count+=group.childElementCount-1}
          }catch(error){errors++;firstError??=error}
        });
        if(!current(ticket))return;
        note.textContent=errors?(count?'بعض القنوات غير متاحة. ':'')+explanation(firstError):
          count?'تسمح الموافقة بالدخول من الجهاز نفسه وبالاسم نفسه.':'لا توجد طلبات معلّقة.';
        void syncAlerts();
      }catch(error){if(current(ticket))note.textContent=explanation(error)}
      finally{refresh.disabled=false}
    }
    void load();
  }
  window.addEventListener('tilawa-open-requests',()=>{if(tilawaAccess.canHost())open()});
  function accessChanged(active){
    if(active){void connect();return}
    syncVersion++;tokenList=[];
    if(bundled&&navigator.onLine)bridge(false,true);
  }
  return {open,ask,register,remove,command,syncAlerts,accessChanged};
})();
