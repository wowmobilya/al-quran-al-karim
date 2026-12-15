'use strict';
// Run against the built release. Real IndexedDB and P-256, independent
// device profiles. No service worker, remote HTTP, signalling or live media.
const playwright=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const engine=process.argv[2]||'chromium';
assert(['chromium','webkit','firefox'].includes(engine));
const {createHash,webcrypto}=require('node:crypto');
const base='https://wowmobilya.github.io/al-quran-al-karim/live/';
const api='https://sldthbnigivpsqixccah.supabase.co/functions/v1/tilawa-';
const digest=text=>createHash('sha256').update(text).digest('hex');
const initial='قناة مصحف المدينة',renamed='تلاوة المساء',lost='حلقة الترتيل',rejected='حلقة الشبكة';
const portrait='قناة اختبار الصورة';
const names=[initial,renamed,lost,rejected,portrait];
const headers={'access-control-allow-origin':new URL(base).origin,
  'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'content-type'};

async function verify(data){
  const {id,issued,pub,sig,action,value}=data;
  assert.deepEqual(Object.keys(data).sort(),['action','id','issued','pub','sig',
    ...(['publish','register','request'].includes(action)?['teacher']:[]),'value']);
  assert(Number.isSafeInteger(issued)&&Math.abs(Date.now()-issued)<120000);
  assert.match(pub,/^04[a-f0-9]{128}$/);assert.match(sig,/^[a-f0-9]{128}$/);
  const role=action==='status'||action==='request'?'listener':'owner';
  if(role==='owner')assert.equal(id,'d18f0'+digest('tariq/owner/1/'+pub).slice(5,32));
  const proof='tilawa.rooms.v1|'+JSON.stringify([action,id,issued,value]);
  const key=await webcrypto.subtle.importKey('raw',Buffer.from(pub,'hex'),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  assert(await webcrypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,Buffer.from(sig,'hex'),
    Buffer.from('tariq/'+role+'/1/'+proof)));
}

async function wait(predicate,label){
  const until=Date.now()+7000;
  while(Date.now()<until){
    if(await predicate())return;
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  assert.fail('Timed out: '+label);
}
async function vault(p){
  return p.evaluate(async()=>{
    if(!(await indexedDB.databases()).some(v=>v.name==='tilawa.recurring.v1'))return [];
    const db=await new Promise((resolve,reject)=>{
      const r=indexedDB.open('tilawa.recurring.v1');r.onerror=()=>reject(r.error);r.onsuccess=()=>resolve(r.result);
    });
    try{
      const rows=await new Promise((resolve,reject)=>{
        const read=db.transaction('hosts').objectStore('hosts').getAll();
        read.onerror=()=>reject(read.error);read.onsuccess=()=>resolve(read.result);
      });
      return Promise.all(rows.map(async row=>{
        const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(row.roomToken));
        return {id:row.id,hasKey:row.key?.type==='private'&&!row.key.extractable,
          tokenDigest:Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')};
      }));
    }finally{db.close()}
  });
}

function jpeg(url){
  assert(/^data:image\/jpeg;base64,/.test(url),'only encoded JPEGs leave the editor');
  const data=Buffer.from(url.split(',')[1],'base64');
  assert(data.length>=32&&data.length<=32000);
  assert.equal(data.readUInt16BE(0),0xffd8);assert.equal(data.readUInt16BE(data.length-2),0xffd9);
  return data;
}
// Synthetic, deliberately asymmetric pixels. Check the selected area, not
// the encoded file, since JPEG encoders differ across rendering engines.
async function fixture(p){
  const png=await p.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=920;canvas.height=540;
    const context=canvas.getContext('2d');
    context.fillStyle='#c84332';context.fillRect(0,0,920,540);
    context.fillStyle='#16776e';context.fillRect(445,0,475,540);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  return {name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')};
}
async function crop(p,input,image){
  await p.setInputFiles(input,image);
  const view=p.locator('#tlCrop[open] canvas');
  await view.waitFor();
  return view;
}
async function center(view){
  return view.evaluate(async c=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const pixel=c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data;
    return pixel[0]-pixel[1];
  });
}
async function checkCrop(p,image){
  const view=await crop(p,'#tlChannelImage',image);
  assert(await center(view)<0,'initial center is teal');
  await p.tap('#tlCropCancel');
  await p.waitForSelector('#tlCrop',{state:'detached'});
  assert.equal(await p.locator('#tlNewPhoto img').count(),0);
  await crop(p,'#tlChannelImage',image);
  await view.press('ArrowRight');
  assert(await center(view)>0,'keyboard pan moves in the visual direction in RTL');
  await p.tap('#tlCropReset');
  await p.press('#tlCropZoom','End');
  assert.equal(await p.inputValue('#tlCropZoom'),'4');
  await view.press('ArrowRight');
  assert(await center(view)<0,'at 4x the same nudge moves fewer source pixels');
  await p.tap('#tlCropReset');
  assert.equal(await p.inputValue('#tlCropZoom'),'1');
  assert(await center(view)<0);
  const {x,y,width,height}=await view.boundingBox();
  if(engine==='chromium'){
    // Synthetic pointer events cannot reproduce native fling suppression.
    const cdp=await p.context().newCDPSession(p);
    const dispatch=(type,...offsets)=>cdp.send('Input.dispatchTouchEvent',{
      type,touchPoints:offsets.map((offset,i)=>({id:i+1,x:x+width*(.5+offset),y:y+height/2}))
    });
    try{
      await dispatch('touchStart',-.10,.10);
      for(let i=1;i<=9;i++)await dispatch('touchMove',-.10-i*.02,.10+i*.02);
      await dispatch('touchEnd');
      await p.waitForFunction(()=>Number(document.getElementById('tlCropZoom').value)>2);
      await dispatch('touchStart',-.26);
      for(let i=1;i<=10;i++)await dispatch('touchMove',-.26+i*.055);
      await dispatch('touchEnd');
      await p.tap('#tlCropReset');
      await p.waitForFunction(()=>document.getElementById('tlCropZoom').value==='1',null,{timeout:1800});
      assert(await center(view)<0,'one tap after a fast drag must reset the crop');
    }finally{await cdp.detach()}
  }
  await p.mouse.move(x+width*.5,y+height*.5);await p.mouse.down();
  await p.mouse.move(x+width*.78,y+height*.5,{steps:6});await p.mouse.up();
  assert(await center(view)>0,'drag moves red pixels into the crop');
  await p.tap('#tlCropApply');
  const preview=p.locator('#tlNewPhoto img');
  await preview.waitFor();
  const red=await preview.evaluate(async img=>{
    await img.decode();
    const ctx=document.createElement('canvas').getContext('2d');
    ctx.drawImage(img,0,0,64,64);
    return ctx.getImageData(32,32,1,1).data[0];
  });
  assert(red>150,'export reflects the pan');
  return digest(await preview.getAttribute('src'));
}
async function picture(p,selector,revision){
  const img=p.locator(selector+' img.tl-channel-photo');
  await img.waitFor();
  assert.equal(await img.getAttribute('loading'),'lazy');
  assert.equal(await img.getAttribute('referrerpolicy'),'no-referrer');
  assert((await img.getAttribute('src')).endsWith('&photo='+revision));
  await img.scrollIntoViewIfNeeded();
  const size=await img.evaluate(async node=>{await node.decode();return [node.naturalWidth,node.naturalHeight]});
  assert.deepEqual(size,[384,384]);
}

(async()=>{
  const browser=await playwright[engine].launch();
  const rows=new Map(),profiles=new Map(),calls=[],errors=[];
  let mode='ok',release,gate;
  const count=(action,device)=>calls.filter(c=>c.action===action&&(!device||device===c.device)).length;
  async function route(r,device){
    const req=r.request(),url=req.url();
    // WebKit also intercepts local object URLs used to decode the input.
    if(url.startsWith('blob:'+new URL(base).origin+'/'))return r.continue();
    // Model the background update check even on slow runners. Do not abort a real fixture request.
    if(r.request().url()===base+'version.json?build='+require('./version.json').build)
      return r.fulfill({json:require('./version.json')});
    const file=url.slice(base.length);
    if(url.startsWith(base)&&['quran.html','icon-192.png','icon-512.png'].includes(file))
      return r.fulfill({path:path.join(__dirname,file)});
    if(url.startsWith(api+'rooms?')){
      const params=new URL(url).searchParams,id=params.get('id'),revision=params.get('photo');
      assert.equal(req.method(),'GET');assert.equal(req.resourceType(),'image');
      assert.deepEqual([...params.keys()],['id','photo']);
      assert(!req.headers().referer&&!req.headers().authorization);
      calls.push({action:'jpeg',device,id,revision});
      const profile=profiles.get(id);
      if(!profile?.image||revision!==profile.photo)return r.fulfill({status:404,headers});
      return r.fulfill({headers,contentType:'image/jpeg',body:jpeg(profile.image)});
    }
    const directory=url===api+'directory';
    if(!directory&&url!==api+'rooms')return r.abort();
    if(req.method()==='OPTIONS')return r.fulfill({status:204,headers});
    const respond=(json={status:'ok'},status=200)=>r.fulfill({headers,json,status});
    const failure=()=>respond({status:'unavailable'},503);
    if(req.method()==='GET'){
      assert(directory);
      calls.push({action:'read',device});
      const items=[...rows].sort(([a],[b])=>a.localeCompare(b)).map(([id,title])=>({id,title,photo:profiles.get(id).photo}));
      return respond({items,next:null});
    }
    assert.equal(req.method(),'POST');
    assert(!directory,'create, rename and delete must be atomic on the rooms endpoint');
    const data=req.postDataJSON();
    await verify(data);
    const {id,action,value}=data;
    calls.push({action,device,id});
    if(action==='publish'){
      const payload=JSON.parse(value);
      const [title,tokenDigest,image]=payload;
      assert.equal(payload.length,title===portrait?3:2);
      assert(names.includes(title));assert.match(tokenDigest,/^[a-f0-9]{64}$/);
      if(mode==='reject')return failure();
      if(mode==='hold')await (gate??=new Promise(resolve=>{release=resolve}));
      if(image)jpeg(image);
      const photo=image?digest(image):null;
      profiles.set(id,{title,tokenDigest,photo,image});rows.set(id,title);
      // Server accepted the signed mutation; only its response is lost.
      if(mode==='lost-response')return r.abort('connectionreset');
      return respond({status:'ok',photo});
    }
    if(action==='photo'){
      const profile=profiles.get(id);
      assert(profile&&rows.has(id));
      if(value)jpeg(value);
      if(mode==='photo-failed')return failure();
      profile.image=value;profile.photo=value?digest(value):null;
      if(mode==='lost-photo')return r.abort('connectionreset');
      return respond({status:'ok',photo:profile.photo});
    }
    if(action==='register'){
      assert.match(value,/^[a-f0-9]{64}$/);
      if(profiles.has(id))assert.equal(value,profiles.get(id).tokenDigest);
      return respond();
    }
    assert.equal(value,'');
    if(action==='profile'){
      const profile=profiles.get(id);
      return profile?respond({status:'ok',title:profile.title,photo:profile.photo}):respond({status:'missing'},404);
    }
    if(action==='status')return respond({status:'ok',state:'none'});
    assert.equal(action,'delete');
    if(mode==='delete-failed')return failure();
    profiles.delete(id);rows.delete(id);
    if(mode==='lost-delete')return r.abort('connectionreset');
    return respond();
  }
  async function page(device,offline=false){
    const p=await browser.newPage({viewport:{width:device==='student'?320:360,height:740},
      colorScheme:device==='author'?'dark':'light',
      hasTouch:true,locale:'ar',reducedMotion:'reduce',serviceWorkers:'block'});
    p.setDefaultTimeout(6500);
    p.on('pageerror',e=>errors.push(e.message));
    await p.exposeFunction('recordFailure',message=>errors.push(device+': '+message));
    await p.addInitScript(titles=>{
      window.confirm=()=>true;
      if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=()=>{window.recordFailure('capture');throw Error('unexpected capture')};
      // Check intermediate writes as well as the final persisted state.
      for(const [type,method] of [[IDBObjectStore,'add'],[IDBObjectStore,'put'],[Storage,'setItem']]){
        const original=type.prototype[method];
        type.prototype[method]=function(...args){
          if(type!==Storage||this===localStorage){
            const serialized=JSON.stringify(args,(_,item)=>{
              if(item instanceof Blob||item instanceof ArrayBuffer||ArrayBuffer.isView(item))
                window.recordFailure('binary persisted via '+type.name+'.'+method);
              return item;
            });
            if(titles.some(name=>serialized.includes(name))||/data:image\/|\/9j\/|iVBORw0KGgo/.test(serialized))
              window.recordFailure('persisted channel title or image via '+type.name+'.'+method);
          }
          return original.apply(this,args);
        };
      }
    },names);
    await p.routeWebSocket('**/*',ws=>{errors.push(device+': signalling before opt-in');ws.close()});
    await p.route('**/*',r=>route(r,device).catch(e=>{errors.push(e.message);return r.abort().catch(()=>{})}));
    const listener=['student','reader'].includes(device);
    await require('./account-fixture.cjs')(p,listener?'student':'teacher');
    // Firefox blocks even intercepted navigation in offline mode. Start
    // its local fixture with navigator offline and disconnect before taps.
    if(offline&&engine==='firefox')await p.addInitScript(()=>Object.defineProperty(navigator,'onLine',{value:false}));
    else if(offline)await p.context().setOffline(true);
    await p.goto(base+'quran.html#channels');await p.waitForSelector('#tlCatalog');
    if(!offline&&!listener)await p.waitForSelector('#tlNewChannel');
    if(offline&&engine==='firefox')await p.context().setOffline(true);
    return p;
  }
  async function draft(p,title){
    await p.tap('#tlNewChannel');
    await p.fill('#lessonRoomName',title);
    assert(await p.isVisible('#tlSaveChannel'));assert(await p.isVisible('#lessonStart'));
  }
  const own=(p,title)=>p.locator('#tlList .tl-owner').filter({hasText:title});
  async function edit(p,title){
    await own(p,title).locator('.tl-manage').tap();
    if(!await p.isVisible('.room-delete'))await p.tap('.room-config');
  }
  const confirmed=async(p,title)=>{
    await own(p,title).waitFor();
    const id=await own(p,title).getAttribute('data-room');
    assert.equal(rows.get(id),title);
    const saved=(await vault(p)).find(row=>row.id===id);
    assert(saved?.hasKey,'non-exportable owner key must survive');
    assert.equal(saved.tokenDigest,profiles.get(id).tokenDigest,'server must receive the token digest');
    return id;
  };

  try{
    const offline=await page('offline',true);
    for(const selector of ['#tlNewChannel','#tlHost','#tlMine'])assert(await offline.isHidden(selector));
    await offline.locator('#tlNewChannel').evaluate(b=>b.click());
    assert(await offline.isHidden('#lessonRoomName'),'no offline host form via a stale tap');
    assert.deepEqual(await vault(offline),[]);
    assert.equal(calls.length,0);await offline.close();

    const owner=await page('teacher');
    await wait(()=>count('read','teacher')>0,'automatic directory read');
    await draft(owner,initial);
    mode='hold';
    await owner.locator('#tlSaveChannel').evaluate(button=>{
      button.click();
      button.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
    });
    await wait(()=>release,'signed publish');
    await owner.waitForTimeout(125);
    assert.equal(count('publish'),1,'two taps must share one creation');
    assert.equal(rows.size,0);
    assert.equal(await own(owner,initial).count(),0,'wait for confirmation before listing');
    mode='ok';release();release=null;
    const id=await confirmed(owner,initial);
    assert.equal(count('publish'),1);
    assert.equal((await vault(owner)).length,1);
    await owner.reload();assert.equal(await confirmed(owner,initial),id);

    const student=await page('student');
    await student.waitForSelector('#tlList .tlAsk');
    assert(await student.isHidden('#tlNewChannel'));
    assert(count('read','student')>0);
    assert.equal(await student.locator('#tlList .tl-watch,.tlListing').count(),0);
    assert.equal(await student.locator('#tlList h2').textContent(),initial);
    await student.tap('#tlList .tlAsk');
    await student.waitForSelector('#tlAskSubmit:enabled');
    assert.equal(count('status','student'),1);
    await student.keyboard.press('Escape');
    await student.tap('#tlOnAir');
    assert.equal(await student.locator('#tlList h2').count(),0);

    await edit(owner,initial);
    await owner.fill('.room-edit input:not([readonly]):not([type=file])',renamed);
    await owner.tap('.room-save');
    await wait(()=>rows.get(id)===renamed,'signed rename');
    await owner.locator('.room-open bdi',{hasText:renamed}).waitFor();
    assert.equal(count('publish'),2);
    assert.equal(rows.size,1);
    await student.reload();await student.locator('#tlList h2',{hasText:renamed}).waitFor();
    assert.equal(await student.locator('#tlList .tlAsk').count(),1);

    if(!await owner.isVisible('.room-delete'))await owner.tap('.room-config');
    const retained=await vault(owner);
    assert.equal(retained.length,1);assert.equal(retained[0].id,id);
    mode='delete-failed';await owner.tap('.room-delete');
    await wait(()=>count('delete')===1,'attempt atomic deletion');
    await owner.getByText(/تعذّر حذف/).first().waitFor();
    assert.equal(rows.get(id),renamed);assert.equal(profiles.get(id).title,renamed);
    assert.deepEqual(await vault(owner),retained);
    mode='ok';await owner.tap('.room-delete');
    await wait(async()=>!(await vault(owner)).length,'remove key after deletion');
    assert.equal(count('delete'),2);assert(!rows.has(id)&&!profiles.has(id));
    await owner.close();await student.close();

    mode='lost-response';
    const recovery=await page('recovery');
    await draft(recovery,lost);await recovery.tap('#tlSaveChannel');
    const recovered=await confirmed(recovery,lost);
    assert(count('profile','recovery')>0,'reconcile lost response before retrying');
    mode='ok';await recovery.reload();assert.equal(await confirmed(recovery,lost),recovered);
    assert.equal(count('publish','recovery'),1);assert.equal(rows.size,1);
    assert.equal((await vault(recovery)).length,1);

    const failure=await page('failure');
    mode='reject';await draft(failure,rejected);await failure.tap('#tlSaveChannel');
    await wait(()=>count('publish','failure')>0,'publication attempted');
    await failure.waitForSelector('#tlSaveChannel:enabled');
    assert.equal(await failure.inputValue('#lessonRoomName'),rejected,'allow correction or retry');
    assert.equal(rows.size,1);assert.equal(profiles.size,1);
    // The failed form stays on #live. A reload there returns to the feed,
    // so reopen the channels tab just as a user would after restarting.
    await failure.reload();await failure.tap('#tlChannels');
    await failure.locator('#tlList h2',{hasText:lost}).waitFor();
    assert.equal(await failure.locator('#tlList .tl-owner').count(),0);
    assert.equal(count('publish','failure'),1);

    mode='lost-delete';
    await edit(recovery,lost);
    const reads=count('profile','recovery');
    await recovery.tap('.room-delete');
    await wait(async()=>!(await vault(recovery)).length,'reconcile lost deletion response');
    assert(count('profile','recovery')>reads);
    assert.equal(count('delete','recovery'),1);
    assert.equal(rows.size,0);assert.equal(profiles.size,0);
    await failure.close();await recovery.close();

    mode='ok';
    const author=await page('author'),image=await fixture(author);
    await draft(author,portrait);
    const first=await checkCrop(author,image);
    assert.equal(count('publish','author')+count('photo','author'),0);
    await author.tap('#tlSaveChannel');
    const channel=await confirmed(author,portrait),profile=profiles.get(channel);
    assert.equal(profile.photo,first);
    await picture(author,'#tlList .tl-owner',first);
    const reader=await page('reader');
    await picture(reader,'#tlList',first);
    assert(count('jpeg','reader')>=1);
    assert.equal(await reader.locator('#tlList .tlAsk').count(),1);
    await edit(author,portrait);
    const picker='.room-edit .tl-channel-pick',file=picker+' input[type=file]';
    await picture(author,picker,first);
    await crop(author,file,image);await author.tap('#tlCropCancel');
    await author.waitForSelector(picker+' .tl-photo-pick:enabled');
    assert.equal(count('photo','author'),0);
    await picture(author,picker,first);

    mode='photo-failed';
    await crop(author,file,image);await author.tap('#tlCropApply');
    await author.locator(picker+' small',{hasText:'تعذّر'}).waitFor();
    assert.equal(count('photo','author'),1);assert.equal(profile.photo,first);
    await picture(author,picker,first);

    mode='lost-photo';
    const before=count('profile','author');
    await crop(author,file,image);await author.tap('#tlCropApply');
    await author.locator(picker+' small',{hasText:'حُفظت'}).waitFor();
    assert(count('profile','author')>before,'check remote revision after lost response');
    assert.equal(count('photo','author'),2);
    assert.notEqual(profile.photo,first);
    await reader.reload();await picture(reader,'#tlList',profile.photo);

    mode='ok';
    await author.tap(picker+' .tl-photo-clear');
    await author.locator(picker+' small',{hasText:'حُذفت'}).waitFor();
    assert.equal(profile.photo,null);assert.equal(count('photo','author'),3);
    assert.equal(await author.locator(picker+' img').count(),0);
    assert(!await author.isVisible(picker+' .tl-photo-clear'));
    await reader.reload();await reader.waitForSelector('#tlList .tlAsk');
    assert.equal(await reader.locator('#tlList img').count(),0);
    assert.equal(await reader.locator('#tlList h2').textContent(),portrait);
    assert.deepEqual(errors,[]);
    console.log('PASS',engine,'signed channel publish/rename, automatic discovery, join request without broadcast, reload, no persisted titles or images, duplicate taps, lost response reconciliation, offline and failure handling, safe deletion, crop/cancel/pan/zoom, lazy JPEG, photo change/recovery/removal');
  }catch(error){
    if(errors.length)console.error(errors);
    throw error;
  }finally{release?.();await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
