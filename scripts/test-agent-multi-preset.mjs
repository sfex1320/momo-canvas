// 创意模板只用离线执行端口；宫格仍由生产切图函数逐像素验证。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), require = createRequire(import.meta.url);
const cache = path.resolve('work/build-cache/p19-multiint/presets');
const out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p19-multiint/presets/evidence');
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(out, { recursive: true });
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache, MOMO_P13_INTEG: process.env.MOMO_P13_INTEG ?? '1', MOMO_QA_CACHE: cache, MOMO_QA_VITE_CACHE: path.join(cache, 'vite') });
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const bundled = await build({ stdin: { contents: "export * from './src/core/agentRuntime/derivedCapabilities/creativePreset';export * from './src/core/agentRuntime/multiStepPreset';export {AI_PRESETS} from './src/core/aiPresets';export {buildGridPrompt,presetById} from './src/core/gridPresets';", resolveDir: root }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const module = { exports: {} }; new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(module, module.exports, require);
const api = module.exports, cases = [];
async function test(name, fn) { try { await fn(); cases.push({ name, passed: true }); console.log('PASS ' + name); } catch (error) { cases.push({ name, passed: false, error: String(error.stack ?? error) }); console.log('FAIL ' + name + ': ' + error.message); } }
const base = { presetId: 'ai-portrait', scene: '保留外套纹理', modelId: 'locked::image' };
await test('模板目录和中文参数校验完整且拒绝模型伪造提示词', () => {
  const c = api.creativePresetCapability;
  assert.equal(c.kind, 'creativePreset'); assert.equal(c.nodeKind, 'imageEdit'); assert.equal(c.multiStage, true); assert.equal(c.costClass, 'paid');
  assert.equal(c.plannerContext.presets.length, api.AI_PRESETS.length);
  for (const preset of api.AI_PRESETS) { const d = { ...base, presetId: preset.id }; c.validate(d); const plan = api.buildAgentCreativePreset(d); assert.equal(plan.presetId, preset.id); assert.equal(plan.imageData.modelId, base.modelId); assert.equal(plan.imageData.count, 1); assert.equal(plan.imageData.parallel, 1); assert.equal(plan.imageData.lang, 'zh'); }
  for (const invalid of [{}, { ...base, presetId: 'not-a-template' }, { ...base, scene: 1 }, { ...base, scene: 'x'.repeat(12001) }, { ...base, aspect: 'auto' }, { ...base, modelId: '' }, { ...base, prompt: '模型自行替换模板' }, { ...base, count: 25 }, { ...base, result: 'forged' }]) assert.throws(() => c.validate(invalid), /模板|场景|画幅|模型|参数/);
  for (const key of c.fields) assert(c.fieldSchema(key));
});
await test('单图与宫格沿原模板原文和现有尺寸规则', () => {
  const single = api.buildAgentCreativePreset(base);
  assert.equal(single.imageData.prompt, api.AI_PRESETS.find(p => p.id === base.presetId).prompt(base.scene)); assert.equal(single.expectedCount, 1); assert.equal(single.gridPresetId, undefined);
  const gridData = { ...base, presetId: 'ai-story4', aspect: '9:16' }, grid = api.buildAgentCreativePreset(gridData, 'banana');
  assert.equal(grid.gridPresetId, 'story4'); assert.equal(grid.expectedCount, 4); assert.equal(grid.imageData.prompt, api.buildGridPrompt(api.presetById('story4'), base.scene, '9:16')); assert.equal(grid.imageData.aspect, '9:16'); assert.equal(grid.imageData.resolution, '2K');
  const generic = api.buildAgentCreativePreset({ ...base, presetId: 'ai-board25' }, 'generic'); assert.equal(generic.expectedCount, 25); assert.equal(generic.imageData.width, 3840); assert.equal(generic.imageData.height, 2160);
});
await test('成功执行创建下游生图且只提交一次，记录真实子节点', async () => {
  const calls = [], result = await api.runAgentCreativePreset(base, { prepareImageGen: async d => { calls.push(['prepare', d.prompt]); return 'child-image'; }, generate: async (d, id) => { calls.push(['generate', d.prompt, id]); return { status: 'done', outputs: ['one-image'], nodeId: id }; }, inspect: async () => ({ w: 80, h: 60 }) });
  assert.equal(calls.length, 2); assert.equal(calls[1][2], 'child-image'); assert.equal(result.outputs.length, 1); assert.equal(result.facts.childNodeId, 'child-image'); assert.equal(result.facts.presetId, base.presetId); assert.match(result.report, /Agent.*模板/);
});
for (const [name, response, expected] of [
  ['模型拒绝或失败', { status: 'failed', outputs: [], error: '模型拒绝' }, 'failed'],
  ['输出不合格', { status: 'done', outputs: [] }, 'failed'],
  ['费用未知且未授权', { status: 'blocked', outputs: [], error: '费用未知，需明确授权' }, 'blocked'],
  ['已提交未知结果', { status: 'unknown', outputs: [], error: '已提交，结果待核对' }, 'unknown'],
]) await test(name + '不切图且不自动重投', async () => {
  let calls = 0, cuts = 0;
  await assert.rejects(() => api.runAgentCreativePreset({ ...base, presetId: 'ai-story4' }, { generate: async () => { calls++; return response; }, split: async () => { cuts++; return []; }, inspect: async () => ({ w: 80, h: 60 }) }), error => error.agentMultiStatus === expected);
  assert.equal(calls, 1); assert.equal(cuts, 0);
});
await test('坏尺寸与多张整图均拒绝，且不偷偷换模板', async () => {
  for (const response of [{ status: 'done', outputs: ['a', 'b'], nodeId: 'child' }, { status: 'done', outputs: ['a'], nodeId: 'child' }]) await assert.rejects(() => api.runAgentCreativePreset(base, { generate: async () => response, inspect: async () => ({ w: 0, h: 64 }) }), /图片|尺寸|一张/);
});

const port = Number(process.env.MOMO_QA_PORT ?? 2202);
assert(Number.isInteger(port) && port >= 1024 && port <= 65535 && !(port >= 1761 && port <= 1860), 'QA端口须合法且避开系统保留段');
const origin = 'http://127.0.0.1:' + port;
const server = await createServer({ root, configFile: false, cacheDir: path.join(cache, 'vite'), optimizeDeps: { entries: [] },
  plugins: [{ name: 'multi-preset-offline-page', configureServer(vite) { vite.middlewares.use('/__multi-preset', (_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><html><body>离线模板切图验证</body></html>'); }); } }],
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false, preTransformRequests: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } } });
let browser;
await test('四类宫格真实像素、镜序、尺寸、缺图与篡改均受检查', async () => {
  const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
  await server.listen();
  browser = await chromium.launch({ headless: true, args: ['--explicitly-allowed-ports=' + port], executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const page = await browser.newPage(), errors = [], external = [];
  page.on('pageerror', error => errors.push(String(error)));
  await page.route('**/*', route => { const u = new URL(route.request().url()); if (u.origin !== origin && !['data:', 'blob:'].includes(u.protocol)) { external.push(u.origin); return route.abort(); } return route.continue(); });
  await page.goto(origin + '/__multi-preset', { timeout: 120000 });
  const facts = await page.evaluate(async () => {
    const { runAgentCreativePreset, inspectAgentCreativePreset } = await import('/src/core/agentRuntime/multiStepPreset.ts');
    const { creativePresetCapability: c } = await import('/src/core/agentRuntime/derivedCapabilities/creativePreset.ts');
    const canvas = document.createElement('canvas'); canvas.width = 155; canvas.height = 101;
    const ctx = canvas.getContext('2d'), image = ctx.createImageData(155, 101);
    for (let i = 0; i < image.data.length; i += 4) { image.data[i] = i / 4 % 251; image.data[i + 1] = Math.floor(i / 620) % 251; image.data[i + 2] = i / 4 * 13 % 251; image.data[i + 3] = 255; }
    ctx.putImageData(image, 0, 0); const src = canvas.toDataURL('image/png'), results = [];
    for (const presetId of ['ai-story4', 'ai-time9', 'ai-shot9', 'ai-board25']) {
      const data = { presetId, scene: '静态离线桩', modelId: 'offline::image' };
      const result = await runAgentCreativePreset(data, { generate: async () => ({ status: 'done', outputs: [src], nodeId: 'child-' + presetId }) });
      const actual = await inspectAgentCreativePreset(result.outputs, data, result.facts);
      const outputData = { ...data, status: 'done', results: result.outputs.map(v => v.src), multiStepFacts: result.facts };
      const checks = result.outputs.flatMap((o, outputIndex) => c.outputChecks(outputData, { width: o.w, height: o.h, outputIndex, multiStepFacts: actual }));
      const missing = await inspectAgentCreativePreset(result.outputs.slice(1), data, result.facts);
      const altered = await inspectAgentCreativePreset(result.outputs, data, { ...result.facts, presetId: 'ai-portrait' });
      const swapped = await inspectAgentCreativePreset([...result.outputs].reverse(), data, result.facts);
      results.push({ presetId, count: result.outputs.length, allPassed: checks.every(v => v.passed), missingCountPassed: missing.countPassed, alteredTemplatePassed: altered.templateMatched, swappedPixelsPassed: swapped.geometryFacts.outputs.every(v => v.pixelsEqual) });
    }
    return results;
  });
  assert.deepEqual(errors, []); assert.deepEqual(external, []); assert.deepEqual(facts.map(v => v.count), [4, 9, 9, 25]);
  for (const row of facts) { assert(row.allPassed, row.presetId); assert.equal(row.missingCountPassed, false); assert.equal(row.alteredTemplatePassed, false); assert.equal(row.swappedPixelsPassed, false); }
  await fs.writeFile(path.join(out, 'real-pixels.json'), JSON.stringify({ facts, errors, externalRequests: external }, null, 2) + '\n');
});
await browser?.close(); await server.close();
await fs.writeFile(path.join(out, 'summary.json'), JSON.stringify({ passed: cases.filter(v => v.passed).length, failed: cases.filter(v => !v.passed).length, cases, realModelCalls: 0 }, null, 2) + '\n');
if (cases.some(v => !v.passed)) process.exitCode = 1;
