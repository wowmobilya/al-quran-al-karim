'use strict';
// Exercise the packaged document with a controlled Android prompt bridge.
// No downloads, real runtime grants or package installation take place.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),path=require('node:path');
const current=require('./src/release.json');
const url='https://appassets.androidplatform.net/assets/quran.html';
const manifest='https://wowmobilya.github.io/al-quran-al-karim/live/version.json?build='+current.build;
const next={build:current.build+1,version:'9.9.9',notes:['إصدار للاختبار'],bytes:81000000,sha256:'a'.repeat(64),
  delta:{format:1,bytes:4500000,sha256:'b'.repeat(64)}};
(async()=>{
  const browser=await chromium.launch();
  try{
    const p=await browser.newPage({viewport:{width:320,height:620},hasTouch:true,serviceWorkers:'block',locale:'ar',reducedMotion:'reduce'});
    const errors=[],requests=[];
    p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5500);
    await p.route('**/*',r=>{
      const address=r.request().url();
      if(address===url)return r.fulfill({path:path.join(__dirname,'quran.html')});
      if(address===manifest){
        requests.push(address);
        return r.fulfill({json:next,headers:{'Access-Control-Allow-Origin':'*'}});
      }
      return r.abort();
    });
    await p.addInitScript(()=>{
      window.installTaps=0;window.updateRecord={state:'idle'};window.autoOn=true;
      window.prompt=(msg,raw)=>{
        if(msg==='tariq-app-background-updates'){
          if(raw==='on'||raw==='off')window.autoOn=raw==='on';
          return (window.autoOn?'on':'off')+'+alerts';
        }
        if(msg==='tariq-update-download'){
          const data=window.job=JSON.parse(raw);
          window.updateRecord={state:'downloading',build:data.build,version:data.version,total:data.delta.bytes,
            compact:true,received:data.delta.bytes/2};
        }
        if(msg==='tariq-update-install'){
          window.installTaps++;
          window.updateRecord.state=window.installTaps===1?'permission':'installing';
        }
        return msg.startsWith('tariq-update-')?JSON.stringify(window.updateRecord):'denied';
      };
    });
    const dispatch=event=>p.evaluate(name=>window.dispatchEvent(new Event(name,{cancelable:true})),event);
    const notify=()=>dispatch('tariq-open-updates');
    const back=()=>dispatch('tariq-back');
    const closed=()=>p.waitForSelector('#updateDialog',{state:'hidden'});
    await require('./account-fixture.cjs')(p);
    await p.goto(url);await dispatch('tilawa-visible');
    await p.tap('#tlOptions');await p.tap('#tlUpdates');
    await p.waitForSelector('#updateDownload');
    assert(requests.length);
    assert(await p.isChecked('#updateWifiOnly'));
    assert(await p.isChecked('#automaticUpdates'));
    await p.tap('#automaticUpdates');assert.equal(await p.evaluate(()=>autoOn),false);
    await p.tap('#automaticUpdates');assert.equal(await p.evaluate(()=>autoOn),true);
    await p.tap('#updateDownload');
    assert.deepEqual(await p.evaluate(()=>job),{build:next.build,version:next.version,bytes:next.bytes,
      sha256:next.sha256,delta:next.delta,wifiOnly:true,alerts:true});
    await p.tap('#updateBackground');await closed();
    await p.tap('#tlOptions');
    assert.match(await p.textContent('#tlUpdateBadge'),/50|٥٠/);
    await p.evaluate(()=>{updateRecord.state='ready'});
    await dispatch('tariq-resume');
    assert.equal(await p.textContent('#tlUpdateBadge'),'جاهز للتثبيت');
    await notify();await notify();
    assert(await p.isVisible('#tlSettings'));assert(await p.isHidden('#updateDialog'));
    await p.tap('#tlClose');await p.waitForSelector('#updateInstall');
    assert.equal(await p.evaluate(()=>installTaps),0);
    await back();await closed();
    await p.waitForFunction(()=>history.state?.screen==='feed');
    await p.tap('#tlRead');await notify();await p.waitForSelector('#tlPassage');
    assert(await p.isHidden('#updateDialog'));
    await back();await p.waitForSelector('#updateInstall');
    await p.waitForFunction(()=>history.state?.screen==='settings');
    await p.goBack();await closed();
    await notify();await p.waitForSelector('#updateInstall');
    assert.equal(await p.evaluate(()=>installTaps),0);
    await p.tap('#updateInstall');
    assert.match(await p.textContent('#updateDialog .up-status'),/إعدادات أندرويد/);
    await p.evaluate(()=>{updateRecord.state='ready'});await dispatch('tariq-resume');
    assert.equal(await p.evaluate(()=>installTaps),1);
    await p.tap('#updateInstall');
    assert.equal(await p.evaluate(()=>installTaps),2);
    assert.equal(await p.getAttribute('#updateDialog','data-state'),'installing');
    assert.deepEqual(errors,[]);
    console.log('PASS Android bridge simulation: Wi-Fi, delta, progress, pending intents, Back, permission and explicit install');
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
