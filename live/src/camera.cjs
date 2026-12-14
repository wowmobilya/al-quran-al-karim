'use strict';
// The source-locked room shares its camera and isolation worker with the reader.
// Only the standalone app's catalogue, previews and image loading differ.
module.exports=function camera(source){
  function replace(start,until,text){
    const a=source.indexOf(start),b=source.indexOf(until,a+start.length);
    if(a<0||b<0||source.lastIndexOf(start)!==a)throw Error('Review camera integration '+start);
    source=source.slice(0,a)+text+source.slice(b);
  }
  replace('const {mode,photo,atlas,mosques}=getMode();','if(mode>=1&&mode<=6)',`const {mode,photo,scene}=getMode();
      if(mode===15&&photo){fill(out,photo);return}
      if(mode>=7&&mode<=14&&scene){out.drawImage(scene,0,0,w,h);return}
      `);
  replace('if(mode<7||mode>15||!atlas.naturalWidth)','    let next,stamp,smoothed=',`out.fillStyle="#0c504c";out.fillRect(0,0,w,h);
    }
`);
  replace('const names=["الأصلية","ضباب خفيف"', 'sizePanel.append(sceneBox);',`
    const names=["الأصلية","ضباب خفيف","ضباب بورتريه","ضباب كثيف","فسيفساء","خلفية رمادية","إضاءة هادئة","مكتبة النهار","مكتبة المساء","رواق اللؤلؤ","طراز عثماني","صحن الغروب","مكتبة الأندلس","مصلّى السكينة","رواق المساء","صورتي الخاصة"];
    names.forEach((name,j)=>scenes.add(new Option(name,String(j))));
    let scene=null;
    const gallery=el("details","ls-gallery"),tiles=el("div","ls-tiles");
    const galleryLabel=el("summary","","معاينة الخلفيات");
    const tip=el("small","ls-browse-note","اختر مشهدًا قبل تشغيل الكاميرا. اجعل الإضاءة أمامك واترك مسافة بينك وبين الحائط.");
    gallery.append(galleryLabel,tiles,tip);
    sceneBox.append(sceneTitle,scenes,photoButton,file,gallery,sceneState);
    const tileButtons=names.slice(7,15).map((title,index)=>{
      const btn=button("ls-tile",title,null,()=>chooseScene(index+7));
      const preview=el("span","ls-thumb");
      preview.setAttribute("aria-hidden","true");
      preview.style.backgroundPosition=(index%4*100/3)+"% "+(Math.floor(index/4)*100)+"%";
      btn.prepend(preview);tiles.append(btn);
      return btn;
    });
    gallery.addEventListener("toggle",()=>{
      galleryLabel.textContent=gallery.open?"إغلاق المعاينة":"معاينة الخلفيات";
      if(gallery.open)requestAnimationFrame(()=>{if(gallery.open)sizePanel.scrollTop=0});
    });
    // Keep one decoded image. Pre-render its softened background once per
    // camera aspect ratio, never blur the user's face or each incoming frame.
    let prepared=null;
    function sceneFrame(w,h){
      if(!scene||sceneMode<7||sceneMode>14)return null;
      if(prepared&&prepared.width===w&&prepared.height===h)return prepared;
      const plate=document.createElement("canvas");
      plate.width=w;plate.height=h;
      const ctx=plate.getContext("2d");
      const ratio=Math.max((w+10)/scene.width,(h+10)/scene.height);
      const width=scene.width*ratio,height=scene.height*ratio;
      if("filter" in ctx)ctx.filter="blur("+Math.min(1.5,w/630)+"px)";
      ctx.imageSmoothingQuality="high";
      ctx.drawImage(scene,(w-width)/2,(h-height)/2,width,height);
      prepared=plate;return plate;
    }
    `);
  replace('if(mode>=7&&mode!==16&&!(mode>16?mosques:atlas).naturalWidth)', 'const track=canTalk()&&s?.getVideoTracks()[0];',`let nextScene=null;
      if(mode>=7&&mode<=14){
        if(mode===sceneMode&&scene){scenes.value=String(sceneMode);describeScene();return}
        const request=sessionPicture;
        preparing=true;scenes.value=String(sceneMode);describeScene("جارٍ تجهيز المشهد…");
        nextScene=new Image();
        nextScene.src=new URL("./room-"+(mode-6)+".webp",location.href).href;
        try{await nextScene.decode()}catch{
          if(request===sessionPicture){preparing=false;describeScene("تعذّر تحميل المشهد. لم يتغيّر اختيارك.")}
          return;
        }
        if(request!==sessionPicture)return;
        preparing=false;
      }
      `);
  return source.replace('sceneMode!==16','sceneMode!==15')
    .replace('if(wasSize||f==="sizes")fitSize();','if(wasSize&&f!=="sizes")gallery.open=false;if(wasSize||f==="sizes")fitSize();')
    .replace('sceneMode===(index<9?index+7:index+8)','sceneMode===index+7')
    .replace('photo=null;sceneMode=0;', 'photo=null;scene=null;prepared=null;sceneMode=0;')
    .replace('sceneMode=mode;', 'scene=nextScene;prepared=null;sceneMode=mode;')
    .replace('idx===16&&!photo','idx===15&&!photo')
    .replace('await chooseScene(16);','await chooseScene(15);')
    .replace('const {mode,photo,scene}=getMode();','const {mode,photo,scene}=getMode(w,h);')
    .replace('()=>({mode:sceneMode,photo,atlas,mosques})','(w,h)=>({mode:sceneMode,photo,scene:sceneFrame(w,h)})');
};
