'use strict';

// A catalog entry and live presence have different lifetimes. Only a
// confirmed catalog opt-in authorizes starting a new meeting in public.
module.exports=function onAir(source){
  const begin=source.indexOf('function publicListing(){');
  const end=source.indexOf('function buildLiveStage(',begin);
  if(begin<0||end<=begin)throw Error('Missing public listing');
  let listing=source.slice(begin,end);
  function edit(old,next){
    if(listing.split(old).length!==2)throw Error('Review changed listing: '+old.slice(0,65));
    listing=listing.replace(old,()=>next);
  }
  edit('let owner=null,active=false,serial=0;',
       'let owner=null,active=false,serial=0,resume=false;');
  // Leave the existing explicit confirmation for manual publication of
  // private rooms. A click event must never be mistaken for auto consent.
  edit('    active=true;',`    publish();
  }
  function publish(){
    if(!owner||active||toggle.disabled||!navigator.onLine)return;
    resume=false;
    active=true;`);
  edit('    if(active){stop(', '    if(active){resume=false;stop(');
  const first=listing.indexOf('  function update(admin,state){');
  const last=listing.indexOf('  function reset(){',first);
  if(first<0||last<=first)throw Error('Missing listing state handlers');
  listing=listing.slice(0,first)+`  function update(admin,state){
    if(!admin||state.me!==state.teacher){reset();return}
    if(owner?.id!==admin.id){
      stop();
      resume=admin.listed===true;
    }
    owner=admin;
    panel.hidden=!state.connected;
    const disabled=toggle.disabled;
    toggle.disabled=!state.connected||state.locked||state.reconnecting||!navigator.onLine;
    if(toggle.disabled){
      // A lock, even during recovery, cancels the earlier consent for
      // this meeting. Only a new explicit publication can override it.
      if(state.locked)resume=false;
      else if(active)resume=true;
      if(active||!disabled||state.locked){
        stop(state.locked?'خاصة · افتح قفل الدخول قبل النشر.':'خاصة · انتظر عودة الاتصال.');
      }
      return;
    }
    if(resume)publish();
    else if(disabled&&!active)notice.textContent='خاصة · الدخول بالدعوة';
  }
`+listing.slice(last);
  edit('    owner=null;', '    owner=null;resume=false;');
  return source.slice(0,begin)+listing+source.slice(end);
};
