import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';

const root = resolve(import.meta.dirname, '..');
process.chdir(root);
const out = resolve(process.env.MOMO_QA_EVIDENCE ?? join(root, "work/build-cache/qa/test-psd-layer-info"));
await mkdir(out, { recursive: true });
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const runtime = process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
// 只读取已安装的画布运行时；生成和临时文件都留在项目 G 盘。
const { createCanvas, loadImage, ImageData } = require(join(runtime, '@napi-rs/canvas'));
const { initializeCanvas, readPsd } = require('ag-psd');
initializeCanvas(createCanvas, (w, h) => new ImageData(w, h));
globalThis.document = { createElement: tag => { assert.equal(tag, 'canvas'); return createCanvas(1, 1); } };
globalThis.__p3LoadImage = loadImage;
async function loadModule(entry, stubs = {}) {
  const bundle = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false,
    external: ['ag-psd'], plugins: [{ name: '隔离桌面接口', setup(b) {
      b.onResolve({ filter: /.*/ }, a => Object.hasOwn(stubs, a.path) ? { path: a.path, namespace: 'stub' } : undefined);
      b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: stubs[a.path], loader: 'js' }));
    } }] });
  const m = { exports: {} };
  new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(m, m.exports, require);
  return m.exports;
}
const { extractPsdLayerInfo } = await loadModule('src/core/psdLayerInfo.ts');
const { layeredPsdBytes, composePositionedLayers } = await loadModule('src/core/layering.ts', {
  '@tauri-apps/api/core': 'export const invoke=()=>{throw Error("不得调用桌面接口");};',
  '@tauri-apps/plugin-dialog': 'export const save=()=>{throw Error("不得打开界面");};',
  '@tauri-apps/plugin-fs': 'export const writeFile=()=>{};export const remove=()=>{};',
  '@tauri-apps/api/path': 'export const join=(...p)=>p.join("/");',
  './services/assetFiles': 'export const assetsDir=()=>"";',
  './maskCanvas': 'export const loadImg=src=>globalThis.__p3LoadImage(src);',
  './utils': 'export const isTauri=false;export const uid=()=>"p3";export const dataUrlToBytes=()=>{};',
  './poster/export': 'export const buildPosterPsd=()=>{throw Error("不走海报导出");};',
});
const width = 1200, height = 800;
const shape = (w, h, draw) => { const c = createCanvas(w, h); draw(c.getContext('2d')); return c.toDataURL('image/png'); };
const solid = (w, h, color) => shape(w, h, c => { c.fillStyle = color; c.fillRect(0, 0, w, h); });
const layers = [
  { name: '背景', src: solid(width, height, '#e8eef6'), box: [0, 0, 1, 1] },
  { name: '半透明圆', src: shape(320, 320, c => { c.fillStyle = 'rgba(240,80,60,0.5)'; c.beginPath(); c.arc(160, 160, 160, 0, Math.PI * 2); c.fill(); }), box: [140 / width, 100 / height, 320 / width, 320 / height] },
  { name: '标题', src: solid(381, 181, '#2866ad'), box: [710 / width, 510 / height, 381 / width, 181 / height] },
  { name: '隐藏层', src: solid(151, 91, '#00aa55'), box: [930 / width, 90 / height, 151 / width, 91 / height], hidden: true },
];
const expected = [
  { name: '背景', left: 0, top: 0, right: 1200, bottom: 800, hidden: false },
  { name: '半透明圆', left: 140, top: 100, right: 460, bottom: 420, hidden: false },
  { name: '标题', left: 710, top: 510, right: 1091, bottom: 691, hidden: false },
  { name: '隐藏层', left: 930, top: 90, right: 1081, bottom: 181, hidden: true },
];
const composite = await composePositionedLayers(layers, width, height);
let psdBytes = Buffer.from(await layeredPsdBytes({ width, height, composite, layers }, 300));
const summary = p => p.children.map(l => ({ name: l.name, left: l.left, top: l.top, right: l.right, bottom: l.bottom, hidden: !!l.hidden }));
assert.deepEqual(summary(readPsd(psdBytes)), expected);
let extracted = extractPsdLayerInfo(psdBytes);
assert.equal(Math.abs(Buffer.from(extracted.layerInfo).readInt16BE()), 4, '真实 layeredPsdBytes 的层数');
// 独立按 PSD 记录跳转，确定通道末尾；不猜测压缩数据中的零字节。
let section = 26;
for (let i = 0; i < 2; i++) section += 4 + psdBytes.readUInt32BE(section);
const infoLength = psdBytes.readUInt32BE(section + 4), infoStart = section + 8;
const info = psdBytes.subarray(infoStart, infoStart + infoLength);
let p = 2, channelBytes = 0;
for (let i = 0; i < 4; i++) {
  p += 16; const channels = info.readUInt16BE(p); p += 2;
  const channelIds = [];
  for (let c = 0; c < channels; c++) {
    channelIds.push(info.readInt16BE(p));
    channelBytes += info.readUInt32BE(p + 2);
    p += 6;
  }
  assert.ok(channelIds.includes(-1), '普通分层导出应为每层保留透明度通道，Photoshop 才能保留可编辑图层');
  assert.equal(info.toString('ascii', p, p + 4), '8BIM'); p += 12;
  const extra = info.readUInt32BE(p); p += 4 + extra;
}
const used = p + channelBytes, evenLength = used + used % 2;
assert.ok(info.subarray(used).every(v => v === 0), '仅允许删除通道以外的零填充');
assert.equal(evenLength % 4, 2, '样例必须能区分 pad2 与 pad4');
const removedPadding = infoLength - evenLength;
assert.equal(removedPadding, 2);
psdBytes = Buffer.concat([psdBytes.subarray(0, infoStart + evenLength), psdBytes.subarray(infoStart + infoLength)]);
psdBytes.writeUInt32BE(evenLength, section + 4);
psdBytes.writeUInt32BE(psdBytes.readUInt32BE(section) - removedPadding, section);
assert.deepEqual(summary(readPsd(psdBytes)), expected, '规范化 PSD 尾填充不改变图层');
extracted = extractPsdLayerInfo(psdBytes);
assert.equal(extracted.layerInfo.length, evenLength);
assert.equal(extracted.globalLayerMaskInfo.length, 0);
// Buffer 子视图必须尊重 byteOffset；返回值不暴露输入可变切片。
const wrapped = Buffer.concat([Buffer.alloc(7), psdBytes, Buffer.alloc(9)]);
assert.deepEqual(extractPsdLayerInfo(wrapped.subarray(7, -9)).layerInfo, extracted.layerInfo);
const old = extracted.layerInfo[0]; extracted.layerInfo[0] ^= 255;
assert.equal(psdBytes[infoStart], old);
extracted = extractPsdLayerInfo(psdBytes);
const invalid = b => assert.throws(() => extractPsdLayerInfo(b), /[\u3400-\u9fff]/);
for (const n of [0, 25, 26, 29, section + 3, section + 7, infoStart + evenLength - 1]) invalid(psdBytes.subarray(0, n));
for (const [offset, value, size] of [[0, 0, 4], [4, 2, 2], [6, 1, 2], [26, 0xffffffff, 4], [section, 0xffffffff, 4], [section + 4, 0xffffffff, 4], [infoStart + evenLength, 0xffffffff, 4]]) {
  const bad = Buffer.from(psdBytes); size === 2 ? bad.writeUInt16BE(value, offset) : bad.writeUInt32BE(value, offset); invalid(bad);
}
const emptyPsd = Buffer.concat([psdBytes.subarray(0, section), Buffer.alloc(4)]);
assert.equal(extractPsdLayerInfo(emptyPsd).layerInfo.length, 0);
// 一个非空全局蒙版用于验证截取边界（无关后续附加块）。
const globalMask = Buffer.alloc(16); globalMask.writeUInt16BE(100, 10); globalMask[12] = 128;
const withMask = Buffer.concat([psdBytes.subarray(0, infoStart + evenLength), Buffer.from([0, 0, 0, 16]), globalMask, psdBytes.subarray(infoStart + evenLength + 4)]);
withMask.writeUInt32BE(psdBytes.readUInt32BE(section) + 16, section);
assert.deepEqual(Buffer.from(extractPsdLayerInfo(withMask).globalLayerMaskInfo), globalMask);
await writeFile(join(out, 'reference.psd'), psdBytes);
await writeFile(join(out, 'composite.png'), Buffer.from(composite.split(',')[1], 'base64'));
await writeFile(join(out, 'layer-info.bin'), extracted.layerInfo);
await writeFile(join(out, 'global-mask.bin'), globalMask);
console.log(`PSD 截取/非法输入/子视图/全局蒙版通过：4 层，Layr ${evenLength} 字节，移除 ${removedPadding} 字节尾填充`);
if (process.argv.includes('--prepare')) process.exit(0);

const sample = resolve('docs/qa/parts-workflow-20261104/p3');
const bytes = await readFile(join(sample, 'sample-assembled.tif'));
const referenceBytes = await readFile(join(sample, 'sample-reference.psd'));
const expectedInfo = extractPsdLayerInfo(referenceBytes).layerInfo;
assert.equal(bytes.toString('ascii', 0, 2), 'MM'); assert.equal(bytes.readUInt16BE(2), 42);
const ifd = bytes.readUInt32BE(4), tags = new Map(), sizes = {3: 2, 4: 4, 5: 8, 7: 1};
for (let i = 0; i < bytes.readUInt16BE(ifd); i++) {
  const entry = ifd + 2 + i * 12, tag = bytes.readUInt16BE(entry), type = bytes.readUInt16BE(entry + 2), count = bytes.readUInt32BE(entry + 4);
  assert.ok(sizes[type]); const length = count * sizes[type], offset = length <= 4 ? entry + 8 : bytes.readUInt32BE(entry + 8);
  assert.ok(offset + length <= bytes.length); tags.set(tag, {type, count, offset, data: bytes.subarray(offset, offset + length)});
}
const scalar = id => { const t = tags.get(id); assert.equal(t.count, 1); return t.type === 3 ? t.data.readUInt16BE() : t.data.readUInt32BE(); };
assert.equal(scalar(256), 800); assert.equal(scalar(257), 480); assert.equal(scalar(259), 32773);
assert.equal(scalar(262), 2); assert.equal(scalar(277), 4); assert.equal(scalar(278), 480);
assert.equal(scalar(284), 1); assert.equal(scalar(296), 2); assert.equal(scalar(338), 2);
assert.deepEqual([...tags.get(258).data], [0, 8, 0, 8, 0, 8, 0, 8]);
assert.equal(bytes.readUInt32BE(ifd + 2 + tags.size * 12), 0, '只有一个IFD');
for (const tag of [282, 283]) { assert.equal(tags.get(tag).type, 5); assert.deepEqual([...tags.get(tag).data], [0, 0, 1, 44, 0, 0, 0, 1]); }
const sourceTag = tags.get(37724); assert.equal(sourceTag.type, 7);
assert.equal(sourceTag.data.toString('ascii', 0, 36), 'Adobe Photoshop Document Data Block\0');
assert.equal(sourceTag.data.toString('ascii', 36, 44), '8BIMLayr');
const length = sourceTag.data.readUInt32BE(44), data = sourceTag.data.subarray(48, 48 + length);
assert.deepEqual(data, Buffer.from(expectedInfo));
assert.equal(sourceTag.count, 48 + Math.ceil(length / 4) * 4, '唯一Layr块链精确收尾，不含LMsk');
assert.ok(sourceTag.data.subarray(48 + length).every(v => v === 0));
// 独立逐行解码PackBits，验证包不会跨越扫描行，且所有压缩字节恰好消费完。
const strip = bytes.subarray(scalar(273), scalar(273) + scalar(279)), rgba = Buffer.alloc(800 * 480 * 4);
let input = 0, output = 0;
for (let row = 0; row < 480; row++) {
  const end = (row + 1) * 800 * 4;
  while (output < end) {
    assert.ok(input < strip.length); const code = strip.readInt8(input++);
    if (code >= 0) { const n = code + 1; assert.ok(input + n <= strip.length && output + n <= end); strip.copy(rgba, output, input, input + n); input += n; output += n; }
    else if (code !== -128) { const n = 1 - code; assert.ok(input < strip.length && output + n <= end); rgba.fill(strip[input++], output, output + n); output += n; }
  }
}
assert.equal(input, strip.length);
const image = await loadImage(join(sample, 'sample-composite.png')), canvas = createCanvas(800, 480), ctx = canvas.getContext('2d');ctx.drawImage(image, 0, 0);
assert.deepEqual(rgba, Buffer.from(ctx.getImageData(0, 0, 800, 480).data), '全部合成像素逐字节一致');
// 只替换参考PSD的图层段，证明TIFF中的层像素、中文名称、文字语义及隐藏标记均可恢复。
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
let outer = 26;for (let i = 0; i < 2; i++) outer += 4 + referenceBytes.readUInt32BE(outer);
const layerSection = Buffer.concat([u32(length), data, u32(0)]);
const restored = Buffer.concat([referenceBytes.subarray(0, outer), u32(layerSection.length), layerSection, referenceBytes.subarray(outer + 4 + referenceBytes.readUInt32BE(outer))]);
const parsed = readPsd(restored), reference = readPsd(referenceBytes);
assert.deepEqual(summary(parsed), summary(reference));assert.equal(parsed.children.length, 5);assert.equal(parsed.children[0].hidden, true);
assert.equal(parsed.children[3].text.text, '奔跑');assert.deepEqual(parsed.children[3].text, reference.children[3].text);
for (let i = 0; i < 5; i++) {
  const pixels = l => Buffer.from(l.canvas.getContext('2d').getImageData(0, 0, l.canvas.width, l.canvas.height).data);
  assert.deepEqual(pixels(parsed.children[i]), pixels(reference.children[i]));
}
await writeFile(join(out, 'restored-from-tiff.psd'), restored);
await writeFile(join(out, 'self-check.json'), JSON.stringify({checks: 7, bytes: bytes.length, compression: 32773, width: 800, height: 480, dpi: 300, tag37724: {type: sourceTag.type, length: sourceTag.count}, layrLength: length, layers: summary(parsed), text: parsed.children[3].text.text, photoshopTextEditable: '待用户验证'}, null, 2));
console.log('正式TIFF 7组通过：MM/单IFD、PackBits逐行像素、DPI/Alpha、37724块链、5层/隐藏/中文文字及逐层像素回读；PSD截取边界回归全部通过');

