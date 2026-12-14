'use strict';
const assert=require('node:assert/strict');
module.exports=async function seats({h,s,noCapture}){
  for(const page of [h,s]){
    const panel=page.locator('.tl-seat-switch');
    await page.tap('#lessonSizes');
    assert.equal(await panel.locator('button').count(),2);
    assert.equal(await panel.locator('[aria-pressed=true]').getAttribute('data-view'),'circles');
    const grid=panel.locator('[data-view=grid]');
    if(page===h)await grid.tap();else await grid.press('Enter');
    assert.equal(await grid.getAttribute('aria-pressed'),'true');
    assert.equal(await page.evaluate(()=>localStorage.getItem('tilawa.live.seatView')),'grid');
    await page.tap('#lessonBack');
    const check=async()=>assert(await page.evaluate(()=>{
      const seats=[...document.querySelectorAll('.ls-peers .ls-peer')];
      if(seats.length!==2)return false;
      const [a,b]=seats.map(el=>el.getBoundingClientRect());
      return a.width*a.height>b.width*b.height && seats.every(el=>{
        const r=el.getBoundingClientRect(),f=el.querySelector('.ls-face').getBoundingClientRect();
        return r.width>=44&&r.height>=44&&Math.abs(r.width-f.width)<2&&Math.abs(r.height-f.height)<2&&
          el.querySelector('bdi').offsetHeight>0&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      });
    }),'Reader and student tiles must be distinct and tappable');
    await check();
    if(page===h){
      await page.tap('.ls-peers .is-reader');
      await check();
      await page.tap('.ls-peers .is-reader');
    }
    await page.tap('#lessonClean');
    await check();
    await page.tap('#lessonClean');
    await page.tap('#lessonSizes');
    await panel.locator('[data-view=circles]').tap();
    await page.tap('#lessonBack');
    assert.equal(await page.getAttribute('#lessonWorkspace','data-seat-view'),'circles');
    await noCapture(page);
  }
  console.log('PASS local circles and grid / teacher and student / touch, keyboard, video focus and clean mode');
};
