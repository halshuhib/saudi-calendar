// v3.8.8 بودكاست «تك الخليج»: تشغيل داخل الصفحة من Spotify/Anchor دون روابط خارجية.
// تشغيل: node tests/podcast-button-test.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const changes = fs.readFileSync(path.join(root, 'CHANGES.md'), 'utf8');

let passed = 0, failed = 0;
function ok(cond, name) {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name); }
}
const tick = () => new Promise(r => setImmediate(r));
async function ticks(n) { for (let i = 0; i < (n || 6); i++) await tick(); }

const FALLBACK_AUDIO = 'https://anchor.fm/s/11b918a18/podcast/play/131630959/https%3A%2F%2Fd3ctxlq1ktw2nl.cloudfront.net%2Fstaging%2F2026-11-17%2F04701453-fa16-4ddf-999b-43ed8a205d77.mp3';
const CENTRAL_URL = 'https://halshuhib.github.io/netguard-pro/podcast/latest.json';

// --- فحوص ثابتة ---
console.log('ثابت:');
ok(index.includes('<title>التقويم الهجري والميلادي السنوي - الإصدار 3.8.8</title>'), 'العنوان v3.8.8');
ok(index.includes("const APP_VERSION = '3.8.8'"), 'APP_VERSION 3.8.8');
ok(index.includes('saudi-calendar//v3.8.8//AR'), 'تعريف ICS v3.8.8');
ok(!index.includes('3.8.7'), 'لا بقايا 3.8.7 في الصفحة');
ok(sw.includes("const CACHE = 'saudi-calendar-v388'"), 'كاش PWA v388');
ok(changes.startsWith('# الإصدار 3.8.8'), 'CHANGES يبدأ بـ 3.8.8');
ok(index.includes('id="btnPodcast"') && index.includes('id="podcastAudio"'), 'زر ومشغّل صوت مضمّن');
ok(index.includes('preload="metadata"'), 'preload metadata ابتداءً');
ok(!/autoplay/i.test(index), 'لا autoplay إطلاقاً');
ok(!/instagram|facebook/i.test(index), 'لا إنستغرام/فيسبوك في الصفحة');
ok(!index.includes('window.open'), 'لا فتح نوافذ خارجية');
ok(index.includes(CENTRAL_URL), 'مصدر latest.json المركزي');
ok(index.includes(FALLBACK_AUDIO), 'صوت الحلقة الاحتياطية المضمّنة حرفياً');
ok(index.includes('أخبار التكنولوجيا اليومية: رقائق ووكلاء ومنافسة'), 'عنوان الحلقة الاحتياطية');
ok(index.includes("u.hostname === 'anchor.fm'"), 'سماح anchor.fm');
ok(index.includes("'.cloudfront.net'"), 'سماح *.cloudfront.net');
ok(index.includes('id="btnInstallApp"') && index.includes('id="txtAuthBtnLabel"'), 'زرا التثبيت والدخول باقيان');

// --- محاكاة DOM لسكريبت البودكاست الفعلي ---
const scriptMatch = index.match(/<script>\s*\/\/ ===== بودكاست[\s\S]*?<\/script>/);
ok(!!scriptMatch, 'سكريبت البودكاست موجود');
const scriptCode = scriptMatch[0].replace(/^<script>/, '').replace(/<\/script>$/, '');

function makeEl(id) {
  const classes = new Set(id === 'podcastPanel' || id === 'podcastStatus' || id === 'btnPodcastRetry' ? ['hidden'] : []);
  return {
    id, textContent: '', style: {}, attrs: {}, listeners: {},
    classList: {
      add: c => classes.add(c),
      remove: c => classes.delete(c),
      contains: c => classes.has(c)
    },
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
    fire(ev, arg) { (this.listeners[ev] || []).forEach(fn => fn(arg || {})); },
    click() { this.fire('click'); }
  };
}
function makeAudio() {
  const el = makeEl('podcastAudio');
  Object.assign(el, {
    src: '', preload: 'metadata', paused: true, ended: false,
    currentTime: 0, error: null, playCalls: 0, pauseCalls: 0, loadCalls: 0,
    play() { this.playCalls++; this.paused = false; this.ended = false; return Promise.resolve(); },
    pause() { this.pauseCalls++; this.paused = true; },
    load() { this.loadCalls++; }
  });
  return el;
}
function run(fetchImpl) {
  const els = {};
  ['btnPodcast', 'podcastPanel', 'podcastTitle', 'podcastDate', 'podcastStatus', 'btnPodcastRetry', 'btnClosePodcast']
    .forEach(id => { els[id] = makeEl(id); });
  els.podcastAudio = makeAudio();
  const fetches = [];
  let idleCb = null;
  const sandbox = {
    console, URL, Promise,
    document: {
      getElementById: id => els[id] || null,
      addEventListener: () => {}
    },
    window: {
      requestIdleCallback: cb => { idleCb = cb; },
      setTimeout: () => {}
    },
    fetch: url => { fetches.push(url); return fetchImpl(url); }
  };
  vm.createContext(sandbox);
  vm.runInContext(scriptCode, sandbox);
  return { els, fetches, runIdle: () => idleCb && idleCb() };
}
const jsonRes = data => Promise.resolve({ ok: true, json: () => Promise.resolve(data) });

(async () => {
  console.log('سلوك:');
  // ١) عند التحميل: جلب مركزي غير حاجب + تجهيز احتياطي، بلا تشغيل
  let pending;
  let env = run(() => new Promise(res => { pending = res; }));
  ok(env.fetches.length === 1 && env.fetches[0] === CENTRAL_URL, 'جلب latest.json عند التحميل');
  ok(env.els.podcastAudio.src === FALLBACK_AUDIO, 'الصوت الاحتياطي مجهّز فوراً');
  ok(env.els.podcastTitle.textContent.includes('رقائق ووكلاء ومنافسة'), 'عنوان الاحتياطية ظاهر في اللوحة');
  ok(env.els.podcastAudio.playCalls === 0, 'لا تشغيل تلقائي عند التحميل');

  // ٢) النقرة الأولى تشغّل فوراً دون انتظار الجلب، ثم إيقاف/استئناف واضح
  env.els.btnPodcast.click();
  ok(env.els.podcastAudio.playCalls === 1, 'النقرة الأولى play فوري قبل اكتمال الجلب');
  ok(!env.els.podcastPanel.classList.contains('hidden'), 'اللوحة فتحت داخل الصفحة');
  ok(env.els.btnPodcast.textContent.includes('إيقاف مؤقت'), 'الزر صار إيقافاً مؤقتاً واضحاً');
  env.els.btnPodcast.click();
  ok(env.els.podcastAudio.pauseCalls === 1 && env.els.btnPodcast.textContent.includes('استئناف'), 'إيقاف ثم زر استئناف');
  env.els.btnPodcast.click();
  ok(env.els.podcastAudio.playCalls === 2, 'الاستئناف يعمل');
  // تجهيز الصوت عند الخمول لا يقاطع التشغيل
  env.runIdle();
  ok(env.els.podcastAudio.preload === 'auto', 'preload auto عند الخمول');
  pending({ ok: true, json: () => Promise.resolve({ title: 'حلقة مركزية', date: '2026-12-18', audioUrl: 'https://d3ctxlq1ktw2nl.cloudfront.net/x.mp3' }) });
  await ticks();
  ok(env.els.podcastAudio.src === FALLBACK_AUDIO, 'لا مقاطعة لحلقة تعمل عند وصول المركزي');

  // ٣) مركزي صالح قبل التشغيل: يُعتمد صوته (cloudfront)
  env = run(() => jsonRes({ title: 'حلقة مركزية', date: '2026-12-18', audioUrl: 'https://d3ctxlq1ktw2nl.cloudfront.net/x.mp3' }));
  await ticks();
  ok(env.els.podcastAudio.src === 'https://d3ctxlq1ktw2nl.cloudfront.net/x.mp3', 'اعتماد صوت cloudfront المركزي');
  ok(env.els.podcastTitle.textContent === 'حلقة مركزية', 'اعتماد عنوان المركزي');
  ok(env.els.podcastStatus.classList.contains('hidden'), 'لا رسالة خطأ عند نجاح المركزي');

  // ٤) مركزي بلا صوت مسموح (روابط اجتماعية فقط / نطاق غريب / http): احتياطي + رسالة + إعادة
  for (const [label, data] of [
    ['اجتماعي فقط', { title: 'س', date: '2026-12-17', audioUrl: '', instagramUrl: 'https://www.instagram.com/reel/x/' }],
    ['نطاق غريب', { title: 'س', date: '2026-12-17', audioUrl: 'https://evil.example.com/x.mp3' }],
    ['http', { title: 'س', date: '2026-12-17', audioUrl: 'http://anchor.fm/x.mp3' }],
    ['cloudfront مزيف', { title: 'س', date: '2026-12-17', audioUrl: 'https://cloudfront.net.evil.com/x.mp3' }]
  ]) {
    env = run(() => jsonRes(data));
    await ticks();
    ok(env.els.podcastAudio.src === FALLBACK_AUDIO, 'رفض المركزي (' + label + ') وبقاء الاحتياطي');
    ok(!env.els.podcastStatus.classList.contains('hidden'), 'رسالة خطأ ظاهرة (' + label + ')');
    ok(!env.els.btnPodcastRetry.classList.contains('hidden'), 'زر إعادة ظاهر (' + label + ')');
  }

  // ٥) فشل الجلب ثم إعادة المحاولة تنجح وتشغّل
  let attempt = 0;
  env = run(() => (++attempt === 1)
    ? Promise.reject(new Error('offline'))
    : jsonRes({ title: 'بعد الإعادة', date: '2026-12-18', audioUrl: 'https://anchor.fm/s/11b918a18/podcast/play/1/x.mp3' }));
  await ticks();
  ok(env.els.podcastAudio.src === FALLBACK_AUDIO && !env.els.btnPodcastRetry.classList.contains('hidden'),
    'فشل الجلب: احتياطي + إعادة');
  env.els.btnPodcastRetry.click();
  await ticks();
  ok(attempt === 2, 'الإعادة أعادت الجلب');
  ok(env.els.podcastAudio.playCalls === 1, 'الإعادة شغّلت الحلقة داخل الصفحة');
  ok(env.els.podcastTitle.textContent === 'بعد الإعادة', 'الإعادة اعتمدت الحلقة الجديدة');

  // ٦) خطأ صوت: رسالة + إعادة فقط
  env = run(() => jsonRes({ title: 'ح', date: '2026-12-17', audioUrl: FALLBACK_AUDIO }));
  await ticks();
  env.els.podcastAudio.fire('error');
  ok(!env.els.podcastStatus.classList.contains('hidden') && !env.els.btnPodcastRetry.classList.contains('hidden'),
    'خطأ الصوت: رسالة وزر إعادة');

  // ٧) الإغلاق يوقف ويخفي
  env.els.btnPodcast.click();
  env.els.btnClosePodcast.click();
  ok(env.els.podcastAudio.paused && env.els.podcastPanel.classList.contains('hidden'), 'الإغلاق يوقف ويخفي اللوحة');

  console.log('\n' + passed + ' ناجح، ' + failed + ' فاشل');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
