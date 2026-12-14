// Controls share the app's 24-unit SVG sprite. A second ink density
// follows currentColor in dark, high contrast and selected states alike.
function installControlSymbols(){
  const sprite=$('i-book').parentNode;
  function path(d,shade=false){
    const item=document.createElementNS(sprite.namespaceURI,'path');
    item.setAttribute('d',d);
    if(shade){
      item.setAttribute('stroke','none');
      item.setAttribute('fill','currentColor');
      item.setAttribute('fill-opacity','var(--tl-ink,.15)');
    }
    return item;
  }
  function symbol(name,outline,shade){
    let target=$('i-'+name);
    if(!target){
      target=document.createElementNS(sprite.namespaceURI,'symbol');
      target.id='i-'+name;
      target.setAttribute('viewBox','0 0 24 24');
      sprite.append(target);
    }
    target.replaceChildren(...(shade?[path(shade,true)]:[]),path(outline));
  }
  const envelope='M5.5 4.5h13A3.5 3.5 0 0 1 22 8v8a3.5 3.5 0 0 1-3.5 3.5h-13A3.5 3.5 0 0 1 2 16V8a3.5 3.5 0 0 1 3.5-3.5Z';
  symbol('invite',envelope+'M3 6l7.4 6a2.6 2.6 0 0 0 3.2 0L21 6',envelope);
  const pages='M12 6Q8 3 2.5 4v15Q8 18 12 21q4-3 9.5-2V4Q16 3 12 6Z';
  symbol('book',pages+'M12 6v15M6 9l2.5.5m7 0L18 9','M12 6Q8 3 2.5 4v15Q8 18 12 21Z');
  const capsule='M8.5 6a3.5 3.5 0 0 1 7 0v5.5a3.5 3.5 0 0 1-7 0Z';
  symbol('mic',capsule+'M5 10.5v1a7 7 0 0 0 14 0v-1M12 18.5V22',capsule);
  const lens='M4 6h2l1.6-2h8.8L18 6h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z';
  symbol('photo',lens+'M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',lens);
  symbol('channel-add','M4 6a8.5 8.5 0 0 0 0 12M7 9a4.3 4.3 0 0 0 0 6M17 9a4.3 4.3 0 0 1 1.2 2M20 6a8.5 8.5 0 0 1 2 5M12 10a2 2 0 1 0 0 4 2 2 0 1 0 0-4ZM18 14v7M14.5 17.5h7');
  const copySheet='M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z';
  symbol('copy',copySheet+'M5 16a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2',copySheet);
  symbol('step-up','M12 20V4M5 11l7-7 7 7');
  symbol('step-down','M12 4v16M5 13l7 7 7-7');
  for(const name of ['bookmark','stage-camera','layers','search','headphones','stage-hand','star']){
    const face=$('i-'+name)?.querySelector('rect,circle,path[d$="z" i]');
    if(!face)continue;
    face.setAttribute('fill','currentColor');
    face.setAttribute('fill-opacity','var(--tl-ink,.15)');
  }
}
function emote(name){
  if(name!=='ok'&&name!=='gold'&&name!=='silver'){
    const glyph=icon(({saved:'bookmark',listen:'headphones',ready:'check',hand:'stage-hand'})[name]||name);
    glyph.classList.add('tl-emote');
    glyph.dataset.symbol=name;
    return glyph;
  }
  // Illustration and animation are confined to award feedback, never controls.
  const image=el('img','tl-emote');
  image.alt='';image.setAttribute('aria-hidden','true');image.draggable=false;
  image.width=image.height=24;image.src=emojiArt[name];image.dataset.symbol=name;
  return image;
}
let finishCheer;
function rewardEmote(host,medal){
  finishCheer?.();
  const image=emote(medal||'ok');
  host.prepend(image);
  if(medal||reduced()||document.hidden)return;
  image.src=emojiArt.cheer;
  const end=()=>{clearTimeout(timer);image.src=emojiArt.ok;finishCheer=null};
  const timer=setTimeout(end,1450);finishCheer=end;
}
function decorateControls(){
  const calm=$('tlCalm');
  function syncMotion(){
    document.body.classList.toggle('reduce-motion',calm.checked);
    if(reduced()){
      finishCheer?.();
      for(const animation of document.getAnimations?.()||[])animation.cancel();
    }
  }
  calm.checked=pref('motion')==='reduce';syncMotion();
  calm.onchange=()=>{storePref('motion',calm.checked?'reduce':'normal');syncMotion()};
  matchMedia('(prefers-reduced-motion:reduce)').addEventListener?.('change',syncMotion);
  document.addEventListener('visibilitychange',()=>{
    document.body.classList.toggle('tl-paused',document.hidden);
    if(document.hidden)finishCheer?.();
  });
  installControlSymbols();
  function setGlyph(node,key){
    const use=node?.querySelector('svg.icon use');
    if(use)use.setAttribute('href','#i-'+key);
    else node?.prepend(icon(key));
  }
  for(const [id,key] of Object.entries({tlJoin:'invite',tlTry:'mic',tlNewChannel:'channel-add',
    tlFollowing:'star',tlCheckStart:'mic'}))setGlyph($(id),key);
  setGlyph(one('.join-choose'),'photo');
  for(const [id,key] of [['tlAuto','radio'],['tlNight','moon'],['tlCalm','wave']]){
    const label=$(id).closest('label');
    label.prepend(icon(key));label.append($(id));
  }
  $('tlGuide').querySelector('summary').prepend(icon('book'));
  for(const [id,key] of [['tlPrev','step-up'],['tlNext','step-down']]){
    const arrow=$(id);
    if(!arrow.hasAttribute('aria-label'))arrow.setAttribute('aria-label',id==='tlPrev'?'الحلقة السابقة':'الحلقة التالية');
    arrow.replaceChildren(icon(key));
  }
  for(const svg of document.querySelectorAll('svg.icon')){
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('focusable','false');
  }
  const nightLabel=$('tlNight').closest('label');
  function phaseIcon(){setGlyph(nightLabel,night.checked?'moon':'sun')}
  night.addEventListener('change',phaseIcon);
  nightMedia.addEventListener?.('change',phaseIcon);phaseIcon();
  // Effect only on the small glyph, never a new target or an input delay.
  const inFlight=new WeakMap();
  document.addEventListener('click',e=>{
    if(reduced()||document.hidden)return;
    const button=e.target.closest?.('button,summary');
    if(!button||button.disabled||button.matches('.tl-word,.ls-word'))return;
    const glyph=Array.from(button.children).find(n=>n.matches('.icon,.tl-emote')&&n.getClientRects().length);
    if(!glyph?.animate)return;
    inFlight.get(glyph)?.cancel();
    const hand=button.id==='lessonRaise';
    const frames=hand?[{transform:'rotate(0deg)'},{transform:'rotate(-18deg)'},{transform:'rotate(12deg)'},{transform:'rotate(0deg)'}]:
      [{transform:'scale(.86)'},{transform:'translateY(-2px) scale(1.12)'},{transform:'none'}];
    inFlight.set(glyph,glyph.animate(frames,{duration:hand?480:260,easing:'cubic-bezier(.2,.7,.36,1)'}));
  });
}
