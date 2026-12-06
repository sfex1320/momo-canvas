import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { after, before, test } from 'node:test';

const require = createRequire(import.meta.url);
const esbuild = createRequire(require.resolve('vite'))('esbuild');
const { chromium } = (() => {
  try { return require('playwright'); } catch {
    return createRequire('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/placeholder.js')('playwright');
  }
})();
const boundaries = {
  'stores/boardStore': 'export const useBoard={getState:()=>qa.board.getState(),subscribe:fn=>qa.board.subscribe(fn)};',
  'stores/uiStore': 'export const toast=()=>{};export const pushError=()=>{};export const useUi={getState:()=>({})};',
  'stores/settingsStore': 'export const useSettings={getState:()=>({settings:{budget:{},pricing:{overrides:{}},comfy:{host:""}}})};export const providersOfRole=()=>[];export const resolveModelCard=(...args)=>{qa.models.push(args);return qa.card;};export const describeModelSelection=(role,key)=>{qa.selections.push([role,key]);return key?{source:"node",key:qa.card.id+"::"+qa.card.model}:{source:"default"};};',
  'stores/usageStore': 'export const useUsage={getState:()=>({record:(...args)=>qa.usage.push(args)})};',
  'capability/budget': 'export const budgetGate=(...args)=>{qa.budget.push(args);return {allowed:true,ok:true};};',
  'services/llm': 'export const chatStream=(...args)=>qa.chat(...args);',
  'nodeImages': 'export const nodeMainImage=node=>node?.data.src;',
  'localModelRegistry': 'export const modelFilePath=async()=>undefined;export const bundledModelPath=async()=>undefined;',
  'services/posterLocal': 'export const posterFonts=async()=>[];export const recognizePoster=async()=>{throw Error("不应调用 OCR");};export const repairPoster=recognizePoster;',
  'services/assetFiles': [
    'export const assetsDir=async()=>"G:/qa";export const assetUrl=path=>path;export const localAssetPath=()=>null;',
    'export async function fetchBytes(src){return {bytes:qa.inputs[src],mime:"image/png"};}',
    'export async function storeAssetFile(bytes,ext){if(ext!=="png")throw Error("预览必须是 PNG");const path="preview-"+qa.saves++;qa.inputs[path]=bytes;return {path};}',
    'export async function deleteAssetFile(path){delete qa.inputs[path];}',
    'const unused=()=>{throw Error("不应调用其他资产接口");};export const assetToBlob=unused,assetToBlobUrl=unused,assetToDataUrl=unused,controlledImageAssetId=unused,extFromMime=unused,kindFromExt=unused,makeImageThumb=unused,makeVideoThumb=unused,mimeFromExt=unused,sniffExt=unused;',
  ].join('\n'),
  '@tauri-apps/api/core': 'export class Resource{};export class Channel{};export const convertFileSrc=path=>path;export const invoke=async()=>{throw Error("不应调用原生接口");};',
};
const stubs = new Map(Object.entries(boundaries).map(([id, source]) => [id.startsWith('@') ? id : resolve('src/core', id), source]));
const bundle = await esbuild.build({
  stdin: { resolveDir: process.cwd(), contents: `
    export * from './src/core/vectorRebuild/llmSvg';
    export * from './src/core/vectorRebuild';
    export { partVectorTargetId } from './src/core/vectorRebuild/store';
    export { readPartVector } from './src/core/partsVector';
    export { quickElementFingerprint } from './src/core/quickElementRules';
    export { createStore } from 'zustand/vanilla';
  ` },
  bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'wave', logLevel: 'error',
  define: { 'import.meta.env.DEV': 'false', 'import.meta.hot': 'undefined' },
  plugins: [{ name: 'llm-svg-host-boundary', setup(build) {
    build.onResolve({ filter: /.*/ }, args => {
      const id = args.path.startsWith('.') ? resolve(dirname(args.importer), args.path) : args.path;
      return stubs.has(id) ? { path: id, namespace: 'qa-boundary' } : undefined;
    });
    build.onLoad({ filter: /.*/, namespace: 'qa-boundary' }, args => ({ contents: stubs.get(args.path) }));
  } }],
});

let browser;
let page;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.MOMO_QA_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  page = await browser.newPage();
  await page.route('**/*', route => route.request().url() === 'http://localhost:8189/'
    ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>矢量精绘验收</title>' }) : route.abort());
  await page.goto('http://localhost:8189/');
  await page.evaluate(() => { window.__TAURI_INTERNALS__ = {}; });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => {
    const size = { width: 80, height: 60 };
    const canvas = new OffscreenCanvas(size.width, size.height);
    const context = canvas.getContext('2d');
    context.fillStyle = '#ff0000';
    context.fillRect(12, 10, 52, 38);
    const pixels = context.getImageData(0, 0, size.width, size.height);
    const svg = (body, width = 80, height = 60) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${body}</svg>`;
    const correct = svg('<rect x="12" y="10" width="52" height="38" fill="#ff0000"/>');
    const wrong = svg('<rect x="55" y="38" width="23" height="20" fill="#0000ff"/>');
    const card = { id: 'qa-vision', role: 'chat', name: '离线视觉模型', protocol: 'anthropic', model: 'claude-sonnet-4-5', visionOverride: true, baseUrl: 'https://offline.invalid', apiKey: 'offline' };
    const mock = (replies, calls) => async (model, messages, opts) => {
      calls.push({ id: model.id, messages, enable: opts.enableThinking ?? null, disable: opts.disableThinking ?? null, tokens: opts.maxTokens });
      if (!replies.length) throw Error('模型调用次数超出预期');
      const text = replies.shift();
      opts.onText?.(text, text);
      return { text, reasoning: '', usage: { inTok: 6000, outTok: 12000 } };
    };
    const run = (replies, calls, config, rest = {}) => wave.runLlmSvgVectorize({
      card, sourcePixels: pixels, targetSize: size, hasTransparency: true,
      config: wave.normalizeLlmSvgConfig(config), signal: new AbortController().signal,
      onProgress: () => {}, chatFn: mock(replies, calls), ...rest,
    });
    const image = async input => createImageBitmap(input instanceof Uint8Array
      ? new Blob([input], { type: 'image/png' }) : await (await fetch(input)).blob());
    window.fx = { size, canvas, pixels, svg, correct, wrong, card, mock, run, image };
    fx.reset = async ({ part = false, replies = [correct] } = {}) => {
      const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
      const node = { id: 'node', type: 'image', position: { x: 0, y: 0 }, data: { src: 'original', rev: 1, status: 'done' } };
      if (part) {
        const job = { version: 1, id: 'qa-job', boardId: 'board', sourceNodeId: 'node', sourceSrc: 'original', revision: 0,
          sourceSize: size, requirements: '', config: { resolution: 'original', quality: 'auto', view: 'original' }, items: [] };
        const item = { id: 'part', name: '验收部件', role: 'decoration', description: '保持原形', selected: true, status: 'done', box: [0, 0, 1, 1] };
        item.result = { src: 'original', rawSrc: 'original', ...size, method: 'redraw', meetsTarget: true,
          alpha: { kind: 'transparent', message: '透明', transparentFraction: 0.59, visibleFraction: 0.41 },
          inputFingerprint: wave.quickElementFingerprint(job, item) };
        job.items = [item];
        node.data.quickElementJob = job;
      }
      window.qa = { card: { ...card }, selections: [], models: [], budget: [], usage: [], calls: [], inputs: { original: bytes }, saves: 0 };
      qa.chat = mock(replies, qa.calls);
      qa.board = wave.createStore(() => ({
        activeId: 'board', nodes: [node], edges: [], boards: { board: { nodes: [node], edges: [] } },
        updateData(id, patch) { qa.board.setState(state => ({ nodes: state.nodes.map(node => node.id === id ? { ...node, data: { ...node.data, ...patch } } : node) })); },
      }));
      const opened = await wave.openVectorRebuild(part ? wave.partVectorTargetId('node', 'part') : 'node');
      if (!opened) throw Error('无法打开矢量草稿');
      return wave.saveVectorRebuild({ ...opened, config: { ...opened.config, engine: 'llm-svg', textMode: 'trace',
        llmSvg: wave.normalizeLlmSvgConfig({ modelId: `${card.id}::${card.model}`, maxRounds: 1, gridGuide: false }) } });
    };
    fx.selected = draft => {
      const candidate = draft?.candidates.find(candidate => candidate.id === draft.selectedCandidateId);
      if (!candidate) throw Error(`草稿没有选中候选：${draft?.execution} ${draft?.error ?? ''}`);
      return candidate;
    };
    fx.previewPixels = async candidate => {
      const bitmap = await image(qa.inputs[candidate.preview]);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      return context.getImageData(0, 0, canvas.width, canvas.height).data;
    };
  });
});
after(async () => { await browser?.close(); });

test('配置默认值、空模型和补充要求清洗', async () => {
  const result = await page.evaluate(() => ({ defaults: wave.normalizeLlmSvgConfig(),
    cleaned: wave.normalizeLlmSvgConfig({ modelId: '  ', brief: '\x00' + '字'.repeat(601) }) }));
  assert.deepEqual(result.defaults, { maxRounds: 2, thinking: true, gridGuide: true, paletteGuide: true, preserveTextAsPaths: false });
  assert.equal(result.cleaned.modelId, undefined);
  assert.equal(result.cleaned.brief, '字'.repeat(600));
});

test('主色板忽略透明像素，合并相近色并按占比排序', async () => {
  const palette = await page.evaluate(() => wave.extractDominantPalette(new ImageData(new Uint8ClampedArray([
    255, 0, 0, 255, 255, 0, 0, 255, 245, 0, 0, 255, 0, 0, 255, 255, 0, 255, 0, 15, 0, 255, 0, 0,
  ]), 6, 1)));
  assert.deepEqual(palette, [{ hex: '#fc0000', ratio: 0.75 }, { hex: '#0000ff', ratio: 0.25 }]);
});

test('坐标网格和三联对照图生成合法 PNG，且不改原像素', async () => {
  const result = await page.evaluate(async () => {
    const source = new ImageData(1280, 640);
    source.data.set([255, 0, 0, 255]);
    const grid = await wave.renderGridGuidePng(source);
    const triptych = await wave.renderComparisonTriptychPng(source, source);
    const inspect = async url => {
      const bitmap = await fx.image(url);
      const dimensions = [bitmap.width, bitmap.height];
      bitmap.close();
      return { png: url.startsWith('data:image/png;base64,iVBOR'), dimensions };
    };
    return { grid: await inspect(grid), triptych: await inspect(triptych), unchanged: source.data.every((value, index) => value === (index === 0 || index === 3 ? 255 : 0)) };
  });
  assert.deepEqual(result.grid, { png: true, dimensions: [1080, 568] });
  assert.equal(result.triptych.png, true);
  assert.equal(result.triptych.dimensions[0], 1260);
  assert.ok(result.triptych.dimensions[1] > 210);
  assert.equal(result.unchanged, true);
});

test('SVG 提取剥离围栏与思考，归一化尺寸并拒绝非法或不完整内容', async () => {
  const result = await page.evaluate(async () => {
    const square = '<svg viewBox="0 0 1000 1000"><rect width="1000" height="1000" fill="red"/></svg>';
    const audited = wave.extractAndAuditLlmSvg('<think>' + fx.wrong + '</think>\n```svg\n' + square + '\n```', fx.size);
    const root = new DOMParser().parseFromString(audited.svg, 'image/svg+xml').documentElement;
    const denied = ['<svg><image href="https://offline.invalid/a.png"/><rect width="1" height="1"/></svg>',
      '<svg><script/><rect width="1" height="1"/></svg>', square + square, '<svg><rect width="1" height="1"/>']
      .map(reply => { try { wave.extractAndAuditLlmSvg(reply, fx.size); return ''; } catch (error) { return error.message; } });
    const canvas = new OffscreenCanvas(80, 60);
    const context = canvas.getContext('2d');
    context.fillStyle = '#ff0000';
    context.fillRect(0, 0, 80, 60);
    const raster = await wave.evaluateSvgAgainstSource(context.getImageData(0, 0, 80, 60), audited.svg);
    return { viewBox: root.getAttribute('viewBox'), width: root.getAttribute('width'), height: root.getAttribute('height'),
      xmlns: root.namespaceURI, elements: audited.elementCount, bytes: audited.byteLength, actualBytes: new TextEncoder().encode(audited.svg).length,
      denied, metrics: [raster.rmse, raster.edgeIou, raster.alphaIou] };
  });
  assert.deepEqual([result.viewBox, result.width, result.height, result.xmlns], ['0 0 80 60', '80', '60', 'http://www.w3.org/2000/svg']);
  assert.ok(result.elements >= 1);
  assert.equal(result.bytes, result.actualBytes);
  assert.ok(result.denied.every(Boolean));
  assert.match(result.denied[3], /未完整闭合/);
  assert.deepEqual(result.metrics, [0, 1, 1]);
});

test('截断只用原模型修复一次，报告记录修复与进度', async () => {
  const result = await page.evaluate(async () => {
    const calls = [];
    const progress = [];
    const result = await fx.run(['<svg><rect/>', fx.correct], calls, { maxRounds: 1 }, { onProgress: msg => progress.push(msg) });
    return { calls, progress, rounds: result.rounds };
  });
  assert.deepEqual(result.calls.map(call => call.id), ['qa-vision', 'qa-vision']);
  assert.match(JSON.stringify(result.calls[1].messages.map(msg => msg.text)), /未完整闭合/);
  assert.ok(result.progress.some(msg => /第 1\/1 轮.*已输出/.test(msg)));
  assert.equal(result.rounds.length, 1);
  assert.equal(result.rounds[0].repaired, true);
  assert.equal(result.rounds[0].selected, true);
});

for (const improves of [true, false]) {
  test(improves ? '第二轮更准时采用第二轮' : '第二轮退化时保留第一轮', async () => {
    const result = await page.evaluate(async improves => {
      const calls = [];
      const first = improves ? fx.wrong : fx.correct;
      const result = await fx.run([first, improves ? fx.correct : fx.wrong], calls, { maxRounds: 2, gridGuide: false });
      const feedback = calls[1].messages.at(-1);
      return { rounds: result.rounds, rmse: result.rmse, edgeIou: result.edgeIou, alphaIou: result.alphaIou,
        images: feedback.images.map(image => image.startsWith('data:image/png;base64,')),
        hasPrior: feedback.text.includes(improves ? '#0000ff' : '#ff0000'), text: feedback.text };
    }, improves);
    assert.deepEqual(result.rounds.map(round => [round.round, round.selected]), [[1, !improves], [2, improves]]);
    assert.ok(result.rounds[improves ? 0 : 1].rmse > 0.06);
    assert.deepEqual([result.rmse, result.edgeIou, result.alphaIou], [0, 1, 1]);
    assert.deepEqual(result.images, [true, true]);
    assert.equal(result.hasPrior, true);
    if (improves) assert.match(result.text, /\(\d+, \d+\).*%/);
  });
}

test('思考开关互斥，Anthropic 输出上限为 16384', async () => {
  const options = await page.evaluate(async () => {
    const calls = [];
    for (const thinking of [true, false]) await fx.run([fx.correct], calls, { maxRounds: 1, thinking });
    return calls.map(({ enable, disable, tokens }) => [enable, disable, tokens]);
  });
  assert.deepEqual(options, [[true, null, 16384], [null, true, 16384]]);
});

test('非视觉模型在请求前拒绝', async () => {
  const result = await page.evaluate(async () => {
    const calls = [];
    try { await fx.run([], calls, { maxRounds: 1 }, { card: { ...fx.card, visionOverride: false } }); }
    catch (error) { return { message: error.message, calls: calls.length }; }
    return { message: '', calls: calls.length };
  });
  assert.match(result.message, /所选对话模型不支持识图/);
  assert.equal(result.calls, 0);
});

test('runner 拒绝模型键不匹配，不发送请求或写入预览', async () => {
  const result = await page.evaluate(async () => {
    const draft = await fx.reset();
    qa.card.id = 'other-model';
    let error;
    try { error = (await wave.runVectorRebuild(draft, () => {})).error; }
    catch (failure) { error = failure.message; }
    return { error, selections: qa.selections, models: qa.models, budget: qa.budget.length, calls: qa.calls.length, saves: qa.saves };
  });
  assert.match(result.error, /找不到精确匹配的对话模型.*未切换模型/);
  assert.deepEqual(result.selections, [['chat', 'qa-vision::claude-sonnet-4-5']]);
  assert.deepEqual(result.models, []);
  assert.equal(result.budget, 0);
  assert.equal(result.calls, 0);
  assert.equal(result.saves, 0);
});

test('对话精修生成子候选，父候选不变且保留指定修改', async () => {
  const result = await page.evaluate(async () => {
    const draft = await fx.reset({ replies: [fx.correct, fx.correct.replace('#ff0000', '#0000ff')] });
    const initial = await wave.runVectorRebuild(draft, () => {});
    const parent = fx.selected(initial);
    const refined = await wave.refineVectorCandidateByLlm(initial, parent.id, { instruction: '把红色矩形改为蓝色', thinking: false }, () => {});
    const child = fx.selected(refined);
    return { parent, child, retained: refined.candidates.find(candidate => candidate.id === parent.id)?.svg,
      request: qa.calls[1], usage: qa.usage.length, budget: qa.budget.length, saves: qa.saves };
  });
  assert.equal(result.retained, result.parent.svg);
  assert.notEqual(result.child.id, result.parent.id);
  assert.equal(result.child.parentCandidateId, result.parent.id);
  assert.equal(result.child.operation, 'refit');
  assert.match(result.child.svg, /#0000ff/);
  assert.match(result.request.messages.at(-1).text, /把红色矩形改为蓝色/);
  assert.equal(result.request.messages.at(-1).images.length, 2);
  assert.equal(result.request.disable, true);
  assert.equal(result.child.llmSvgReport.rounds[0].selected, true);
  assert.deepEqual([result.usage, result.budget, result.saves], [2, 2, 2]);
});

test('框选补画输入含精准留边，回贴后框外像素逐字节不变', async () => {
  const result = await page.evaluate(async () => {
    const patch = fx.svg('<rect width="36" height="36" fill="#0000ff"/>', 36, 36);
    const draft = await fx.reset({ replies: [fx.correct, patch] });
    const initial = await wave.runVectorRebuild(draft, () => {});
    const parent = fx.selected(initial);
    const edited = await wave.runVectorLocalRetrace(initial, parent.id, [24, 20, 20, 20], 'llm-svg', () => {});
    const child = fx.selected(edited);
    const request = qa.calls[1].messages.at(-1);
    const bitmap = await fx.image(request.images[0]);
    const dimensions = [bitmap.width, bitmap.height];
    bitmap.close();
    const before = await fx.previewPixels(parent);
    const after = await fx.previewPixels(child);
    const outsideUnchanged = before.every((value, index) => {
      const pixel = Math.floor(index / 4);
      const x = pixel % 80;
      const y = Math.floor(pixel / 80);
      return (x >= 24 && x < 44 && y >= 20 && y < 40) || after[index] === value;
    });
    const center = (25 * 80 + 30) * 4;
    return { dimensions, outsideUnchanged, center: Array.from(after.slice(center, center + 4)), svg: child.svg, text: request.text };
  });
  assert.deepEqual(result.dimensions, [36, 36]);
  assert.match(result.text, /局部补画选区/);
  assert.match(result.svg, /<clipPath/);
  assert.equal(result.outsideUnchanged, true);
  assert.deepEqual(result.center, [0, 0, 255, 255]);
});

test('中途取消立即传至模型，不保存候选或预览', async () => {
  const result = await page.evaluate(async () => {
    const draft = await fx.reset();
    const controller = new AbortController();
    let transportSignal;
    let started;
    const transportStarted = new Promise(resolve => { started = resolve; });
    qa.chat = (_card, _messages, opts) => new Promise((_resolve, reject) => {
      transportSignal = opts.signal;
      transportSignal.addEventListener('abort', () => reject(transportSignal.reason), { once: true });
      started();
    });
    const run = wave.runVectorRebuild(draft, () => {}, controller.signal).then(value => ({ value }), error => ({ error: error.name }));
    const timeout = () => new Promise(resolve => setTimeout(() => resolve('超时'), 4000));
    const first = await Promise.race([transportStarted.then(() => '已请求'), run.then(() => '提前结束'), timeout()]);
    controller.abort();
    const outcome = await Promise.race([run, timeout()]);
    const saved = qa.board.getState().nodes[0].data.vectorRebuild;
    return { first, outcome, aborted: transportSignal?.aborted, saves: qa.saves, candidates: saved?.candidates.length,
      running: saved?.execution === 'running' };
  });
  assert.equal(result.first, '已请求');
  assert.equal(result.aborted, true);
  assert.notEqual(result.outcome, '超时');
  assert.equal(result.saves, 0);
  assert.equal(result.candidates, 0);
  assert.equal(result.running, false);
});

test('拆件虚拟宿主写回成员且 readPartVector 可读取', async () => {
  const result = await page.evaluate(async () => {
    const draft = await fx.reset({ part: true });
    const finished = await wave.runVectorRebuild(draft, () => {});
    const nodes = qa.board.getState().nodes;
    const job = nodes[0].data.quickElementJob;
    const read = wave.readPartVector(job, 'part');
    return { count: nodes.length, candidateId: fx.selected(finished).id, nodeId: finished.nodeId,
      expectedNodeId: wave.partVectorTargetId('node', 'part'), saved: job.items[0].vectorRebuild?.selectedCandidateId,
      read: read?.candidate.id, engine: read?.candidate.engine, report: read?.candidate.llmSvgReport, saves: qa.saves };
  });
  assert.equal(result.nodeId, result.expectedNodeId);
  assert.equal(result.count, 1);
  assert.equal(result.saved, result.candidateId);
  assert.equal(result.read, result.candidateId);
  assert.equal(result.engine, 'llm-svg');
  assert.equal(result.report.rounds[0].selected, true);
  assert.equal(result.saves, 1);
});
