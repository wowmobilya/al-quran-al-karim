(() => {
  'use strict';
  const node = id => document.getElementById(id);
  const start = node('start'), stop = node('stop'), save = node('save'), direct = node('direct');
  const status = node('status'), bar = node('progress'), rate = node('rate');
  const cancel = node('cancel');
  const MiB = 1024 * 1024, apk = direct.href;
  const options = { credentials: 'omit', redirect: 'error', cache: 'no-store', mode: 'same-origin' };
  const size = n => (n / MiB).toFixed(1) + ' م.ب';
  let release, data, parts, active, received = 0;

  // Without streaming and SHA-256, leave the regular system download in place.
  if (!window.isSecureContext || !window.crypto?.subtle || !window.AbortController ||
      !window.ReadableStream || !window.fetch || !URL.createObjectURL) return;

  function switchTo(control, text) {
    const transfer = !!active;
    const moveFocus = [start, stop, save, cancel].includes(document.activeElement);
    start.hidden = control !== start;
    stop.hidden = control !== stop;
    save.hidden = control !== save;
    cancel.hidden = !data;
    direct.hidden = transfer || control === save;
    status.textContent = text;
    if (moveFocus && control) control.focus({preventScroll:true});
  }

  async function metadata() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch('../version.json', {...options, signal: controller.signal});
      if (!res.ok || !res.body || Number(res.headers.get('Content-Length')) > 65536) throw Error();
      const reader = res.body.getReader(), buf = new Uint8Array(65536);
      let n = 0;
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        buf.set(value, n);
        n += value.length;
      }
      const v = JSON.parse(new TextDecoder().decode(buf.subarray(0, n)));
      if (typeof v.version !== 'string' || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(v.version) ||
          !Number.isSafeInteger(v.bytes) || v.bytes <= 0 || v.bytes > 128 * MiB ||
          typeof v.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(v.sha256)) throw Error();
      release = v;
      direct.href = apk + '?v=' + v.version;
      node('release').textContent = 'الإصدار ' + v.version + ' · ' + size(v.bytes);
      switchTo(start, 'أبقِ الصفحة مفتوحة حتى نتحقّق من الملف، ثم اضغط «حفظ ملف التطبيق».');
    } catch {
      switchTo(null, 'تعذّر جلب بيانات الإصدار. حدّث الصفحة أو استخدم التنزيل المباشر.');
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }

  function showProgress() {
    bar.value = received;
    node('percent').textContent = Math.floor(received * 100 / release.bytes) + '%';
  }

  // A short first request checks Range support before any other connections start.
  // Save each next offset in RAM so pause/network loss never discards received bytes.
  async function readPart(job, part) {
    for (let attempt = 0; ; attempt++) {
      if (active !== job || job.signal.aborted || part.next > part.last) return;
      try {
        await requestRange(job, part);
        return;
      } catch (error) {
        if (active !== job || job.signal.aborted || job.fallback || !navigator.onLine ||
            attempt >= 2 || error.noRetry || job.retries >= 8) throw error;
        // Only the stalled range backs off. Other workers retain their progress.
        job.retries++;
        const delay = (attempt + 1) * 650 + Math.random() * 350;
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }

  async function requestRange(job, part) {
    const {next, last} = part;
    const controller = new AbortController(), stopRequest = () => controller.abort();
    job.signal.addEventListener('abort', stopRequest, {once:true});
    let timeout = setTimeout(stopRequest, 35000);
    try {
      const res = await fetch(direct.href, {
        ...options, signal: controller.signal, headers: {Range: 'bytes=' + next + '-' + last}
      });
      const length = res.headers.get('Content-Length');
      if (res.status !== 206) {
        const error = Error();
        if (![408, 500, 502, 503, 504].includes(res.status)) job.fallback = true;
        if (res.headers.has('Retry-After')) error.noRetry = true;
        throw error;
      }
      if (!res.body || (length !== null && Number(length) !== last - next + 1) ||
          res.headers.get('Content-Range') !== 'bytes ' + next + '-' + last + '/' + release.bytes) {
        job.fallback = true;
        throw Error();
      }
      const reader = res.body.getReader();
      for (;;) {
        const {done, value} = await reader.read();
        if (active !== job || job.signal.aborted) throw Error();
        if (done) break;
        if (part.next + value.length > last + 1) {
          job.fallback = true;
          throw Error();
        }
        data.set(value, part.next);
        part.next += value.length;
        received += value.length;
        clearTimeout(timeout);
        timeout = setTimeout(stopRequest, 25000);
      }
      if (part.next !== last + 1) throw Error();
    } finally {
      clearTimeout(timeout);
      job.signal.removeEventListener('abort', stopRequest);
      controller.abort();
    }
  }

  function pause(job, message) {
    if (active !== job) return;
    active = null;
    clearInterval(job.timer);
    job.abort();
    showProgress();
    rate.textContent = size(received);
    start.querySelector('span').textContent = 'استئناف التنزيل';
    switchTo(start, message);
  }

  function fallback(text) {
    active = data = parts = null;
    node('meter').hidden = true;
    switchTo(null, text);
  }

  async function transfer() {
    if (active || start.hidden || !release) return;
    if (!data) {
      try { data = new Uint8Array(release.bytes); }
      catch { fallback('مساحة الذاكرة غير كافية. استخدم التنزيل المباشر.'); return; }
      parts = [];
      for (let next = 0; next < data.length;) {
        const last = Math.min(next + (next ? 4 * MiB : 128 * 1024), data.length) - 1;
        parts.push({next, last});
        next = last + 1;
      }
      bar.max = data.length;
    }
    const job = active = new AbortController();
    job.retries = 0;
    const began = performance.now(), initial = received;
    node('meter').hidden = false;
    showProgress();
    rate.textContent = '';
    switchTo(stop, 'جارٍ تنزيل التطبيق. يمكنك إيقاف التنزيل واستئنافه ما دامت الصفحة مفتوحة.');
    job.timer = setInterval(() => {
      showProgress();
      const elapsed = (performance.now() - began) / 1000;
      if (elapsed > 0.6) rate.textContent = size((received - initial) / elapsed) + '/ث';
    }, 250);
    try {
      const first = parts[0];
      if (first.next <= first.last) await readPart(job, first);
      const queue = parts.filter(part => part.next <= part.last);
      const count = navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType) ? 1 : 4;
      async function worker() {
        while (queue.length && active === job) await readPart(job, queue.shift());
      }
      await Promise.all(Array.from({length:Math.min(count, queue.length)}, worker));
      if (active !== job) return;
      if (received !== release.bytes) throw Error();
      clearInterval(job.timer);
      showProgress();
      rate.textContent = size(received);
      status.textContent = 'جارٍ التحقّق من سلامة الملف…';
      stop.disabled = cancel.disabled = true;
      job.fallback = true;
      const digest = await crypto.subtle.digest('SHA-256', data);
      const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      if (hash !== release.sha256.toLowerCase()) {
        fallback('لم تتطابق بصمة الملف مع الإصدار. أُهمل الملف. حدّث الصفحة قبل المحاولة مجددًا.');
        direct.hidden = true;
        return;
      }
      save.href = URL.createObjectURL(new Blob([data], {type:'application/vnd.android.package-archive'}));
      active = data = parts = null;
      switchTo(save, 'تمّ التحقّق من الملف. احفظه على جهازك ثم افتحه للتثبيت.');
      save.focus({preventScroll:true});
    } catch {
      if (active !== job) return;
      if (job.fallback) {
        job.abort();
        clearInterval(job.timer);
        fallback('تعذّر إكمال التنزيل السريع. يمكنك استخدام التنزيل المباشر.');
      } else pause(job, 'توقّف الاتصال. استأنف من الموضع نفسه أو استخدم التنزيل المباشر.');
    }
  }

  start.addEventListener('click', transfer);
  stop.addEventListener('click', () => {
    if (active && !stop.disabled) pause(active, 'التنزيل متوقّف مؤقتًا. أبقِ الصفحة مفتوحة لاستئنافه.');
  });
  cancel.addEventListener('click', () => {
    if (cancel.disabled || !data) return;
    if (active) {
      clearInterval(active.timer);
      active.abort();
    }
    active = data = parts = null;
    received = 0;
    node('meter').hidden = true;
    start.querySelector('span').textContent = 'تنزيل سريع';
    switchTo(start, 'أُلغي التنزيل وحُذفت الأجزاء المؤقتة.');
  });
  window.addEventListener('pagehide', event => {
    if (active && !stop.disabled) pause(active, 'استأنف التنزيل عند العودة إلى هذه الصفحة.');
    if (!event.persisted && save.hasAttribute('href')) URL.revokeObjectURL(save.href);
  });
  metadata();
})();
