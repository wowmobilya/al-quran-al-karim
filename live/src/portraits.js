// One editor for both public channel art and private in-call portraits.
// Coordinates are in viewport widths, independent of device pixels and RTL.
async function cropPortrait(file,maxSize=384,maxBytes=32000){
  if(!file||file.size>20*1024*1024||!/^image\/(jpeg|png|webp|avif|heic|heif)$/i.test(file.type))throw Error('photo');
  const url=URL.createObjectURL(file),img=new Image();
  let dialog,frame=0;
  try{
    img.src=url;
    await img.decode();
    const w=img.naturalWidth,h=img.naturalHeight,edge=Math.min(w,h);
    if(edge<20||w*h>52000000||(!feed.hidden&&$('tlIdentity').hidden)||openLesson.layer())throw Error('photo');
    const view=el('canvas'),head=el('div','dialog-header'),body=el('div','dialog-body');
    dialog=el('dialog');dialog.id='tlCrop';dialog.setAttribute('aria-labelledby','tlCropTitle');
    const title=el('h2','','ضبط الصورة');title.id='tlCropTitle';
    const reset=button('','توسيط','repeat',()=>{x=y=0;z=1;paint()});
    reset.id='tlCropReset';head.append(title,reset);
    const mask=el('div','tl-crop-mask');
    mask.dir='ltr';mask.append(view);
    view.width=view.height=Math.min(680,edge);
    view.tabIndex=0;view.setAttribute('aria-label','حرّك الصورة بالسحب أو بمفاتيح الأسهم');
    const ctx=view.getContext('2d',{alpha:false});
    const slider=el('input'),zoom=el('label','tl-crop-zoom'),level=el('output');
    Object.assign(slider,{type:'range',min:'1',max:'4',step:'0.01',value:'1',dir:'ltr',id:'tlCropZoom'});
    slider.setAttribute('aria-label','حجم الصورة');
    zoom.append('تقريب',slider,level);
    const foot=el('div','tl-crop-buttons');
    const cancel=button('','إلغاء',null,()=>dialog.close());
    const apply=button('','اعتماد الصورة','check',()=>dialog.close('ok'));
    cancel.id='tlCropCancel';apply.id='tlCropApply';foot.append(apply,cancel);
    body.append(mask,el('p','','اسحب لتغيير الموضع وقرّب بإصبعين'),zoom,foot);
    dialog.append(head,body);document.body.append(dialog);
    let x=0,y=0,z=1;
    const clamp=(v,n)=>Math.min(n,Math.max(-n,v));
    const draw=(context,size)=>{
      context.fillStyle='#fff';context.fillRect(0,0,size,size);
      const crop=edge/z;
      context.drawImage(img,(w-crop)/2-x*crop,(h-crop)/2-y*crop,crop,crop,0,0,size,size);
    };
    function paint(){
      x=clamp(x,(w*z/edge-1)/2);y=clamp(y,(h*z/edge-1)/2);
      slider.value=z;level.textContent=num(Math.round(z*100))+'٪';
      if(!frame)frame=requestAnimationFrame(()=>{frame=0;draw(ctx,view.width)});
    }
    function scale(amount,fromX=0,fromY=0,toX=fromX,toY=fromY){
      const next=Math.min(4,Math.max(1,z*amount));
      x=toX+(x-fromX)*next/z;y=toY+(y-fromY)*next/z;z=next;paint();
    }
    const contacts=new Map();
    function focal(){
      const [a,b=a]=contacts.values();
      return [(a.x+b.x)/2,(a.y+b.y)/2,Math.max(.025,Math.hypot(a.x-b.x,a.y-b.y))];
    }
    const point=e=>{
      const box=view.getBoundingClientRect();
      return {x:(e.clientX-box.left)/box.width-.5,y:(e.clientY-box.top)/box.height-.5};
    };
    // Pointer events own this small editing surface. Cancel native touch
    // scrolling here so a fling cannot consume the first subsequent tap
    // on Apply, Reset or Cancel in Android WebView.
    for(const type of ['touchstart','touchmove']){
      view.addEventListener(type,event=>{if(event.cancelable)event.preventDefault()},{passive:false});
    }
    view.onpointerdown=e=>{
      if(contacts.size>=2||e.button!==0)return;
      view.setPointerCapture(e.pointerId);contacts.set(e.pointerId,point(e));
    };
    view.onpointermove=e=>{
      if(!contacts.has(e.pointerId))return;
      const [a,b,d]=focal();contacts.set(e.pointerId,point(e));
      const [c,f,r]=focal();scale(r/d,a,b,c,f);
    };
    view.onlostpointercapture=view.onpointerup=view.onpointercancel=e=>contacts.delete(e.pointerId);
    view.onkeydown=e=>{
      const move={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
      if(!move)return;
      e.preventDefault();x+=move[0]*.04;y+=move[1]*.04;paint();
    };
    slider.oninput=()=>scale(Number(slider.value)/z);
    dialog.showModal();paint();
    await new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}));
    if(dialog.returnValue!=='ok')return null;
    // Export only cropped pixels. This drops file names, EXIF, GPS and hidden margins.
    const out=el('canvas');
    for(let size=Math.min(edge,maxSize);size>=20;size=Math.floor(size*.72)){
      out.width=out.height=size;
      const context=out.getContext('2d',{alpha:false});
      context.imageSmoothingQuality='high';draw(context,size);
      for(const quality of [.86,.68,.5]){
        const blob=await new Promise(resolve=>out.toBlob(resolve,'image/jpeg',quality));
        if(!blob||blob.size>maxBytes)continue;
        return await new Promise((resolve,reject)=>{
          const reader=new FileReader();
          reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('photo'));
          reader.readAsDataURL(blob);
        });
      }
    }
    throw Error('photo');
  }finally{
    cancelAnimationFrame(frame);dialog?.remove();img.removeAttribute('src');URL.revokeObjectURL(url);
  }
}

async function portraitPixels(cropped){
  const img=new Image();
  img.src=cropped;await img.decode();
  const cv=el('canvas');cv.width=cv.height=48;
  const ctx=cv.getContext('2d',{alpha:false});
  ctx.drawImage(img,0,0,48,48);
  const pixels=ctx.getImageData(0,0,48,48).data;
  let rgb='';
  for(let j=0;j<pixels.length;j+=4)rgb+=String.fromCharCode(pixels[j],pixels[j+1],pixels[j+2]);
  return btoa(rgb);
}
// A distinct owner key, unrelated to admission proofs. Only explicitly
// retrieved pixels reach the preview. No roster or public profile lookup.
async function portraitCommand(action,value=''){
  const owner=await classroomKeys.listener('tilawa.private-portrait.v1');
  const id='d18f0'+(await classroomKeys.digest('tariq/owner/1/'+owner.pub)).slice(5,32);
  return roomInbox.command(owner,action,id,value);
}
async function readPersonalPhoto(){
  const {portrait}=await portraitCommand('portrait-get');
  if(portrait!==''&&!(typeof portrait==='string'&&/^[A-Za-z0-9+/]{9216}$/.test(portrait)))throw Error('invalid');
  return portrait;
}
let portraitSaving=false;
async function savePersonalPhoto(value){
  if(portraitSaving)throw Error('busy');
  portraitSaving=true;
  try{
    await portraitCommand('portrait-set',value);
  }catch(error){
    if(['clock','offline','slow','invalid','forbidden','stale'].includes(error.message)||await readPersonalPhoto()!==value)throw error;
  }finally{portraitSaving=false}
  return true;
}

function clearDraftPhoto(){draftPhoto='';resetDraft?.()}
function channelPicture(badge,id,photo){
  if(!/^[a-f0-9]{64}$/.test(photo))return;
  const img=new Image();
  img.alt='';img.referrerPolicy='no-referrer';img.decoding='async';img.loading='lazy';
  img.className='tl-channel-photo';
  img.onerror=()=>img.remove();
  badge.append(img);
  img.src='https://sldthbnigivpsqixccah.supabase.co/functions/v1/tilawa-rooms?id='+id+'&photo='+photo;
}
async function changeChannelPhoto(id,data){
  if(!navigator.onLine||publishing.has(id))throw Error('busy');
  publishing.add(id);
  try{
    const [owner,expected]=await Promise.all([classroomKeys.find(id),data?classroomKeys.digest(data):null]);
    if(!owner||owner.listed!==true)throw Error('changed');
    let reply;
    try{reply=await roomInbox.command(owner,'photo',id,data)}
    catch(error){
      if(['clock','slow','invalid','forbidden','missing'].includes(error.message))throw error;
      reply=await roomInbox.command(owner,'profile',id);
    }
    if(reply.photo!==expected)throw Error('changed');
    stopCatalog();catalogChecked=Date.now();
    const record=publicRecord(id,owner.title,expected);
    publishedChannels=[record,...publishedChannels.filter(row=>row.id!==id)];
    return expected;
  }finally{publishing.delete(id)}
}
function channelPhotoControl(room){
  const wrap=el('div','tl-channel-pick'),avatar=el('span','tl-channel-preview');
  const input=el('input'),note=el('small'),label=el('span');
  Object.assign(input,{hidden:true,type:'file',accept:'image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif'});
  input.setAttribute('aria-label','ملف صورة القناة');
  if(!room){input.id='tlChannelImage';wrap.id='tlNewPhoto'}
  const select=button('tl-photo-pick','',null,()=>input.click());
  const clear=button('tl-photo-clear','حذف','close',()=>change(null));
  clear.setAttribute('aria-label','حذف صورة القناة');
  note.setAttribute('role','status');select.append(avatar,label);wrap.append(select,clear,note,input);
  let revision=room&&publishedChannels.find(item=>item.id===room.id)?.photo;
  let local='',generation=0;
  function preview(data){
    avatar.replaceChildren(icon('photo'));
    if(data){const image=new Image();image.alt='';image.src=data;image.className='tl-channel-photo';avatar.append(image)}
    else if(revision)channelPicture(avatar,room.id,revision);
    clear.hidden=!revision&&!data;
    label.textContent=clear.hidden?'صورة القناة (اختيارية)':'تغيير صورة القناة';
  }
  function reset(){
    generation++;local='';preview('');
    select.disabled=clear.disabled=false;note.textContent='';
  }
  reset();if(!room)resetDraft=reset;
  input.onchange=()=>{
    const file=input.files?.[0];input.value='';
    if(file)void change(file);
  };
  async function change(file){
    if(select.disabled||creatingChannel||openLesson.layer())return;
    if(room&&!file&&!confirm('حذف صورة القناة والعودة إلى الحرف الأول؟'))return;
    const ticket=++generation;
    select.disabled=clear.disabled=true;note.textContent=file?'جارٍ تجهيز الصورة…':'';
    let prepared=false;
    try{
      const data=file?await cropPortrait(file):'';
      if(ticket!==generation||!wrap.isConnected)return;
      if(data===null){note.textContent='';return}
      if(!room){
        local=draftPhoto=data;preview(data);note.textContent=data?'ستظهر عند النشر.':'يمكنك النشر دون صورة.';return;
      }
      prepared=true;preview(data);note.textContent='جارٍ الحفظ…';
      revision=await changeChannelPhoto(room.id,data);
      local=data;preview(data);note.textContent=data?'حُفظت الصورة.':'حُذفت الصورة.';
      if(!wrap.isConnected||wrap.closest('[hidden]'))message(note.textContent);
      catalogKey='';render();
    }catch{
      if(ticket!==generation)return;
      preview(local);
      note.textContent=prepared?'تعذّر تأكيد التغيير. تحقّق من الاتصال ثم حاول مجددًا.':'تعذّر تجهيز الصورة. اختر صورة أصغر من ٢٠ ميغابايت.';
      if(!wrap.isConnected)message(note.textContent);
    }finally{if(ticket===generation)select.disabled=clear.disabled=false}
  }
  return wrap;
}
