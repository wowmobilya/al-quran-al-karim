// Within the standalone classroom, keep the measured word, the teacher's
// marker and the position sent to students aligned when the source changes.
module.exports=function handoff(source){
  function edit(from,to){
    if(source.split(from).length!==2)throw Error('Review reader handoff: '+from.slice(0,75));
    source=source.replace(from,()=>to);
  }
  // A recorded cue is an already-read word. Resume the live reader after
  // that word, even when xt() sees the same verse and needs no repaint.
  edit('if(job.last&&i?.reference(job.id,job.verse,job.last))xt(job.id,job.verse,job.last);',
    `if(job.last&&i?.reference(job.id,job.verse,job.last)){
        Ee.setReference(job.id,job.verse,true,job.last);
        xt(job.id,job.verse,job.last);
      }`);
  // A teacher's tap instead selects the FIRST word to read, matching
  // rehearsal. Stop the sample clock before publishing the correction.
  edit('function armReader(){',`function pointReader(ref,position){
    if(!ref||!a||!i||!o?.connected||o.reconnecting)return;
    if(activeExample)stopExample();
    if(!i.reference(ref.s,ref.a,position))return;
    xt(ref.s,ref.a,position);
    Ee.setReference(ref.s,ref.a,true,Math.max(0,position-1));
  }
  function armReader(){`);
  edit(`if(!ref||!i?.reference(ref.s,ref.a,word.position))return;
        xt(ref.s,ref.a,word.position);
        Ee.setReference(ref.s,ref.a,true,word.position);`, 'pointReader(ref,word.position);');
  // Backgrounding stops capture, verification and pending work as before.
  // Preserve the text cursor (including a tap's unconsumed first word).
  // A full room exit still uses reset, which forgets the reference too.
  edit('toggle:V,reset:O,button:n','toggle:V,pause:D,reset:O,button:n');
  edit('stopExample();It();Ee.reset();guestControl();','stopExample();It();Ee.pause();guestControl();');
  return source;
};
