'use strict';
// Adapt only the pinned classroom engine. A cloud owner keeps a non-extractable
// key and access policy. Channel names and thumbnails live outside IndexedDB.
module.exports=function cloud(source){
  function edit(from,to){
    if(source.split(from).length!==2)throw Error('Review classroom adapter '+from.slice(0,70));
    source=source.replace(from,()=>to);
  }
  edit('async function create(name){',`const titles=new Map();
  const hydrate=row=>row?.cloud?{...row,title:titles.get(row.id)||''}:row;
  async function create(name,cloud=false,pendingDigest){`);
  edit('else if(update!==result)table.put(update);',`else if(update!==result){
              const row={...update};
              if(row.cloud){delete row.title;if(row.listed!=='pending')delete row.pendingDigest;}
              table.put(row);
            }`);
  edit("if(old)throw Error('exists');",`if(old)throw Error('exists');
      if(cloud){
        titles.set(id,title);
        return {id,cloud:true,title,pendingDigest,listed:'pending',blocked:[],allowed:[],updated:Date.now(),...identity,
          roomToken:hex(crypto.getRandomValues(new Uint8Array(32))),roomRegistered:false};
      }`);
  edit('return edit({...room,updated:Date.now()});','return edit({...hydrate(room),updated:Date.now()});');
  edit("find:id=>access('hosts',id),",`remember(id,title){if(title)titles.set(id,title);else titles.delete(id)},
    pending:async stamp=>hydrate((await access('hosts')).find(row=>row.cloud&&row.listed==='pending'&&row.pendingDigest===stamp)),
    find:async id=>hydrate(await access('hosts',id)),`);
  edit("list:async()=> (await access('hosts')).sort",`list:async(includePending=false)=>(await access('hosts')).filter(row=>includePending||!row.cloud||row.listed!=='pending').map(hydrate).sort`);
  edit('map(({id,title,blocked,allowed=[]})=>({id,title,blocked,allowed}))',
    'map(({id,title,blocked,allowed=[],listed=false,cloud=false})=>({id,title,blocked,allowed,listed,cloud}))');
  edit('try{rooms=await classroomKeys.list()}catch', 'try{rooms=(await classroomKeys.list()).filter(room=>room.title)}catch');
  edit('async function commit(fn,remove=false){','async function commit(fn,remove=false,rename=""){');
  edit('commit(old=>({...old,title:next}));','commit(old=>({...old,title:next}),false,next);');
  edit('await classroomKeys.update(room.id,fn);',`if(remove){
          if(!room.cloud&&!await beforeChannelChange(room,hint))return;
          if(publishing.has(room.id)){hint.textContent='انتظر اكتمال التعديل.';return}
          publishing.add(room.id);
          try{
            if(!await roomInbox.remove(room)){hint.textContent='تعذّر حذف طلبات القناة. تحقّق من الاتصال.';return}
            await classroomKeys.update(room.id,fn);
            forgetChannel(room.id);
          }finally{publishing.delete(room.id)}
        }else if(rename&&room.listed){
          if(rename!==room.title){
            try{await publishOwner(await classroomKeys.find(room.id),rename)}
            catch(error){hint.textContent=publishError(error);return}
          }
        }else await classroomKeys.update(room.id,fn);`);
  edit('manage.append(title,controls,send,share,qrDetails,notice,fallback);',`manage.append(title,controls);
    if(room.listed===true)manage.append(channelPhotoControl(room));
    manage.append(send,share,qrDetails,notice,fallback);`);
  edit('حذف «\'+room.title+\'» ومفتاح إدارتها من هذا الجهاز؟ لن تستطيع إعادة فتحها بهذه الدعوة.',
    'حذف «\'+room.title+\'» وطلبات الانضمام إليها نهائيًا؟ لن تعمل الدعوة بعد الحذف.');
  edit('admin=existing?await classroomKeys.find(existing):await classroomKeys.create(title);',
    'admin=existing?await classroomKeys.find(existing):await createPublishedChannel(title);');
  edit('}catch{\n    if(a===p&&h)Z("تعذّر فتح الحلقة المحفوظة. راجع بيانات التطبيق أو استخدم حلقة مؤقتة.");',
    '}catch(error){\n    if(a===p&&h)Z(existing?"تعذّر فتح القناة. حاول مجددًا.":publishError(error),false);');
  edit("اسم الحلقة المحفوظة","اسم القناة العامة");
  edit('اختياري · اتركه فارغًا لحلقة مؤقتة','اتركه فارغًا لحلقة خاصة مؤقتة');
  edit('shelf.input,B,i,U,u,shelf.box','shelf.input,channelPhotoControl(),B,i,U,u,shelf.box');
  edit('N();G();X();return ready}',`N();G();X();
    if(e)syncCreateLabel();
    return ready}`);
  edit('s.enterKeyHint="next";l.enterKeyHint="go";',`s.enterKeyHint="next";l.enterKeyHint="go";
  function syncCreateLabel(){
    const named=shelf.name.required||!!classroomKeys.clean(shelf.name.value);
    shelf.name.toggleAttribute('data-named',named);
    P.replaceChildren(icon('radio'),named?'نشر وبدء البث':'إنشاء حلقة خاصة');
  }
  shelf.name.addEventListener('input',syncCreateLabel);`);
  return source;
};
