'use strict';
// Change only local presentation. Keep each participant's existing button,
// video, audio, focus, role and hand state across switches.
module.exports=function seats(source){
  function edit(from,to){
    if(source.split(from).length!==2)throw Error('Review seat switch '+from);
    source=source.replace(from,()=>to);
  }
  const anchor='const soundPanel=el("section","ls-sound")';
  edit(anchor,`
    const seatSwitch=el("div","tl-seat-switch");
    seatSwitch.setAttribute("role","group");
    seatSwitch.setAttribute("aria-label","عرض المشاركين على جهازي");
    function setSeatView(mode,save){
      e.dataset.seatView=mode;
      for(const btn of seatSwitch.children){
        btn.setAttribute("aria-pressed",String(btn.dataset.view===mode));
      }
      if(save)storePref("seatView",mode);
    }
    for(const [mode,name,symbol] of [["circles","دوائر","people"],["grid","شبكة","grid"]]){
      const btn=button("tl-seat-view",name,symbol,()=>setSeatView(mode,true));
      btn.dataset.view=mode;
      seatSwitch.append(btn);
    }
    setSeatView(pref("seatView")==="grid"?"grid":"circles",false);
    sizePanel.append(seatSwitch);

  `+anchor);
  edit('["خط المصحف","دوائر الكاميرا"]','["خط المصحف","حجم المشاركين"]');
  edit('sizeValues[0]=100;sizeValues[1]=0;divider.reset();',
       'sizeValues[0]=100;sizeValues[1]=0;setSeatView("circles",true);divider.reset();');
  return source;
};
