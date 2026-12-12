import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const server = createServer(async (req, res) => {
  if (req.url === '/' || req.url.startsWith('/quran.html')) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(await readFile('quran.html'));
  } else {
    res.statusCode = 404;
    res.end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.QURAN_TEST_CHROMIUM || undefined
  });
  for (const width of [320, 390, 1280]) {
    const page = await browser.newPage({viewport: {width, height: 844}, hasTouch: width < 900});
    await page.route('**/*', route => /^(data:|blob:)/.test(route.request().url()) || route.request().url().startsWith(url)
      ? route.continue() : route.abort());
    await page.goto(url);
    await page.waitForFunction(() => document.body.classList.contains('reference-interface') && !!window.QuranApp);
    await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close()));

    const count = await page.evaluate(() => window.QuranApp.readerCount());
    const panel = page.locator('#mainContent > #reciterPanel');
    const readers = panel.locator('.reciter-item');
    assert(count >= 249);
    assert.equal(await panel.isVisible(), false);
    await page.locator('.header-actions > .mobile-reciters').click();
    await panel.waitFor({state: 'visible'});
    assert.equal(await readers.count(), count);
    assert.equal(await panel.evaluate(node => getComputedStyle(node).position), 'static');
    assert.equal(await page.locator('#reciterOverlay, dialog[open]').count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'reciterPanel');
    assert(await page.locator('#reciterList').evaluate(list => {
      return list.scrollHeight === list.clientHeight && list.scrollWidth <= list.clientWidth;
    }));

    const arrow = page.locator('.tariq-scroll');
    const content = page.locator('#mainContent');
    assert.equal(await arrow.isVisible(), false);
    assert.equal(await page.locator('.noor-listenbar').isVisible(), false);
    await content.evaluate(node => node.scrollTo({top: 620, behavior: 'instant'}));
    await arrow.waitFor({state: 'visible'});
    assert.equal(await arrow.getAttribute('data-up'), null);
    await page.emulateMedia({reducedMotion: 'reduce'});
    await arrow.click();
    await page.locator('.tariq-scroll[data-up]').waitFor({state: 'visible'});
    assert(await content.evaluate(n => n.scrollHeight - n.clientHeight - n.scrollTop < 2));
    await arrow.click();
    await arrow.waitFor({state: 'hidden'});
    assert.equal(await content.evaluate(n => n.scrollTop), 0);
    await page.emulateMedia({reducedMotion: 'no-preference'});

    await page.locator('#reciterSearch').fill(String(count));
    assert.equal(await readers.count(), 1);
    const reader = await readers.first().getAttribute('data-reciter');
    await readers.first().click();
    assert.equal(await page.evaluate(() => window.QuranApp.getState().reciter.code), reader);
    assert.equal(await readers.first().getAttribute('aria-current'), 'true');
    assert.equal(await panel.isVisible(), true);
    await page.keyboard.press('Escape');
    assert.equal(await panel.isVisible(), true);
    await panel.locator('.reciter-surah-link').click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'surahIndexHeading');
    assert.equal(await page.locator('#surahIndexHeading').isVisible(), true);
    await page.goBack();
    await panel.waitFor({state: 'visible'});
    assert.equal(await page.locator('#reciterSearch').inputValue(), String(count));
    assert.equal(await readers.count(), 1);
    await panel.locator('.reciter-surah-link').click();
    // Playback uses the selected recording even when the audio host is unavailable.
    const surah = page.locator('#surahGrid [data-surah]:enabled').first();
    await surah.click();
    assert.equal(await page.locator('#audio').getAttribute('src'), await page.locator('#audioLink').getAttribute('href'));

    await page.evaluate(() => window.QuranApp.openReaderLibrary());
    assert.equal(await readers.count(), count);
    await page.locator('#favoritesOnly').click();
    await page.evaluate(() => window.QuranApp.openReaderLibrary());
    assert.equal(await page.locator('#favoritesOnly').getAttribute('aria-pressed'), 'false');
    assert.equal(await readers.count(), count);
    await page.setViewportSize({width: width < 900 ? 1280 : 390, height: 844});
    assert.equal(await panel.evaluate(node => getComputedStyle(node).position), 'static');
    assert.equal(await readers.count(), count);

    await page.evaluate(() => window.QuranApp.setView('home'));
    await page.locator('#listenTab').click();
    assert.equal(await readers.count(), count);
    assert.equal(await panel.isVisible(), true);
    console.log('Inline reader library passed:', width, count);
    await page.close();
  }
} finally {
  await browser?.close();
  server.close();
}
