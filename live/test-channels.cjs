'use strict';
// Isolate the directory component from signalling and persistent publishing.
const {chromium,webkit,firefox}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8').replace(/\r/g,'');
const app=read('quran.html'),feed=read('src/feed.js');
function between(text,from,to){
  const i=text.indexOf(from),j=text.indexOf(to,i+1);
  assert(i>=0&&j>i,'Missing directory fixture boundary '+from);
  return text.slice(i,j);
}
const styles=between(app,'<style>','</style>')+'\n'+read('src/catalog.css')+'</style>';
const symbols=between(app,'<body class="reference-interface','<div hidden><img id="referenceSplashLogo"');
const id=n=>'d18f0'+String(n).padStart(27,'0');
const scenario={
  mine:[{id:id(1),title:'قناة المراجعة الخاصة',local:true},{id:id(2),title:'قناة الهدى',local:true}],
  active:[{id:id(3),title:'حلقة الفجر'},{id:id(2),title:'قناة الهدى'}],
  listed:[{id:id(2),title:'قناة الهدى'},{id:id(3),title:'حلقة الفجر'},{id:id(4),title:'روضة القرآن ١٢'}]
};
const html=`<!doctype html><html dir="rtl" lang="ar" class="tl-can-host"><head><meta charset="utf-8">${styles}</head>
${symbols}${read('src/view.html')}
<script>(()=>{${between(app,"const ns='http://www.w3.org/2000/svg';",'const motion=')}
${between(read('src/core.js'),'const siteRoot=','async function sha(')}
${between(feed,'const directoryNotice=','function discover(')}
const auto=$('tlAuto'),query=$('tlQuery'),classroomKeys={clean:t=>t.trim()};
const tilawaAccess={canHost:()=>true};
const data=${JSON.stringify(scenario)},own=data.mine,publishing=new Set();
let phase='',publicRooms=[],publishedChannels=[],scanning=false,catalogState='local';
function openForm(host,id){window.opened={host,id}}
function ownerListingButton(room){return button('tlListing','نشر في الدليل','radio',()=>{window.listing=room.id})}
function discover(){
  auto.checked=true;phase='ready';publicRooms=data.active;publishedChannels=data.listed;
  scanning=true;catalogState='ready';render();
}
function render(reset){renderChannels(searchKey(query.value).split(' ').filter(Boolean),reset)}
${read('src/channels.js')}
window.catalogLoad=()=>{
  auto.checked=true;
  publishedChannels=Array.from({length:1000},(_,i)=>({id:'d18f0'+String(i+11).padStart(27,'0'),title:'قناة المراجعة رقم '+(i+11)}));
  render(true);
};
window.restoreLive=discover;
window.dropLive=()=>{publicRooms=[];phase='empty';render()};
window.rename=()=>{publishedChannels[2].title='قناة النور';render()};
$('tlRail').hidden=true;catalog.hidden=false;
$('tlSearch').onclick=()=>{$('tlFilter').hidden=false;query.focus()};
query.oninput=()=>render(true);render();
})();</script></body></html>`;
async function test(engine,width,height){
  const b=await engine.launch();
  try{
    const p=await b.newPage({viewport:{width,height},locale:'ar',hasTouch:true,reducedMotion:'reduce'});
    p.setDefaultTimeout(5000);
    const errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',r=>r.request().isNavigationRequest()?r.fulfill({contentType:'text/html',body:html}):r.abort());
    await p.goto('https://tilawa.test/');await p.evaluate(()=>document.fonts.ready);
    const card=n=>p.locator('#tlList [data-room="'+id(n)+'"]');
    const keys=()=>p.locator('#tlList .tl-channel').evaluateAll(rows=>rows.map(node=>Number(node.dataset.room.slice(-1))));
    const fit=async()=>assert(await p.evaluate(()=>document.getElementById('tlCatalog').scrollWidth<=document.getElementById('tlCatalog').clientWidth+1&&
      Array.from(document.querySelectorAll('#tlCatalog button')).filter(n=>n.offsetWidth).every(n=>n.offsetHeight>=44&&n.scrollWidth<=n.clientWidth+1)));
    assert.deepEqual(errors,[]);assert.deepEqual(await keys(),[1,2]);
    await fit();await p.tap('#tlBrowse');await fit();
    // Air status changed on first discovery. Subsequent status refreshes
    // must leave unrelated controls in place.
    const savedButton=await card(4).locator('.tl-follow').elementHandle();
    await p.evaluate(()=>window.dropLive());
    assert.equal(await savedButton.evaluate(n=>n.isConnected),true);
    await p.evaluate(()=>window.restoreLive());

    assert.deepEqual(await keys(),[3,2,1,4]);
    if(process.env.TILAWA_SCREEN)await p.screenshot({path:path.join(process.env.TILAWA_SCREEN,'channels-'+width+'.png')});
    assert.equal(await card(1).locator('.tl-share,.tl-follow,.tl-air').count(),0);
    assert.equal(await card(4).locator('.tl-watch,.tl-share,.tl-air,.tlListing').count(),0);
    await card(4).locator('.tl-follow').tap();await p.tap('#tlFollowing');
    assert.deepEqual(await keys(),[4]);
    await p.evaluate(()=>window.rename());
    const stored=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('tilawa.live.follow')));
    assert.deepEqual(await stored(),[{id:id(4)}]);
    await p.tap('#tlMine');assert.deepEqual(await keys(),[2,1]);
    await card(1).locator('.tl-manage').tap();assert.deepEqual(await p.evaluate(()=>window.opened),{host:true,id:id(1)});
    await card(1).locator('.tlListing').tap();assert.equal(await p.evaluate(()=>window.listing),id(1));
    await p.tap('#tlOnAir');assert.deepEqual(await keys(),[3,2]);
    await card(3).locator('.tl-watch').tap();assert.deepEqual(await p.evaluate(()=>window.opened),{host:false,id:id(3)});
    await p.evaluate(()=>window.dropLive());assert.deepEqual(await keys(),[]);
    await p.tap('#tlEvery');assert.deepEqual(await keys(),[1,2,3,4]);
    await p.tap('#tlSearch');await p.fill('#tlQuery','النّور');assert.deepEqual(await keys(),[4]);
    await p.fill('#tlQuery','لا توجد');assert.deepEqual(await keys(),[]);
    assert.match(await p.innerText('#tlChannelStatus'),/نتائج/);
    await p.reload();assert.deepEqual(await keys(),[1,2,4]);
    await card(4).locator('.tl-follow').tap();assert.deepEqual(await stored(),[]);
    assert.deepEqual(await keys(),[1,2]);assert.deepEqual(errors,[]);
    await p.evaluate(()=>window.catalogLoad());
    assert.equal(await p.locator('#tlList .tl-channel').count(),24);
    await p.evaluate(()=>{const e=document.getElementById('tlCatalog');e.scrollTop=e.scrollHeight});
    await p.waitForFunction(()=>document.getElementById('tlList').childElementCount===48);
    await p.tap('#tlSearch');await p.fill('#tlQuery','١٠١٠');
    assert.deepEqual(await keys(),[0]);
    assert.equal(await card(1010).locator('h2').innerText(),'قناة المراجعة رقم 1010');
    assert(await p.isHidden('#tlMoreChannels'));
    await p.fill('#tlQuery','');
    assert.equal(await p.locator('#tlList .tl-channel').count(),24);
    await p.focus('#tlMoreChannels');await p.keyboard.press('Enter');
    await p.waitForFunction(()=>document.getElementById('tlList').childElementCount>=48);
    assert.equal(await p.evaluate(()=>document.activeElement.closest('.tl-channel')?.dataset.room),id(33));
    assert.deepEqual(errors,[]);
    console.log('PASS',engine.name(),width,'1,000-channel incremental scroll / keyboard / Arabic search');
    console.log('PASS',engine.name(),width,'owner / off-air / opt-in / no duplicates / following / search');
  }finally{await b.close()}
}
(async()=>{
  for(const [engine,w,h] of [[chromium,320,590],[webkit,390,844],[firefox,1024,768]])await test(engine,w,h);
})().catch(e=>{console.error(e);process.exitCode=1});
