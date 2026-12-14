'use strict';
// The pair fixture starts on Al-Fatiha 1:2, with word two selected.
const assert=require('node:assert/strict');
module.exports=async function testDisplay({h,s,waitForPage,noCapture}){
  const positions=[[1,2,3,4],[1,2,3,4],[2,3],[1,2],[],[3,4]];
  async function verify(p,mode,words=positions[mode]){
    await waitForPage(p,m=>lessonWorkspace.dataset.studentView===String(m),mode);
    const snapshot=await p.evaluate(()=>{
      const workspace=document.getElementById('lessonWorkspace');
      const page=workspace.querySelector('.ls-paper'),verse=workspace.querySelector('.lesson-verse p.ayah');
      const visible=line=>Array.from(line.querySelectorAll('[data-ls-word]:not(.ls-gap)'),n=>Number(n.dataset.lsWord));
      return {
        full:visible(page.querySelector('.ls-current')),compact:visible(verse),
        veil:!workspace.querySelector('.ls-veil').hidden,
        marked:workspace.querySelectorAll('.ls-word[aria-current=true]').length,
        leaked:Array.from(workspace.querySelectorAll('.ls-gap')).some(n=>n.textContent.trim()||
          n.getAttribute('aria-hidden')!=='true'||n.hasAttribute('aria-current')),
        hidden:[page,verse].every(n=>n.getAttribute('aria-hidden')==='true'&&n.tabIndex===-1)
      };
    });
    assert.deepEqual(snapshot.full,words,'Full page in mode '+mode);
    assert.deepEqual(snapshot.compact,words,'Compact verse in mode '+mode);
    assert.equal(snapshot.veil,mode===4);
    assert.equal(snapshot.hidden,mode===4);
    assert.equal(snapshot.leaked,false);
    assert.equal(snapshot.marked,mode!==1&&words.length&&mode!==5?1:0,'Word marker in mode '+mode);
  }
  async function select(mode){
    await h.tap('#lessonViewOptions');await h.tap('#lessonView'+mode);
    assert.equal(await h.getAttribute('#lessonView'+mode,'aria-pressed'),'true');
  }
  for(const mode of [1,2,3,4,5,0]){
    await select(mode);await verify(h,mode);await verify(s,0);
  }
  await select(2);await h.tap('#lessonFocus');
  await verify(h,2);await h.tap('#lessonFocus');
  await h.tap('#lessonViewOptions');await h.tap('#lessonViewAll');
  await verify(h,0);await verify(s,2);
  await h.tap('#lessonViewReader');await verify(h,2);await verify(s,0);
  await h.tap('#lessonView0');
  await s.tap('#lessonRaise');await h.tap('.ls-hand-accept');
  await s.waitForSelector('#lessonMic');
  if(await h.getAttribute('#lessonTracker','aria-pressed')==='true')await h.tap('#lessonTracker');
  await h.tap('.ls-current [data-ls-word="2"]');
  await waitForPage(s,()=>document.querySelector('.ls-current .ls-word')?.dataset.lsWord==='2');
  for(const mode of [1,2,3,4,5,0]){
    await select(mode);await verify(s,mode);await verify(h,0);
  }
  await select(3);await h.tap('.ls-current [data-ls-word="3"]');
  await waitForPage(s,()=>document.querySelector('.ls-current .ls-word')?.dataset.lsWord==='3');
  await verify(s,3,[1,2,3]);
  await h.tap('.ls-current [data-ls-word="2"]');
  await waitForPage(s,()=>document.querySelector('.ls-current .ls-word')?.dataset.lsWord==='2');
  await verify(s,3);
  await h.tap('#lessonTake');await s.waitForSelector('#lessonRaise');
  await verify(h,0);await verify(s,0);
  await noCapture(h);await noCapture(s);
  console.log('PASS six display modes / teacher and student reader / scope / hidden words / progress and handback');
};
