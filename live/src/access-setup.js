// Only the packaged app can query permission grants without opening a media stream.
function permissionSetup(first){
  const panel=$('tlAccessSetup'),hint=panel.querySelector('p');
  const ask=kind=>window.prompt('tilawa-access-setup',kind);
  function update(){
    const state=ask('check');
    if(typeof state!=='string'||state==='unavailable'){panel.hidden=true;return}
    const granted=new Set(state.split(',').filter(Boolean));
    let total=0;
    for(const button of panel.querySelectorAll('button')){
      const ready=granted.has(button.dataset.grant);
      if(ready)total++;
      button.disabled=ready;
      button.setAttribute('aria-label',button.getAttribute('aria-label').split('،')[0]+(ready?'، مسموح':'، طلب السماح'));
      button.querySelector('b').textContent=ready?'مسموح':'سماح';
    }
    panel.querySelector('summary span').textContent=num(total)+' من '+num(3);
    hint.textContent=total===3?'كل الأذونات مفعّلة.':first?'يمكنك التخطي ومنح الإذن عند الحاجة.':'يمكنك تغيير الأذونات من إعدادات الهاتف.';
    return total;
  }
  panel.open=update()!==3&&(!first||!pref('seenPermissions'));
  if(first)storePref('seenPermissions','1');
  panel.onclick=event=>{
    const button=event.target.closest('button[data-grant]');
    if(!button||button.disabled||!event.isTrusted)return;
    const result=ask(button.dataset.grant);
    if(result==='granted')update();
    else if(result!=='pending')hint.textContent='يمكنك السماح من إعدادات التطبيق على هاتفك.';
  };
  panel.onpermission=update;
}
function updateAccess(){
  const panel=$('tlAccessSetup');
  if(bundled&&!panel.hidden&&(!$('tlIdentity').hidden||settings.open))panel.onpermission?.();
}
window.addEventListener('tilawa-access-changed',updateAccess);
window.addEventListener('tariq-resume',updateAccess);
