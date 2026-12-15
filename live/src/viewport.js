// The shell never magnifies. Custom touch handlers still receive the complete
// event stream for the mushaf, split grip and photo editor.
{
  const root=document.documentElement,vp=window.visualViewport;
  for(const type of ['gesturestart','gesturechange']){
    document.addEventListener(type,event=>{if(event.cancelable)event.preventDefault()},{passive:false});
  }
  // Android resize modes already shorten innerHeight. Only compensate the
  // remaining visual viewport overlap (floating/mobile keyboards).
  let frame=0;
  function fitKeyboard(){
    frame=0;
    const field=document.activeElement;
    const active=!!vp&&Math.abs(vp.scale-1)<.01&&innerHeight-vp.height>90&&
      field?.matches('textarea,input:not([type=range]):not([type=radio]):not([type=checkbox]),[contenteditable=true]');
    root.classList.toggle('tl-keyboard',!!active);
    if(active){
      root.style.setProperty('--tl-height',Math.round(vp.height)+'px');
      const rect=field.getBoundingClientRect();
      if(rect.bottom>vp.height+vp.offsetTop||rect.top<vp.offsetTop)
        field.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
    }else root.style.removeProperty('--tl-height');
  }
  function queueFit(){if(!frame)frame=requestAnimationFrame(fitKeyboard)}
  vp?.addEventListener('resize',queueFit);
  window.addEventListener('resize',queueFit);
  document.addEventListener('focusin',queueFit);
  document.addEventListener('focusout',queueFit);
}
