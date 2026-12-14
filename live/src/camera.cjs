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
    const names=["الأصلية","ضباب خفيف","ضباب بورتريه","ضباب كثيف","فسيفساء","خلفية رمادية","إضاءة هادئة","مكتبة النهار","مكتبة المساء","مجلس اللؤلؤ","ركن الزيتون","مصلّى الفجر","رواق أزرق","فناء الياسمين","مكتب الغروب","صورتي الخاصة"];
    names.forEach((name,j)=>scenes.add(new Option(name,String(j))));
    let scene=null,loading=null,queued=0;
    const gallery=el("details","ls-gallery"),tiles=el("div","ls-tiles");
    const galleryLabel=el("summary","","معاينة الخلفيات");
    tiles.setAttribute("role","group");
    tiles.setAttribute("aria-label","صور خلفية الكاميرا");
    const previousTile=titled(button("tl-prev-scene",null,"left",()=>pageTiles(-1)),"الخلفيات السابقة");
    const nextTile=titled(button("tl-next-scene",null,"left",()=>pageTiles(1)),"الخلفيات التالية");
    gallery.append(galleryLabel,previousTile,nextTile,tiles);
    function pageTiles(dir){
      tiles.scrollBy({left:-dir*(tiles.clientWidth-1),behavior:reduced()?"instant":"smooth"});
    }
    function sceneEdges(){
      const max=tiles.scrollWidth-tiles.clientWidth,offset=Math.abs(tiles.scrollLeft);
      previousTile.hidden=nextTile.hidden=max<2;
      previousTile.disabled=offset<2;
      nextTile.disabled=offset>=max-2;
    }
    tiles.addEventListener("scroll",sceneEdges,{passive:true});
    if(window.ResizeObserver)new ResizeObserver(sceneEdges).observe(tiles);
    sceneBox.append(sceneTitle,scenes,photoButton,file,gallery,sceneState);
    const tileButtons=names.slice(7,15).map((title,index)=>{
      const mode=index+7;
      const btn=button("ls-tile",null,null,()=>{
        // A change of camera pipeline may already be underway. Remember
        // only the latest tap, without opening a new camera or microphone.
        if(scenes.disabled){queued=mode;markPending(mode);return}
        if(c){describeScene("انتظر انتهاء تبديل الكاميرا ثم أعد الاختيار.");return}
        chooseScene(mode);
      });
      const preview=el("span","ls-thumb");
      preview.setAttribute("aria-hidden","true");
      preview.style.backgroundPosition=(index%4*100/3)+"% "+(Math.floor(index/4)*100)+"%";
      const selected=el("span","tl-picked");selected.append(icon("check"));
      selected.setAttribute("aria-hidden","true");
      btn.append(preview,el("span","tl-scene-name",title),selected);tiles.append(btn);
      return btn;
    });
    gallery.addEventListener("toggle",()=>{
      galleryLabel.textContent=gallery.open?"إغلاق المعاينة":"معاينة الخلفيات";
      if(gallery.open)requestAnimationFrame(()=>{
        if(!gallery.open)return;
        sizePanel.scrollTop=0;
        revealTile(tileButtons[sceneMode-7]||tileButtons[0]);
        sceneEdges();
      });
    });
    function revealTile(item){
      const card=item.getBoundingClientRect(),view=tiles.getBoundingClientRect();
      if(card.left<view.left||card.right>view.right){
        tiles.scrollBy({left:card.left<view.left?card.left-view.left:card.right-view.right,behavior:"instant"});
      }
    }
    tiles.addEventListener("keydown",event=>{
      const j=tileButtons.indexOf(event.target);
      if(j<0||event.altKey||event.metaKey||event.ctrlKey)return;
      const columns=tileButtons[0].offsetLeft===tileButtons[1].offsetLeft?2:1;
      const k={Home:0,End:7,ArrowRight:j-columns,ArrowLeft:j+columns,
        ArrowDown:columns===2&&j%2===0?j+1:j,ArrowUp:columns===2&&j%2===1?j-1:j}[event.key];
      if(k===undefined||!tileButtons[k]||j===k)return;
      event.preventDefault();tileButtons[k].focus();revealTile(tileButtons[k]);
    });
    function markPending(mode){
      tileButtons.forEach((btn,index)=>{
        if(mode===index+7)btn.setAttribute("aria-busy","true");
        else btn.removeAttribute("aria-busy");
      });
    }
    function cancelScene(){
      if(loading){
        clearTimeout(loading.timeout);loading.img.removeAttribute("src");loading=null;
      }
      markPending(0);
    }
    // Keep one decoded image. Pre-render its softened background once per
    // camera aspect ratio, never blur the user's face or each incoming frame.
    const sceneFocus=[.79,.07,.27,.11,.77,.06,.31,.23];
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
      // Keep a bookshelf, arch or lamp in frame on portrait cameras.
      const offset=sceneFocus[sceneMode-7];
      ctx.drawImage(scene,-5+(w+10-width)*offset,(h-height)/2,width,height);
      prepared=plate;return plate;
    }
    `);
  replace('if(mode>=7&&mode!==16&&!(mode>16?mosques:atlas).naturalWidth)', 'const track=canTalk()&&s?.getVideoTracks()[0];',`let nextScene=null;
      if(mode>=7&&mode<=14){
        if(mode===sceneMode&&scene){scenes.value=String(sceneMode);describeScene();return}
        const request=sessionPicture;
        preparing=true;scenes.value=String(sceneMode);markPending(mode);
        describeScene("جارٍ تجهيز «"+names[mode]+"»…");
        nextScene=new Image();
        nextScene.decoding="async";
        loading={img:nextScene,timeout:setTimeout(()=>{
          if(request===sessionPicture)nextScene.removeAttribute("src");
        },12000)};
        nextScene.src=new URL("./room-"+(mode-6)+".webp",location.href).href;
        try{await nextScene.decode()}catch{
          if(request===sessionPicture){cancelScene();preparing=false;describeScene("تعذّر تحميل المشهد. ما زالت الخلفية السابقة مختارة.")}
          return;
        }
        if(request!==sessionPicture)return;
        clearTimeout(loading.timeout);loading=null;markPending(0);preparing=false;
      }
      `);
  replace('sceneState.textContent=message||(sceneMode?', '    describeScene();', `sceneState.textContent=message||(sceneMode?names[sceneMode]+" · قد تظهر أطراف من محيطك.":"بدء العزل أو إيقافه قد ينهي التسجيل الحالي.");
    }
`);
  return source.replace('sceneMode!==16','sceneMode!==15')
    .replace('++sessionPicture;preparing=false;gallery.open=false;', '++sessionPicture;cancelScene();queued=0;preparing=false;gallery.open=false;')
    .replace('++sessionPicture;preparing=false;\n      let nextScene=null;', '++sessionPicture;cancelScene();preparing=false;\n      let nextScene=null;')
    .replace('const seq=++sessionPicture;preparing=true;', 'const seq=++sessionPicture;cancelScene();preparing=true;')
    .replace('finally{if(cycle===sessionPicture)scenes.disabled=false}', `finally{
        if(cycle===sessionPicture){
          scenes.disabled=false;
          const last=queued;queued=0;markPending(0);
          if(last&&s===source&&!document.hidden&&!c)chooseScene(last);
        }
      }`)
    .replace('if(wasSize||f==="sizes")fitSize();','if(wasSize&&f!=="sizes")gallery.open=false;if(wasSize||f==="sizes")fitSize();')
    .replace('sceneMode===(index<9?index+7:index+8)','sceneMode===index+7')
    .replace('photo=null;sceneMode=0;', 'photo=null;scene=null;prepared=null;sceneMode=0;')
    .replace('sceneMode=mode;', 'scene=nextScene;prepared=null;sceneMode=mode;')
    .replace('idx===16&&!photo','idx===15&&!photo')
    .replace('await chooseScene(16);','await chooseScene(15);')
    .replace('const {mode,photo,scene}=getMode();','const {mode,photo,scene}=getMode(w,h);')
    .replace('()=>({mode:sceneMode,photo,atlas,mosques})','(w,h)=>({mode:sceneMode,photo,scene:sceneFrame(w,h)})');
};
