// var is intentional: the shared stage calls reset once during construction,
// before this optional Android binding has been installed.
var tilawaAudio=bundled?(()=>{
  const option=$('tlBackgroundAudio'),row=$('tlBackgroundRow'),hint=row.querySelector('small');
  const explanation=hint.textContent,key='roomAudio';
  let target='',requested='',confirmed='',pendingGrant=false,paused=false;
  function ask(mode){
    try{return window.prompt('tilawa-room-audio',mode)}catch{return 'denied'}
  }
  function release(){
    if(requested)ask('off');
    requested=confirmed='';
  }
  function apply(enabled){
    option.checked=enabled;
    storePref(key,enabled?'yes':'no');
    hint.textContent=enabled?explanation:'فعّل إشعارات التطبيق أولًا لتتمكّن من إيقاف الصوت من الإشعار.';
  }
  function sync(mode){
    target=mode;
    if(!mode||!option.checked){release();return}
    if(mode===requested)return;
    if(document.hidden||paused){release();return}
    requested=mode;confirmed='';
    const result=ask(mode);
    if(result===mode)confirmed=mode;
    else if(result!=='pending')fail();
  }
  function fail(){
    release();
    apply(false);
    message('تعذّر تشغيل صوت الخلفية. تحقّق من إذن الإشعارات.');
  }
  row.hidden=false;
  option.checked=pref(key)==='yes';
  option.onchange=event=>{
    if(!event.isTrusted)return;
    if(!option.checked){
      storePref(key,'no');hint.textContent=explanation;release();return;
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
      requested=confirmed=target='';
      if(document.body.classList.contains('live-connected'))openLesson.end('');
    }else if(detail==='denied'||detail==='lost'){
      fail();
      if(document.hidden||paused)window.dispatchEvent(new Event('noor-native-pause'));
    }else if(detail===requested)confirmed=detail;
  });
  window.addEventListener('noor-native-pause',()=>{paused=true});
  window.addEventListener('tariq-resume',()=>{paused=false;sync(target)});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync(target)});
  window.addEventListener('pagehide',release);
  return {sync,keepMic:()=>option.checked&&confirmed==='mic',reset:()=>sync('')};
})():null;
