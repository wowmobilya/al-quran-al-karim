// Adapt only the standalone app. Fail the build if the shared room changes.
module.exports=function recovery(source,media){
  function edit(before,after){
    if(source.split(before).length!==2)throw Error('Review connection adapter: '+before);
    source=source.replace(before,()=>after);
  }
  const start=source.indexOf('  function watchLink(call,done){');
  const end=source.indexOf('  function sendFeed(',start);
  if(start<0||end<start)throw Error('Missing media link hook');
  edit(source.slice(start,end),media+'\n');
  edit('call.answer();watchLink(call,done)','call.answer();watchLink(call,done,true)');
  edit('q=t;clearTimeout(G);I=setTimeout((()=>ce(t))','q=t;clearTimeout(G);clearTimeout(I);I=setTimeout((()=>ce(t))');
  edit('t.answer();usageMeter?.wake()', 't.answer();watchLink(t,()=>ce(t),true)');
  edit('function ce(t){if(S||t!==q)return;', 'function ce(t){if(S||!t||t!==q||repairReader(t))return;');
  edit('q=e;e.on("close",(()=>ce(e)));e.on("error",(()=>ce(e)))',
       'q=e;e.on("close",(()=>ce(e)));e.on("error",(()=>ce(e)));watchLink(e,()=>ce(e))');
  edit('J=0;ue(n);if(e){L=N;ee()}',`J=0;ue(n);if(e){
    const resuming=L===N;L=N;ee();
    if(resuming)for(const id of g.keys())if(id!==x&&id!==C)fe(id);
  }`);
  edit('if(S||e||!T||$||!L||C===x||q)return;', 'if(S||e||!T||Te||$||!L||C===x||q)return;');
  edit('    if((feed.attempts||0)>=5)', '    if(Te||$){feed.retry=null;return}\n    if((feed.attempts||0)>=5)');
  edit('    syncTeacherView();\n    if(!e)de();','    syncTeacherView();refreshFeeds();\n    if(!e)de();');
  edit('if(S||Te||document.hidden||v.get(entry.conn.peer)!==entry)return;',
       'if(S||Te||(document.hidden&&!tilawaAudio?.active())||v.get(entry.conn.peer)!==entry)return;');
  edit('const r=n.peer;if(S||P||!p(r)',`const r=n.peer;
    // An incumbent data link may be half-open. Verify it independently;
    // the new connection must still go through normal admission.
    if(!S&&e&&T&&!P&&v.get(r)?.ready)probe(v.get(r));
    if(S||P||!p(r)`);
  edit('  function networkHint(){\n    if(S||networkTick)return;\n    networkTick=setTimeout(()=>{networkTick=null;if(navigator.onLine!==false)Ee()},300);',
  `  let nativeLost=false;
  function networkHint(event){
    if(S)return;
    const native=event?.type==='tariq-network';
    if(native){
      nativeLost=event.detail==='lost';
      clearTimeout(networkTick);networkTick=null;
      if(nativeLost){Me();return}
    }
    if(nativeLost||networkTick)return;
    const validated=native&&event.detail==='available';
    networkTick=setTimeout(()=>{
      networkTick=null;
      if(validated||navigator.onLine!==false)Ee(validated||event?.type==='change');
    },validated?100:300);`);
  edit('    Te=true;\n    clearTimeout(W);',`    Te=true;
    for(const entry of v.values()){
      clearTimeout(entry.probeTimer);entry.probeTimer=entry.probe=null;
      entry.sentProbe=-Infinity;
    }
    for(const check of mediaChecks)check();
    clearTimeout(W);`);
  edit('  function Ee(){\n    if(S)return;\n    Te=false;clearTimeout(Ce);',`  function Ee(handover){
    if(S)return;
    const changed=Te||handover===true;
    Te=false;clearTimeout(Ce);
    for(const check of mediaChecks)check(changed);`);
  edit('    X();refreshFeeds();syncTeacherView();',`    X();refreshFeeds();syncTeacherView();
    if(!e&&!circle&&L&&!q&&C!==x&&!$){J=0;de()}`);
  edit('    transientAdmissions.clear();','    transientAdmissions.clear();\n    for(const check of mediaChecks)check();');
  edit('if(!o.connected||!i){Ee.setStream(null);return}',`if(!o.connected||!i){
    tilawaAudio?.sync('',o.reconnecting);Ee.setStream(null);return
  }`);
  return source;
};
