// var is intentional: the shared stage calls reset once during construction,
// before this optional Android binding has been installed.
var tilawaAudio=bundled?(()=>{
  const option=$('tlBackgroundAudio'),row=$('tlBackgroundRow'),hint=row.querySelector('small');
  const reserveOption=$('tlReserveAudio'),reserveRow=$('tlReserveRow');
  function reflectReserve(){
    if(reserveRow)reserveRow.hidden=!option.checked||!window.AudioEncoder||!window.AudioDecoder;
  }
  if(reserveOption){
    reserveOption.checked=pref('reserveAudio')==='yes';
    reserveOption.onchange=event=>{
      if(event.isTrusted)storePref('reserveAudio',reserveOption.checked?'yes':'no');
    };
  }
  const explanation=hint.textContent,key='roomAudio';
  let target='',requested='',confirmed='',pendingGrant=false,paused=false,gap=null;
  function cancelGap(){clearTimeout(gap);gap=null}
  function ask(mode){
    try{return window.prompt('tilawa-room-audio',mode)}catch{return 'denied'}
  }
  function release(){
    cancelGap();
    const running=requested;
    requested=confirmed='';
    if(running)ask('off');
  }
  function apply(enabled){
    option.checked=enabled;reflectReserve();
    storePref(key,enabled?'yes':'no');
    hint.textContent=enabled?explanation:'فعّل إشعارات التطبيق أولًا لتتمكّن من إيقاف الصوت من الإشعار.';
  }
  function sync(mode,live=false){
    target=mode;
    if(!option.checked){release();return}
    // A replacement receiver may arrive after the last remote track ended.
    // Bridge only an existing session. Never hold a microphone across a gap.
    if(!mode){
      if(!live){release();return}
      if(confirmed==='mic'&&(paused||document.hidden)){
        // The old capture is gone. Drop microphone foreground privileges now,
        // retaining the listening session during a turn or transport change.
        requested='listen';confirmed='';
        if(ask('listen')!=='listen'){release();return}
        confirmed='listen';
      }
      if(confirmed!=='listen'){release();return}
      if(gap===null)gap=setTimeout(release,50000);
      return;
    }
    cancelGap();
    if(mode===requested)return;
    const downgrade=mode==='listen'&&confirmed==='mic';
    if((document.hidden||paused)&&!downgrade){
      if(requested==='mic')release();
      return;
    }
    requested=mode;confirmed='';
    const result=ask(mode);
    if(result===mode)confirmed=mode;
    else if(result!=='pending')fail();
  }
  function fail(denied=true){
    release();
    if(denied)apply(false);
    message('تعذّر تشغيل صوت الخلفية. تحقّق من إذن الإشعارات.');
  }
  row.hidden=false;
  option.checked=pref(key)==='yes';reflectReserve();
  option.onchange=event=>{
    if(!event.isTrusted)return;
    if(!option.checked){
      reflectReserve();storePref(key,'no');hint.textContent=explanation;release();return;
    }
    const result=window.prompt('tilawa-access-setup','alerts');
    if(result==='pending'){
      pendingGrant=true;option.disabled=true;option.checked=false;
    }else apply(result==='granted');
  };
  window.addEventListener('tilawa-access-changed',()=>{
    if(!pendingGrant)return;
    pendingGrant=false;option.disabled=false;
    apply((window.prompt('tilawa-access-setup','check')||'').split(',').includes('alerts'));
  });
  window.addEventListener('tilawa-audio-status',({detail})=>{
    if(detail==='leave'){
      cancelGap();requested=confirmed=target='';
      if(document.body.classList.contains('live-connected'))openLesson.end('');
    }else if(detail==='denied'||detail==='lost'){
      if(!requested)return;
      fail(detail==='denied');
      if(document.hidden||paused)window.dispatchEvent(new Event('noor-native-pause'));
    }else if(detail===requested)confirmed=detail;
  });
  window.addEventListener('noor-native-pause',()=>{paused=true});
  window.addEventListener('tariq-resume',()=>{paused=false;sync(target,gap!==null)});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync(target,gap!==null)});
  window.addEventListener('pagehide',()=>sync(''));
  return {sync,protectedAudio:()=>option.checked&&!!reserveOption?.checked,active:()=>option.checked&&!!confirmed,keepMic:()=>option.checked&&confirmed==='mic',reset:()=>sync('')};
})():null;
