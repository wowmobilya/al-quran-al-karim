'use strict';
// Called by test.cjs after a student has joined via a private room invite.
const assert=require('node:assert/strict');
module.exports=async function testRewards({h,s,client,invite,waitForPage}){
  const other=await client({width:320,height:620,hash:invite.hash,reduced:true,role:'student',name:'نور'});
  try{
    await other.fill('#lessonName','نور');
    await other.tap('#lessonJoin');
    await h.tap('.join-yes');
    await other.waitForSelector('#lessonRaise');
    const row=h.locator('.lesson-person').filter({hasText:'ليث'});
    const add=row.locator('[data-cheer="1"]'),undo=row.locator('[data-cheer="-1"]');
    const silver=row.locator('[data-award="silver"]'),gold=row.locator('[data-award="gold"]');
    for(const p of [h,s,other])await p.tap('#lessonMembers');
    for(const p of [s,other]){
      assert.equal(await p.locator('[data-cheer],[data-award]').count(),0);
      assert.equal(await p.locator('.tl-score').count(),1);
    }
    await row.waitFor();
    assert.equal(await undo.getAttribute('aria-disabled'),'true');
    const check=async value=>{
      assert.equal(await row.locator('.tl-score').getAttribute('data-points'),String(value));
      await waitForPage(s,n=>document.querySelector('.tl-score')?.dataset.points===String(n),value);
      assert.equal(await other.locator('.tl-score').getAttribute('data-points'),'0');
      assert.equal(await other.locator('.lesson-person').filter({hasText:'ليث'}).locator('.tl-score').count(),0);
    };
    await add.tap();await add.tap();await check(2);
    await silver.tap();await check(5);
    await other.waitForSelector('.ls-peer .ls-medal[data-medal="silver"]',{state:'attached'});
    assert.equal(await s.locator('.tl-score').getAttribute('data-level'),'مجتهد');
    await gold.tap();await check(7);
    await other.waitForSelector('.ls-peer .ls-medal[data-medal="gold"]',{state:'attached'});
    await gold.tap();await check(2);
    await undo.tap();await undo.tap();await check(0);
    assert.equal(await undo.getAttribute('aria-disabled'),'true');
    for(const p of [h,s,other])await p.tap('#lessonBack');
    await other.tap('#lessonExit');await other.tap('#lessonLeaveConfirm');
    await other.waitForSelector('#tlFeed');
    await waitForPage(h,()=>document.querySelectorAll('.lesson-person').length===2);
    console.log('PASS teacher-only rewards, score isolation, medal replacement, removal, levels and undo');
  }finally{await other.close()}
};
