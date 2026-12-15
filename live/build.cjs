// Standalone distribution. Extract the maintained classroom engine only.
// Source ranges are pinned to the reviewed edition. Fail if it changes.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8').replace(/\r/g,'');
const digest=(str,enc='hex')=>crypto.createHash('sha256').update(str).digest(enc);
const original=read('../quran.html'),lines=original.split('\n');
assert(digest(original).startsWith('9414f8b190'),'Recheck classroom source ranges after upstream changes');
const range=(a,b)=>lines.slice(a-1,b).join('\n');
const save=(file,str)=>fs.writeFileSync(path.join(__dirname,file),str.replace(/[ \t]+$/gm,'').trimEnd()+'\n');
const tags=[8222,8228,8229].map(n=>range(n,n).trim());
const checks=JSON.parse(range(8224,8224).split('json">')[1].split('</script>')[0]).hashes;
const hashes={};
for(const tag of tags){
  const [,id,body]=tag.match(/id="([^"]+)" type="application\/json">(.*)<\/script>/);
  assert.equal(digest(body),checks[id]);hashes[id]=checks[id];
}
const toc=range(7851,7923);
const fonts=[range(547,547).match(/@font-face\s*{[^}]+}/)[0],range(2731,2732)].join('\n');
const css=[fonts,read('src/base.css'),range(4513,4844),range(5282,5292),range(5368,5880),range(5883,5906),range(6656,7819),read('src/feed.css'),read('src/catalog.css'),read('src/mushaf.css'),read('src/practice-tools.css'),read('src/gallery.css'),read('src/paper.css'),read('src/display.css'),read('src/rewards.css'),read('src/expressions.css'),read('src/updates.css'),read('src/seats.css'),read('src/avatar.css'),read('src/opening.css')].join('\n')
  .replace('.ls-quiet .ls-upper[data-seats] :is(.ls-rail,.ls-peers),','.ls-quiet .ls-upper[data-seats] .ls-rail,')
  .replace('aspect-ratio:1;\n  background-image:url("./interiors.webp");background-repeat:no-repeat;background-size:300% 300%',
    'aspect-ratio:16/9;\n  background-image:url("./room-previews.webp");background-repeat:no-repeat;background-size:400% 200%')
  .replace(/^.*\.ls-gallery.*ls-mosque.*$/gm,'');
let live=range(18698,22950)+'\n'+range(23131,24962);
function change(from,to){
  assert.equal(live.split(from).length,2,from.slice(0,80));
  live=live.replace(from,()=>to);
}
// The feed replaces the old nested directory. Keys and media vault are scoped
// separately; protocol identifiers are unchanged for cross-app invitations.
live=live.slice(0,live.indexOf('finder=publicSearch({'))+
  'finder={panel:{hidden:true},sync(){},close(){}};'+live.slice(live.indexOf('c.addEventListener("submit"',live.indexOf('finder=publicSearch({')));
live=live.slice(0,live.indexOf('    rooms(){'))+
  '    rooms:showFeed,manage(id){return K(true,id)},'+live.slice(live.indexOf('invite(t,n){if(h)return;'));
live=require('./src/cloud.cjs')(live);
change('if(!admin)throw Error("missing");','if(!admin)throw Error("missing");void roomInbox.register(admin);');
change('if(!finder.panel.hidden){finder.query.focus();return}','');
change('if(!finder.panel.hidden)finder.query.focus();else if','if');
change('const e=$("noorBack");if(e)e.click();else A.setView("home")','showFeed()');
change('()=>$("openHelp")?.click()','()=>openPreferences(true)');
change(' استخدم الإصدار 1.0.18 أو أحدث.','');
change('handLive.textContent=change;','handLive.textContent="";');
change('notify({status,rooms:[]});','notify({status,rooms:[],ended:true});');
change('if(e.target===s&&!m&&!E(l.value)&&!parseShort(l.value))l.focus();else _(m)',
  'if(e.target===s&&m)shelf.name.focus();else if(e.target===s&&!E(l.value)&&!parseShort(l.value))l.focus();else _(m)');
change('s.enterKeyHint=e?"go":"next";','s.enterKeyHint="next";shelf.name.enterKeyHint="go";shelf.name.required=e&&shelf.name.hasAttribute("data-channel");shelf.name.removeAttribute("aria-invalid");');
change('const title=classroomKeys.clean(shelf.name.value);','');
change('if(h||r!==m||A.getState().view!=="live")return;let o=E(l.value);',
  `if(h||r!==m||A.getState().view!=="live")return;
const title=classroomKeys.clean(shelf.name.value);
if(r&&shelf.name.readOnly)return;
if(r&&!existing&&shelf.name.required&&!title){
  shelf.name.setAttribute("aria-invalid","true");
  i.textContent="اكتب اسم القناة لنشرها.";
  shelf.name.focus();return;
}
let o=E(l.value);`);
change('if(a&&A.getState().view==="live"){(m?S:T).focus({preventScroll:true});e.scrollTop=main.scrollTop=0}', 'if(a&&!o)showFeed();else if(a)(m?S:T).focus({preventScroll:true})');
change('document.body.classList.add("live-connected");','document.body.classList.add("live-connected");roomOpened();');
change('  applySizes(false);\n  function bt(',`  const divider=roomGrip(k,x,_,te,e,()=>Ue(Ie?Re:ne,Pe,false));
  applySizes(false);
  function bt(`);
change('sizeValues[0]=100;sizeValues[1]=0;', 'sizeValues[0]=100;sizeValues[1]=0;divider.reset();');
change('sizeValues[j]+=dir;', 'sizeValues[j]+=dir;divider.reset();');
change('Math.min(78,r.height*.27)', 'Math.max(0,Math.min(78,r.height*.27,r.height-i.height-8))');
change('el("span","ls-number ayah-marker",num(r))','el("span","ls-number ayah-marker",sheetNumber(r))');
change('Re.replaceChildren(t);Re.scrollTop=0;motion(Re,6)', 'Re.classList.toggle("tl-opening",i<=2);Re.replaceChildren(t);Re.scrollTop=0;turnLeaf(Re,i)');
change('cleanButton.setAttribute("aria-pressed","false");','cleanButton.setAttribute("aria-pressed","false");cleanButton.setAttribute("aria-description","طي الأدوات وتوسيع صور المشاركين");');
live=live.replaceAll('طريق الدين','تلاوة لايف').replaceAll('tariq-live-vault','tilawa-live-vault').replaceAll('tariq.recurring.v1','tilawa.recurring.v1').replaceAll('tariq.live.sizes.v1','tilawa.live.sizes.v1')
  .replace('يمكنك قراءة المصحف دون اتصال.','ستتمكّن من الدخول عند عودة الاتصال.')
  .replace('نزّل حزمة الصوت من «تعرّف على السورة» ثم أعد فتح التطبيق.','جهّز حزمة التتبّع من إعدادات تلاوة لايف.')
  .replace('نزّل حزمة تمييز الصوت من قسم التسميع أولًا.','جهّز حزمة التتبّع من إعدادات تلاوة لايف.');
const updates=(range(24963,24967)+'\nconst current='+read('src/release.json')+';\n'+range(24978,25255))
 .replaceAll('طريق الدين','تلاوة لايف')
 .replace(/A\.audio\.paused&&\(view===.*?;/,'!openLesson.layer()&&(manual||!feed.hidden);')
 .replace(/    const item=button\('reference-drawer-item'[\s\S]*?\.append\(item\);/,"    $('tlUpdates').onclick=()=>{settings.close();openManual()};")
 .replace("    A.audio.addEventListener('pause',checkSoon);",'');
const models=['cam.onnx','split.onnx','recognize.js','ort.wasm.bundle.min.mjs','ort-wasm-simd-threaded.wasm','model.int8.onnx'];
const modelHashes=Object.fromEntries(models.map(n=>[n,digest(fs.readFileSync(path.join(__dirname,'asr',n)))]));
const modelSizes=Object.fromEntries(models.map(n=>[n,fs.statSync(path.join(__dirname,'asr',n)).size]));
live=live.replace(/k\.innerHTML=`<svg viewBox="0 0 320 256"[\s\S]*?<\/svg>`;/,'k.append(createEmblem(true));');
live=live.replace('سمِّ الحلقة لتبقى على هذا الجهاز. تحتاج إلى فتحها في كل لقاء. مسح البيانات يفقدك إدارتها.','القناة المسمّاة وبثّها عامّان، والدخول بإذنك. مفتاح الإدارة يبقى على جهازك.');
live=live.replace('"Tariq-"+e.date','"Tilawa-"+e.date');
// Use one active source. A teacher starting their own broadcast or handing
// the floor to a student opts into local tracking without a second tap.
change('let activeExample=null,ignoredExample="",exampleSeed;',`let activeExample=null,ignoredExample="",exampleSeed,autoTrack=true;
  function armReader(){
    if(!a||!o?.connected||o.reconnecting||document.hidden)return;
    if(activeExample)stopExample();
    Ee.setStream(trackerSource());
    if(Ee.button.getAttribute("aria-pressed")!=="true")Ee.toggle();
  }`);
change('if(Ee.button.getAttribute("aria-pressed")!=="true")Ee.toggle();\n    const name=', 'autoTrack=true;armReader();\n    const name=');
change('w(o.live?"يتبع المصحف صوت "+name:', 'w(trackerSource()?"يتبع المصحف صوت "+name:');
change('function toggleTracking(){if(a&&activeExample){stopExample();return}',`function toggleTracking(){
    if(a&&activeExample){autoTrack=true;armReader();return}`);
change('if(stopping&&u?.word)Ct(u.s,u.a);','autoTrack=!stopping;');
change('r=null;w("")}catch{if(t===l)w(e&&sceneMode?',`r=null;w("");
      if(a&&autoTrack&&o?.me===o?.speaker&&!activeExample&&(bundled||voicePackReady))armReader()
    }catch{if(t===l)w(e&&sceneMode?`);
change('function Bt(){resetVoice(true);','function Bt(){resetVoice(true);autoTrack=true;');
change('i?.setExample(null);\n      xt(job.id,job.verse);',`i?.setExample(null);
      if(job.last&&i?.reference(job.id,job.verse,job.last))xt(job.id,job.verse,job.last);
      else xt(job.id,job.verse);`);
change('job.tick=setInterval(()=>{\n          const ms=audio.currentTime*1000;',`let progressAt=performance.now(),previousMs=-1;
      job.tick=setInterval(()=>{
        if(activeExample!==job)return;
        const ms=audio.currentTime*1000;
        if(ms!==previousMs){progressAt=performance.now();previousMs=ms}
        else if(!job.blocked&&!document.hidden&&performance.now()-progressAt>12000)return failExample(job);`);
live=require('./src/on-air.cjs')(live);
live=require('./src/tracking.cjs')(live,read('src/cursor.js'));
live=require('./src/handoff.cjs')(live);
live=require('./src/display.cjs')(live);
live=require('./src/rewards.cjs')(live);
live=require('./src/camera.cjs')(live);
live=require('./src/seats.cjs')(live);
live=require('./src/avatar.cjs')(live);
live=require('./src/studio.cjs')(live);
live=require('./src/access.cjs')(live);
change('B.textContent=e?"القناة المسمّاة وبثّها عامّان، والدخول بإذنك. مفتاح الإدارة يبقى على جهازك.":',
  'if(e)meterPolicy.prompt(B);else B.textContent=');
change('const U=el("div","live-actions");',`Q.append(el("p","","للمضيف فقط، تُرسل أرقام المدة وحجم نقل الصوت والفيديو بتوقيع مؤقت مستقل عن الحساب والغرفة. يمكنك إيقافها قبل البث أو من استهلاك البث أثناء الحلقة. يُحفظ اختيارك على الجهاز."));const U=el("div","live-actions");`);
// Only host media links: the single reader, relayed copies and group feeds.
// Never inspect the signaling channel, room token or participant records.
change('const feeds=new Map(),receivers=new Map(),senders=new Map();',
  'let usageMeter;const feeds=new Map(),receivers=new Map(),senders=new Map();');
change('if(e){T=true;clearTimeout(j);g.set(x,',`if(e){T=true;clearTimeout(j);
  usageMeter=startMeterSession(document.getElementById("lessonSizesPanel"),()=>
    [q,...y.values(),...senders.values(),...receivers.values()].map(call=>call?.peerConnection));
  g.set(x,`);
change('function watchLink(call,done){','function watchLink(call,done){usageMeter?.wake();');
change('y.set(t,n);const r=()=>','y.set(t,n);usageMeter?.wake();const r=()=>');
change('try{t.answer()}catch{ce(t)}','try{t.answer();usageMeter?.wake()}catch{ce(t)}');
change('function re(e){if(S)return;if(x===k&&T)', 'function re(e){if(S)return;usageMeter?.stop();if(x===k&&T)');
live=require('./src/background.cjs')(live);
live=require('./src/recovery.cjs')(live,read('src/room-reserve.js')+'\n'+read('src/media-recovery.js'),read('src/room-rebind.js'));
assert(!/\b(?:interiors|mosques)\.webp|loadAtlas|sceneMode!==16/.test(css+live));
const layout=JSON.parse(read('src/madinah.json'));
// Ship a curated set inline: the install and offline paths use identical art.
const pictures={ok:'1f44d',gold:'1f947',silver:'1f948'};
const picture=name=>fs.readFileSync(path.join(__dirname,'src/emoji',name)).toString('base64');
const emojis=Object.fromEntries(Object.entries(pictures).map(([key,id])=>[key,'data:image/png;base64,'+picture(id+'.png')]));
emojis.cheer='data:image/webp;base64,'+picture('thumbs-up.webp');
assert.equal(layout.length,604);
const js=[
  '(async function tilawa(){"use strict";',
  read('src/live-meter.js'),read('src/meter-session.js'),read('src/room-route.js'),read('src/room-progress.js'),
  'const madinah='+JSON.stringify(layout)+';',
  'const modelHashes='+JSON.stringify(modelHashes)+';',
  'const modelSizes='+JSON.stringify(modelSizes)+';',
  'const checks='+JSON.stringify(hashes)+';',
  range(16224,16237),range(8534,8554),range(8560,8564),range(8573,8603),
  range(18593,18625),read('src/core.js'),read('src/viewport.js'),read('src/account.js'),read('src/opening.js').replace('@@COVER@@',Buffer.from(read('src/cover.svg')).toString('base64')),'const emojiArt='+JSON.stringify(emojis)+';',read('src/expressions.js'),read('src/grip.js'),live,require('./src/updates.cjs')(updates),read('src/portraits.js'),read('src/directory.js'),read('src/channels.js'),read('src/feed.js'),read('src/room-inbox.js'),read('src/mushaf.js'),read('src/rehearsal.js'),read('src/practice-tools.js'),
  read('src/access-setup.js'),read('src/background.js'),'decorateControls();tilawaAccess.boot();',
  read('src/pack.js'),require('./src/offline.cjs').script,
  '})().catch(error=>{console.error(error);document.getElementById("tlError").hidden=false});'
].join('\n').replace(/[ \t]+$/gm,'');
new Function(js);
const csp=range(5,5).replace(/script-src [^;]+;/,"script-src 'sha256-"+digest(js,'base64')+"';")
 .replace("img-src 'self'", "img-src 'self' https://sldthbnigivpsqixccah.supabase.co/functions/v1/tilawa-rooms")
 .replace("connect-src 'self'","connect-src 'self' https://sldthbnigivpsqixccah.supabase.co/functions/v1/tilawa-directory https://sldthbnigivpsqixccah.supabase.co/functions/v1/tilawa-meter https://sldthbnigivpsqixccah.supabase.co/functions/v1/tilawa-rooms")
 .replace('/al-quran-al-karim/version.json','/al-quran-al-karim/live/version.json')
 .replace(' https://quranenc.com https://cdn.quran.ws https://raw.githubusercontent.com','');
const html=['<!doctype html>','<html dir="rtl" lang="ar"><head><meta charset="utf-8">',csp,range(6,7).replace('initial-scale=1,','initial-scale=1, maximum-scale=1, user-scalable=no, interactive-widget=resizes-content,'),
 '<title>تلاوة لايف</title><meta name="theme-color" content="#f6fbf9"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="تلاوة لايف"><link rel="manifest" href="./app.webmanifest"><link rel="icon" href="icon-192.png"><link rel="apple-touch-icon" href="icon-192.png">',
 '<style>',css,read('src/meter-session.css'),read('src/night.css'),read('src/room-inbox.css'),read('src/portraits.css'),read('src/viewport.css'),read('src/account.css'),'</style></head><body class="reference-interface theme-light" data-view="live">',
 toc,read('src/view.html').replace('<!-- account -->',()=>read('src/account.html')),...tags,'<script>'+js+'</script>',
 '<!-- Google Noto Emoji · 3D PNG · Copyright Google LLC · Apache 2.0',
 read('src/emoji/Apache-2.0.txt'),read('src/emoji/animated.json'),read('src/emoji/CC-BY-4.0.txt'),'--></body></html>'].join('\n');
assert(!/id="(?:homePane|readPane|voicePane|listenPane|toolsPane|homeTab|libraryDialog)"/.test(html));
save('quran.html',html);
const sw=read('../sw.js').replace('al-quran-karim:', 'tilawa-live:').replace(/const version=prefix\+'[a-f0-9]+';/,"const version=prefix+'"+digest(html).slice(0,16)+"';");
save('sw.js',require('./src/offline.cjs')(sw));
require('./src/landing.cjs')({read,digest,save});
console.log('Standalone classroom',Buffer.byteLength(html),'bytes',digest(html).slice(0,10));
