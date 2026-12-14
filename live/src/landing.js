function downloadCentre(translations,release){
  'use strict';
  const $=id=>document.getElementById(id),all=(q,el=document)=>[...el.querySelectorAll(q)];
  const html=document.documentElement,modal=document.querySelector('dialog');
  const url=new URL('?open=1',document.querySelector('link[rel=canonical]').href).href;
  const app='https://wowmobilya.github.io/al-quran-al-karim/live/';
  const smart=new URLSearchParams(location.search).get('open')==='1';
  const android=/\bAndroid\b/i.test(navigator.userAgent)||navigator.userAgentData?.platform==='Android';
  const roomHash=()=>/^#room=[a-f0-9]{32}$/i.test(location.hash)?location.hash.toLowerCase():'';
  const classroom=()=>app+'quran.html'+roomHash();
  // Only a validated invitation fragment can follow this fixed destination.
  // Replace the intermediary so Back cannot trigger a redirect loop.
  if(smart&&!android){location.replace(classroom());return}
  const langs=['ar','en','tr','fr','ru'],media=matchMedia('(prefers-reduced-motion: reduce)');
  const read=key=>{try{return localStorage.getItem('tilawa.download.'+key)}catch{return null}};
  const store=(key,v)=>{try{localStorage.setItem('tilawa.download.'+key,v)}catch{}};
  const t=(ar,en)=>html.lang==='ar'?ar:translations[en]?.[langs.indexOf(html.lang)-2]||en;
  const translated=all('[data-en]').map(node=>[node,node.textContent]);
  const paused=()=>html.classList.contains('paused')||media.matches;
  const create=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;return el};
  function label(el,text){el.setAttribute('aria-label',text)}

  // Never put a class invitation in the public link, share text or clipboard.
  function invite(){
    const hash=roomHash();
    for(const link of all('.open-link,#open'))link.href=classroom();
    $('open').lastElementChild.textContent=hash?t('فتح الدعوة','Open invite'):t('فتح الحلقات','Open app');
    guide();
  }
  window.addEventListener('hashchange',invite);
  const tabs=all('[role=tab]'),systems=$('systems');
  let selected=0;
  const steps=[
    [
      ['نزّل ملف التطبيق','Download','نزّل ملف APK من هذه الصفحة.','Download the APK from this page.'],
      ['ثبّت التطبيق','Install','افتح ملف APK من التنزيلات وأكّد التثبيت.','Open the APK from Downloads and confirm the installation.'],
      ['احتفظ ببياناتك','Keep your data','للتحديث، ثبّت النسخة الجديدة فوق الحالية.','For updates, install over the current version.']
    ],[
      ['افتح في سفاري','Open in Safari','افتح التطبيق من الزر بالأسفل.','Open the app using the button below.'],
      ['اضغط على مشاركة','Tap Share','اختر «إضافة إلى الشاشة الرئيسية» من قائمة المشاركة في سفاري.','Choose Add to Home Screen in Safari’s Share menu.'],
      ['أضف إلى الشاشة الرئيسية','Add to Home Screen','أكّد بالضغط على «إضافة»، ثم افتح التطبيق من الشاشة الرئيسية.','Confirm with Add and launch from your home screen.']
    ],[
      ['افتح التطبيق','Open the app','انضم إلى حلقة عبر الإنترنت أو اختر التسميع.','Join a class online or choose Practice.'],
      ['جهّز التسميع دون إنترنت','Prepare offline practice','نزّل حزمة الصوت من الإعدادات وانتظر تأكيد اكتمالها.','Download the voice package in Settings and wait for confirmation.'],
      ['ابدأ القراءة','Start reading','افتح المصحف وحدد كلمة للبدء. يمكنك التسميع الآن دون إنترنت.','Open the Quran and select a word. You can now practise offline.']
    ]
  ];
  function guide(){
    for(const [i,button] of [...systems.children].entries()){
      button.textContent=tabs[i].textContent;
      button.setAttribute('aria-pressed',String(i===selected));
    }
    $('help').querySelector('ol').replaceChildren(...steps[selected].map(([ar,en,arabic,english],index)=>{
      const li=create('li','');
      li.append(create('bdi','0'+(index+1)),create('strong',t(ar,en)),create('p',t(arabic,english)));
      return li;
    }));
    const source=$(tabs[selected].getAttribute('aria-controls')).querySelector('a');
    $('proceed').href=source.href;
    $('proceed').replaceChildren(source.querySelector('svg').cloneNode(true),source.querySelector('span').cloneNode(true));
    if(selected===0)$('proceed').download=source.download;
    else $('proceed').removeAttribute('download');
  }
  function activate(index){
    selected=index;
    tabs.forEach((tab,i)=>{
      tab.setAttribute('aria-selected',String(i===index));tab.tabIndex=i===index?0:-1;
      $(tab.getAttribute('aria-controls')).hidden=i!==index;
    });
    guide();
  }
  tabs.forEach((tab,i)=>{
    const button=create('button','');
    systems.append(button);
    button.onclick=tab.onclick=()=>activate(i);
    tab.onkeydown=e=>{
      const dir=html.dir==='rtl'?-1:1;
      const next={ArrowLeft:i-dir,ArrowRight:i+dir,Home:0,End:2}[e.key];
      if(next==null)return;
      e.preventDefault();activate((next+3)%3);tabs[selected].focus();
    };
  });
  const ios=/iPhone|iPod|iPad/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  activate(ios?1:0);
  for(const a of all('a[href^="#"]')){
    a.onclick=e=>{
      e.preventDefault();
      const target=$(a.hash.slice(1));
      target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:'start'});
    };
  }
  const features=all('.features button'),mascot=document.querySelector('.mascot');
  const messages=[
    ['اقرأ مع معلّمك في','Read together in a','حلقة مباشرة','live class','انضم بالصوت أو الفيديو. تظل الكاميرا مغلقة إلى أن تشغّلها.','Join by video or voice. Your camera stays off until you turn it on.'],
    ['تصفّح صفحات','Turn the pages of the','المصحف','Quran','انتقل إلى أيّ صفحة من ٦٠٤ صفحات، وكبّر بإصبعين، وعُد إلى آخر كلمة.','Go to any of the 604 pages. Pinch to zoom and resume at the last word.'],
    ['تدرّب على التلاوة','Practise at your','على مَهْلك','own pace','يختار المعلّم القارئ، ويُبرز التتبّع كل كلمة. يمكن تصحيح الموضع بلمسة.','The teacher selects the reader. Tracking highlights words and can be corrected by touch.']
  ];
  let current=0,timer;
  function schedule(){
    clearTimeout(timer);
    if(!paused()&&!document.hidden&&!modal.open&&!document.querySelector('.stage:focus-within'))
      timer=setTimeout(()=>feature((current+1)%3),4600);
  }
  function feature(n){
    current=n;
    const [ar,en,a,b]=messages[n],line=document.querySelector('.intro p');
    line.replaceChildren(create('span',t(ar,en)),' ',create('strong',t(a,b)));
    features.forEach((btn,i)=>{
      btn.parentElement.classList.toggle('current',i===n);
      if(i===n)btn.setAttribute('aria-current','true');else btn.removeAttribute('aria-current');
    });
    const icons=all('.art i');
    icons.forEach((el,i)=>el.replaceChildren(features[(i+n)%3].querySelector('svg').cloneNode(true)));
    schedule();
  }
  function showFeatures(){
    $('features').replaceChildren(...features.map((btn,i)=>{
      const row=create('section','');
      if(i===current)row.className='selected';
      row.append(btn.querySelector('i').cloneNode(true),create('strong',btn.textContent),
        create('p',t(messages[i][4],messages[i][5])));
      return row;
    }));
  }
  mascot.onclick=()=>feature((current+1)%3);
  document.addEventListener('visibilitychange',schedule);
  document.querySelector('.stage').addEventListener('focusin',schedule);
  document.querySelector('.stage').addEventListener('focusout',()=>queueMicrotask(schedule));
  media.addEventListener?.('change',schedule);
  const title=()=>t('تلاوة لايف','Tilawa Live');
  const publicMessage=()=>title()+'\n'+t('افتح الرابط للتنزيل على أندرويد أو للدخول مباشرة من المتصفح.','Open the link to download on Android or use the app in your browser.');
  function motion(){
    label($('motion'),paused()?t('تشغيل الحركة','Play animations'):t('إيقاف الحركة','Pause animations'));
    schedule();
  }
  $('motion').onclick=()=>{
    html.classList.toggle('paused');store('pause',String(paused()));motion();
  };
  html.classList.toggle('paused',read('pause')==='true');
  const languageButtons=all('[data-lang]');
  function language(code){
    html.lang=langs.includes(code)?code:'ar';html.dir=html.lang==='ar'?'rtl':'ltr';
    languageButtons.forEach(button=>{
      const active=button.dataset.lang===html.lang;
      button.setAttribute('aria-pressed',String(active));
      if(active)$('language').replaceChildren(button.querySelector('img').cloneNode(),html.lang.toUpperCase());
    });
    for(const [el,ar] of translated)el.textContent=t(ar,el.dataset.en);
    document.title=title()+' | '+t('مركز التحميل','Downloads');
    label($('language'),t('اللغة','Language'));
    label(document.querySelector('.share'),t('مشاركة التطبيق','Share app'));
    label(document.querySelector('[role=tablist]'),t('الجهاز','Device'));
    label(document.querySelector('.scan button'),t('تكبير الرمز','Zoom in'));
    label(document.querySelector('.features'),t('ميزات التطبيق','App features'));
    label(mascot,t('الميزة التالية','Next feature'));
    label($('close'),t('إغلاق','Close'));
    label(systems,t('اختر جهازك','Choose your device'));
    label($('manual').querySelector('input'),t('الرابط','Link'));
    const field=$('code').querySelector('textarea');
    field.value=publicMessage()+'\n'+url;label(field,title());
    invite();feature(current);motion();updateNotes();
  }
  for(const button of languageButtons)button.onclick=()=>{
    modal.close();
    store('language',button.dataset.lang);language(button.dataset.lang);
  };
  const toast=modal.querySelector('output');
  function show(id,heading){
    for(const item of all(':scope > div[id]',modal))item.hidden=item.id!==id;
    toast.textContent='';$('heading').textContent=heading;
    if(!modal.open)modal.showModal();
    modal.scrollTop=0;schedule();
  }
  $('code').querySelector('img').src=$('qr').src;
  $('about').querySelector('.stamp').append(mascot.querySelector('img').cloneNode());
  for(const button of all('[data-dialog]')){
    button.setAttribute('aria-haspopup','dialog');
    button.onclick=()=>{
      const id=button.dataset.dialog;
      if(id==='features'){feature(features.indexOf(button));showFeatures()}
      const heading={
        code:t('افتحه على هاتفك','Open on your phone'),languages:t('اختر اللغة','Choose a language'),
        features:t('ميزات التطبيق','App features'),news:t('ما الجديد؟','New in this version')
      }[id]||button.textContent.trim();
      show(id,heading);
    };
  }
  modal.onclose=schedule;
  $('close').onclick=()=>modal.close();
  modal.onclick=e=>{
    const r=modal.getBoundingClientRect();
    if(e.target===modal&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))modal.close();
  };
  let notice;
  function feedback(text){
    const out=modal.open?toast:$('toast');
    clearTimeout(notice);$('toast').textContent=toast.textContent='';out.textContent=text;
    notice=setTimeout(()=>out.textContent='',2400);
  }
  async function copy(value){
    try{
      await navigator.clipboard.writeText(value);
      feedback(value===url?t('نُسخ رابط التطبيق','App link copied'):t('تم النسخ','Copied'));
    }catch{
      show('manual',t('انسخ الرابط يدويًا','Please copy the link manually.'));
      const input=$('manual').querySelector('input');input.value=value;input.focus();input.select();
    }
  }
  $('copy').onclick=$('copyPublic').onclick=()=>copy(url);
  $('copyMessage').onclick=()=>copy($('code').querySelector('textarea').value);
  $('send').onclick=document.querySelector('[data-share]').onclick=async()=>{
    if(navigator.share)try{
      await navigator.share({title:title(),text:publicMessage(),url});return;
    }catch(error){if(error.name==='AbortError')return}
    if(!modal.open)show('code',t('مشاركة التطبيق','Share app'));
    else await copy(url);
  };
  $('saveQR').onclick=()=>{
    const img=$('qr'),link=create('a','');
    try{
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=1148;
      const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,1148,1148);
      ctx.drawImage(img,0,0,1148,1148);
      link.href=canvas.toDataURL('image/png');link.download='Tilawa-Live.png';
    }catch{link.href=img.src;link.download='Tilawa-Live.svg'}
    modal.append(link);link.click();link.remove();
  };
  function online(){$('offline').hidden=navigator.onLine}
  window.addEventListener('online',online);window.addEventListener('offline',online);online();
  let notes=release.notes;
  function updateNotes(){
    const arabic=html.lang==='ar'&&notes.length;
    for(const p of all(':scope > p',$('news')))p.hidden=!!arabic;
    const area=$('news').querySelector('section');
    area.hidden=!arabic;
    area.replaceChildren(...notes.map(text=>create('p',text)));
  }
  async function refresh(){
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),6000);
    try{
      const r=await fetch(app+'version.json',{credentials:'omit',cache:'no-cache',redirect:'error',signal:controller.signal});
      if(!r.ok)return;
      const meta=await r.json();
      if(!Number.isSafeInteger(meta.build)||meta.build<release.build||!/^\d+\.\d+\.\d+$/.test(meta.version)||!Number.isSafeInteger(meta.bytes)||meta.bytes<1)return;
      $('version').textContent=$('news').querySelector('bdi').textContent=meta.version;
      $('size').textContent='APK · '+(meta.bytes/1e6).toFixed(1)+' MB';
      $('apk').href=app+'downloads/Tariq-Al-Deen.apk?v='+meta.build;
      if(Array.isArray(meta.notes)&&meta.notes.length)notes=meta.notes.filter(n=>typeof n==='string').slice(0,8);
      guide();updateNotes();
    }finally{clearTimeout(timeout)}
  }
  language(read('language'));
  if(smart){
    $('browserFallback').hidden=false;
    $('android').focus({preventScroll:true});
    $('get').scrollIntoView({block:'start',behavior:'instant'});
  }else if(!location.hash)openMushaf(true);
  refresh().catch(()=>{});
  if('IntersectionObserver' in window){
    const observer=new IntersectionObserver(entries=>{
      for(const {target,isIntersecting} of entries){
        if(isIntersecting){target.classList.add('seen');observer.unobserve(target)}
      }
    });
    for(const el of all('article,.menu button,.scan'))observer.observe(el);
    new IntersectionObserver(([entry])=>{
      const links=all('nav a');links[0].classList.toggle('active',!entry.isIntersecting);
      links[1].classList.toggle('active',entry.isIntersecting);
    },{rootMargin:'-25% 0px -25%'}).observe($('guide'));
  }
}
