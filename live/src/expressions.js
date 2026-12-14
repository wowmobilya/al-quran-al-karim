// Emoji are decorative. Text and accessible names stay independent of images.
function emote(name){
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
  const decorate=(id,key)=>$(id)?.prepend(emote(key));
  for(const [id,key] of Object.entries({tlRead:'book',tlAll:'radio',tlChannels:'books',tlSaved:'saved',
    tlJoin:'invite',tlSearch:'search',tlTry:'mic',tlNewChannel:'radio',tlFollowing:'glow',
    lessonAsGuest:'listen',lessonAsHost:'radio',tlUpdates:'save'}))decorate(id,key);
  for(const [id,key] of [['tlAuto','radio'],['tlNight','moon'],['tlCalm','glow']]){
    const label=$(id).closest('label');
    label.prepend(emote(key));label.append($(id));
  }
  $('tlGuide').querySelector('summary').prepend(emote('book'));
  one('.join-choose')?.prepend(emote('photo'));
  const nightIcon=$('tlNight').closest('label').querySelector('img');
  function phaseIcon(){nightIcon.src=night.checked?emojiArt.moon:emojiArt.sun}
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
