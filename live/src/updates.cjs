// Standalone interface only. Keep the shared release validation, download
// payload, signed package checks and explicit install gesture unchanged.
module.exports=function liveUpdates(source){
  function edit(needle,replacement){
    if(source.split(needle).length!==2)throw Error('Review shared updates section: '+needle);
    source=source.replace(needle,()=>replacement);
  }
  edit('    function render(){',`    const entry=$('tlUpdates'),badge=el('span','tl-update-badge');
    badge.id='tlUpdateBadge';badge.hidden=true;entry.append(badge);
    if(bundled)$('tlOptions').addEventListener('click',syncNative);
    function renderEntry(state,available){
      let text='';
      if(unavailable)text='تعذّر التحقّق';
      else if(state==='ready'||state==='permission')text='جاهز للتثبيت';
      else if(state==='installing')text='جارٍ التثبيت';
      else if(state==='queued')text='بانتظار التنزيل';
      else if(state==='verifying')text='جارٍ التحقّق';
      else if(state==='downloading')text=percent.textContent||'جارٍ التنزيل';
      else if(state==='failed')text='أعد المحاولة';
      else if(available)text='تحديث متاح';
      if(badge.textContent!==text)badge.textContent=text;
      badge.hidden=!text;
    }
    function render(){`);
  edit('      status.hidden=!status.textContent;',`      status.hidden=!status.textContent;
      renderEntry(state,available);`);
  // A notification is a request to open the sheet, not authorization to
  // install. Coalesce repeated requests and wait for the existing safe
  // boundary rather than dismissing a live class, practice or another modal.
  edit('    function openManual(){',`    let notificationPending=false;
    function openManual(){`);
  edit('dlg.showModal();body.scrollTop=0;', 'dlg.showModal();notificationPending=false;syncFeedHistory();body.scrollTop=0;');
  edit('    function checkSoon(){',`    function checkSoon(){
      if(notificationPending&&safe(false)){openManual();return}`);
  edit("    window.addEventListener('tariq-open-updates',openManual);",`    window.addEventListener('tariq-open-updates',()=>{
      if(!bundled)return;
      if(dlg.open){syncNative();return}
      notificationPending=true;
      checkSoon();
    });`);
  return source;
};
