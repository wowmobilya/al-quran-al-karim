'use strict';
// Called by live/test.cjs with a private teacher/student pair and fake devices.
const assert=require('node:assert/strict');
module.exports=async function compactRoom({h,s,waitForPage,noCapture}){
  const restore=s.viewportSize();
  await s.setViewportSize({width:320,height:590});
  for(const page of [h,s])await page.tap('#lessonClean');
  const request=s.locator('#lessonRaise'),approve=h.locator('.ls-hand-accept');
  await request.tap();
  await approve.waitFor();
  await s.locator('#lessonRaise[aria-pressed=true]:enabled').waitFor();
  for(const ctl of [request,approve]){
    assert(await ctl.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return r.height>=44&&r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&
        el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }),'Request or approval obscured');
  }
  for(const page of [h,s]){
    await waitForPage(page,()=>{
      const status=document.querySelector('.lesson-desk .sr-only[role=status]');
      return status.textContent&&status.offsetHeight===1&&lessonClean.getAttribute('aria-pressed')==='true';
    });
    await noCapture(page);
  }
  assert(await s.isHidden('.ls-hand-accept'));
  assert(await s.isHidden('#lessonMic'));
  await s.setViewportSize({width:640,height:320});
  await waitForPage(s,()=>{
    const paper=document.querySelector('.ls-paper').getBoundingClientRect();
    const peers=document.querySelector('.ls-peers').getBoundingClientRect();
    return lessonGrip.hidden&&paper.height>=140&&paper.right<=peers.left;
  });
  await request.press('Enter');
  await approve.waitFor({state:'hidden'});
  await s.locator('#lessonRaise[aria-pressed=false]:enabled').waitFor();
  for(const page of [h,s])await page.tap('#lessonClean');
  await s.setViewportSize(restore);
  console.log('PASS compact room, hand request, teacher approval target and keyboard cancellation');
};
