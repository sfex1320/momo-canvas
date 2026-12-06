/** 画布取层的真实像素回归；不连接应用、不请求模型。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const runtime = process.env.MOMO_QA_NODE_MODULES;
assert.ok(runtime, '请指定 MOMO_QA_NODE_MODULES');
const { createCanvas, loadImage } = require(join(runtime, '@napi-rs/canvas'));
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk4-psd/layers');
await mkdir(evidence, { recursive: true });
globalThis.document = { createElement: tag => { assert.equal(tag, 'canvas'); return createCanvas(1, 1); } };
globalThis.__canvasPsdTest = { load: async src => { const image = await loadImage(src); Object.defineProperties(image, { naturalWidth: { value: image.width }, naturalHeight: { value: image.height } }); return image; } };
const bundled = await build({ entryPoints: ['src/core/canvasPsdLayers.ts'], bundle: true, write: false, platform: 'node', format: 'cjs', define: { 'import.meta.env.DEV': 'false' }, external: ['ag-psd'], plugins: [{ name: '隔离真实图片解码入口', setup(b) { b.onResolve({ filter: /maskCanvas$/ }, () => ({ path: 'load', namespace: 'pixels' })); b.onLoad({ filter: /.*/, namespace: 'pixels' }, () => ({ contents: 'export const loadImg=src=>globalThis.__canvasPsdTest.load(src);', loader: 'js' })); } }] });
const module = { exports: {} }; new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(module, module.exports, require);
const { collectCanvasPsdLayers } = module.exports;
const image = (w, h, color) => { const c = createCanvas(w, h); c.getContext('2d').fillStyle = color; c.getContext('2d').fillRect(0, 0, w, h); return c.toDataURL('image/png'); };
const background = image(400, 240, '#f0d9b0'), subject = image(40, 60, '#23864a');
const n = (id, type, x, y, data, parentId) => ({ id, type, position: { x, y }, data: { status: 'done', ...data }, ...(parentId ? { parentId } : {}) });
const checks = [];
async function test(name, run) { await run(); checks.push(name); console.log('通过：' + name); }
await test('图层组使用输出像素和底到顶顺序，不使用成员卡片位置', async () => {
  const nodes = [n('group', 'group', 80, 70, { layerGroup: true, layerCanvasSize: { width: 400, height: 240 }, layerOutputScale: 2, posterLayerOrder: ['bg', 'subject'], title: '秋日海报' }), n('subject', 'image', 900, 900, { name: '主体', src: subject, elemMeta: { role: 'subject', box: [.1, .2, .2, .5] } }, 'group'), n('bg', 'image', 40, 20, { name: '背景', src: background, elemMeta: { role: 'decoration', box: [0, 0, 1, 1] } }, 'group')];
  const before = JSON.stringify(nodes), result = await collectCanvasPsdLayers(nodes, ['group', 'subject']);
  assert.equal(result.width, 800); assert.equal(result.height, 480); assert.equal(result.title, '秋日海报');
  assert.deepEqual(result.layers.map(l => l.name), ['背景', '主体']); assert.deepEqual(result.layers[1].box, [.1, .2, .2, .5]);
  assert.equal(new Set(result.nodeIds).size, result.nodeIds.length); assert.equal(JSON.stringify(nodes), before);
});
await test('当前成员隐藏状态与隐藏参考层保留，不补回已删或已换的旧稿', async () => {
  const nodes = [n('group', 'group', 0, 0, { layerGroup: true, layerCanvasSize: { width: 400, height: 240 }, posterLayerOrder: ['ref', 'bg'] }), n('ref', 'image', 0, 0, { name: '原总稿（参考）', src: subject, ignored: true, elemMeta: { box: [0, 0, 1, 1] } }, 'group'), n('bg', 'image', 0, 0, { name: '背景', src: background, elemMeta: { box: [0, 0, 1, 1] } }, 'group')];
  const result = await collectCanvasPsdLayers(nodes, ['group']); assert.equal(result.layers[0].hidden, true); assert.equal(result.layers[0].src, subject); assert.equal(result.layers.length, 2);
});
await test('普通选中节点按实际图片内容尺寸排版，父组坐标只加一次', async () => {
  const nodes = [n('group', 'group', 100, 200, {}), n('bg', 'image', 0, 0, { name: '背景', src: background }, 'group'), n('subject', 'image', 400, 30, { name: '主体', src: subject }, 'group')];
  const result = await collectCanvasPsdLayers(nodes, ['subject', 'group']);
  assert.equal(result.width, 101); assert.equal(result.height, 65); assert.deepEqual(result.layers.map(l => l.name), ['背景', '主体']);
  assert.equal(Math.round(result.layers[1].box[0] * result.width), 61); assert.equal(Math.round(result.layers[1].box[1] * result.height), 5);
  assert.match(result.resolutionNote, /按原图分辨率导出.*101×65/);
});
await test('文字说明生成独立文字层，无字体仍保留位图及可说明的原文', async () => {
  const result = await collectCanvasPsdLayers([n('words', 'note', 0, 0, { text: '秋日限定\n限定美好' })], ['words']);
  assert.equal(result.layers.length, 1); assert.equal(result.layers[0].posterText.confirmedText, '秋日限定\n限定美好');
  assert.match(result.layers[0].src, /^data:image\/png/); assert.ok(result.width > 0 && result.height > 0);
});
await test('设计总稿文字缓存保留原生坐标，输出倍率只应用一次', async () => {
  const text = { id: 'title', rawText: 'AUTUMN', confirmedText: 'AUTUMN', confirmed: true, fontConfirmed: true, sourceBox: [45, 30, 180, 32], sourcePolygon: [], confidence: 1, fontPostScriptName: 'ArialMT', fontFamily: 'Arial', fontSizePx: 24, lineHeightPx: 32, letterSpacingPx: 0, color: '#202020', align: 'left', rotationDeg: 0, baselinePx: 24, transform: [1, 0, 0, 1, 45, 30], mode: 'editable' };
  const fonts = [{ postScriptName: 'ArialMT', family: 'Arial', label: 'Arial' }];
  const nodes = [n('group', 'group', 0, 0, { layerGroup: true, layerCanvasSize: { width: 400, height: 240 }, layerOutputScale: 2 }), n('text', 'image', 900, 900, { name: '标题', src: background, posterText: text, elemMeta: { box: [0, 0, 1, 1] } }, 'group')];
  const result = await collectCanvasPsdLayers(nodes, ['group'], { fonts });
  assert.deepEqual(result.layers[0].posterText.transform, [2, 0, 0, 2, 90, 60]); assert.equal(result.layers[0].posterText.fontSizePx, 24);
});
await test('图层组中的文字说明原生矩阵与位图框同步缩放', async () => {
  const fonts = [{ postScriptName: 'ArialMT', family: 'Arial', label: 'Arial' }];
  const note = { ...n('note', 'note', 900, 900, { text: 'AUTUMN', elemMeta: { box: [.1, .2, .25, 46 / 240] } }, 'group'), measured: { width: 200, height: 110 } };
  const result = await collectCanvasPsdLayers([n('group', 'group', 0, 0, { layerGroup: true, layerCanvasSize: { width: 400, height: 240 } }), note], ['group'], { fonts });
  const layer = result.layers[0];
  assert.equal(layer.posterText.fontConfirmed, true);
  assert.deepEqual(layer.posterText.transform, [.5, 0, 0, 2, 40, 48]);
  assert.deepEqual(layer.box, [.1, .2, .25, 46 / 240]);
  assert.equal(layer.posterText.fontSizePx, 14);
});
await test('拆件组补入真实隐藏原总稿，按当前成品画板等比居中且绑定来源', async () => {
  const reference = image(400, 300, '#c09060');
  const job = { version: 1, id: 'parts', boardId: 'qa', sourceNodeId: 'source', sourceSrc: reference, sourceSize: { width: 400, height: 300 }, revision: 1, requirements: '', config: { resolution: 'original', quality: 'auto', view: 'original' }, items: [{ id: 'never', selected: true, status: 'done', result: { src: subject } }], assembly: { groupId: 'group', outputScale: 2, background: 'transparent', fingerprint: '' } };
  const nodes = [n('source', 'image', -600, 0, { src: reference, quickElementJob: job }), n('group', 'group', 0, 0, { layerGroup: true, layerCanvasSize: { width: 400, height: 240 }, layerOutputScale: 2 }), n('bg', 'image', 0, 0, { name: '背景', src: background, elemMeta: { box: [0, 0, 1, 1] }, partsSource: { sourceNodeId: 'source', itemId: '__background__' } }, 'group')];
  const before = JSON.stringify(nodes), result = await collectCanvasPsdLayers(nodes, ['group'], { boardId: 'qa' });
  assert.equal(result.width, 800); assert.equal(result.height, 480); assert.equal(result.layers.length, 2);
  assert.equal(result.layers[0].name, '原总稿（参考）'); assert.equal(result.layers[0].hidden, true); assert.equal(result.layers[0].src, reference);
  assert.deepEqual(result.layers[0].box, [(1 - .8) / 2, 0, .8, 1]);
  assert.equal(result.layers[1].name, '背景'); assert.ok(result.nodeIds.includes('source')); assert.equal(JSON.stringify(nodes), before);
  for (const change of [() => { job.boardId = 'other'; }, () => { job.sourceNodeId = 'missing'; }, () => { nodes[0].data.src = subject; }, () => { nodes[2].data.partsSource.sourceNodeId = 'missing'; }]) {
    const fresh = JSON.parse(before); const savedJob = nodes[0].data.quickElementJob;
    change(); await assert.rejects(collectCanvasPsdLayers(nodes, ['group'], { boardId: 'qa' }), /来源|原总稿|画布/);
    Object.assign(job, fresh[0].data.quickElementJob); nodes[0].data = { ...fresh[0].data, quickElementJob: savedJob }; nodes[2].data = fresh[2].data;
  }
  const derived = JSON.parse(before); derived[0].type = 'imageEdit'; delete derived[0].data.src;
  Object.assign(derived[0].data, { agentCapability: 'parts', multiStepSource: reference, results: [subject] });
  const derivedResult = await collectCanvasPsdLayers(derived, ['group'], { boardId: 'qa' });
  assert.equal(derivedResult.layers[0].src, reference); assert.equal(derivedResult.layers[1].src, background);
});
await test('已显式存在的相同隐藏原总稿不重复加入', async () => {
  const job = { version: 1, id: 'parts', boardId: 'qa', sourceNodeId: 'source', sourceSrc: background, sourceSize: { width: 400, height: 240 }, revision: 1, requirements: '', config: {}, items: [], assembly: { groupId: 'group', outputScale: 1 } };
  const nodes = [n('source', 'image', -600, 0, { src: background, quickElementJob: job }), n('group', 'group', 0, 0, { layerGroup: true, layerCanvasSize: { width: 400, height: 240 } }), n('ref', 'image', 0, 0, { name: '原总稿（参考）', src: background, ignored: true, elemMeta: { box: [0, 0, 1, 1] } }, 'group'), n('bg', 'image', 0, 0, { name: '背景', src: background, elemMeta: { box: [0, 0, 1, 1] } }, 'group')];
  const result = await collectCanvasPsdLayers(nodes, ['group'], { boardId: 'qa' });
  assert.equal(result.layers.length, 2); assert.equal(result.layers.filter(l => l.name === '原总稿（参考）' && l.hidden).length, 1); assert.ok(result.nodeIds.includes('source'));
});
await test('视频和失效选区明确拒绝，不冒充完成海报', async () => {
  await assert.rejects(collectCanvasPsdLayers([n('v', 'video', 0, 0, { src: 'test.mp4' })], ['v']), /视频|支持/);
  await assert.rejects(collectCanvasPsdLayers([], ['missing']), /不存在|删除|选中/);
});
await test('超过128层仍拒绝，超大普通布局整体缩小并说明，不静默裁图', async () => {
  const nodes = Array.from({ length: 129 }, (_, i) => n('n' + i, 'image', i * 10, 0, { src: subject }));
  await assert.rejects(collectCanvasPsdLayers(nodes, nodes.map(n => n.id)), /128|图层/);
  const bounded = await collectCanvasPsdLayers([n('a', 'image', 0, 0, { src: subject }), n('b', 'image', 9000, 0, { src: subject })], ['a', 'b']);
  assert.equal(bounded.width, 1418); assert.equal(bounded.height, 60);
  assert.match(bounded.resolutionNote, /按原图分辨率导出/);
  const huge = await collectCanvasPsdLayers([n('a', 'image', 0, 0, { src: subject }), n('b', 'image', 90000, 0, { src: subject })], ['a', 'b']);
  assert.equal(huge.width, 8192); assert.ok(huge.height > 0 && huge.width * huge.height <= 24_000_000);
  assert.match(huge.resolutionNote, /为不超过 PSD 尺寸上限，已缩小到/);
});
await writeFile(join(evidence, 'result.json'), JSON.stringify({ status: 'PASS', checks, newModelCalls: 0 }, null, 2));
