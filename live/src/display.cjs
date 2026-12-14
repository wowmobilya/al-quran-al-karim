// The teacher chooses the exercise. Only the selected reader sees it unless
// the teacher explicitly selects all students. Keep the six wire values.
module.exports=function display(source){
  function edit(from,to){
    if(source.split(from).length!==2)throw Error('Review display integration: '+from.slice(0,75));
    source=source.replace(from,()=>to);
  }
  edit('!snapshot.teacherView||allStudents||C===k||C===id','!snapshot.teacherView||allStudents||C===id');
  edit('reader!==C||C===k||!g.has(C)','reader!==C||!g.has(C)');
  edit('The teacher keeps a full, marked copy.','A teacher may also be the reader.');
  edit('let teacherMode=0,quickMode=4','let displayMode=0,teacherMode=0,quickMode=4');
  edit('return a&&o?.speaker!==o?.teacher?o?.people.find(person=>person.id===o.speaker):null;',
    'return a&&o?.connected?o.people.find(person=>person.id===o.speaker):null;');
  edit('return reader&&!o.allStudents?"مصحف "+reader.name:"مصاحف جميع الطلاب";',
    'return reader&&!o.allStudents?(reader.id===o.teacher?"مصحفك":"مصحف "+reader.name):"مصاحف جميع الطلاب";');
  edit('يبقى مصحفك كاملًا. اضغط على كلمة لتحديد موضع التلاوة.','اختر طريقة عرض النص للقارئ.');
  edit('note.textContent=reader?(scopeAll?"يشمل العرض جميع الطلاب.":"يتغيّر مصحف "+reader.name+" فقط. يبقى النص كاملًا للباقين."):"أنت القارئ. يشمل العرض جميع الطلاب.";',
    `note.textContent=scopeAll?"يشمل العرض جميع الطلاب. يبقى مصحفك كاملًا.":
        reader?.id===o?.teacher?"أنت القارئ. يتغيّر مصحفك وحده. يبقى النص كاملًا للطلاب.":
        reader?"يتغيّر مصحف "+reader.name+" فقط. يبقى النص كاملًا للباقين.":"اختر طريقة عرض النص للقارئ.";`);
  edit('e.dataset.studentView=String(a?0:active);',`displayMode=a&&(scopeAll||o?.teacher!==o?.speaker)?0:active;
      e.dataset.studentView=String(displayMode);`);
  edit('const hide=!a&&active===4;','const hide=displayMode===4;');
  edit('if(u)applyMasks();if(Pe){if(a||active!==1&&active!==4)Pe.setAttribute("aria-current","true");else Pe.removeAttribute("aria-current")}',
    'if(u)applyMasks();refreshMarker();');
  edit('const mode=a?0:teacherMode;','const mode=displayMode;');
  edit('const hide=mode===2&&span.blank||mode===3&&!read||mode===5&&read;',
    'const hide=mode===4||mode===2&&span.blank||mode===3&&!read||mode===5&&read;');
  edit('if(hide)span.setAttribute("aria-hidden","true");\n        else span.removeAttribute("aria-hidden");',
    `if(hide){
          // Remove the text from the selection and accessibility trees and
          // retain its advance in em, so pinch and reflow preserve the gap.
          const text=span.textContent;
          maskedText.set(span,text);
          const width=measure?.measureText(text).width/100||1.5;
          span.style.setProperty("--gap-width",width+"em");
          span.setAttribute("aria-hidden","true");
          span.textContent="\\u00a0";
        }else{
          span.textContent=maskedText.get(span);
          maskedText.delete(span);
          span.removeAttribute("aria-hidden");
          span.style.removeProperty("--gap-width");
        }`);
  edit('function markGaps(line){',`const maskedText=new WeakMap();
    const measure=document.createElement("canvas").getContext("2d");
    if(measure)measure.font='100px "Quran Uthmani",serif';
    function refreshMarker(){
      if(!Pe)return;
      const visible=displayMode!==1&&!Pe.classList.contains("ls-gap");
      Pe.classList.toggle("ls-word",visible);
      if(visible)Pe.setAttribute("aria-current","true");
      else Pe.removeAttribute("aria-current");
    }
    function markGaps(line){`);
  edit('Pe?.classList.add("ls-word");if(a||teacherMode!==1&&teacherMode!==4)Pe?.setAttribute("aria-current","true")',
    `if(displayMode===3||displayMode===5){
      const alternate=e===ne?ze.get(u.s+"-"+u.a):ne;
      if(alternate?.lsRef)markGaps(alternate);
    }
    refreshMarker()`);
  edit('quickMode=4;teacherMode=0;viewGroup.hidden','quickMode=4;displayMode=teacherMode=0;viewGroup.hidden');
  edit('أخفى المعلّم النص مؤقتًا','النص مخفي مؤقتًا');
  return source.replaceAll('مصحف الطلاب','عرض المصحف').replace('عرض المصحف على شاشات الطلاب','خيارات عرض المصحف')
    .replace('إخفاء النص عن الطلاب','إخفاء النص عن القارئ');
};
