/** 免费导出：真实 PSD 编码/读回、图层位置、文字与像素验证。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';

const root = resolve(import.meta.dirname, '..');
process.chdir(root);
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const runtime = process.env.MOMO_QA_NODE_MODULES;
assert.ok(runtime, '请指定现有 MOMO_QA_NODE_MODULES 画布运行时，不安装依赖');
const { createCanvas, loadImage, ImageData } = require(join(runtime, '@napi-rs/canvas'));
const { initializeCanvas, readPsd, writePsd } = require('ag-psd');
initializeCanvas(createCanvas, (w, h) => new ImageData(w, h));
globalThis.document = { createElement(tag) { assert.equal(tag, 'canvas'); return createCanvas(1, 1); } };
globalThis.__psdCodecLoad = loadImage;
const stubs = {
  '@tauri-apps/api/core': 'export const invoke=()=>{throw Error("不得调用桌面接口");};',
  '@tauri-apps/plugin-dialog': 'export const save=()=>{throw Error("不得弹保存确认");};',
  '@tauri-apps/plugin-fs': 'export const writeFile=()=>{throw Error("编码测试不得写用户目录");};export const remove=()=>{};',
  '@tauri-apps/api/path': 'export const join=(...p)=>p.join("/");',
  './services/assetFiles': 'export const assetsDir=()=>{throw Error("不得访问 AppData");};',
  './maskCanvas': 'export const loadImg=src=>globalThis.__psdCodecLoad(src);',
  '../maskCanvas': 'export const loadImg=src=>globalThis.__psdCodecLoad(src);',
  './utils': 'export const isTauri=false;export const uid=()=>"psd";export const dataUrlToBytes=()=>{};',
};
const bundle = await build({ entryPoints: ['src/core/psdExportCodec.ts'], bundle: true, platform: 'node', format: 'cjs', write: false, external: ['ag-psd'], plugins: [{ name: '隔离桌面与加载原图', setup(b) {
  b.onResolve({ filter: /.*/ }, a => Object.hasOwn(stubs, a.path) ? { path: a.path, namespace: 'stub' } : undefined);
  b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: stubs[a.path], loader: 'js' }));
} }] });
const m = { exports: {} };
new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(m, m.exports, require);
const { buildVerifiedPsd, verifyPsdBytes } = m.exports;
const out = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk4-psd/codec-evidence');
await mkdir(out, { recursive: true });
const checks = [];
const check = (name, fn) => { fn(); checks.push(name); console.log('通过：' + name); };
const image = (w, h, color) => { const c = createCanvas(w, h), ctx = c.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h); return c.toDataURL('image/png'); };
const text = (id, copy, x, y, fontPostScriptName = 'QAInstalled') => ({ id, rawText: copy, confirmedText: copy, confirmed: true, sourceBox: [0, 0, 24, 12], sourcePolygon: [], confidence: null, fontPostScriptName, fontFamily: 'Arial', fontSizePx: 10, lineHeightPx: 12, letterSpacingPx: 0, color: '#123456', align: 'left', rotationDeg: 0, baselinePx: 10, transform: [1, 0, 0, 1, x, y], mode: 'editable', fontConfirmed: true });
const layers = [
  { name: '背景', src: image(120, 80, '#e8c398'), box: [0, 0, 1, 1] },
  { name: '主体', src: image(20, 24, '#ba4934'), box: [10 / 120, 13 / 80, 20 / 120, 24 / 80] },
  { name: '装饰', src: image(15, 12, 'rgba(24,70,160,0.5)'), box: [28 / 120, 32 / 80, 15 / 120, 12 / 80] },
  { name: '标题', src: image(24, 12, '#123456'), box: [55 / 120, 10 / 80, 24 / 120, 12 / 80], posterText: text('title', '秋日', 55, 10) },
  { name: '正文', src: image(24, 12, '#ffdc98'), box: [55 / 120, 40 / 80, 24 / 120, 12 / 80], posterText: text('body', 'AUTUMN\n2026', 55, 40) },
];
const input = { width: 120, height: 80, layers };
const original = JSON.stringify(input);
const result = await buildVerifiedPsd(input, [{ postScriptName: 'QAInstalled', family: 'Arial' }]);
const psd = readPsd(result.bytes, { useImageData: true, skipThumbnail: true });
check('三层图片与两段文字真实读回，统计为5层/2层可编辑', () => { assert.equal(result.layerCount, 5); assert.equal(result.editableTextCount, 2); assert.deepEqual(result.fallbackText, []); assert.ok(result.checks.length >= 5); assert.ok(result.checks.every(c => c.passed)); });
check('底到顶中文层名和每层位置尺寸独立核对', () => assert.deepEqual(psd.children.map(l => [l.name, l.left, l.top, l.right, l.bottom]), [['背景', 0, 0, 120, 80], ['主体', 10, 13, 30, 37], ['装饰', 28, 32, 43, 44], ['标题', 55, 10, 79, 22], ['正文', 55, 40, 79, 52]]));
check('文字保留内容、PostScript字体与本地到总稿变换', () => { assert.deepEqual(psd.children.filter(l => l.text).map(l => l.text.text.replace(/\r/g, '\n')), ['秋日', 'AUTUMN\n2026']); assert.equal(psd.children[3].text.style.font.name, 'QAInstalled'); assert.deepEqual(psd.children[3].text.transform, [1, 0, 0, 1, 55, 20]); });
check('合成图真实像素包含前景与半透明叠放', () => { const pixel = (x, y) => [...psd.imageData.data.slice((y * 120 + x) * 4, (y * 120 + x) * 4 + 4)]; assert.deepEqual(pixel(1, 1), [232, 195, 152, 255]); assert.deepEqual(pixel(12, 15), [186, 73, 52, 255]); assert.ok(pixel(29, 33)[2] > 100); });
psd.children[1].name = '错误层名';
await assert.rejects(() => verifyPsdBytes(new Uint8Array(writePsd(psd)), result.manifest), /名称|顺序/);
await assert.rejects(() => verifyPsdBytes(result.bytes, { ...result.manifest, samples: [] }), /抽样/);
checks.push('落盘后字节被改动或校验清单丢抽样时拒绝');
const missing = await buildVerifiedPsd(input, []);
const raster = readPsd(missing.bytes, { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true });
check('未真实登记的字体退回位图，逐段说明且像素一致', () => { assert.equal(missing.editableTextCount, 0); assert.equal(missing.fallbackText.length, 2); assert.ok(missing.fallbackText.some(t => t.includes('秋日'))); assert.ok(missing.fallbackText.some(t => t.includes('AUTUMN'))); assert.ok(raster.children.every(l => !l.text)); assert.equal(missing.preview, result.preview); assert.equal(JSON.stringify(input), original); });
const unconfirmed = structuredClone(input); unconfirmed.layers[3].posterText.fontConfirmed = false;
const uc = await buildVerifiedPsd(unconfirmed, [{ postScriptName: 'QAInstalled' }]);
check('未确认字体不能冒称原生文字', () => { assert.equal(uc.editableTextCount, 1); assert.equal(uc.fallbackText.length, 1); });
const hidden = await buildVerifiedPsd({ ...input, layers: [{ name: '原总稿（参考）', src: image(120, 80, '#00ff00'), box: [0, 0, 1, 1], hidden: true }, ...layers] }, [{ postScriptName: 'QAInstalled' }]);
check('隐藏参考层保留且不进入可见合成', () => { assert.equal(hidden.layerCount, 6); assert.equal(readPsd(hidden.bytes, { skipLayerImageData: true, skipCompositeImageData: true }).children[0].hidden, true); assert.equal(hidden.preview, result.preview); });
await assert.rejects(() => buildVerifiedPsd({ ...input, composite: image(120, 80, '#ffffff') }, [{ postScriptName: 'QAInstalled' }]), /像素|合成|预览/);
checks.push('传入预览与真实排版不符时拒绝交付');
for (const changed of [{ width: 8193 }, { height: 0 }, { width: 8192, height: 8192 }, { dpi: 0 }, { layers: [] }]) await assert.rejects(() => buildVerifiedPsd({ ...input, ...changed }, []), /尺寸|上限|图层|DPI/);
checks.push('空层、非法尺寸与DPI均失败而非假通过');
// 透明抗锯齿边的PSD合成有8位白底编码；仍须同时核对格式颜色与实际可见颜色。
const edge = createCanvas(12, 2), edgeCtx = edge.getContext('2d'), edgePixels = edgeCtx.createImageData(12, 2);
for (let x = 0; x < 12; x++) { const i = x * 4; edgePixels.data.set([39, 121, 198, [1, 3, 7, 13, 28, 50, 91, 127, 180, 224, 250, 255][x]], i); }
edgeCtx.putImageData(edgePixels, 0, 0);
const edgeResult = await buildVerifiedPsd({ width: 12, height: 2, layers: [{ name: '透明边', src: edge.toDataURL('image/png') }] }, []);
const edgeRead = readPsd(edgeResult.bytes, { useImageData: true, skipThumbnail: true });
check('低Alpha真实像素可读回，不将PSD白底编码的精度差判成错图', () => assert.ok(edgeResult.checks.every(c => c.passed)));
edgeRead.imageData = edgeCtx.getImageData(0, 0, 12, 2);
await verifyPsdBytes(new Uint8Array(writePsd(edgeRead)), edgeResult.manifest);
edgeRead.imageData.data[11 * 4] = 200;
await assert.rejects(() => verifyPsdBytes(new Uint8Array(writePsd(edgeRead)), edgeResult.manifest), /像素|合成/);
edgeRead.imageData = edgeCtx.getImageData(0, 0, 12, 2); edgeRead.imageData.data[3 * 4] = 255;
await assert.rejects(() => verifyPsdBytes(new Uint8Array(writePsd(edgeRead)), edgeResult.manifest), /像素|合成/);
checks.push('透明与不透明合成像素被改动仍拒绝，不放宽原颜色与透明度门槛');
const strokeLayer = { ...layers[3], textFauxBold: true, textStroke: { color: '#153970', width: 3.25 } };
const strokeResult = await buildVerifiedPsd({ ...input, layers: [layers[0], strokeLayer] }, [{ postScriptName: 'QAInstalled' }]);
const strokeRead = readPsd(strokeResult.bytes, { useImageData: true, skipThumbnail: true });
strokeRead.children[1].effects.stroke[0].size.value = 7;
await assert.rejects(() => verifyPsdBytes(new Uint8Array(writePsd(strokeRead)), strokeResult.manifest), /描边/);
const boldRead = readPsd(strokeResult.bytes, { useImageData: true, skipThumbnail: true }); boldRead.children[1].text.style.fauxBold = false;
await assert.rejects(() => verifyPsdBytes(new Uint8Array(writePsd(boldRead)), strokeResult.manifest), /粗体/);
checks.push('原生配字描边或粗体被篡改时真实读回拒绝');
await writeFile(join(out, 'five-layers.psd'), result.bytes);
await writeFile(join(out, 'preview.png'), Buffer.from(result.preview.split(',')[1], 'base64'));
await writeFile(join(out, 'summary.json'), JSON.stringify({ checks, layerCount: result.layerCount, editableTextCount: result.editableTextCount, fallbackText: missing.fallbackText, readbackChecks: result.checks }, null, 2));
console.log(`PSD 编码与读回：${checks.length} 项通过`);
