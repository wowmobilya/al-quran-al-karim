'use strict';
// Real IndexedDB owner credentials, isolated HTTP transport, no public writes.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const {createHash,webcrypto}=require('node:crypto');
const base='https://wowmobilya.github.io/al-quran-al-karim/live/';
const endpoint='https://sldthbnigivpsqixccah.supabase.co/functions/v1/tilawa-directory';
(async()=>{
  const browser=await chromium.launch();
  const rows=new Map(),errors=[];
  let reads=0,writes=0,deny=false;
  async function page(){
    const p=await browser.newPage({viewport:{width:360,height:740},hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
    p.setDefaultTimeout(6500);
    p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(()=>{window.confirm=()=>true;navigator.mediaDevices.getUserMedia=()=>{throw Error('unexpected capture')}});
    await p.routeWebSocket('**/*',ws=>ws.close());
    await p.route('**/*',async r=>{
      const req=r.request(),url=req.url();
      if(url===endpoint.replace('tilawa-directory','tilawa-rooms')){
        const {action}=req.postDataJSON();
        assert(['register','delete'].includes(action));
        return r.fulfill({headers:{'access-control-allow-origin':new URL(base).origin},json:{status:'ok'}});
      }
      if(url===endpoint){
        const headers={'access-control-allow-origin':new URL(base).origin};
        if(req.method()==='GET'){
          reads++;return r.fulfill({headers,json:{items:[...rows.values()],next:null}});
        }
        const data=req.postDataJSON();
        assert.deepEqual(Object.keys(data).sort(),['id','issued','pub','sig','title']);
        const {id,title,issued,pub,sig}=data;
        assert.equal(id,'d18f0'+createHash('sha256').update('tariq/owner/1/'+pub).digest('hex').slice(5,32));
        const key=await webcrypto.subtle.importKey('raw',Buffer.from(pub,'hex'),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
        assert(await webcrypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,Buffer.from(sig,'hex'),
          Buffer.from('tariq/owner/1/tilawa.catalog.v1|'+JSON.stringify([id,title,issued]))));
        if(deny)return r.fulfill({status:503,headers,json:{}});
        if(title===null)rows.delete(id);else rows.set(id,{id,title});
        writes++;return r.fulfill({headers,json:{status:'ok'}});
      }
      const file=url.slice(base.length);
      if(url.startsWith(base)&&['quran.html','icon-192.png','icon-512.png'].includes(file))
        return r.fulfill({path:path.join(__dirname,file)});
      return r.abort();
    });
    await p.goto(base+'quran.html#channels');await p.waitForSelector('#tlNewChannel');
    return p;
  }
  try{
    const owner=await page();await owner.context().setOffline(true);
    await owner.tap('#tlNewChannel');
    await owner.fill('#lessonRoomName','قناة مصحف المدينة');
    await owner.tap('#tlSaveChannel');
    await owner.waitForSelector('.tl-owner .tlListing');
    assert.equal(reads+writes,0);
    await owner.context().setOffline(false);
    await owner.locator('.tlListing:enabled').tap();
    await owner.locator('.tlListing',{hasText:'إخفاء'}).waitFor();
    assert.equal(rows.size,1);
    const student=await page();assert.equal(reads,0);
    await student.tap('#tlBrowse');
    await student.waitForSelector('#tlList .tl-follow');
    assert.equal(await student.locator('#tlList .tl-watch,.tlListing').count(),0);
    assert.equal(await student.locator('#tlList h2').textContent(),'قناة مصحف المدينة');
    assert.equal(await student.locator('#tlList .tlAsk').count(),1);
    await student.context().setOffline(true);await student.reload();
    await student.waitForSelector('#tlList .tl-follow');
    await student.tap('#tlOnAir');assert.equal(await student.locator('#tlList h2').count(),0);
    await owner.tap('.tl-manage');await owner.tap('.room-config');
    deny=true;await owner.tap('.room-delete');
    await owner.getByText(/تعذّر إخفاء القناة/).waitFor();
    assert.equal(rows.size,1);assert(await owner.isVisible('.room-delete'));
    deny=false;await owner.tap('.room-delete');
    await owner.locator('.room-delete').waitFor({state:'hidden'});
    assert.equal(writes,2);assert.equal(rows.size,0);
    assert.deepEqual(errors,[]);
    console.log('PASS private offline creation, signed opt-in listing, second device, offline cache, no phantom live, safe owner deletion');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
