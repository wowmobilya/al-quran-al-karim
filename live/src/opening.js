// Shared, local artwork. The title is outlined in Amiri Quran. The printed
// spread is a crop of the approved emblem, never rotated or mirrored.
function openMushaf(portal,nativeShell=false){
  const root=document.documentElement;
  const media=matchMedia('(prefers-reduced-motion: reduce)');
  const still=()=>media.matches||root.classList.contains('paused')||document.body.classList.contains('reduce-motion');
  const find=()=>document.querySelector(portal?'.mascot img':'#tlRail .tl-slide:first-child .tl-art img');
  const source=find();
  if(!source||still()||document.hidden||window.scrollY>20)return;
  let scene,observer,frame,timeout,dead=false,visible=!nativeShell;
  const events=['pointerdown','touchstart','keydown','wheel','pagehide','resize','orientationchange','visibilitychange','tilawa-still','tariq-open-updates'];
  const cover=new Image();
  function end(){
    if(dead)return;
    dead=true;
    clearTimeout(timeout);
    cancelAnimationFrame(frame);
    for(const key of events)window.removeEventListener(key,end,true);
    window.removeEventListener('tilawa-visible',ready);
    media.removeListener(end);
    observer?.disconnect();
    scene?.remove();
    root.classList.remove('tl-arrival','tl-arriving');
  }
  function ready(){
    visible=true;
    if(dead||scene||!source.complete||!cover.complete)return;
    const target=find();
    if(!source.naturalWidth||!cover.naturalWidth||still()||!target||!target.getClientRects().length)return end();
    const rect=target.parentElement.getBoundingClientRect();
    if(!rect.width||rect.top<0||rect.bottom>innerHeight+1)return end();
    scene=document.createElement('div');
    scene.className='tl-book-scene';
    scene.setAttribute('aria-hidden','true');
    scene.setAttribute('inert','');
    const paper=document.createElement('canvas');
    const light=document.createElement('div'),aura=document.createElement('div');
    light.className='tl-rays';aura.className='tl-aura';
    scene.append(light,aura,paper);
    const ctx=paper.getContext('2d');
    if(!ctx)return end();
    let closedDrawn=false;
    function align(){
      const node=find();
      if(!node||!node.getClientRects().length)return end();
      const box=node.parentElement.getBoundingClientRect(),size=box.width*(portal?1:1.03);
      scene.style.width=size+'px';
      scene.style.left=box.left+(box.width-size)/2+'px';
      const top=box.top+(box.height-size)/2;
      scene.style.top=top+'px';
      const header=document.querySelector(portal?'header':'.tl-head');
      const margin=(header?.getBoundingClientRect().bottom||0)-top;
      scene.style.clipPath='inset('+Math.min(0,margin)+'px -100% -100%)';
      const pixels=Math.min(nativeShell?640:960,Math.ceil(size*Math.max(2,devicePixelRatio)));
      if(paper.width!==pixels){paper.width=paper.height=pixels;closedDrawn=false}
    }
    align();
    if(dead)return;
    document.body.append(scene);
    root.classList.add('tl-arriving');
    clearTimeout(timeout);
    timeout=setTimeout(end,3840);
    if(!portal){
      observer=new MutationObserver(align);
      observer.observe(document.getElementById('tlRail'),{childList:true});
    }
    // Integrate a bend along the width of each sheet. The free edge lags
    // the spine, with depth changing perspective, illumination and shadow.
    const pi=Math.PI;
    const step=(v,a,b)=>{const t=Math.max(0,Math.min(1,(v-a)/(b-a)));return t*t*(3-2*t)};
    function leaf(tone,angle,board=false){
      const back=angle>pi/2,curve=board?0:Math.sin(angle);
      const top=[],bottom=[];
      let x=0,z=0;
      for(let j=0;j<=16;j++){
        const u=j/16;
        if(j){
          const tangent=angle+curve*(.53-u)*1.06;
          x-=Math.cos(tangent)*(board?10.1:9.6);
          z+=Math.sin(tangent)*(board?10.1:9.6);
        }
        const k=805/(805-z),arch=Math.sin(pi*u);
        top.push([x*k,(-85-arch*(board?0:17)-u*7)*k]);
        bottom.push([x*k,(111-arch*(board?0:14)-u*9)*k]);
      }
      ctx.beginPath();
      for(const pt of top)ctx.lineTo(pt[0],pt[1]);
      for(let j=16;j>=0;j--)ctx.lineTo(bottom[j][0],bottom[j][1]);
      ctx.closePath();
      const edge=top[16][0],gradient=ctx.createLinearGradient(0,0,edge||1,0);
      gradient.addColorStop(0,board?'#043f39':'#cab999');
      gradient.addColorStop(.23,board?'#197266':tone);
      gradient.addColorStop(.71,board?'#05524a':'#fffef9');
      gradient.addColorStop(1,board?'#073834':'#cfbe9d');
      ctx.fillStyle=gradient;
      ctx.fill();
      ctx.strokeStyle=board?'#02423b':'#bba889';
      ctx.lineWidth=board?3:1;
      ctx.stroke();
      if(!board&&Math.abs(edge)>46){
        ctx.beginPath();
        for(const line of [top,bottom]){
          for(let j=2;j<=14;j++){
            const px=line[j][0],py=line[j][1]+(line===top?9:-9);
            if(j===2)ctx.moveTo(px,py);else ctx.lineTo(px,py);
          }
        }
        ctx.strokeStyle='#769a8b';ctx.lineWidth=.85;ctx.stroke();
      }
      if(back&&board){
        ctx.fillStyle='#d4ae65';ctx.fillRect(edge-4,top[16][1]+10,1,bottom[16][1]-top[16][1]-18);
      }
    }
    const ink=new Path2D('M94 350 L102 202 Q103 193 120 188 L126 176 Q205 158 256 200 Q305 159 387 176 L393 188 Q408 192 409 202 L417 354 Q417 363 410 363 Q293 351 267 371 L266 402 L255 391 L244 402 L244 370 Q219 352 99 363 Q93 362 94 350Z');
    let started;
    function draw(now){
      if(dead)return;
      // Keep the cover still in its texture during the CSS descent. The
      // main thread is then free for taps, layout and Android's first paint.
      if(started===undefined)started=now;
      const t=Math.min(1,Math.max(0,(now-started)/2980));
      if(t>=1||still())return end();
      if(t<=.394&&closedDrawn){frame=requestAnimationFrame(draw);return}
      closedDrawn=true;
      const turn=step(t,.394,.692),opened=step(t,.414,.706);
      const settle=step(t,.64,.84),zoom=1.46-.46*settle;
      const ratio=paper.width/512;
      ctx.setTransform(ratio,0,0,ratio,0,0);
      ctx.clearRect(0,0,512,512);
      ctx.translate(256+zoom*80*(1-opened),256);
      ctx.scale(zoom,zoom);
      ctx.globalAlpha=1-step(t,.931,.999);
      const cross=step(t,.717,.822);
      if(cross<1){
        ctx.save();
        ctx.globalAlpha*=1-cross;
        if(turn>0){
          leaf('',0,true);
          leaf('#fffbeb',0);
          if(turn>=.5)leaf('',pi*turn,true);
          // Pages that have turned rest beneath those still in flight.
          const fold=[0,1,2,3].map(i=>pi*step(t,.422+i*.029,.694+i*.03));
          for(const a of fold)if(a>=pi/2)leaf('#f7efd8',a);
          for(let i=fold.length-1;i>=0;i--)if(fold[i]<pi/2)leaf('#fdf8ef',fold[i]);
        }
        if(turn<.5){
          const rad=turn*pi,w=161*Math.cos(rad);
          const rise=11*Math.sin(rad);
          ctx.drawImage(cover,-w,-88-rise,w,202+rise*2);
        }
        ctx.restore();
      }
      if(cross>0){
        ctx.save();
        ctx.globalAlpha*=cross;
        ctx.translate(-256,-256);
        ctx.clip(ink);
        ctx.drawImage(source,0,0,512,512);
        ctx.restore();
      }
      frame=requestAnimationFrame(draw);
    }
    frame=requestAnimationFrame(draw);
  }
  for(const key of events)window.addEventListener(key,end,{capture:true,passive:true});
  media.addListener(end);
  root.classList.add('tl-arrival');
  timeout=setTimeout(end,2450);
  if(nativeShell)window.addEventListener('tilawa-visible',ready,{once:true});
  for(const img of [source,cover]){
    img.addEventListener('load',()=>{if(visible)ready()},{once:true});
    img.addEventListener('error',end,{once:true});
  }
  cover.src='data:image/svg+xml;base64,@@COVER@@';
  if(visible&&cover.complete&&source.complete)ready();
}
