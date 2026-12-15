// Only a signed server response enables hosting. A local hint just lets a
// returning listener open the app while account verification runs.
const tilawaAccess=(()=>{
  const dialog=$('tlIdentity'),form=$('tlProfile'),name=$('tlAccountName'),submit=$('tlAccountApply');
  const status=$('tlAccountStatus'),notice=$('tlPhotoNotice'),roles=$('tlRoles'),label=$('tlProfileLabel');
  const refresh=$('tlAccountRefresh'),back=$('tlIdentityBack'),offline=$('tlAccountOffline');
  const file=$('tlPersonalFile'),pick=$('tlAddPhoto'),remove=$('tlRemovePhoto'),face=$('tlProfileFace');
  const names={student:'طالب',teacher:'معلّم',sheikh:'شيخ'},validTeacher=role=>role==='teacher'||role==='sheikh';
  let record=null,session=false,started=false,busy=false,photoBusy=false,refreshing=null,generation=0,seenAt=0;
  let pendingImage=null,photoVisit=0,autoCheck;
  const canHost=()=>record?.state==='approved'&&validTeacher(record.role)&&navigator.onLine;
  const profile=()=>classroomKeys.listener('tilawa.account.v1');
  async function command(action,value=''){
    const actor=await profile(),id='d18f0'+(await classroomKeys.digest('tariq/owner/1/'+actor.pub)).slice(5,32);
    const r=await roomInbox.command(actor,action,id,value);
    if(r.state==='none')return null;
    if(!(r.role==='student'?r.state==='student':validTeacher(r.role)&&['approved','pending','denied'].includes(r.state))||
       typeof r.name!=='string'||!r.name||r.name.length>24)throw Error('account');
    return {id,name:r.name,role:r.role,state:r.state};
  }
  function stamp(role,short=false){
    const tag=el('span','tl-certified'),title=names[role]+' موثّق';
    tag.title=title;tag.setAttribute('aria-label',title);tag.setAttribute('role','img');
    tag.innerHTML='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M10 2a3.2 3.2 0 0 1 4 0l1.6 1.2 2 .1a3.2 3.2 0 0 1 3.1 3.1l.1 2L22 10a3.2 3.2 0 0 1 0 4l-1.2 1.6-.1 2a3.2 3.2 0 0 1-3.1 3.1l-2 .1L14 22a3.2 3.2 0 0 1-4 0l-1.6-1.2-2-.1a3.2 3.2 0 0 1-3.1-3.1l-.1-2L2 14a3.2 3.2 0 0 1 0-4l1.2-1.6.1-2a3.2 3.2 0 0 1 3.1-3.1l2-.1Z"/><path d="m7.3 12.2 3.1 3.1 6.4-6.6" stroke="white" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.3" fill="none"/></svg>';
    if(!short)tag.append(title);
    return tag;
  }
  function show(node,text){node.textContent=text;node.hidden=!text}
  function set(recordValue){
    const before=document.documentElement.classList.contains('tl-can-host');
    record=recordValue;seenAt=Date.now();
    $('tlIdRow').hidden=!record;
    $('tlPublicId').textContent=record?.id||'';
    $('tlCopyFeedback').textContent='';
    const host=canHost();
    document.documentElement.classList.toggle('tl-can-host',host);
    if(host!==before||!host&&navigator.onLine)roomInbox.accessChanged(host);
    const lobbyName=$('lessonName');
    if(record&&lobbyName&&!lobbyName.value&&!openLesson.layer())lobbyName.value=record.name;
    $('tlProfileLink').replaceChildren(icon('people'),record?.name||'حسابي');
    if(host)$('tlProfileLink').append(stamp(record.role));
    if(started){
      if(!host&&activeTab==='saved')select('channels');
      if(!host&&channelFilter==='mine')$('tlEvery').click();
      if(!host){own=[];if($('tlRoomInbox').open&&before)$('tlRoomInbox').close()}
      if(!host&&!pane.hidden&&!openLesson.layer()&&$('lessonAsHost').getAttribute('aria-pressed')==='true')showFeed();
      signature=catalogKey='';void refreshSaved();render();
    }
    clearTimeout(autoCheck);
    if(record?.state==='pending'||host)autoCheck=setTimeout(()=>{if(!document.hidden&&navigator.onLine)void sync()},record.state==='pending'?30000:180000);
  }
  function info(){
    const role=form.elements.role.value,waiting=record?.state==='pending',approved=canHost();
    const same=record?.role===role;
    const text=approved?'يمكنك إنشاء قناة أو بث خاص. تظهر شارة التوثيق بجانب اسمك في الحلقة.':
      same&&waiting?'طلبك قيد المراجعة. يمكنك المشاركة كطالب حتى تفعيل حسابك.':
      role==='student'?'ادخل فورًا لمتابعة القنوات وطلب الانضمام إلى الحلقات.':
      'تراجع الإدارة اسمك وصفتك قبل تفعيل البث ومنح شارة التوثيق.';
    show($('tlRoleHint'),text);
    name.required=role!=='student';
    submit.textContent=approved||same&&waiting?'متابعة':role==='student'?(session?'حفظ ومتابعة':'دخول الطالب'):'إرسال طلب التفعيل';
    refresh.hidden=!(waiting||approved||record?.state==='denied'||session&&!record);
    offline.hidden=navigator.onLine&&!status.textContent||session;
  }
  function present(){
    const current=record?.role||'student';
    name.value=record?.name||'';
    form.elements.role.value=current;
    roles.disabled=canHost()||record?.state==='pending';
    name.readOnly=roles.disabled;
    label.textContent=record?.name||'أهلًا بك';
    if(canHost())label.append(stamp(current));
    back.hidden=!session;
    show(status,record?.state==='denied'?'لم يُفعّل الطلب. راجع بياناتك قبل تقديم طلب جديد.':'');
    info();
  }
  function photo(data){
    face.replaceChildren(data?privatePicture(data):Object.assign(new Image(),{src:'icon-192.png',width:68,height:68,alt:''}));
    remove.hidden=!data;
  }
  function view(){
    if(dialog.open)return;
    $('tlCopyFeedback').textContent='';
    pendingImage=null;photo('');show(notice,'');offline.textContent='متابعة دون اتصال';
    present();dialog.showModal();dialog.scrollTop=0;
    if(session&&pref('account-v1')&&(!record||Date.now()-seenAt>12000))void sync();
    const seq=++photoVisit;
    if(session&&navigator.onLine)readPersonalPhoto().then(value=>{
      if(photoVisit===seq&&dialog.open&&pendingImage===null)photo(value);
    }).catch(()=>{});
  }
  function resume(){
    const intro=!dialog.open;
    if(dialog.open)dialog.close();
    session=true;
    if(!started){started=true;startFeed(intro)}
  }
  function errorText(e){
    return ({clock:'تحقّق من تاريخ الجهاز والوقت.',slow:'انتظر دقيقة قبل المحاولة التالية.',invalid:'راجع الاسم واختر صفتك.',
      stale:'تغيّر الحساب. حدّث الحالة قبل المحاولة.',offline:'التفعيل يحتاج إلى اتصال بالإنترنت.'})[e.message]||'تعذّر تأكيد الحفظ. تحقّق من الاتصال ثم حاول مجددًا.';
  }
  async function sync(){
    if(busy)return;
    if(refreshing)return refreshing;
    const ticket=++generation;
    refreshing=(async()=>{
      try{
        const result=await command('account-get');
        if(ticket!==generation)return;
        const old=record;
        set(result);
        if(!result){storePref('account-v1','');if(!dialog.open)view();else present();return}
        storePref('account-v1','yes');
        if(!session)resume();
        if(dialog.open&&(!old||old.state!==record.state))present();
        if(old?.state==='pending'&&canHost())message('فُعّل حسابك. يمكنك بدء البث الآن.');
      }catch(e){
        if(ticket!==generation)return;
        if(canHost())set(null);
        if(!session&&pref('account-v1'))resume();
        if(dialog.open){show(status,tilawaAccess.reason(e));info()}
      }finally{refreshing=null}
    })();
    return refreshing;
  }
  function lock(){
    submit.disabled=pick.disabled=remove.disabled=back.disabled=refresh.disabled=offline.disabled=busy||photoBusy;
  }
  async function updatePhoto(){
    if(pendingImage===null)return true;
    try{
      await savePersonalPhoto(pendingImage);pendingImage=null;
      show(notice,'حُفظ التغيير.');return true;
    }catch{
      show(notice,'لم يتأكد حفظ الصورة. حاول مجددًا أو تابع دون تغييرها.');return false;
    }
  }
  file.onchange=async()=>{
    const selected=file.files?.[0];file.value='';
    if(!selected||busy||photoBusy)return;
    ++photoVisit;photoBusy=true;lock();
    try{
      const result=await cropPortrait(selected,96,6100);
      if(!result||!dialog.open)return;
      pendingImage=await portraitPixels(result);
      photo(pendingImage);
      show(notice,'ستُحفظ الصورة عند المتابعة.');
    }catch{show(notice,'تعذّر فتح الصورة. اختر صورة أخرى.')}
    finally{photoBusy=false;lock()}
  };
  pick.onclick=()=>file.click();
  remove.onclick=()=>{++photoVisit;pendingImage='';photo('');show(notice,'سيتم حذف الصورة عند المتابعة.')};
  $('tlCopyId').onclick=async()=>{
    const id=record?.id;
    if(!id)return;
    const feedback=$('tlCopyFeedback');
    try{
      await navigator.clipboard.writeText(id);
      if(record?.id===id)feedback.textContent='نُسخ المعرّف.';
    }catch{
      if(!dialog.open||record?.id!==id)return;
      const range=document.createRange(),selection=window.getSelection();
      range.selectNodeContents($('tlPublicId'));
      selection?.removeAllRanges();selection?.addRange(range);
      feedback.textContent='اضغط مطوّلًا على المعرّف لنسخه.';
    }
  };
  roles.onchange=info;
  form.onsubmit=async ev=>{
    ev.preventDefault();if(busy||photoBusy)return;
    const role=form.elements.role.value,display=name.value.trim()||(role==='student'?'طالب':'');
    if(!/[\p{L}\p{N}]/u.test(display)||/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069<>@]|https?:|www\.|#room=/iu.test(display)){
      show(status,'اكتب اسمًا قصيرًا دون روابط.');name.focus();return;
    }
    if(navigator.onLine&&!record&&pref('account-v1')){
      await sync();
      if(!record){show(status,'تعذّر جلب الحساب. أعد التحقّق قبل التعديل.');return}
      present();return;
    }
    if(!navigator.onLine&&role==='student'&&pendingImage===null){resume();message('أنت دون اتصال. أنشئ الحساب عند عودة الإنترنت.');return}
    busy=true;generation++;lock();show(status,'جارٍ التحقق…');
    try{
      const waiting=record?.state==='pending';
      if(!canHost()&&!waiting){
        let result;
        try{result=await command('account-set',JSON.stringify([display,role]))}
        catch(e){
          if(['clock','slow','invalid','forbidden','offline'].includes(e.message))throw e;
          result=await command('account-get');
          if(!result||result.name!==display||result.role!==role)throw e;
        }
        if(!result)throw Error('account');
        if(result.state==='denied'){show(status,'لم يُفعّل هذا الطلب. راجع الإدارة أو اختر الدخول كطالب.');return}
        set(result);storePref('account-v1','yes');present();
      }
      if(!await updatePhoto()){
        show(status,'تم حفظ الحساب.');offline.hidden=false;offline.textContent='متابعة دون تغيير الصورة';return;
      }
      resume();
      if(record?.state==='pending'&&!waiting)message('وصل طلبك إلى الإدارة. يمكنك الدخول كطالب الآن.');
    }catch(e){show(status,tilawaAccess.reason(e));info()}
    finally{busy=false;lock()}
  };
  refresh.onclick=async()=>{
    refresh.disabled=true;show(status,'جارٍ التحقّق من حالة الحساب…');
    await sync();refresh.disabled=false;
    if(status.textContent.includes('جارٍ'))show(status,canHost()?'الحساب مفعّل.':record?.state==='pending'?'ما زال طلبك قيد المراجعة.':'تم التحديث.');
  };
  offline.onclick=()=>resume();
  back.onclick=()=>dialog.close();
  dialog.oncancel=e=>{if(!session||busy||photoBusy)e.preventDefault()};
  dialog.onclose=()=>{photoVisit++;pendingImage=null;photo('')};
  $('tlAccount').onclick=view;
  $('tlProfileLink').onclick=view;
  window.addEventListener('online',()=>{if(pref('account-v1'))void sync();if(dialog.open)info()});
  window.addEventListener('offline',()=>{
    generation++;
    if(record)set(null);
    if(dialog.open){show(status,'لا يوجد اتصال. بياناتك لم تُرسل.');info()}
  });
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&navigator.onLine&&pref('account-v1')&&Date.now()-seenAt>10000)void sync();
  });
  return {
    async join(room){
      if(!/^d18f0[0-9a-f]{27}$/.test(room))throw Error('closed');
      const actor=await profile(),id='d18f0'+(await classroomKeys.digest('tariq/owner/1/'+actor.pub)).slice(5,32);
      const result=await roomInbox.command(actor,'join',id,room);
      return result.role;
    },
    banned(state){
      set(null);storePref('account-v1','');
      if(!session)view();
      show(status,this.reason(Error(state)));info();
      message(status.textContent);
    },
    reason(e){
      return ({closed:'الحلقة مغلقة أو لا يوجد بث موثّق الآن.',blocked:'هذا الحساب موقوف. راجع الإدارة.',
        deleted:'هذا الحساب محذوف.',forbidden:'يتطلب البث حسابًا مفعّلًا. راجع حالة الحساب.',
        missing:'لم نجد الحساب أو الحلقة. تحقّق من بياناتك.'})[e.message]||errorText(e);
    },
    canHost,stamp,name:()=>record?.name||'',
    boot(){
      if(pref('account-v1')==='yes'){
        if(navigator.onLine)void sync();
        if(!['#host','#saved'].includes(initialHash)||!navigator.onLine)resume();
      }else view();
    },
    revoke(){set(null);void sync()},
    async proof(action,id,issued,pub){
      if(action!=='request'&&!canHost()||action==='request'&&!record)throw Error('forbidden');
      return classroomKeys.sign(await profile(),'owner','tilawa.host.v1|'+JSON.stringify([action,id,issued,pub]));
    }
  };
})();
