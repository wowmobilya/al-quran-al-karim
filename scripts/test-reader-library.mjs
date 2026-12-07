import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const server = createServer(async (req,res) => {
  if (req.url === '/' || req.url.startsWith('/quran.html')) {
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.end(await readFile('quran.html'));
  } else { res.statusCode=404; res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({headless:true});
try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({viewport:{width,height:844},hasTouch:width<900});
    await page.route('**/*', route => route.request().url().startsWith(url) || route.request().url().startsWith('data:') || route.request().url().startsWith('blob:') ? route.continue() : route.abort());
    await page.goto(url);
    await page.waitForFunction(() => document.body.classList.contains('reference-interface') && !!window.QuranApp, {timeout:30000});
    await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach(d=>d.close()));
    const count = await page.evaluate(() => window.QuranApp.readerCount());
    assert(count >= 249);
    assert.equal(await page.locator('.shelf-reader').count(),8);
    await page.locator('.header-actions > .mobile-reciters').click();
    await page.locator('#reciterPanel').waitFor({state:'visible'});
    assert.equal(await page.locator('#reciterList .reciter-item').count(),count);
    assert.notEqual(await page.evaluate(()=>document.activeElement.id),'reciterSearch');
    if(width<900) assert(await page.locator('body.reciters-open').count());
    await page.locator('#reciterSearch').fill('1');
    assert.equal(await page.locator('#reciterList .reciter-item').count(),1);
    // Reopen through the public API from a filtered library.
    await page.evaluate(() => window.QuranApp.openReaderLibrary());
    assert.equal(await page.locator('#reciterSearch').inputValue(),'');
    assert.equal(await page.locator('#reciterList .reciter-item').count(),count);
    await page.locator('#favoritesOnly').click();
    await page.evaluate(() => window.QuranApp.openReaderLibrary());
    assert.equal(await page.locator('#favoritesOnly').getAttribute('aria-pressed'),'false');
    assert.equal(await page.locator('#reciterList .reciter-item').count(),count);
    await page.locator('#reciterList').evaluate(list => { list.scrollTop=list.scrollHeight; });
    await page.evaluate(() => window.QuranApp.openReaderLibrary());
    assert.equal(await page.locator('#reciterList').evaluate(list=>list.scrollTop),0);
    if(width<900){
      await page.setViewportSize({width:1280,height:844});
      await page.waitForFunction(()=>document.getElementById('reciterOverlay').hidden && !document.body.classList.contains('reciters-open'));
      await page.setViewportSize({width,height:844});
      await page.evaluate(()=>window.QuranApp.openReaderLibrary());
      await page.locator('#reciterPanel').waitFor({state:'visible'});
    }
    await page.locator('#reciterList .reciter-item').first().click();
    if(width<900) assert.equal(await page.locator('body.reciters-open').count(),0);
    console.log('Reader library passed:', width, count);
    await page.close();
  }
} finally { await browser.close(); server.close(); }
