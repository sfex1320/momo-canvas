// 表情模板只使用离线图片；旧模板的提示词、尺寸和字段用完整快照散列锁定。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { createServer } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), require = createRequire(import.meta.url);
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/stk-wire/agent');
const out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? path.join(cache, 'evidence'));
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(out, { recursive: true });
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache, MOMO_P13_INTEG: process.env.MOMO_P13_INTEG ?? '1', MOMO_QA_CACHE: cache, MOMO_QA_VITE_CACHE: path.join(cache, 'vite') });
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const bundle = await build({ stdin: { contents: "export * from './src/core/agentRuntime/derivedCapabilities/creativePreset';export * from './src/core/agentRuntime/multiStepPreset';export * from './src/core/aiPresets';export * from './src/core/gridPresets';", resolveDir: root }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const module = { exports: {} }; new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, require);
const api = module.exports, cases = [];
async function test(name, fn) { try { await fn(); cases.push({ name, passed: true }); console.log('PASS ' + name); } catch (error) { cases.push({ name, passed: false, error: String(error.stack ?? error) }); console.log('FAIL ' + name + ': ' + error.message); } }
const oldIds = ['shot9', 'time9', 'story4', 'board25'];
await test('旧模板字段、全部画幅、三家族尺寸和提示词逐字节不变', () => {
  const rows = {
    ai: api.AI_PRESETS.filter(p => !['ai-sticker9', 'ai-sticker16'].includes(p.id)).map(p => ({ ...p, prompt: p.prompt ? ['', '旧场景 old scene'].map(s => p.prompt(s)) : undefined })),
    grid: api.GRID_PRESETS.filter(p => oldIds.includes(p.id)).map(p => ({ preset: p, outputs: ['16:9', '9:16', '1:1'].map(aspect => ({ aspect, prompt: api.buildGridPrompt(p, '旧场景 old scene', aspect), sizes: ['generic', 'gpt', 'banana'].map(f => api.gridSizePatch(p, f, aspect)) })) })),
  };
  assert.equal(createHash('sha256').update(JSON.stringify(rows)).digest('hex'), '68cb41ef8cf3dbedcafd815131ac0387ae21e4dbba20a41011d270eece998fe6');
});
await test('9/16表情模板只用方形，GPT合法2048尺寸，Banana2K', () => {
  for (const [id, n] of [['sticker9', 3], ['sticker16', 4]]) {
    const grid = api.presetById(id); assert(grid, '表情宫格模板必须存在'); assert.equal(grid.n, n);
    const ai = api.AI_PRESETS.find(p => p.gridPresetId === id); assert.equal(ai.id, 'ai-' + id); assert.equal(ai.aspect, '1:1');
    assert.deepEqual(api.gridDims(grid, '9:16'), { w: 2048, h: 2048 });
    for (const family of ['gpt', 'generic']) { const p = api.buildAgentCreativePreset({ presetId: ai.id }, family); assert.equal(p.expectedCount, n * n); assert.equal(p.imageData.width, 2048); assert.equal(p.imageData.height, 2048); }
    const p = api.buildAgentCreativePreset({ presetId: ai.id }, 'banana'); assert.equal(p.imageData.aspect, '1:1'); assert.equal(p.imageData.resolution, '2K');
    assert.throws(() => api.buildAgentCreativePreset({ presetId: ai.id, aspect: '16:9' }), /表情.*1:1|表情.*方形/);
  }
});
await test('表情参数有界、只允许表情模板、不接受空或超长项目', () => {
  const valid = { presetId: 'ai-sticker9', expressions: ['开心大笑', '挥手'], background: 'key' };
  api.validateAgentCreativePreset(valid);
  assert.equal(api.creativePresetCapability.fieldSchema('expressions').maxItems, 16);
  assert.deepEqual(api.creativePresetCapability.fieldSchema('background').enum, ['transparent', 'key']);
  for (const patch of [{ expressions: '开心' }, { expressions: [''] }, { expressions: [' '.repeat(3)] }, { expressions: [2] }, { expressions: ['x'.repeat(41)] }, { expressions: Array(10).fill('开心') }, { background: 'white' }]) assert.throws(() => api.validateAgentCreativePreset({ ...valid, ...patch }), /表情|背景/);
  for (const presetId of ['ai-portrait', 'ai-shot9']) for (const patch of [{ expressions: [] }, { background: 'key' }]) assert.throws(() => api.validateAgentCreativePreset({ presetId, ...patch }), /仅.*表情|只.*表情/);
});
await test('按模型能力选透明或键色，显式不支持透明时拒绝', async () => {
  const data = { presetId: 'ai-sticker16', expressions: ['自定义挥手'], scene: '3D 黏土' };
  const keyed = api.buildAgentCreativePreset(data, 'banana', { transparentSupported: false, keyColor: '#FF00FF' });
  assert.equal(keyed.sticker.background, 'key'); assert.equal(keyed.sticker.keyColor, '#FF00FF'); assert.equal(keyed.imageData.background, undefined);
  assert.equal(keyed.imageData.stickerExpressions.length, 16); assert.equal(keyed.imageData.stickerExpressions[0], '自定义挥手');
  const transparent = api.buildAgentCreativePreset(data, 'gpt', { transparentSupported: true }); assert.equal(transparent.imageData.background, 'transparent');
  assert.throws(() => api.buildAgentCreativePreset({ ...data, background: 'transparent' }, 'banana', { transparentSupported: false }), /不支持透明/);
  let calls = 0;
  await assert.rejects(() => api.runAgentCreativePreset({ ...data, background: 'transparent' }, { transparentSupported: false, generate: async () => { calls++; return { status: 'failed', outputs: [] }; } }), /不支持透明/);
  assert.equal(calls, 0, '不支持的透明要求必须在提交前拒绝');
  assert.match(keyed.imageData.prompt, /不画.*文字.*字母.*数字.*标点/); assert.match(keyed.imageData.prompt, /10%/); assert.match(keyed.imageData.prompt, /#FF00FF/); assert.match(keyed.imageData.prompt, /3D 黏土/);
  for (const label of keyed.imageData.stickerExpressions) assert(keyed.imageData.prompt.includes(label), label);
  for (const label of ['开心大笑','比心','点赞','哭泣','生气','震惊','害羞','疑问','无语','困了','加油','谢谢','OK','再见','委屈','得意']) assert(api.buildAgentCreativePreset({ presetId: 'ai-sticker16' }).imageData.prompt.includes(label), label);
  for (const presetId of ['ai-sticker9','ai-sticker16']) { const plan=api.buildAgentCreativePreset({presetId,scene:'日系卡通',subject:'柯基，黄白毛，蓝绿胸背带'},'gpt',{transparentSupported:true}); assert(plan.imageData.prompt.length<=1200); assert.match(plan.imageData.prompt,/柯基，黄白毛，蓝绿胸背带/); assert.match(plan.imageData.prompt,/同一.*角色/); assert.match(plan.imageData.prompt,/每格.*一个/); assert.match(plan.imageData.prompt,/10%/); assert.match(plan.imageData.prompt,/不画格线/); assert.match(plan.imageData.prompt,/全透明/); }
  // stk3-w：用户实测「主体说明超40字」整单失败后放宽为画风≤60、外观要求≤160（更长确定性压缩，原文≤12000）；放宽后提示词仍须≤1200。
  for (const subject of ['柯'.repeat(40),'柯'.repeat(160),'柯'.repeat(400)]) assert(api.buildAgentCreativePreset({presetId:'ai-sticker16',expressions:Array(16).fill('表情'.repeat(20)),scene:'风'.repeat(60),subject}).imageData.prompt.length<=1200);
  for (const patch of [{scene:'风'.repeat(61)},{subject:'柯'.repeat(12001)},{captionStyle:'comic'},{subject:'柯基 data:image/png;base64,AAAA'},{subject:'柯基，预算10元，重试2次'}]) assert.throws(()=>api.validateAgentCreativePreset({presetId:'ai-sticker9',...patch}),/画风|主体|角色外观|样式/);
  assert(!/write (?:the )?(?:Chinese|labels|text)/i.test(keyed.imageData.prompt));
});

await test('表情配字沿本地规则校验、保留原话且不写入模型提示词', async () => {
  const data = { presetId: 'ai-sticker9', captions: ['收到\n谢谢', '', '😀'.repeat(40)], captionPosition: 'top', captionStyle:'cartoon' };
  const plan = api.buildAgentCreativePreset(data, 'gpt', { transparentSupported: true });
  assert.equal(plan.sticker.captions.length, 9);
  assert.deepEqual(plan.sticker.captions.slice(0, 3), data.captions);
  assert.equal(plan.imageData.stickerCaptionPosition, 'top'); assert.equal(plan.imageData.stickerCaptionStyle,'cartoon'); assert.equal(plan.sticker.captionStyle,'cartoon'); assert.deepEqual(api.creativePresetCapability.fieldSchema('captionStyle').enum,['default','cartoon']);
  assert.deepEqual(plan.imageData.stickerCaptions, plan.sticker.captions);
  assert(!plan.imageData.prompt.includes('收到\n谢谢'));
  assert.deepEqual(api.creativePresetCapability.fieldSchema('captionPosition').enum, ['bottom', 'top']);
  assert.equal(api.creativePresetCapability.fieldSchema('captions').maxItems, 16);
  assert.equal(api.buildAgentCreativePreset({ presetId: 'ai-sticker9', captions: ['收到'] }).sticker.captionPosition, 'bottom');
  assert.equal(api.buildAgentCreativePreset({ presetId: 'ai-sticker16', captions: Array(16).fill('收到') }).sticker.captions.length, 16);
  assert.throws(() => api.validateAgentCreativePreset({ presetId: 'ai-sticker16', captions: Array(17).fill('收到') }), /配字/);
  for (const patch of [{ captions: '收到' }, { captions: [2] }, { captions: [' '.repeat(3)] }, { captions: ['字'.repeat(41)] }, { captions: ['一\n二\n三'] }, { captions: ['含\t制表'] }, { captions: Array(10).fill('收到') }, { captionPosition: 'center' }, { captionPosition: ['top'] }, { captionPosition: ['bottom'] }, { captionPosition: {} }]) assert.throws(() => api.validateAgentCreativePreset({ ...data, ...patch }), /配字|文字/);
  for (const presetId of ['ai-portrait', 'ai-shot9']) for (const patch of [{ captions: [] }, { captionPosition: 'bottom' },{captionStyle:'cartoon'},{subject:'角色'}]) assert.throws(() => api.validateAgentCreativePreset({ presetId, ...patch }), /仅.*表情|只.*表情/);
  let calls = 0;
  await assert.rejects(() => api.runAgentCreativePreset({ ...data, captionPosition: ['top'] }, { generate: async () => { calls++; return { status: 'failed', outputs: [] }; } }), /配字位置/);
  assert.equal(calls, 0, '错误的配字参数必须在图片请求前拒绝');
});

const port = Number(process.env.MOMO_QA_PORT);
assert(Number.isInteger(port) && port >= 1 && port <= 65535, '请通过MOMO_QA_PORT提供合法QA端口');
const origin = 'http://127.0.0.1:' + port;
const server = await createServer({ root, configFile: false, cacheDir: path.join(cache, 'vite'), optimizeDeps: { entries: [] },
  plugins: [{ name: 'sticker-preset-offline', configureServer(vite) { vite.middlewares.use('/__sticker-preset', (_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><html><body>离线表情模板检查</body></html>'); }); } }],
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false, preTransformRequests: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } } });
let browser;
try {
  await test('真实本地拆分和检查通过，缺图、顺序、像素、透明和模板篡改被拒绝', async () => {
    const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
    await server.listen(); browser = await chromium.launch({ headless: true, args: ['--explicitly-allowed-ports=' + port], executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
    const page = await browser.newPage(), errors = [], external = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.route('**/*', route => { const u = new URL(route.request().url()); if (u.origin !== origin && !['data:', 'blob:'].includes(u.protocol)) { external.push(u.origin); return route.abort(); } return route.continue(); });
    await page.goto(origin + '/__sticker-preset', { timeout: 120000 });
    const facts = await page.evaluate(async () => {
      const { runAgentCreativePreset, inspectAgentCreativePreset } = await import('/src/core/agentRuntime/multiStepPreset.ts');
      const { creativePresetCapability: capability } = await import('/src/core/agentRuntime/derivedCapabilities/creativePreset.ts');
      const rows = [];
      for (const [n, transparent, greenReference] of [[3, true, false], [4, false, false], [3, false, true]]) {
        const c = document.createElement('canvas'); c.width = c.height = n * 96; const ctx = c.getContext('2d');
        if (!transparent) { ctx.fillStyle = greenReference ? '#FF00FF' : '#00FF00'; ctx.fillRect(0, 0, c.width, c.height); }
        for (let i = 0; i < n * n; i++) { ctx.fillStyle = `rgb(${50 + i * 8},${20 + i},${80 + i * 7})`; ctx.fillRect(i % n * 96 + 25, Math.floor(i / n) * 96 + 20, 42, 50); }
        const src = c.toDataURL('image/png');
        const reference = document.createElement('canvas'); reference.width = reference.height = 32;
        const rctx = reference.getContext('2d'); rctx.fillStyle = greenReference ? '#00FF00' : '#664433'; rctx.fillRect(0, 0, 32, 32);
        const data = { presetId: 'ai-sticker' + n * n, modelId: 'offline::image', scene: 'Q版' }; let calls = 0;
        const result = await runAgentCreativePreset(data, { transparentSupported: transparent, source: reference.toDataURL('image/png'), generate: async imageData => { calls++; if (!transparent) { if (imageData.stickerKeyColor !== (greenReference ? '#FF00FF' : '#00FF00')) throw Error('测试模型背景与选定键色不一致'); } return { status: 'done', outputs: [src], nodeId: 'child-sticker' }; } });
        const actual = await inspectAgentCreativePreset(result.outputs, data, result.facts);
        const outputData = { ...data, status: 'done', results: result.outputs.map(o => o.src), multiStepFacts: result.facts };
        const checks = result.outputs.flatMap((o, outputIndex) => capability.outputChecks(outputData, { width: o.w, height: o.h, outputIndex, multiStepFacts: actual }));
        const missing = await inspectAgentCreativePreset(result.outputs.slice(1), data, result.facts);
        const swapped = await inspectAgentCreativePreset([...result.outputs].reverse(), data, result.facts);
        const forged = await inspectAgentCreativePreset(result.outputs, data, { ...result.facts, prompt: 'forged' });
        const bad = document.createElement('canvas'); bad.width = result.outputs[0].w; bad.height = result.outputs[0].h; const bctx = bad.getContext('2d'); bctx.fillStyle = '#fff'; bctx.fillRect(0, 0, bad.width, bad.height);
        const opaque = await inspectAgentCreativePreset([{ ...result.outputs[0], src: bad.toDataURL('image/png') }, ...result.outputs.slice(1)], data, result.facts);
        rows.push({ n, calls, count: result.outputs.length, background: result.facts.sticker.background, keyColor: result.facts.sticker.keyColor, allPassed: checks.every(c => c.passed), failedChecks: checks.filter(c => !c.passed), first: actual.geometryFacts.outputs[0], transparentCount: checks.filter(c => c.rule === 'sticker-transparent').length, required: capability.requiredChecksFor(data), missing: missing.countPassed, swapped: swapped.geometryFacts.outputs.every(o => o.pixelsEqual), forged: forged.templateMatched, opaque: opaque.geometryFacts.outputs[0].transparentPassed, method: actual.geometryFacts.method });
      }
      return rows;
    });
    await fs.writeFile(path.join(out, 'pixels.json'), JSON.stringify({ facts, errors, externalRequests: external }, null, 2) + '\n');
    assert.deepEqual(errors, []); assert.deepEqual(external, []);
    for (const row of facts) { assert.equal(row.calls, 1); assert.equal(row.count, row.n ** 2); assert.equal(row.allPassed, true); assert.equal(row.transparentCount, row.count); assert(row.required.includes('sticker-transparent')); assert.equal(row.missing, false); assert.equal(row.swapped, false); assert.equal(row.forged, false); assert.equal(row.opaque, false); assert.equal(row.method, 'object'); }
    assert.deepEqual(facts.map(r => r.background), ['transparent', 'key', 'key']);
    assert.deepEqual(facts.map(r => r.keyColor), [undefined, '#00FF00', '#FF00FF']);
  });
  await test('配字逐格执行并重验框外像素，拒绝无配字、框外改动和伪造字框字体', async () => {
    const page = await browser.newPage();
    await page.goto(origin + '/__sticker-preset', { timeout: 120000 });
    const facts = await page.evaluate(async () => {
      const { runAgentCreativePreset, inspectAgentCreativePreset } = await import('/src/core/agentRuntime/multiStepPreset.ts');
      const { creativePresetCapability: capability } = await import('/src/core/agentRuntime/derivedCapabilities/creativePreset.ts');
      const { splitStickerImage } = await import('/src/core/stickerPixelClient.ts');
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 384;
      const ctx = canvas.getContext('2d'); ctx.globalAlpha = 254 / 255;
      for (let i = 0; i < 9; i++) { ctx.fillStyle = `rgb(${60 + i * 12},40,120)`; ctx.fillRect(i % 3 * 128 + 22, Math.floor(i / 3) * 128 + 18, 80, 92); }
      const source = canvas.toDataURL('image/png'), results = [];
      for (const position of ['bottom', 'top']) {
        const data = { presetId: 'ai-sticker9', captions: ['收到\n谢谢', '', '好呀'], captionPosition: position,captionStyle:position==='top'?'cartoon':'default' };
        let calls = 0;
        const result = await runAgentCreativePreset(data, { transparentSupported: true, generate: async request => { calls++; if (request.prompt.includes('收到\n谢谢')) throw Error('配字不应发送给模型'); return { status: 'done', outputs: [source], nodeId: 'caption-sheet' }; } });
        const raw = await splitStickerImage(source, { n: 3, background: 'transparent' });
        const actual = await inspectAgentCreativePreset(result.outputs, data, result.facts);
        const checks = (facts, outputs = result.outputs) => outputs.flatMap((output, outputIndex) => capability.outputChecks({ ...data, status: 'done', results: outputs.map(row => row.src) }, { width: output.w, height: output.h, outputIndex, multiStepFacts: facts }));
        const unchanged = await inspectAgentCreativePreset(raw.cells.map(cell => ({ src: cell.src, w: cell.w, h: cell.h })), data, result.facts);
        const image = new Image(); image.src = result.outputs[0].src; await image.decode();
        const corrupt = document.createElement('canvas'); corrupt.width = image.width; corrupt.height = image.height;
        const cctx = corrupt.getContext('2d'); cctx.drawImage(image, 0, 0); cctx.fillStyle = '#ff00ff'; cctx.fillRect(0, 0, 1, 1);
        const tampered = await inspectAgentCreativePreset([{ ...result.outputs[0], src: corrupt.toDataURL('image/png') }, ...result.outputs.slice(1)], data, result.facts);
        const forged = structuredClone(result.facts); forged.sticker.cells[0].caption.box = { x: -1, y: -1, w: 10000, h: 10000 };
        const forgedBox = await inspectAgentCreativePreset(result.outputs, data, forged);
        const badFont = structuredClone(result.facts); badFont.sticker.cells[0].caption.fontUsed = 'forged';
        const forgedFont = await inspectAgentCreativePreset(result.outputs, data, badFont);
        const badStyle=structuredClone(result.facts);badStyle.sticker.captionStyle=data.captionStyle==='cartoon'?'default':'cartoon';const forgedStyle=await inspectAgentCreativePreset(result.outputs,data,badStyle);
        results.push({ position, calls, count: result.outputs.length, allPassed: checks(actual).every(row => row.passed), checks: checks(actual), unchangedRejected: checks(unchanged).some(row => !row.passed), outsideRejected: checks(tampered).some(row => !row.passed), forgedBoxRejected: checks(forgedBox).some(row => !row.passed), forgedFontRejected: checks(forgedFont).some(row => !row.passed),forgedStyleRejected:checks(forgedStyle).some(row=>!row.passed), uncaptionedSame: result.outputs[1].src === raw.cells[1].src, rows: actual.geometryFacts.outputs, saved: result.facts.sticker.cells, reportDetail: result.reportDetail });
      }
      return results;
    });
    await fs.writeFile(path.join(out, 'captions.json'), JSON.stringify(facts, null, 2) + '\n');
    for (const row of facts) {
      assert.equal(row.calls, 1); assert.equal(row.count, 9); assert.equal(row.allPassed, true, JSON.stringify(row.checks.filter(check => !check.passed)));
      assert.equal(row.uncaptionedSame, true);
      for (const key of ['unchangedRejected', 'outsideRejected', 'forgedBoxRejected', 'forgedFontRejected','forgedStyleRejected']) assert.equal(row[key], true, key);
      for (const index of [0, 2]) { const caption = row.rows[index].caption; assert.equal(caption.outsidePixelsEqual, true); assert(caption.changedInsidePixels > 0); assert.equal(caption.boxPassed, true); assert(caption.fontUsed); assert.equal(caption.text, row.saved[index].caption.text); assert(row.reportDetail.includes(caption.fontUsed)); }
      assert.equal(row.rows[1].caption, undefined);
    }
  });
} finally { await browser?.close(); await server.close(); }
await fs.writeFile(path.join(out, 'summary.json'), JSON.stringify({ passed: cases.filter(v => v.passed).length, failed: cases.filter(v => !v.passed).length, cases, realModelCalls: 0 }, null, 2) + '\n');
if (cases.some(v => !v.passed)) process.exitCode = 1;
