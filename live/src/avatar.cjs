'use strict';

// The pre-admission request picture stays private to the teacher. A separate
// consent sends one fixed-size RGB thumbnail over admitted WebRTC links.
module.exports=function avatars(source){
  function edit(old,next){
    if(source.split(old).length!==2)throw Error('Review changed portrait code: '+old.slice(0,72));
    source=source.replace(old,()=>next);
  }
  edit('name:n,photo="",onVoice=', 'name:n,photo="",portrait="",onVoice=');
  edit('photo:r?"":joinPhoto,onVoice:', 'photo:r?"":joinPhoto,portrait:r||sharePhoto.checked?joinPhoto:"",onVoice:');
  edit('t:"join",name:c,photo:recurring?photo:"",netV1:true',
    't:"join",name:c,photo:recurring?photo:"",portraitV1:true,netV1:true');
  edit('t:"verified",proof:e,...signature','t:"verified",proof:e,portraitV1:true,...signature');
  edit('i.ready=true;\nY(i,{t:"join"', 'i.ready=true;i.portraitV1=t.portraitV1===true;\nY(i,{t:"join"');
  edit('t.t==="join"){i.netV1=', 't.t==="join"){i.portraitV1=t.portraitV1===true;i.netV1=');
  edit('function X(){if(!S)r({group:!!circle,',`
  const portraits=new Map();
  function ownPortrait(id){return id===x?portrait:portraits.get(id)}
  function sendPortrait(entry,id){
    if(!entry?.ready||!entry.portraitV1||!T||S||!g.has(id)||entry.conn.peer===id||
       entry.sentPictures?.has(id))return;
    const rgb=ownPortrait(id);
    if(!rgb||!Y(entry,{t:"portraitV1",id,rgb}))return;
    (entry.sentPictures||(entry.sentPictures=new Set())).add(id);
  }
  function receivePortrait(entry,msg){
    const sender=entry.conn.peer;
    if(!T||S||!entry.ready||!entry.portraitV1||v.get(sender)!==entry||
       !g.has(sender)||!g.has(msg.id)||msg.id===x||portraits.has(msg.id)||
       (e?sender!==msg.id:sender!==k)||typeof msg.rgb!=="string"||
       msg.rgb.length!==9216||!/^[A-Za-z0-9+/]+$/.test(msg.rgb))return;
    portraits.set(msg.id,msg.rgb);
    if(e)for(const peer of v.values())sendPortrait(peer,msg.id);
    X();
  }
  function X(){if(!S)r({group:!!circle,`);
  // Expose thumbnails only to the in-memory view. Never put them in the
  // roster snapshot, directory entry, chat, recording, or persistent vault.
  edit('people:Array.from(g.values(),(e=>({...e})))',
       'people:Array.from(g.values(),(e=>({...e,portrait:ownPortrait(e.id)})))');
  edit('if(entry.ready)Y(entry,viewStateFor(state,id));',`if(entry.ready){
      if(!Y(entry,viewStateFor(state,id)))continue;
      for(const peer of g.keys())sendPortrait(entry,peer);
    }`);
  edit('T=true;reconcileFeeds(e.feeds);',`T=true;
    for(const id of portraits.keys())if(!g.has(id))portraits.delete(id);
    sendPortrait(v.get(k),x);
    reconcileFeeds(e.feeds);`);
  edit('function be(t,n){', 'function be(t,n){\n  if(n.t==="portraitV1"){receivePortrait(t,n);return}');
  edit('if(g.delete(r)){if(C===r)',`if(g.delete(r)){
      portraits.delete(r);
      for(const peer of v.values())peer.sentPictures?.delete(r);
      if(C===r)`);
  edit('v.clear();g.clear();b.clear();', 'v.clear();g.clear();b.clear();portraits.clear();portrait=photo="";');
  edit('function We(people) {',`const facePictures=new WeakMap();
  function showParticipant(face,person){
    const data=person?.portrait;
    if(facePictures.get(face)===data)return;
    face.querySelector(".tl-portrait")?.remove();
    facePictures.delete(face);
    if(!data)return;
    const canvas=privatePicture(data);
    canvas.classList.add("tl-portrait");
    face.prepend(canvas);
    facePictures.set(face,data);
  }
  function We(people) {`);
  edit('    if(tile.title!==label || tile.participantId!==person.id){',`    showParticipant(tile.querySelector('.ls-face'),person);
    if(tile.title!==label || tile.participantId!==person.id){`);
  edit('l=el("span","ls-avatar",At(e.name));l.setAttribute(', 'l=el("span","ls-avatar",At(e.name));showParticipant(l,e);l.setAttribute(');
  edit('    const me=person.id===o.me,wants=', '    if(lead)showParticipant(U,person);\n    const me=person.id===o.me,wants=');
  edit('function Bt(){displayedMedals.clear();',`function Bt(){
    for(const picture of e.querySelectorAll('.tl-portrait'))showParticipant(picture.parentElement,null);
    displayedMedals.clear();`);

  const begin=source.indexOf('  const photoButton=button("join-choose"');
  const end=source.indexOf('c.append(d,M,q,portraitPicker',begin);
  if(begin<0||end<=begin||end-begin>2900)throw Error('Missing join picture control');
  const after=source.indexOf('  });',source.indexOf('}finally{img?.close();',begin));
  if(after<0||after>end)throw Error('Unexpected join picture control');
  source=source.slice(0,begin)+`
  portraitFile.id="tlPortraitFile";
  const photoButton=button("join-choose","اختيار صورة","stage-camera",()=>portraitFile.click());
  photoButton.id="tlPortraitPick";
  const photoClear=button("join-clear","إزالة من اللقاء",null,clearPhoto);
  photoClear.id="tlPortraitClear";
  const photoHelp=el("small"),shareLabel=el("label","tl-share-photo"),sharePhoto=el("input");
  photoHelp.id="tlPortraitHelp";photoHelp.setAttribute("role","status");
  photoButton.setAttribute("aria-describedby",photoHelp.id);
  sharePhoto.type="checkbox";sharePhoto.id="tlPortraitShare";
  shareLabel.append(sharePhoto,el("span","","مشاركة صورتي مع الحاضرين بعد دخولي"));
  const cloudPanel=el("details","tl-portrait-cloud");
  cloudPanel.id="tlPortraitCloud";
  const cloudNote=el("small","","الحفظ اختياري. تُحفظ نسخة مصغّرة على خادم مارك. إزالتها من اللقاء لا تحذفها من مارك.");
  const cloudStatus=el("small");
  cloudStatus.id="tlPortraitStatus";
  cloudStatus.setAttribute("role","status");
  const cloudRow=el("div","tl-portrait-actions");
  const load=button("","صورتي المحفوظة",null,()=>cloudAction("load"));
  const save=button("","حفظ صورتي على مارك",null,()=>cloudAction("save"));
  const erase=button("","حذف من مارك",null,()=>cloudAction("erase"));
  load.id="tlPortraitLoad";save.id="tlPortraitSave";erase.id="tlPortraitDelete";
  cloudRow.append(load,save,erase);
  cloudPanel.append(el("summary","","صورتي على مارك"),cloudNote,cloudRow,cloudStatus);
  portraitPicker.append(photoButton,photoClear,portraitFile,photoHelp,shareLabel,cloudPanel);
  let cloudBusy=false;
  function installPicture(value){
    if(typeof value!=="string"||value.length!==9216||!/^[A-Za-z0-9+/]+$/.test(value))throw Error("image");
    const canvas=privatePicture(value);
    joinPhoto=value;
    sharePhoto.checked=false;
    photoButton.querySelector("canvas")?.remove();
    photoButton.querySelector("svg")?.setAttribute("hidden","");
    photoButton.prepend(canvas);
    photoState();
  }
  async function cloudAction(action){
    if(cloudBusy||photoButton.disabled||h||action==="save"&&!joinPhoto)return;
    if(action==="erase"&&!window.confirm("حذف الصورة المحفوظة من مارك؟ ستبقى صورة هذا اللقاء دون تغيير."))return;
    const version=photoRev;
    if(!navigator.onLine){cloudStatus.textContent="اتصل بالإنترنت لاستخدام صور مارك.";return}
    cloudBusy=true;
    cloudStatus.textContent="جارٍ الاتصال بمارك…";
    for(const b of [load,save,erase])b.disabled=true;
    try{
      if(action==="load"){
        const value=await readPersonalPhoto();
        if(h||version!==photoRev)return;
        if(!value){cloudStatus.textContent="لا توجد صورة محفوظة على مارك.";return}
        installPicture(value);
        cloudStatus.textContent="اخترت صورتك المحفوظة لهذا اللقاء.";
      }else{
        if(!await savePersonalPhoto(action==="erase"?"":joinPhoto))throw Error("storage");
        if(!h&&version===photoRev)cloudStatus.textContent=action==="erase"?
          "حُذفت النسخة المحفوظة من مارك.":"حُفظت صورتك على مارك.";
      }
    }catch{
      if(!h&&version===photoRev)cloudStatus.textContent="تعذّرت العملية. راجع الاتصال وحاول مجددًا.";
    }finally{
      cloudBusy=false;
      for(const b of [load,save,erase])b.disabled=false;
    }
  }
  function photoState(){
    photoClear.hidden=!joinPhoto;
    save.hidden=!joinPhoto;
    shareLabel.hidden=m||!joinPhoto;
    photoButton.lastElementChild.textContent=joinPhoto?"تغيير الصورة":m?"صورتي للحاضرين":"صورة للطلب";
    photoHelp.textContent=m?"اختيارية · تظهر في هذا اللقاء فقط.":
      sharePhoto.checked?"تظهر للمعلّم عند الطلب وللحاضرين بعد قبولك.":"اختيارية · يراها المعلّم فقط عند مراجعة طلبك.";
  }
  sharePhoto.onchange=photoState;
  function clearPhoto(){
    photoRev++;joinPhoto="";portraitFile.value="";
    cloudPanel.open=false;cloudStatus.textContent="";
    sharePhoto.checked=false;
    photoButton.querySelector("canvas")?.remove();
    photoButton.querySelector("svg")?.removeAttribute("hidden");
    photoButton.disabled=false;
    photoState();
  }
  portraitFile.addEventListener("change",async()=>{
    const selected=portraitFile.files?.[0];
    portraitFile.value="";
    if(!selected||h)return;
    const version=++photoRev;
    cloudStatus.textContent="";
    photoButton.disabled=true;
    try{
      const cropped=await cropPortrait(selected,96,6100);
      if(!cropped||version!==photoRev||h)return;
      const img=new Image();
      img.src=cropped;await img.decode();
      if(version!==photoRev||h)return;
      const cv=el("canvas");cv.width=cv.height=48;
      const ctx=cv.getContext("2d",{alpha:false});
      ctx.drawImage(img,0,0,48,48);
      const pixels=ctx.getImageData(0,0,48,48).data;
      let rgb="";
      for(let j=0;j<pixels.length;j+=4)rgb+=String.fromCharCode(pixels[j],pixels[j+1],pixels[j+2]);
      installPicture(btoa(rgb));
    }catch{
      if(version===photoRev)photoHelp.textContent="تعذّر تجهيز الصورة. جرّب صورة أخرى.";
    }finally{if(version===photoRev)photoButton.disabled=false}
  });`+source.slice(after+'  });'.length);
  edit('D.hidden=q.hidden=portraitPicker.hidden=e;if(e)clearPhoto();','D.hidden=q.hidden=e;clearPhoto();');
  return source;
};
