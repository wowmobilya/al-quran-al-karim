// Keep the signed-in classroom boundary outside the shared reader bundle.
module.exports=function access(source){
  function edit(from,to){
    if(source.split(from).length!==2)throw Error('Review account adapter: '+from.slice(0,70));
    source=source.replace(from,()=>to);
  }
  edit('recurring,clean,temporary,update,',`recurring,clean,temporary,update,
    async ephemeral(){
      const identity=await keys();
      return {...identity,id:await invite(identity.pub),ephemeral:true,blocked:[],allowed:[]};
    },`);
  edit('const latest=await classroomKeys.find(roomToken);','const latest=admin?.ephemeral?admin:await classroomKeys.find(roomToken);');
  source=source.replaceAll('await classroomKeys.update(roomToken,old=>{','if(!admin.ephemeral)await classroomKeys.update(roomToken,old=>{');
  edit('معلّم وستة طلاب · دون حساب','معلّم موثّق وستة طلاب');
  edit('function K(e,focus=null){if(h)return;', 'function K(e,focus=null){if(h||e&&!tilawaAccess.canHost())return;');
  edit('function Z(o,a=true){finder.close();',`let lease;
  function Z(o,a=true){clearTimeout(lease);finder.close();`);
  edit('async function _(r,existing=""){if(h||r!==m||','async function _(r,existing=""){if(h||r&&!tilawaAccess.canHost()||r!==m||');
  edit('const l=r?(admin?.id||classroomKeys.temporary()):o;',`if(r&&!admin)admin=await classroomKeys.ephemeral();
const l=r?admin.id:o;
if(a!==p||!h)return;
const verify=async()=>r?(await roomInbox.command(admin,'host',l)).role:await tilawaAccess.join(l);
let verified;
try{verified=await verify()}catch(error){
  if(a===p&&h)Z(tilawaAccess.reason(error),false);
  return;
}
if(a!==p||!h)return;
if(!['teacher','sheikh'].includes(verified)){
  Z("لا يوجد بث موثّق الآن. تحقّق من الدعوة وموعد الحلقة.",false);return;
}
let lastCheck=Date.now();
async function recheck(){
  if(a!==p||!h)return;
  let wait=45000;
  try{
    const next=await tilawaAccess.join(l);
    if(a!==p||!h)return;
    if(next!==verified)throw Error('closed');
    lastCheck=Date.now();
  }catch(error){
    if(a!==p||!h)return;
    if(['blocked','deleted','closed','forbidden'].includes(error.message)||Date.now()-lastCheck>120000){
      Z(tilawaAccess.reason(error));return;
    }
    wait=12000;
  }
  if(a===p&&h)lease=setTimeout(recheck,wait);
}
lease=setTimeout(recheck,45000);`);
  edit('listing.update(admin,o);W.onState(o)',`listing.update(admin?.ephemeral?null:admin,o);W.onState(o);
      for(const tile of n.querySelectorAll('.ls-peer')){
        const holder=tile.lastElementChild;
        if(!holder)continue;
        const seal=holder.querySelector('.tl-certified');
        if(tile.participantId!==o.teacher){seal?.remove();continue}
        if(!seal)holder.append(tilawaAccess.stamp(verified,true));
      }`);
  edit('host:r,admin,name:s.value,','host:r,admin,name:r?tilawaAccess.name():s.value,');
  return source.replaceAll('٦ ثوانٍ','٧ ثوانٍ');
};
