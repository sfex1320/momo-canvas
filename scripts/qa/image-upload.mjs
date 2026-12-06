import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
const errors = [], requests = [];
page.on('pageerror', e => errors.push(e.message));
await page.route('**/qa-image-api/**', async r => {
  requests.push({ url: r.request().url(), body: r.request().postData() });
  await r.fulfill({ json: { data: [{ b64_json: 'YWJj' }], candidates: [{ content: { parts: [{ inline_data: { mime_type: 'image/png', data: 'YWJj' } }] } }] } });
});
try {
  await page.goto(`http://[::1]:${Number(process.env.MOMO_QA_PORT??1430)}/scripts/qa/image-upload.html`, { timeout: 120000 });
  await page.getByTestId('image-request-settings').waitFor();
  const results = await page.evaluate(async () => {
    const q = window.uploadQA, checks = [];
    const check = (name, ok) => { checks.push({ name, passed: !!ok }); if (!ok) throw Error(name); };
    const dims = async src => { const i = new Image(); i.src = src; await i.decode(); return { w: i.width, h: i.height, i }; };
    const bytes = s => atob(s.split(',')[1]).length;
    const make = (w, h, alpha = false) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'), data = ctx.createImageData(w, h);
      let seed = 42;
      for (let p = 0; p < data.data.length; p += 4) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        data.data[p] = seed & 255; data.data[p + 1] = (seed >>> 8) & 255; data.data[p + 2] = (seed >>> 16) & 255;
        data.data[p + 3] = alpha ? (p / 4 % w < w / 2 ? 0 : 255) : 255;
      }
      ctx.putImageData(data, 0, 0); return c.toDataURL('image/png');
    };
    const cfg = { enabled: true, maxMB: 0.07, maxEdge: 800, maxMP: 0.3 };
    const src = make(1200, 800), alpha = make(1200, 800, true);
    check('旧配置迁移为600秒且压缩关闭', q.normalizeImageRequest().timeoutSeconds === 600 && !q.normalizeImageRequest().upload.enabled);
    const invalid = q.normalizeImageRequest({ timeoutSeconds: NaN, upload: { enabled: 'false', maxMB: -5, maxEdge: Infinity, maxMP: 'bad' } });
    check('导入异常值归一化', invalid.timeoutSeconds === 600 && !invalid.upload.enabled && invalid.upload.maxMB === 0 && invalid.upload.maxEdge === 4096 && invalid.upload.maxMP === 16);
    check('关闭压缩原字节保留', (await q.prepareImageUpload([src], undefined, { ...cfg, enabled: false })).refImages[0] === src);
    check('全零限制原字节保留', (await q.prepareImageUpload([src], undefined, { enabled: true, maxMB: 0, maxEdge: 0, maxMP: 0 })).refImages[0] === src);
    check('已达标不重编码', (await q.prepareImageUpload([src], undefined, { ...cfg, maxMB: 20, maxMP: 10, maxEdge: 2000 })).refImages[0] === src);
    const out = await q.prepareImageUpload([src, alpha], undefined, cfg);
    for (const [index, url] of out.refImages.entries()) {
      const d = await dims(url);
      check(`第${index + 1}张同时符合体积像素最长边`, bytes(url) <= cfg.maxMB * 1024 * 1024 && d.w * d.h <= cfg.maxMP * 1e6 && Math.max(d.w, d.h) <= cfg.maxEdge);
      check(`第${index + 1}张保持比例`, Math.abs(d.w / d.h - 1.5) < 0.02);
    }
    check('透明图保持PNG', out.refImages[1].startsWith('data:image/png;'));
    const transparent = await dims(out.refImages[1]);
    const canvas = document.createElement('canvas'); canvas.width = transparent.w; canvas.height = transparent.h;
    const ctx = canvas.getContext('2d'); ctx.drawImage(transparent.i, 0, 0);
    check('透明背景Alpha保持0', ctx.getImageData(5, 5, 1, 1).data[3] === 0);
    const pair = await q.prepareImageUpload([src], alpha, cfg);
    const a = await dims(pair.refImages[0]), b = await dims(pair.mask);
    check('原图蒙版尺寸完全一致且均满足体积限制', a.w === b.w && a.h === b.h && bytes(pair.mask) <= cfg.maxMB * 1024 * 1024 && bytes(pair.refImages[0]) <= cfg.maxMB * 1024 * 1024);
    try { await q.prepareImageUpload([src], make(20, 20, true), cfg); check('拒绝错位蒙版', false); } catch (e) { check('拒绝错位蒙版', e.message.includes('尺寸不一致')); }
    const ctrl = new AbortController(); ctrl.abort();
    try { await q.prepareImageUpload([src], undefined, cfg, ctrl.signal); check('取消不继续压缩', false); } catch (e) { check('取消不继续压缩', e.name === 'AbortError'); }
    q.useSettings.getState().update('imageRequest', { timeoutSeconds: 240, upload: cfg });
    const timeouts = [], setTimer = window.setTimeout;
    window.setTimeout = (fn, ms, ...args) => { timeouts.push(ms); return setTimer(fn, ms, ...args); };
    for (const protocol of ['openai', 'gemini']) {
      let spec;
      await q.generateImage({ id: 'qa', name: '隔离测试', protocol, model: 'gpt-image-2', baseUrl: `${location.origin}/qa-image-api/v1`, apiKey: '' },
        { operation: 'edit', prompt: '测试', refImages: [src], onRequestSpec: value => spec = value });
      if (protocol === 'openai') check('自动输出尺寸取压缩前原图', spec.requestedSize === '1200x800');
    }
    check('真实HTTP收到设置的240秒时限', timeouts.filter(n => n === 240000).length === 2);
    await q.runCustomFlow({ name: '隔离预设', submit: { url: `${location.origin}/qa-image-api/custom`, method: 'POST', body: '{}' } }, {}, undefined, undefined, { submitTimeoutMs: 123000 });
    check('预设提交透传独立时限', timeouts.includes(123000));
    window.setTimeout = setTimer;
    const originalFetch = window.fetch;
    window.fetch = (_url, init) => new Promise((_resolve, reject) => {
      if (init.signal.aborted) reject(init.signal.reason);
      else init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
    });
    try {
      await q.xfetch(`${location.origin}/qa-image-api/stall?key=secret-qa`, {}, { timeoutMs: 25 });
      check('真实本机超时可区分且密钥脱敏', false);
    } catch (e) { check('真实本机超时可区分且密钥脱敏', e.message.includes('本机') && e.message.includes('尚未收到响应头') && !e.message.includes('secret-qa')); }
    const stop = new AbortController(); stop.abort();
    try { await q.xfetch(`${location.origin}/qa-image-api/stall`, { signal: stop.signal }, { timeoutMs: 1000 }); check('主动停止不误报超时', false); }
    catch (e) { check('主动停止不误报超时', e.name === 'AbortError'); }
    window.fetch = originalFetch;
    return { checks, outputs: out.refImages.map(s => ({ mime: s.split(';')[0], bytes: bytes(s) })) };
  });
  assert.equal(requests.length, 3);
  assert.match(requests[0].body, /filename="ref_0.jpg"/);
  const gemini = JSON.parse(requests[1].body).contents[0].parts[0].inline_data;
  assert.equal(gemini.mime_type, 'image/jpeg');
  assert.ok(Buffer.from(gemini.data, 'base64').length <= 0.07 * 1024 * 1024);
  await page.getByLabel('生图等待时限（秒）').fill('360');
  await page.getByLabel('生图等待时限（秒）').blur();
  await page.getByLabel('单张大小（MB）').fill('2');
  await page.getByLabel('单张大小（MB）').blur();
  await page.waitForTimeout(600);
  await page.reload();
  await page.getByTestId('image-request-settings').waitFor();
  assert.equal(await page.getByLabel('生图等待时限（秒）').inputValue(), '360');
  assert.equal(await page.getByLabel('单张大小（MB）').inputValue(), '2');
  assert.deepEqual(errors, []);
  const dir = process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/image-upload';
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: `${dir}/settings.png`, fullPage: true });
  await writeFile(`${dir}/results.json`, JSON.stringify({ ...results, settingsPersisted: true, adapters: ['openai', 'gemini'], errors }, null, 2));
  console.log(`通过：${results.checks.length} 项图像/迁移检查，真实设置保存恢复，OpenAI/Gemini 上传副本与 MIME。`);
} finally { await browser.close(); }
