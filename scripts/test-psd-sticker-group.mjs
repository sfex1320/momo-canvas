/** 普通组/表情包 -> 真实 PSD -> 独立画布像素回归；不连接应用，不请求模型。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve, join, relative, isAbsolute } from 'node:path';

const root = resolve(import.meta.dirname, '..');
process.chdir(root);
const cache = resolve(root, 'work/build-cache/stk4-psd2');
const out = resolve(process.env.MOMO_QA_EVIDENCE ?? join(cache, 'sticker-group'));
const insideCache = relative(cache, out);
assert.ok(!isAbsolute(insideCache) && insideCache !== '..' && !insideCache.startsWith('..' + (process.platform === 'win32' ? '\\' : '/')), '本轮证据必须在 work/build-cache/stk4-psd2 内');
process.env.TEMP = process.env.TMP = process.env.TMPDIR = cache;
await mkdir(out, { recursive: true });

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
assert.ok(process.env.MOMO_QA_NODE_MODULES, '请指定现有 MOMO_QA_NODE_MODULES，不安装依赖');
const { createCanvas, loadImage, ImageData, GlobalFonts } = require(join(process.env.MOMO_QA_NODE_MODULES, '@napi-rs/canvas'));
const { initializeCanvas, readPsd } = require('ag-psd');
initializeCanvas(createCanvas, (w, h) => new ImageData(w, h));

// 只读系统实际枚举所得的字体文件，解析 name/OS2 表；字体名不由测试虚构。
function fontInfo(bytes) {
  const sfnt = bytes.toString('ascii', 0, 4) === 'ttcf' ? bytes.readUInt32BE(12) : 0;
  const tables = new Map();
  for (let i = 0; i < bytes.readUInt16BE(sfnt + 4); i++) {
    const at = sfnt + 12 + i * 16;
    tables.set(bytes.toString('ascii', at, at + 4), bytes.readUInt32BE(at + 8));
  }
  const start = tables.get('name');
  assert.notEqual(start, undefined, '真实字体缺少名称表');
  const names = [];
  for (let i = 0; i < bytes.readUInt16BE(start + 2); i++) {
    const at = start + 6 + i * 12, platform = bytes.readUInt16BE(at), language = bytes.readUInt16BE(at + 4), id = bytes.readUInt16BE(at + 6);
    const data = bytes.subarray(start + bytes.readUInt16BE(start + 4) + bytes.readUInt16BE(at + 10), start + bytes.readUInt16BE(start + 4) + bytes.readUInt16BE(at + 10) + bytes.readUInt16BE(at + 8));
    const value = platform === 0 || platform === 3 ? Array.from({ length: Math.floor(data.length / 2) }, (_, n) => String.fromCharCode(data.readUInt16BE(n * 2))).join('') : data.toString('latin1');
    names.push({ id, value, score: (platform === 3 ? 4 : 0) + (language === 0x409 ? 2 : 0) });
  }
  const name = ids => ids.map(id => names.filter(n => n.id === id).sort((a, b) => b.score - a.score)[0]?.value).find(Boolean);
  const postScriptName = name([6]), family = name([16, 1]);
  assert.ok(postScriptName && family, '真实字体缺少 PostScript 或字体家族名称');
  return { postScriptName, family, label: family, weight: tables.has('OS/2') ? bytes.readUInt16BE(tables.get('OS/2') + 4) : 400, style: /italic|oblique/i.test(name([17, 2]) ?? '') ? 'italic' : 'normal' };
}
async function installedFont() {
  const directory = join(process.env.WINDIR ?? 'C:/Windows', 'Fonts'), entries = await readdir(directory);
  for (const candidate of ['msyh.ttc', 'msyh.ttf', 'simhei.ttf', 'simsun.ttc']) {
    const actual = entries.find(name => name.toLowerCase() === candidate);
    if (!actual) continue;
    const filePath = join(directory, actual), font = fontInfo(await readFile(filePath));
    assert.ok(GlobalFonts.registerFromPath(filePath, font.family), '无法注册本机真实字体 ' + filePath);
    assert.ok(GlobalFonts.has(font.family), '画布未登记系统实际字体');
    return { ...font, filePath };
  }
  assert.fail('未枚举到可用于中文配字的真实系统字体，不得用 fonts.check 或伪造字体通过');
}
const font = await installedFont(), fonts = [font];

globalThis.document = { createElement(tag) { assert.equal(tag, 'canvas'); return createCanvas(1, 1); } };
globalThis.__psdStickerLoad = async src => {
  assert.match(src, /^data:image\/png;base64,/, '测试不得读取网络、AppData 或用户素材');
  const image = await loadImage(src);
  Object.defineProperties(image, { naturalWidth: { value: image.width }, naturalHeight: { value: image.height } });
  return image;
};
const stubs = {
  '@tauri-apps/api/core': 'export const invoke=()=>{throw Error("不得调用桌面接口");};',
  '@tauri-apps/plugin-dialog': 'export const save=()=>{throw Error("不得弹保存确认");};',
  '@tauri-apps/plugin-fs': 'export const writeFile=()=>{throw Error("不得写用户目录");};export const remove=()=>{};',
  '@tauri-apps/api/path': 'export const join=(...p)=>p.join("/");',
};
const moduleStubs = new Map([
  ['src/core/services/assetFiles.ts', 'export const assetsDir=()=>{throw Error("不得访问 AppData");};export const localAssetPath=()=>{throw Error("不得读取外部资产");};export const fetchBytes=()=>{throw Error("不得读取外部资产");};'],
  ['src/core/maskCanvas.ts', 'export const loadImg=src=>globalThis.__psdStickerLoad(src);'],
].map(([path, source]) => [resolve(root, path).toLowerCase(), source]));
const bundled = await build({ stdin: { contents: `export {collectCanvasPsdLayers} from './src/core/canvasPsdLayers';export {buildVerifiedPsd} from './src/core/psdExportCodec';export {splitStickerPixels} from './src/core/stickerSplit';`, resolveDir: root, loader: 'ts' }, bundle: true, write: false, platform: 'node', format: 'cjs', define: { 'import.meta.env.DEV': 'false' }, external: ['ag-psd'], plugins: [{ name: '隔离桌面与真实图片解码', setup(b) {
  b.onResolve({ filter: /.*/ }, a => {
    if (Object.hasOwn(stubs, a.path)) return { path: a.path, namespace: 'stub' };
    if (!a.path.startsWith('.')) return;
    const path = resolve(a.resolveDir, a.path), key = (/\.tsx?$/.test(path) ? path : path + '.ts').toLowerCase();
    return moduleStubs.has(key) ? { path: key, namespace: 'module-stub' } : undefined;
  });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: stubs[a.path], loader: 'js' }));
  b.onLoad({ filter: /.*/, namespace: 'module-stub' }, a => ({ contents: moduleStubs.get(a.path), loader: 'js' }));
} }] });
const module = { exports: {} };
new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(module, module.exports, require);
const { collectCanvasPsdLayers, buildVerifiedPsd, splitStickerPixels } = module.exports;

const fixture = JSON.parse(await readFile(join(cache, 'corgi-group-nodes.json'), 'utf8'));
assert.equal(fixture.kids.length, 2, '原始记录应只含两个示例子节点；九张由测试明确扩展');
const copies = ['汪汪！', '呜汪～', '收到！', '谢谢！', '好耶！', '困啦～', '呜呜', '哼哼', '拜拜！'];
const labels = ['开心', '爱你哦', '收到', '感谢', '庆祝', '困困', '委屈', '生气', '再见'];
const checks = [], evidence = [];
async function test(name, run) { await run(); checks.push(name); console.log('通过：' + name); }
function solid(w, h, color) { const c = createCanvas(w, h), ctx = c.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h); return c.toDataURL('image/png'); }
function flatten(children = []) { return children.flatMap(layer => layer.children ? flatten(layer.children) : [layer]); }
function rect(layer, width, height) { return { left: Math.round(layer.box[0] * width), top: Math.round(layer.box[1] * height), width: Math.round(layer.box[2] * width), height: Math.round(layer.box[3] * height) }; }
function near(actual, expected, message, epsilon = 1e-5) { assert.ok(Math.abs(actual - expected) <= epsilon, `${message}：${actual} != ${expected}`); }
function expectedOrder(kids) { return kids.flatMap((node, i) => [`${labels[i]} · ${copies[i]}`, `${labels[i]} · ${copies[i]} · 配字`]); }
function rawTile(index, side = 96) {
  const c = createCanvas(side, side), ctx = c.getContext('2d');
  ctx.fillStyle = `hsl(${index * 37}, 65%, 64%)`; ctx.fillRect(8, 6, side - 16, Math.floor(side * .56));
  ctx.fillStyle = '#503522'; ctx.fillRect(15, 17, 5, 8); ctx.fillRect(side - 20, 17, 5, 8);
  ctx.fillStyle = '#fff1d0'; ctx.fillRect(25, 29, side - 50, 15);
  // 不同位置和透明边缘能识别整图误用、裁片错位和缩放错误。
  ctx.fillStyle = 'rgba(45,78,198,.45)'; ctx.fillRect(3 + index, side - 38, 8, 7);
  return c;
}
/** 用实际画布测字独立制作参考，不调用待测取层、写PSD或配字渲染实现。 */
function captioned(raw, text, overrides = {}) {
  const c = createCanvas(raw.width, raw.height), ctx = c.getContext('2d'); ctx.drawImage(raw, 0, 0);
  const spec = { color: '#ffffff', strokeColor: '#000000', strokeWidth: .22, bold: true, fontSize: 16, captionStyle: 'cartoon', ...overrides };
  const css = `${spec.bold ? 700 : 400} ${spec.fontSize}px "${font.family}"`;
  ctx.font = css; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  const rows = text.split('\n').map(copy => {
    const m = ctx.measureText(copy);
    return { text: copy, width: m.width, left: Math.min(0, -m.actualBoundingBoxLeft), right: Math.max(m.width, m.actualBoundingBoxRight), ascent: m.actualBoundingBoxAscent, descent: m.actualBoundingBoxDescent };
  });
  const padding = spec.fontSize * spec.strokeWidth / 2 + 1, gap = spec.fontSize * .18, margin = Math.ceil(Math.min(c.width, c.height) * .04);
  const blockW = Math.max(...rows.map(r => r.right - r.left)) + padding * 2;
  const blockH = rows.reduce((sum, r) => sum + r.ascent + r.descent, 0) + gap * (rows.length - 1) + padding * 2;
  const top = c.height - margin - blockH;
  let nextY = top + padding;
  const lines = rows.map(row => {
    const line = { text: row.text, x: (c.width - (row.right - row.left)) / 2 - row.left, y: nextY + row.ascent, width: row.width };
    nextY = line.y + row.descent + gap; return line;
  });
  const left = Math.max(margin, Math.floor((c.width - blockW) / 2 + 1e-7)), right = Math.min(c.width - margin, Math.ceil((c.width + blockW) / 2 - 1e-7));
  const y = Math.max(margin, Math.floor(top + 1e-7)), bottom = Math.min(c.height - margin, Math.ceil(top + blockH - 1e-7));
  const box = { x: left, y, w: right - left, h: bottom - y };
  ctx.save(); ctx.beginPath(); ctx.rect(box.x, box.y, box.w, box.h); ctx.clip();
  ctx.font = css; ctx.fillStyle = spec.color; ctx.strokeStyle = spec.strokeColor; ctx.lineWidth = spec.fontSize * spec.strokeWidth; ctx.lineJoin = 'round';
  for (const line of lines) { if (spec.strokeWidth) ctx.strokeText(line.text, line.x, line.y); ctx.fillText(line.text, line.x, line.y); }
  ctx.restore();
  return { rawSrc: raw.toDataURL('image/png'), src: c.toDataURL('image/png'), caption: { text, fontUsed: font.family, fontSize: spec.fontSize, box, captionStyle: spec.captionStyle, fontFallback: false, lines, color: spec.color, strokeColor: spec.strokeColor, strokeWidth: spec.strokeWidth, bold: spec.bold } };
}
function pack() {
  const group = structuredClone(fixture.group), kids = Array.from({ length: 9 }, (_, i) => {
    const child = structuredClone(fixture.kids[i % 2]);
    const made = captioned(rawTile(i), copies[i]);
    child.id = group.data.storyOrder[i]; child.parentId = group.id;
    child.position = i < 2 ? structuredClone(fixture.kids[i].position) : { x: 24 + (i % 3) * 254, y: 56 + Math.floor(i / 3) * 254 };
    child.data.name = `${labels[i]}：保留四爪着地和自然表情`;
    child.data.caption = { ...child.data.caption, text: copies[i], fontUsed: font.family, fontFallback: false, fontSize: made.caption.fontSize, box: made.caption.box, sourceNodeId: 'missing-caption-source' };
    child.data.src = made.src;
    child.data.stickerSplit = { ...child.data.stickerSplit, index: i, rect: { x: 0, y: 0, w: 96, h: 96 }, offset: { x: 0, y: 0 } };
    // measured 包含卡片标题，PSD 只能取图像显示尺寸。
    child.data.tileSize = { w: i % 2 ? 230 : 211, h: i % 2 ? 230 : 211 };
    child.measured = { width: 999, height: child.data.tileSize.h + 26 };
    return child;
  });
  const shuffled = [kids[4], kids[8], kids[1], kids[7], kids[0], kids[6], kids[3], kids[5], kids[2]];
  return { group, kids, nodes: [group, ...shuffled] };
}
function canvasBounds(kids) {
  const left = Math.min(...kids.map(n => n.position.x)), top = Math.min(...kids.map(n => n.position.y));
  return { left, top, width: Math.max(...kids.map(n => n.position.x + n.data.tileSize.w)) - left, height: Math.max(...kids.map(n => n.position.y + n.data.tileSize.h)) - top };
}
async function exportPsd(nodes, ids, inventory = fonts) {
  const input = await collectCanvasPsdLayers(nodes, ids, { fonts: inventory, boardId: 'psd-sticker-qa' });
  const result = await buildVerifiedPsd(input, inventory), psd = readPsd(result.bytes, { useImageData: true, skipThumbnail: true });
  assert.ok(result.checks.every(c => c.passed), '编码器读回校验必须全部通过');
  return { input, result, psd, layers: flatten(psd.children) };
}
function putPixels(pixels) {
  const c = createCanvas(pixels.width, pixels.height), ctx = c.getContext('2d'), image = ctx.createImageData(pixels.width, pixels.height);
  image.data.set(pixels.data); ctx.putImageData(image, 0, 0); return c;
}
function pixelDifference(a, b) {
  assert.equal(a.width, b.width); assert.equal(a.height, b.height);
  let total = 0, max = 0, changed = 0;
  for (let p = 0; p < a.data.length; p += 4) {
    let local = Math.abs(a.data[p + 3] - b.data[p + 3]); total += local;
    for (let k = 0; k < 3; k++) {
      const delta = Math.abs(a.data[p + k] * a.data[p + 3] / 255 - b.data[p + k] * b.data[p + 3] / 255);
      total += delta; local = Math.max(local, delta);
    }
    max = Math.max(max, local); if (local > 24) changed++;
  }
  return { mean: total / a.data.length, max, changedRatio: changed / (a.width * a.height) };
}
function thumbnail(canvas) {
  const width = Math.min(320, canvas.width), c = createCanvas(width, Math.max(1, Math.round(canvas.height * width / canvas.width)));
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height); return c;
}
function absolute(node, map) {
  let x = node.position.x, y = node.position.y, id = node.parentId;
  while (id) { const parent = map.get(id); assert.ok(parent); x += parent.position.x; y += parent.position.y; id = parent.parentId; }
  return { x, y };
}
async function independentCanvas(nodes, kids, bounds) {
  const c = createCanvas(bounds.width, bounds.height), ctx = c.getContext('2d'), map = new Map(nodes.map(n => [n.id, n]));
  // 几何来自当前画布节点，像素来自原src；绝不读取待测生成的ExportLayer或preview缓存。
  for (const child of kids) {
    if (child.hidden || child.data.ignored) continue;
    const p = absolute(child, map), image = await loadImage(child.data.src), tile = child.data.tileSize;
    ctx.drawImage(image, p.x - bounds.left, p.y - bounds.top, tile.w, tile.h);
  }
  return c;
}
async function compareIndependent(exported, nodes, kids, bounds, name, { mean = 1.2, changedRatio = .012 } = {}) {
  const expected = await independentCanvas(nodes, kids, bounds), actual = putPixels(exported.psd.imageData), assembled = createCanvas(bounds.width, bounds.height);
  for (const layer of exported.layers) if (!layer.hidden) assembled.getContext('2d').drawImage(putPixels(layer.imageData), layer.left, layer.top);
  const expectedThumb = thumbnail(expected), actualThumb = thumbnail(actual), assembledThumb = thumbnail(assembled);
  const pixels = canvas => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const composite = pixelDifference(pixels(expectedThumb), pixels(actualThumb)), layerComposite = pixelDifference(pixels(expectedThumb), pixels(assembledThumb));
  for (const [kind, diff] of [['PSD合成图', composite], ['读回各层独立重合成', layerComposite]]) {
    assert.ok(diff.mean <= mean && diff.changedRatio <= changedRatio, `${name}${kind}与独立画布缩略图不符：${JSON.stringify(diff)}`);
  }
  await writeFile(join(out, name + '-canvas.png'), expectedThumb.toBuffer('image/png'));
  await writeFile(join(out, name + '-psd.png'), actualThumb.toBuffer('image/png'));
  evidence.push({ case: name, independentThumbnail: { composite, layerComposite, thresholds: { mean, changedRatio } } });
}
function node(id, type, x, y, data, parentId, zIndex = 0) {
  return { id, type, position: { x, y }, data: { status: 'done', ...data }, zIndex, ...(parentId ? { parentId } : {}) };
}
function richPack() {
  const state = pack();
  state.kids.forEach((child, i) => {
    const made = captioned(rawTile(i), copies[i], i === 2 ? { color: '#ffe47a', strokeColor: '#153970', strokeWidth: .18 } : {});
    child.data.src = made.src; child.data.rawSrc = made.rawSrc;
    child.data.caption = { ...made.caption, sourceNodeId: 'missing-caption-source' };
  });
  return state;
}
function rgb(hex) { const value = parseInt(hex.slice(1), 16); return { r: value >> 16, g: (value >> 8) & 255, b: value & 255 }; }
function nativeCaption(layer, child, base, sourceSide = 96) {
  const caption = child.data.caption, t = layer.text, scale = child.data.tileSize.w / sourceSide;
  assert.ok(t, '配字必须保留原生文字');
  assert.equal(t.text.replace(/\r/g, '\n'), caption.text);
  assert.equal(t.style.font.name, font.postScriptName); near(t.style.fontSize, caption.fontSize, '原生字号');
  assert.equal(t.style.fauxBold, caption.bold);
  for (const channel of ['r', 'g', 'b']) near(t.style.fillColor[channel], rgb(caption.color)[channel], '原生文字颜色通道', .001);
  const stroke = layer.effects?.stroke?.find(s => s.enabled !== false);
  assert.ok(stroke, '卡通文字须保留真实PSD描边效果'); assert.deepEqual(stroke.color, rgb(caption.strokeColor));
  near(stroke.size?.value, caption.fontSize * caption.strokeWidth * scale, 'PSD描边为最终像素厚度', .02);
  assert.equal(t.paragraphStyle.justification, 'center', '原生文字须以配字行中心为锚点');
  near(t.transform[4], base.left + (caption.lines[0].x + caption.lines[0].width / 2) * scale, '配字行中心横坐标');
  near(t.transform[5], base.top + caption.lines[0].y * scale, '配字基线');
}
function originalGridPack() {
  const state = pack(), grid = createCanvas(288, 288), ctx = grid.getContext('2d');
  for (let i = 0; i < 9; i++) {
    const x = i % 3 * 96, y = Math.floor(i / 3) * 96;
    ctx.fillStyle = `hsl(${i * 37},65%,64%)`; ctx.fillRect(x + 18, y + 16, 54, 50);
    ctx.fillStyle = '#493628'; ctx.fillRect(x + 25, y + 26, 5, 7); ctx.fillRect(x + 59, y + 26, 5, 7);
    ctx.fillStyle = '#fff2d0'; ctx.fillRect(x + 34, y + 40, 22, 12);
  }
  const sourcePixels = ctx.getImageData(0, 0, grid.width, grid.height);
  const split = splitStickerPixels(sourcePixels, { n: 3, background: 'transparent' });
  assert.equal(split.method, 'object'); assert.equal(split.cells.length, 9);
  const source = node('original-grid', 'imageGen', -5000, -5000, { name: '原始九宫格（仅溯源）', results: [grid.toDataURL('image/png')], picked: 0, gridPresetId: 'sticker9', stickerBackground: 'transparent' });
  const originals = [];
  state.kids.forEach((child, i) => {
    const cell = split.cells[i], raw = putPixels(cell), made = captioned(raw, copies[i], { fontSize: cell.width * .16 });
    child.data.src = made.src; delete child.data.rawSrc;
    child.data.caption = { ...made.caption, sourceNodeId: source.id };
    child.data.stickerSplit = { ...child.data.stickerSplit, method: split.method, background: 'transparent', index: i, rect: { ...cell.rect }, offset: { ...cell.offset }, transparentRatio: cell.transparentRatio, edgeChangedPixels: cell.edgeChangedPixels, edgeMaxDifference: cell.edgeMaxDifference };
    originals.push({ src: made.rawSrc, side: cell.width });
  });
  state.nodes.unshift(source);
  return { ...state, source, grid, originals };
}

await test('legacy九图九字：普通layerGroup按storyOrder导出18层，字体字号与位置真实读回', async () => {
  const { group, kids, nodes } = pack(), original = JSON.stringify(nodes), bounds = canvasBounds(kids);
  assert.equal(group.data.layerCanvasSize, undefined); assert.ok(kids.every(n => !n.data.elemMeta && !n.data.caption.lines));
  const { input, result, psd, layers } = await exportPsd(nodes, [group.id]);
  assert.equal(input.width, bounds.width); assert.equal(input.height, bounds.height);
  assert.equal(result.layerCount, 18); assert.equal(result.editableTextCount, 9); assert.equal(layers.length, 18);
  assert.deepEqual(layers.map(l => l.name), expectedOrder(kids));
  for (let i = 0; i < kids.length; i++) {
    const child = kids[i], base = layers[i * 2], words = layers[i * 2 + 1], t = words.text, scale = child.data.tileSize.w / 96;
    assert.ok(t, `第${i + 1}张配字必须为原生文字`);
    assert.equal(t.text.replace(/\r/g, '\n'), copies[i]); assert.equal(t.style.font.name, font.postScriptName);
    near(t.style.fontSize, child.data.caption.fontSize, '原始像素字号应保留，显示缩放由矩阵承接');
    near(Math.hypot(t.transform[0], t.transform[1]), scale, '文字横向显示倍率');
    near(Math.hypot(t.transform[2], t.transform[3]), scale, '文字纵向显示倍率');
    assert.deepEqual([base.left, base.top, base.right - base.left, base.bottom - base.top], [child.position.x - bounds.left, child.position.y - bounds.top, child.data.tileSize.w, child.data.tileSize.h]);
    const cap = child.data.caption.box, px = base.left + cap.x * scale, py = base.top + cap.y * scale;
    assert.ok(t.transform[4] >= px - 2 && t.transform[4] <= px + cap.w * scale, '原生文字横坐标应处于记录的配字框');
    assert.ok(t.transform[5] >= py - 2 && t.transform[5] <= py + cap.h * scale + 2, '原生文字基线应处于记录的配字框');
    assert.equal(words.hidden, true, '找不到干净来源时额外配字层默认隐藏，防止重复配字');
  }
  assert.ok(Array.isArray(input.notices)); assert.equal(input.notices.length, 9);
  assert.ok(input.notices.every(n => /配字已画进图片/.test(n) && /默认隐藏/.test(n) && /PS|Photoshop/.test(n)));
  assert.equal(psd.width, bounds.width); assert.equal(psd.height, bounds.height);
  assert.equal(JSON.stringify(nodes), original, '导出不得修改画布与旧配字记录');
  await writeFile(join(out, 'legacy-nine.psd'), result.bytes);
  evidence.push({ case: 'legacy-nine', dimensions: [input.width, input.height], layerNames: layers.map(l => l.name), notices: input.notices });
  await compareIndependent({ input, result, psd, layers }, nodes, kids, { ...bounds, left: bounds.left + group.position.x, top: bounds.top + group.position.y }, 'legacy-nine', { mean: .12, changedRatio: 0 });
});

await test('嵌套普通组无caption：祖先绝对位置、zIndex和画布同序、tileSize与单子节点选择', async () => {
  const outer = node('outer', 'group', 500, 700, { title: '嵌套作品' });
  const inner = node('inner', 'group', 60, 40, {}, 'outer');
  const high = { ...node('high', 'image', 12, 8, { name: '上层主体', src: solid(20, 20, '#e04f35'), storyTile: true, tileSize: { w: 80, h: 36 } }, 'inner', 9), measured: { width: 900, height: 926 } };
  const tieFirst = node('tie-first', 'image', 5, 5, { name: '同层先放', src: solid(14, 14, '#2a8a72'), storyTile: true, tileSize: { w: 40, h: 30 } }, 'outer');
  const tieSecond = node('tie-second', 'image', -20, 65, { name: '同层后放', src: solid(16, 16, '#485dd4'), storyTile: true, tileSize: { w: 60, h: 35 } }, 'inner');
  const outside = node('outside', 'image', 2000, 2000, { name: '未选成品', src: solid(10, 10, '#ff00ff'), storyTile: true, tileSize: { w: 10, h: 10 } });
  const nodes = [outer, inner, high, tieFirst, tieSecond, outside], before = JSON.stringify(nodes);
  const exported = await exportPsd(nodes, ['outer']);
  assert.deepEqual([exported.input.width, exported.input.height], [147, 135]);
  assert.deepEqual(exported.layers.map(l => [l.name, l.left, l.top, l.right - l.left, l.bottom - l.top]), [['同层先放', 0, 0, 40, 30], ['同层后放', 35, 100, 60, 35], ['上层主体', 67, 43, 80, 36]]);
  assert.equal(exported.result.editableTextCount, 0); assert.ok(exported.layers.every(l => !l.text));
  await compareIndependent(exported, nodes, [tieFirst, tieSecond, high], { left: 505, top: 705, width: 147, height: 135 }, 'nested', { mean: .01, changedRatio: 0 });
  const selected = await exportPsd(nodes, ['high']);
  assert.equal(selected.result.layerCount, 1); assert.deepEqual([selected.psd.width, selected.psd.height], [80, 36]);
  assert.equal(selected.layers[0].name, '上层主体'); assert.deepEqual([selected.layers[0].left, selected.layers[0].top], [0, 0]);
  assert.ok(!selected.input.nodeIds.includes('tie-first') && !selected.input.nodeIds.includes('tie-second') && !selected.input.nodeIds.includes('outside'), '选单个孩子不能带上兄弟或其他成品');
  assert.equal(JSON.stringify(nodes), before);
});

await test('设计稿layerCanvasSize/elemMeta仍使用原成品坐标与输出倍率', async () => {
  const group = node('design', 'group', 900, 800, { layerGroup: true, title: '设计稿', layerCanvasSize: { width: 400, height: 240 }, layerOutputScale: 2, posterLayerOrder: ['design-bg', 'design-fg'] });
  const fg = node('design-fg', 'image', -800, 500, { name: '主体', src: solid(20, 30, '#ab3654'), storyTile: true, tileSize: { w: 7, h: 7 }, elemMeta: { role: 'subject', box: [.1, .2, .2, .5] } }, 'design');
  const bg = node('design-bg', 'image', 2000, 3000, { name: '背景', src: solid(30, 20, '#e8d8b0'), elemMeta: { box: [0, 0, 1, 1] } }, 'design');
  const { psd, layers } = await exportPsd([group, fg, bg], ['design']);
  assert.deepEqual([psd.width, psd.height], [800, 480]);
  assert.deepEqual(layers.map(l => [l.name, l.left, l.top, l.right, l.bottom]), [['背景', 0, 0, 800, 480], ['主体', 80, 96, 240, 336]]);
});

await test('可靠rawSrc恢复干净底图：九层可见原生配字、颜色描边和独立画布缩略图一致', async () => {
  const { group, kids, nodes } = richPack(), before = JSON.stringify(nodes), bounds = canvasBounds(kids);
  const exported = await exportPsd(nodes, [group.id]);
  assert.equal(exported.result.layerCount, 18); assert.equal(exported.result.editableTextCount, 9);
  assert.deepEqual(exported.layers.map(l => l.name), expectedOrder(kids)); assert.deepEqual(exported.input.notices, []);
  for (let i = 0; i < kids.length; i++) {
    const child = kids[i], base = exported.layers[i * 2], words = exported.layers[i * 2 + 1];
    assert.equal(words.hidden, false); nativeCaption(words, child, base);
    assert.notEqual(exported.input.layers[i * 2].src, child.data.src, '底图不能继续使用已配字版本');
    const expected = createCanvas(child.data.tileSize.w, child.data.tileSize.h); expected.getContext('2d').drawImage(await loadImage(child.data.rawSrc), 0, 0, expected.width, expected.height);
    const diff = pixelDifference(expected.getContext('2d').getImageData(0, 0, expected.width, expected.height), base.imageData);
    assert.ok(diff.mean <= .05 && diff.max <= 2, '读回底图应与真实未配字来源一致：' + JSON.stringify(diff));
  }
  await compareIndependent(exported, nodes, kids, { ...bounds, left: bounds.left + group.position.x, top: bounds.top + group.position.y }, 'raw-source');
  assert.equal(JSON.stringify(nodes), before); await writeFile(join(out, 'raw-source.psd'), exported.result.bytes);
});

await test('sourceNodeId+stickerSplit从原整图重建干净裁片，来源与兄弟不冒充导出层', async () => {
  const { group, kids, nodes, source, originals } = originalGridPack(), before = JSON.stringify(nodes), bounds = canvasBounds(kids);
  const exported = await exportPsd(nodes, [group.id]);
  assert.equal(exported.result.layerCount, 18); assert.equal(exported.result.editableTextCount, 9); assert.deepEqual(exported.input.notices, []);
  assert.deepEqual(exported.layers.map(l => l.name), expectedOrder(kids));
  for (let i = 0; i < kids.length; i++) {
    const base = exported.layers[i * 2], words = exported.layers[i * 2 + 1], child = kids[i];
    assert.equal(words.hidden, false); nativeCaption(words, child, base, originals[i].side);
    const expected = createCanvas(child.data.tileSize.w, child.data.tileSize.h); expected.getContext('2d').drawImage(await loadImage(originals[i].src), 0, 0, expected.width, expected.height);
    const diff = pixelDifference(expected.getContext('2d').getImageData(0, 0, expected.width, expected.height), base.imageData);
    assert.ok(diff.mean <= .05 && diff.max <= 2, '按整图恢复的底图像素与原裁片不符：' + JSON.stringify(diff));
  }
  assert.ok(exported.layers.every(l => !l.name.includes('仅溯源')), '原整图仅参与来源核验，不能混入输出图层');
  await compareIndependent(exported, nodes, kids, { ...bounds, left: bounds.left + group.position.x, top: bounds.top + group.position.y }, 'original-grid');
  const one = await exportPsd(nodes, [kids[4].id]);
  assert.equal(one.result.layerCount, 2); assert.equal(one.result.editableTextCount, 1);
  assert.deepEqual(one.layers.map(l => l.name), [`${labels[4]} · ${copies[4]}`, `${labels[4]} · ${copies[4]} · 配字`]);
  assert.ok(one.input.nodeIds.every(id => [kids[4].id, group.id, source.id].includes(id)), '只选一张表情不能带上兄弟');
  assert.equal(JSON.stringify(nodes), before); await writeFile(join(out, 'original-grid.psd'), exported.result.bytes);
});

await test('原整图或rawSrc框外像素改变时不冒充干净来源，保留当前图片并说明', async () => {
  for (const kind of ['original-grid', 'raw-source']) {
    const state = kind === 'original-grid' ? originalGridPack() : richPack(), { group, kids, nodes } = state;
    if (kind === 'original-grid') {
      const ctx = state.grid.getContext('2d'); ctx.fillStyle = '#ff00ff'; ctx.fillRect(30, 22, 5, 5);
      state.source.data.results = [state.grid.toDataURL('image/png')];
    } else kids[0].data.rawSrc = solid(96, 96, '#04fcd1');
    const before = JSON.stringify(nodes), exported = await exportPsd(nodes, [group.id]), bounds = canvasBounds(kids);
    assert.equal(exported.result.layerCount, 18); assert.equal(exported.result.editableTextCount, 9);
    assert.equal(exported.layers[1].hidden, true); assert.ok(exported.layers.filter(l => l.text && l.hidden).length === 1);
    assert.equal(exported.input.layers[0].src, kids[0].data.src, '不可信原图不得替换当前成品底图');
    assert.equal(exported.input.notices.length, 1); assert.match(exported.input.notices[0], /配字已画进图片/); assert.match(exported.input.notices[0], /默认隐藏/);
    await compareIndependent(exported, nodes, kids, { ...bounds, left: bounds.left + group.position.x, top: bounds.top + group.position.y }, kind + '-changed');
    assert.equal(JSON.stringify(nodes), before);
  }
});

await test('缺少真实字体清单时不写伪原生文字，九份位图文字与明确说明仍保留', async () => {
  const { group, kids, nodes } = richPack(), before = JSON.stringify(nodes), bounds = canvasBounds(kids);
  const exported = await exportPsd(nodes, [group.id], []);
  assert.equal(exported.result.layerCount, 18); assert.equal(exported.result.editableTextCount, 0);
  assert.ok(exported.layers.every(l => !l.text), '真实字体未登记时不得写原生文字');
  assert.equal(exported.result.fallbackText.length, 9);
  for (const copy of copies) assert.ok(exported.result.fallbackText.some(message => message.includes(copy) && /字体/.test(message) && /位图/.test(message)), '缺字体的每份配字必须有可读说明：' + copy);
  for (let i = 0; i < 9; i++) assert.ok(exported.layers[i * 2 + 1].imageData.data.some((v, p) => p % 4 === 3 && v > 0), '位图配字层不能是空白');
  await compareIndependent(exported, nodes, kids, { ...bounds, left: bounds.left + group.position.x, top: bounds.top + group.position.y }, 'font-unavailable');
  assert.equal(JSON.stringify(nodes), before); await writeFile(join(out, 'font-unavailable.psd'), exported.result.bytes);
});

await test('两行配字保留换行与逐行基线，显示缩放仅应用一次', async () => {
  const state = richPack(), child = state.kids[0], made = captioned(rawTile(0), '汪汪！\n收到');
  child.data.src = made.src; child.data.rawSrc = made.rawSrc; child.data.caption = { ...made.caption, sourceNodeId: 'missing' };
  const exported = await exportPsd(state.nodes, [child.id]), words = exported.layers[1], base = exported.layers[0];
  assert.equal(exported.result.layerCount, 2); nativeCaption(words, child, base);
  near(words.text.style.leading, made.caption.lines[1].y - made.caption.lines[0].y, '两行基线间距');
  await compareIndependent(exported, state.nodes, [child], { left: state.group.position.x + child.position.x, top: state.group.position.y + child.position.y, width: child.data.tileSize.w, height: child.data.tileSize.h }, 'multiline');
});
await test('配字层计入128层限制，拒绝时不修改任何节点', async () => {
  const state = pack(), group = state.group;
  const kids = Array.from({ length: 65 }, (_, i) => { const n = structuredClone(state.kids[0]); n.id = 'many-' + i; n.position = { x: i % 9 * 30, y: Math.floor(i / 9) * 30 }; n.data.tileSize = { w: 20, h: 20 }; return n; });
  group.data.storyOrder = kids.map(n => n.id); const nodes = [group, ...kids], before = JSON.stringify(nodes);
  await assert.rejects(() => collectCanvasPsdLayers(nodes, [group.id], { fonts }), /128/);
  assert.equal(JSON.stringify(nodes), before);
});
await test('storyOrder普通组与组外图片重叠时保留实际全局层序', async () => {
  const group = node('overlap-group', 'group', 0, 0, { layerGroup: true, storyOrder: ['overlap-child'] });
  const child = node('overlap-child', 'image', 0, 0, { src: solid(20, 20, '#ff0000'), name: '组内表情', storyTile: true, tileSize: { w: 20, h: 20 } }, group.id);
  const outside = node('overlap-outside', 'image', 0, 0, { src: solid(20, 20, '#0000ff'), name: '组外图片', storyTile: true, tileSize: { w: 20, h: 20 } });
  const exported = await exportPsd([group, child, outside], [group.id, outside.id]);
  assert.deepEqual(exported.layers.map(l => l.name), ['组外图片', '组内表情']);
  assert.deepEqual(Array.from(exported.psd.imageData.data.slice(0, 4)), [255, 0, 0, 255], '子节点默认高于组外默认层，表情不能被后来添加的组外图盖住');
});
await test('旧手动配字缺少自定义样式资料时保留现图，不把红字错换为默认白字', async () => {
  const made = captioned(rawTile(0), '收到', { color: '#f02c30', strokeColor: '#053d81', bold: false });
  const child = node('legacy-manual', 'image', 10, 20, { src: made.src, rawSrc: made.rawSrc, name: '收到', storyTile: true, tileSize: { w: 96, h: 96 },
    caption: { text: made.caption.text, fontUsed: made.caption.fontUsed, fontSize: made.caption.fontSize, box: made.caption.box, sourceNodeId: 'missing' } });
  const exported = await exportPsd([child], [child.id]);
  assert.equal(exported.layers.length, 2); assert.equal(exported.result.editableTextCount, 1); assert.equal(exported.layers[1].hidden, true);
  assert.equal(exported.input.layers[0].src, made.src); assert.match(exported.input.notices[0], /未保存颜色和描边/);
  await compareIndependent(exported, [child], [child], { left: 10, top: 20, width: 96, height: 96 }, 'legacy-custom-style', { mean: .05, changedRatio: 0 });
});
await test('原始两成员记录保留实际caption元数据与位置，仅将截断图片换为假PNG', async () => {
  const group = structuredClone(fixture.group), kids = structuredClone(fixture.kids);
  for (const child of kids) { const side = Math.max(child.data.stickerSplit.rect.w, child.data.stickerSplit.rect.h); child.data.src = solid(side, side, '#dca15f'); }
  const nodes = [group, ...kids], before = JSON.stringify(nodes), exported = await exportPsd(nodes, [group.id], []);
  assert.equal(exported.layers.length, 4); assert.equal(exported.result.editableTextCount, 0);
  assert.deepEqual([exported.psd.width, exported.psd.height], [457, 230]);
  assert.deepEqual(exported.layers.filter((_, i) => i % 2 === 0).map(l => [l.left, l.top, l.right - l.left, l.bottom - l.top]), [[0, 0, 211, 211], [227, 0, 230, 230]]);
  assert.deepEqual(kids.map(n => n.data.caption), fixture.kids.map(n => n.data.caption)); assert.equal(JSON.stringify(nodes), before);
  assert.ok(exported.result.fallbackText.every(n => n.includes('HYDaBaiTu') || n.includes('字体')));
});
await writeFile(join(out, 'result.json'), JSON.stringify({ status: 'PASS', checks, font: { family: font.family, postScriptName: font.postScriptName, filePath: font.filePath }, evidence, newModelCalls: 0 }, null, 2));
console.log(`普通组与表情包 PSD：${checks.length} 项通过`);
