// Extend the source-locked room. Keep private point counts out of the shared
// snapshot and label a medal once, regardless of retries, resyncs or re-renders.
module.exports=function rewards(source){
  function edit(from,to){
    if(source.split(from).length!==2)throw Error('Reward integration changed: '+from.slice(0,70));
    source=source.replace(from,()=>to);
  }
  edit('const lessonMedals=new Map();',`const lessonMedals=new Map(),lessonCheers=new Map();
  function cheerStudent(id,step){
    if(!e||!T||S||x!==k||Te||$||id===k||!g.has(id)||!v.get(id)?.ready)return false;
    if(step!==1&&step!==-1)return false;
    const next=(lessonCheers.get(id)||0)+step;
    if(next<0||next>994)return false;
    if(next)lessonCheers.set(id,next);
    else lessonCheers.delete(id);
    ee();
    return true;
  }
  function currentCheers(){
    for(const id of lessonCheers.keys())if(!g.has(id))lessonCheers.delete(id);
    return Array.from(lessonCheers);
  }`);
  edit('allStudents,medals:currentMedals(),me:x','allStudents,medals:currentMedals(),cheers:currentCheers(),me:x');
  edit('function viewStateFor(snapshot,id){',`function viewStateFor(snapshot,id){
    snapshot={...snapshot,personalCheers:lessonCheers.get(id)||0};`);
  // This path is reached only by a state received on the teacher's connection.
  edit('lessonMedals.clear();',`lessonMedals.clear();
    lessonCheers.clear();
    if(Number.isInteger(e.personalCheers)&&e.personalCheers>0&&e.personalCheers<=994)
      lessonCheers.set(x,e.personalCheers);`);
  edit('setViewAudience,setMedal,stop:le','setViewAudience,setMedal,cheerStudent,stop:le');
  edit('const medalsText={gold:"وسام ذهبي",silver:"وسام فضي"};',`
  const medalsText={gold:"وسام ذهبي",silver:"وسام فضي"};
  const medalPoints=kind=>kind==="gold"?5:kind==="silver"?3:0;
  const rewardLevel=total=>total>=20?"متألّق":total>=10?"متميّز":total>=5?"مجتهد":"";
  const rewardTitle=total=>"الرصيد "+num(total)+(rewardLevel(total)?" · "+rewardLevel(total):"");
  function rewardGuide(){
    const guide=el("details","tl-reward-guide");
    guide.append(el("summary",null,"كيف تُحسب نقاط التشجيع؟"),
      el("p",null,"يمنح المعلّم نقاط التشجيع يدويًا. يُضاف رصيد الوسام الحالي فقط، ٣ للفضي و٥ للذهبي. يراه الجميع، ويبقى مجموع النقاط بين الطالب والمعلّم. ينتهي الرصيد بمغادرة الطالب أو إغلاق الحلقة."),
      el("p",null,"مجتهد عند ٥ نقاط، متميّز عند ١٠، ومتألّق عند ٢٠. هذا تشجيع من المعلّم وليس تقييمًا آليًا للتلاوة."));
    return guide;
  }
  function addRewardControls(group,id,name){
    const stepper=el("span","tl-cheer");
    function build(step){
      const label=step===1?"منح نقطة":"تراجع عن نقطة";
      const control=button("ls-action",step===1?"+١":"−١",null,()=>{
        if(!a||!i||!group.isConnected||control.getAttribute("aria-disabled")==="true")return;
        if(!i.cheerStudent(id,step))w("تعذّر تعديل النقاط، تحقّق من اتصال الطالب.");
      });
      titled(control,label+" · "+name);
      control.dataset.cheer=String(step);control.dir="ltr";
      return control;
    }
    const current=el("output","tl-score");
    current.setAttribute("aria-label","نقاط "+name);
    stepper.append(build(1),current,build(-1));
    group.append(stepper);
  }
  function syncReward(row,points,kind){
    const output=row.querySelector(".tl-score");
    if(!output)return;
    const total=points+medalPoints(kind);
    if(output.dataset.points!==String(total)){
      output.dataset.points=String(total);
      output.textContent=rewardTitle(total);
      const previous=output.dataset.level;
      output.dataset.level=rewardLevel(total);
      if(previous!==undefined&&previous!==output.dataset.level&&output.dataset.level&&output.animate&&
        !document.body.classList.contains("reduce-motion")&&!matchMedia("(prefers-reduced-motion: reduce)").matches){
        output.getAnimations().forEach(animation=>animation.cancel());
        output.animate([{transform:"scale(.96)"},{transform:"scale(1.06)"},{transform:"none"}],{duration:260});
      }
    }
    for(const control of row.querySelectorAll("[data-cheer]")){
      const blocked=o.reconnecting||(control.dataset.cheer==="1"?points>=994:!points);
      control.setAttribute("aria-disabled",String(!!blocked));
    }
  }`);
  edit('if(!a)return;\n    const group=el("span","ls-medal-options");',`if(!a){
      if(person.id===o.me)row.querySelector("div").append(el("output","tl-score"));
      return;
    }
    const group=el("span","ls-medal-options");
    addRewardControls(group,person.id,person.name);`);
  edit('button("ls-action",medalsText[kind],null,()=>{','button("ls-action",medalsText[kind]+" · "+num(medalPoints(kind)),null,()=>{');
  edit('let displayedMedals=new Map();',`let displayedMedals=new Map(),previousCheers=0;`);
  edit('const active=new Map(o.medals||[]);',`const active=new Map(o.medals||[]),cheers=new Map(o.cheers||[]);
    let feedback="";
    if(!a){
      const personal=cheers.get(o.me)||0;
      const medal=active.get(o.me);
      if(personal!==previousCheers||medal!==displayedMedals.get(o.me)){
        const total=personal+medalPoints(medal);
        const before=previousCheers+medalPoints(displayedMedals.get(o.me));
        feedback=(total>before?(medal!==displayedMedals.get(o.me)?medalsText[medal]:"نقطة تشجيع من المعلّم"):"تحديث النقاط")+" · "+rewardTitle(total);
      }
      previousCheers=personal;
    }`);
  edit('label.hidden=!value;\n      if(label.textContent!==',`syncReward(row,cheers.get(row.participantId)||0,value);
      label.hidden=!value;
      if(label.textContent!==`);
  edit('displayedMedals=active;',`displayedMedals=active;
    if(feedback){w(feedback);if(!feedback.startsWith("تحديث النقاط"))rewardEmote(n,active.get(o.me))}`);
  edit('function Bt(){resetVoice(true);','function Bt(){displayedMedals.clear();previousCheers=0;resetVoice(true);');
  edit('if(roomLabel.textContent)ye.append(roomLabel);','if(roomLabel.textContent)ye.append(roomLabel);\nif(e.length>1)ye.append(rewardGuide());');
  return source;
};
