/** 离线真实宿主：实际画布取层、PSD 编码、文件保存、资产登记与派生复查。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..');
process.chdir(root);
const out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk4-psd/host-evidence');
assert.ok(out.startsWith(path.join(root, 'work', 'build-cache') + path.sep), '宿主测试证据须位于本工作区 G 盘 work/build-cache');
await fs.mkdir(out, { recursive: true });
const savedDir = path.join(out, `files-${Date.now()}-${process.pid}`);
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
assert.ok(process.env.MOMO_QA_NODE_MODULES, '请提供现有 MOMO_QA_NODE_MODULES，不安装依赖');
const { createCanvas, loadImage, Image, ImageData, GlobalFonts } = require(path.join(process.env.MOMO_QA_NODE_MODULES, '@napi-rs/canvas'));
const { initializeCanvas, readPsd } = require('ag-psd');
initializeCanvas(createCanvas, (w, h) => new ImageData(w, h));
assert.ok(GlobalFonts.has('Microsoft YaHei'), '本机画布运行时缺少测试字体 Microsoft YaHei');

const checks = [], operations = [], runMap = new Map();
let selectedState, assetState, settings, fontFailure = false, fontHook, readHook, writeHook, corruptNextWrite = false, nodeSequence = 0;
let submitCount = 0, flushBoardCount = 0, flushAssetCount = 0, nativeInvokes = 0, dialogCalls = 0, networkCalls = 0;
const fonts = [{ postScriptName: 'MicrosoftYaHei', family: 'Microsoft YaHei', label: '微软雅黑' }];
function inside(value) {
  const resolved = path.resolve(value);
  assert.ok(resolved === out || resolved.startsWith(out + path.sep), `测试拒绝访问证据目录外的文件：${resolved}`);
  return resolved;
}
const board = {
  getState: () => selectedState,
  setState(value) { Object.assign(selectedState, typeof value === 'function' ? value(selectedState) : value); },
};
const assets = {
  getState: () => assetState,
  setState(value) { Object.assign(assetState, typeof value === 'function' ? value(assetState) : value); },
};
globalThis.__psdHost = {
  board, assets, settings: () => settings,
  getRun(id) { assert.ok(runMap.has(id), '只读取当前离线运行'); return runMap.get(id); },
  flushBoards: async () => { flushBoardCount++; },
  flushAssets: async () => { flushAssetCount++; },
  async fonts(force) { assert.equal(force, true); await fontHook?.(); if (fontFailure) throw Error('隔离测试：真实字体清单不可用'); return structuredClone(fonts); },
  async load(src) { assert.ok(src.startsWith('data:image/'), '测试图片只接受本地生成的 dataURL'); return loadImage(src); },
  async exists(value) { const p = inside(value); operations.push({ kind: 'exists', path: p }); try { await fs.stat(p); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; } },
  async mkdir(value) { const p = inside(value); operations.push({ kind: 'mkdir', path: p }); await fs.mkdir(p, { recursive: true }); },
  async write(value, bytes) { const p = inside(value); operations.push({ kind: 'write', path: p }); await fs.writeFile(p, bytes); if (corruptNextWrite) { corruptNextWrite = false; await fs.writeFile(p, Buffer.from([0, 1])); } await writeHook?.(p); },
  async read(value) { const p = inside(value); operations.push({ kind: 'read', path: p }); const bytes = new Uint8Array(await fs.readFile(p)); await readHook?.(p); return bytes; },
  outputFingerprint(_run, task) { const node = selectedState.nodes.find(n => n.id === task.nodeId); return createHash('sha256').update(JSON.stringify(node?.data.psdExports ?? [])).digest('hex'); },
  invoke() { nativeInvokes++; throw Error('宿主测试不得调用 Rust、模型或本地服务'); },
  dialog() { dialogCalls++; throw Error('导出不得弹出确认或保存对话框'); },
  network() { networkCalls++; throw Error('离线宿主测试不得发送网络请求'); },
  join: async (...parts) => path.join(...parts),
  defaultDir: savedDir,
};
const previousGlobals = { document: globalThis.document, window: globalThis.window, Image: globalThis.Image, fetch: globalThis.fetch };
globalThis.window = { __TAURI_INTERNALS__: {} };
globalThis.Image = Image;
globalThis.document = {
  createElement(tag) { assert.equal(tag, 'canvas', '原生导出不能创建下载或确认界面'); return createCanvas(1, 1); },
  fonts: { load: async () => [] },
};
globalThis.fetch = (...args) => globalThis.__psdHost.network(...args);

const moduleStubs = new Map([
  ['src/core/stores/boardStore.ts', 'export const useBoard=globalThis.__psdHost.board;export const flushBoards=globalThis.__psdHost.flushBoards;'],
  ['src/core/stores/settingsStore.ts', 'export const useSettings={getState:()=>({settings:globalThis.__psdHost.settings()})};'],
  ['src/core/stores/assetStore.ts', 'export const useAssets=globalThis.__psdHost.assets;export const flushAssets=globalThis.__psdHost.flushAssets;'],
  ['src/core/agentRuntime/store.ts', 'export const getAgentRun=globalThis.__psdHost.getRun;'],
  ['src/core/agentRuntime/bridge.ts', 'export const agentTaskOutputFingerprint=globalThis.__psdHost.outputFingerprint;'],
  ['src/core/agentRuntime/designDelivery.ts', 'export const ensureAgentPsdDesignDeliveries=()=>{throw Error("本测试不伪造设计交付");};'],
  ['src/core/services/posterLocal.ts', 'export const posterFonts=globalThis.__psdHost.fonts;'],
  ['src/core/services/assetFiles.ts', 'export const assetsDir=()=>{throw Error("不得读AppData");};export const fetchBytes=async path=>({bytes:await globalThis.__psdHost.read(path),mime:"image/vnd.adobe.photoshop"});'],
  ['src/core/services/http.ts', 'export const xfetch=globalThis.__psdHost.network;'],
  ['src/core/maskCanvas.ts', 'export const loadImg=globalThis.__psdHost.load;'],
].map(([name, source]) => [path.resolve(name).toLowerCase(), source]));
const packageStubs = {
  '@tauri-apps/api/core': 'export const invoke=globalThis.__psdHost.invoke;export const convertFileSrc=()=>{throw Error("不转换用户文件");};',
  '@tauri-apps/plugin-dialog': 'export const save=globalThis.__psdHost.dialog;',
  '@tauri-apps/plugin-fs': 'export const exists=globalThis.__psdHost.exists;export const mkdir=globalThis.__psdHost.mkdir;export const writeFile=globalThis.__psdHost.write;export const readFile=globalThis.__psdHost.read;export const remove=()=>{throw Error("不删除用户文件");};',
  '@tauri-apps/api/path': 'export const join=globalThis.__psdHost.join;export const downloadDir=async()=>globalThis.__psdHost.defaultDir;',
};
const bundle = await build({ stdin: { contents: "export {canvasPsdExportTool} from './src/core/canvasPsdTool';export * from './src/core/agentRuntime/psdExportHost';", resolveDir: root }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', external: ['ag-psd'], plugins: [{ name: '仅替换宿主与原生边界', setup(b) {
  b.onResolve({ filter: /.*/ }, a => {
    if (Object.hasOwn(packageStubs, a.path)) return { path: a.path, namespace: 'psd-package' };
    if (!a.path.startsWith('.')) return;
    const resolved = path.resolve(a.resolveDir, a.path), key = (/\.tsx?$/.test(resolved) ? resolved : resolved + '.ts').toLowerCase();
    return moduleStubs.has(key) ? { path: key, namespace: 'psd-host' } : undefined;
  });
  b.onLoad({ filter: /.*/, namespace: 'psd-package' }, a => ({ contents: packageStubs[a.path], loader: 'js' }));
  b.onLoad({ filter: /.*/, namespace: 'psd-host' }, a => ({ contents: moduleStubs.get(a.path), loader: 'js' }));
} }] });
const module = { exports: {} };
new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, require);
const api = module.exports;
const image = (w, h, color) => { const c = createCanvas(w, h), ctx = c.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h); return c.toDataURL('image/png'); };
const images = { bg: image(120, 80, '#e8c398'), subject: image(20, 24, '#ba4934'), decoration: image(15, 12, 'rgba(24,70,160,0.5)') };
const ids = ['background', 'subject', 'decoration', 'title', 'body'];
function simpleNodes() {
  return [
    { id: ids[0], type: 'image', selected: true, position: { x: 30, y: 40 }, measured: { width: 120, height: 80 }, data: { name: '背景', src: images.bg } },
    { id: ids[1], type: 'image', selected: true, position: { x: 40, y: 53 }, measured: { width: 20, height: 24 }, data: { name: '主体', src: images.subject } },
    { id: ids[2], type: 'image', selected: true, position: { x: 58, y: 72 }, measured: { width: 15, height: 12 }, data: { name: '装饰', src: images.decoration } },
    { id: ids[3], type: 'note', selected: true, position: { x: 85, y: 50 }, measured: { width: 40, height: 23 }, data: { name: '标题', text: '秋日' } },
    { id: ids[4], type: 'prompt', selected: true, position: { x: 85, y: 80 }, measured: { width: 40, height: 23 }, data: { name: '正文', text: '2026' } },
  ];
}
function reset(nodes = simpleNodes()) {
  selectedState = { loaded: true, activeId: 'psd-board', nodes, edges: [], boards: {},
    addNode(type, position, data, boardId) { assert.equal(boardId, this.activeId); const id = `psd-record-${++nodeSequence}`; this.nodes = [...this.nodes, { id, type, position, data: { ...data } }]; return id; },
    updateData(id, patch, options) { const original = options?.boardId && options.boardId !== this.activeId ? this.boards[options.boardId] : this; assert.ok(original.nodes.some(n => n.id === id)); original.nodes = original.nodes.map(n => n.id === id ? { ...n, data: { ...n.data, ...patch } } : n); },
    removeNode(id) { this.nodes = this.nodes.filter(n => n.id !== id); this.edges = this.edges.filter(e => e.source !== id && e.target !== id); },
  };
  assetState = { loaded: true, items: [], init: async () => { assetState.loaded = true; } };
  settings = { save: { dir: savedDir, pattern: '{prompt}_{size}_{n}', format: 'png', autoSave: false, embedMeta: false } };
  fontFailure = false; fontHook = undefined; readHook = undefined; writeHook = undefined; corruptNextWrite = false;
}
function originals() { return JSON.stringify(selectedState.nodes.filter(n => ids.includes(n.id))); }
function check(name, action) { action(); checks.push(name); console.log('通过：' + name); }
function parsed(bytes) { return readPsd(bytes, { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true }); }
async function direct(args = {}, ctx = {}) {
  const tool = api.canvasPsdExportTool;
  const validated = tool.validate(args);
  assert.deepEqual(tool.confirm('assistant', validated, { channel: 'assistant' }), { type: 'none' });
  return tool.run(validated, { channel: 'assistant', boardId: selectedState.activeId, ...ctx });
}
function readbackFive(psd, expectedWidth = 120, expectedHeight = 80) {
  assert.equal(psd.width, expectedWidth); assert.equal(psd.height, expectedHeight);
  assert.deepEqual(psd.children.map(l => l.name), ['背景', '主体', '装饰', '标题', '正文']);
  assert.deepEqual(psd.children.filter(l => l.text).map(l => l.text.text), ['秋日', '2026']);
  assert.ok(psd.children.filter(l => l.text).every(l => l.text.style.font.name === 'MicrosoftYaHei'));
}
try {
  reset(); const before = originals(), directResult = await direct({ title: '秋日海报' });
  const [directFile] = directResult.data.files, directBytes = await fs.readFile(inside(directFile.path)), directPsd = parsed(directBytes);
  check('助手直达当前选中三图两字，真实保存五层PSD与两层原生文字', () => { readbackFive(directPsd); assert.equal(directFile.layerCount, 5); assert.equal(directFile.editableTextCount, 2); assert.equal(directFile.storage, 'file'); assert.equal(directFile.fileName, '秋日海报_120x80_1.psd'); assert.equal(path.resolve(directFile.path), path.resolve(savedDir, directFile.fileName)); assert.match(directResult.text, /PSD · 5 层（文字 2 层可编辑）/); });
  check('按当前排版保存位置，原选中节点完全保留', () => { assert.deepEqual(directPsd.children.slice(0, 3).map(l => [l.left, l.top, l.right, l.bottom]), [[0, 0, 120, 80], [10, 13, 30, 37], [28, 32, 43, 44]]); assert.deepEqual(directPsd.children[3].text.transform, [1, 0, 0, 1, 55, 24]); assert.equal(originals(), before); });
  check('资产库索引记录真实文件路径、字节数与结果节点，并声明外部用户文件', () => { const item = assetState.items[0], record = selectedState.nodes.find(n => n.id === directResult.data.nodeId); assert.equal(item.id, directFile.id); assert.equal(item.kind, 'other'); assert.equal(item.mime, 'image/vnd.adobe.photoshop'); assert.equal(item.path, directFile.path); assert.equal(item.size, directBytes.length); assert.equal(item.boardId, 'psd-board'); assert.equal(item.nodeId, record.id); assert.equal(item.externalFile, true, '用户保存目录的PSD必须标为外部文件，回收索引时不能删除原文件'); assert.equal(record.data.status, 'done'); assert.equal(record.data.psdExports[0].path, directFile.path); assert.ok(item.thumb.startsWith('data:image/png')); assert.ok(flushAssetCount > 0 && flushBoardCount > 0); });

  reset(); const task = { id: 'export', kind: 'psdExport', nodeId: 'agent-export-node', title: '导出PSD', dependsOn: [], inputs: [...ids], data: { title: 'Agent秋日' }, attempts: [], outputAssetIds: [], quality: [], status: 'ready' };
  selectedState.nodes.push({ id: task.nodeId, type: 'imageEdit', position: { x: 250, y: 40 }, data: { agentCapability: 'psdExport', operation: 'psdExport', status: 'idle' } });
  const run = { schemaVersion: 1, id: 'psd-run', boardId: 'psd-board', revision: 1, tasks: [task], goal: '导出分层PSD', status: 'running' };
  runMap.set(run.id, run); const sourceBeforeAgent = originals();
  const signal = new AbortController().signal;
  const submit = async () => { submitCount++; task.attempts.push({ id: 'psd-attempt-1', signature: 'psd-input-signature', status: 'submitted' }); };
  const step = await api.executeAgentPsdExport(run, task, submit, signal);
  const agentNode = selectedState.nodes.find(n => n.id === task.nodeId), [agentFile] = agentNode.data.psdExports;
  readbackFive(parsed(await fs.readFile(inside(agentFile.path))));
  check('Agent新attempt只提交一次，返回other文件证据与保存读回检查', () => { assert.equal(submitCount, 1); assert.equal(step.status, 'done'); assert.equal(step.derived.kind, 'psdExport'); assert.equal(step.derived.costClass, 'free-local'); assert.equal(step.derived.attemptId, 'psd-attempt-1'); assert.equal(step.derived.inputSignature, 'psd-input-signature'); assert.equal(step.derived.assets[0].kind, 'other'); assert.equal(step.derived.assets[0].path, agentFile.path); assert.deepEqual(step.assetIds, [assetState.items[0].id]); assert.equal(step.outputFingerprint, step.derived.outputFingerprint); for (const rule of ['derived-output', 'psd-readback', 'psd-layer-order', 'psd-layer-geometry', 'psd-editable-text', 'psd-composite', 'psd-layer-composite', 'psd-saved']) assert.ok(step.quality.some(c => c.rule === rule && c.passed), rule); assert.equal(agentNode.data.productionReady, true); assert.equal(originals(), sourceBeforeAgent); });
  await api.reviewAgentPsdExport(run, task, step);
  check('单独复查仅读取原文件，不重复提交或导出', () => { assert.equal(submitCount, 1); assert.equal(selectedState.nodes.find(n => n.id === task.nodeId).data.psdExports.length, 1); });
  const oldPosition = selectedState.nodes[1].position;
  selectedState.nodes[1] = { ...selectedState.nodes[1], position: { ...oldPosition, x: oldPosition.x + 1 } };
  await assert.rejects(() => api.reviewAgentPsdExport(run, task, step), /图层已变化|变化/);
  selectedState.nodes[1] = { ...selectedState.nodes[1], position: oldPosition };
  const originalFileBytes = await fs.readFile(inside(agentFile.path)); await fs.writeFile(inside(agentFile.path), Buffer.from([0, 1, 2]));
  await assert.rejects(() => api.reviewAgentPsdExport(run, task, step), /变化或损坏|损坏/);
  await fs.writeFile(inside(agentFile.path), originalFileBytes);
  const canceled = new AbortController(); canceled.abort();
  await assert.rejects(() => api.reviewAgentPsdExport(run, task, step, undefined, canceled.signal), e => e.name === 'AbortError');
  const submitsBeforeCancel = submitCount;
  await assert.rejects(() => api.executeAgentPsdExport(run, task, submit, canceled.signal), e => e.name === 'AbortError');
  check('输入改变、保存文件损坏或取消均拒绝旧成果复查', () => assert.equal(submitCount, submitsBeforeCancel));

  reset(); let writesBefore = operations.filter(o => o.kind === 'write').length;
  fontHook = () => { selectedState.nodes[1] = { ...selectedState.nodes[1], position: { x: 41, y: 53 } }; };
  await assert.rejects(() => direct({ title: '变化中的设计' }), /排版或保存设置已变化|变化/);
  check('导出异步期间排版改变立即停止，不写旧文件或登记资产且无垃圾节点', () => { assert.equal(operations.filter(o => o.kind === 'write').length, writesBefore); assert.equal(assetState.items.length, 0); assert.deepEqual(selectedState.nodes.map(n => n.id), ids); });
  reset(); const midCancel = new AbortController(); writesBefore = operations.filter(o => o.kind === 'write').length; fontHook = () => midCancel.abort();
  await assert.rejects(() => direct({ title: '取消中的设计' }, { signal: midCancel.signal }), e => e.name === 'AbortError');
  check('执行中取消释放导出归属，不写文件或假报成功且无垃圾节点', () => { assert.equal(operations.filter(o => o.kind === 'write').length, writesBefore); assert.equal(assetState.items.length, 0); assert.deepEqual(selectedState.nodes.map(n => n.id), ids); });

  const groupNodes = [];
  for (const [groupId, title, w, h] of [['landscape', '横版海报', 120, 80], ['portrait', '竖版海报', 80, 120]]) {
    const members = simpleNodes().map((n, i) => ({ ...n, id: `${groupId}-${n.id}`, parentId: groupId, position: { x: 0, y: 0 }, data: { ...n.data, elemMeta: { box: i === 0 ? [0, 0, 1, 1] : i === 1 ? [0.1, 0.15, 0.2, 0.3] : i === 2 ? [0.25, 0.4, 0.2, 0.15] : i === 3 ? [0.5, 0.1, 0.4, 0.25] : [0.5, 0.5, 0.4, 0.25] } } }));
    groupNodes.push({ id: groupId, type: 'group', position: { x: 0, y: 0 }, data: { title, layerGroup: true, layerCanvasSize: { width: w, height: h }, posterLayerOrder: members.map(n => n.id) } }, ...members);
  }
  reset(groupNodes);
  const groupTask = { id: 'group-export', kind: 'psdExport', nodeId: 'group-export-node', title: '分比例导出PSD', dependsOn: [], inputs: ['landscape', 'portrait'], data: {}, attempts: [], outputAssetIds: [], quality: [], status: 'ready' };
  selectedState.nodes.push({ id: groupTask.nodeId, type: 'imageEdit', position: { x: 420, y: 40 }, data: { agentCapability: 'psdExport', operation: 'psdExport', status: 'idle' } });
  const groupRun = { schemaVersion: 1, id: 'psd-group-run', boardId: 'psd-board', revision: 1, tasks: [groupTask], goal: '按两个成品比例导出PSD', status: 'running' };
  runMap.set(groupRun.id, groupRun);
  const groupStep = await api.executeAgentPsdExport(groupRun, groupTask, async () => { groupTask.attempts.push({ id: 'psd-group-attempt', signature: 'psd-group-input-signature', status: 'submitted' }); }, new AbortController().signal);
  const multiFiles = selectedState.nodes.find(n => n.id === groupTask.nodeId).data.psdExports;
  for (const [i, file] of multiFiles.entries()) {
    const psd = parsed(await fs.readFile(inside(file.path)));
    readbackFive(psd, i ? 80 : 120, i ? 120 : 80);
    // 预期来自手工算出的框比例，不能只看缓存像素而漏掉PS改字后的缩放。
    const sx = i ? 32 / 40 : 48 / 40, sy = i ? 30 / 23 : 20 / 23, left = i ? 40 : 60, top = i ? 12 : 8;
    const expectedTransform = [sx, 0, 0, sy, left, top + 14 * sy];
    psd.children[3].text.transform.forEach((v, k) => assert.ok(Math.abs(v - expectedTransform[k]) < 1e-5, `比例${i + 1}原生文字坐标矩阵第${k + 1}项应与位图缓存缩放一致`));
  }
  check('多比例逐成品组分别保存，任务记录与资产各两份', () => { assert.equal(multiFiles.length, 2); assert.deepEqual(multiFiles.map(f => f.fileName), ['横版海报_120x80_1.psd', '竖版海报_80x120_1.psd']); assert.equal(selectedState.nodes.find(n => n.id === groupTask.nodeId).data.psdExports.length, 2); assert.equal(assetState.items.length, 2); assert.notEqual(multiFiles[0].path, multiFiles[1].path); assert.equal(groupTask.attempts.length, 1); assert.equal(groupStep.derived.assets.length, 2); });
  const changedId = 'portrait-subject', sourceBeforeLateRead = structuredClone(selectedState.nodes.find(n => n.id === changedId));
  let lateReadChanged = false;
  readHook = value => {
    if (lateReadChanged || path.resolve(value) !== path.resolve(multiFiles[1].path)) return;
    lateReadChanged = true;
    selectedState.nodes = selectedState.nodes.map(n => n.id === changedId ? { ...n, data: { ...n.data, elemMeta: { ...n.data.elemMeta, box: [0.15, 0.15, 0.2, 0.3] } } } : n);
  };
  try {
    await assert.rejects(() => api.reviewAgentPsdExport(groupRun, groupTask, groupStep), /图层已变化|来源.*变化|变化/);
    check('等待读回文件时源组子图位置改变，复查必须拒绝旧证据', () => assert.equal(lateReadChanged, true));
  } finally {
    readHook = undefined;
    selectedState.nodes = selectedState.nodes.map(n => n.id === changedId ? sourceBeforeLateRead : n);
  }
  await api.reviewAgentPsdExport(groupRun, groupTask, groupStep);

  reset(); fontFailure = true; const fallback = await direct({ title: '字体不可用' }), [fallbackFile] = fallback.data.files, fallbackPsd = parsed(await fs.readFile(inside(fallbackFile.path)));
  check('本机字体枚举失败时两段文字保留位图，并逐段列出说明', () => { assert.equal(fallbackFile.layerCount, 5); assert.equal(fallbackFile.editableTextCount, 0); assert.ok(fallbackPsd.children.every(l => !l.text)); assert.equal(fallbackFile.fallbackText.length, 2); assert.ok(fallbackFile.fallbackText.some(t => t.includes('秋日'))); assert.ok(fallbackFile.fallbackText.some(t => t.includes('2026'))); assert.match(fallback.text, /位图文字/); assert.ok(fallbackFile.checks.every(c => c.passed)); });

  reset(); corruptNextWrite = true; await assert.rejects(() => direct({ title: '保存损坏' }), /保存后读回不一致|读回/);
  check('原生写入后字节损坏不得写成成功或收录资产，实际文件路径仍保留待检查', () => { const record = selectedState.nodes.find(n => n.data.psdExports?.length); assert.equal(assetState.items.length, 0); assert.equal(record?.data.status, 'error'); assert.equal(record?.data.psdExports[0].pendingVerification, true); assert.ok(record?.data.psdExports[0].checks.some(c => c.rule === 'psd-saved' && !c.passed)); assert.ok(!selectedState.nodes.some(n => n.data.productionReady)); });
  for (const kind of ['取消', '排版变化', '读取失败', '切换画布']) {
    reset(); const controller = new AbortController();
    writeHook = () => {
      if (kind === '取消') controller.abort();
      else if (kind === '排版变化') selectedState.nodes[0] = { ...selectedState.nodes[0], position: { x: 99, y: 88 } };
      else if (kind === '读取失败') readHook = () => { throw Error('无法读取已保存的 PSD'); };
      else { selectedState.boards['psd-board'] = { nodes: selectedState.nodes, edges: selectedState.edges }; selectedState.activeId = 'other-board'; selectedState.nodes = [{ id: 'other', type: 'note', position: { x: 0, y: 0 }, data: { text: '其他画布' } }]; selectedState.edges = []; }
    };
    await assert.rejects(() => direct({ title: '写盘后' + kind }, { signal: controller.signal }), /取消|abort|变化|无法读取|已保存/iu);
    const original = selectedState.activeId === 'psd-board' ? selectedState : selectedState.boards['psd-board'];
    const record = original.nodes.find(n => n.data.psdExports?.length), file = record?.data.psdExports[0];
    assert.ok(file?.path, '写盘后的中断必须保留实际文件路径'); assert.ok((await fs.stat(inside(file.path))).size > 0);
    assert.equal(file.pendingVerification, true); assert.equal(record.data.status, 'error'); assert.equal(assetState.items.length, 0); assert.ok(!record.data.productionReady);
    if (kind === '切换画布') assert.deepEqual(selectedState.nodes.map(n => n.id), ['other'], '原画布记录不能写进当前画布');
    check('写盘后' + kind + '保留原画布的未完成文件记录且不冒称交付', () => assert.ok(flushBoardCount > 0));
  }
  const ordinaryNodes = [
    { id: 'ordinary-a', type: 'group', position: { x: 100, y: 200 }, data: { layerGroup: true } },
    { id: 'ordinary-image-a', type: 'image', parentId: 'ordinary-a', position: { x: 10, y: 20 }, data: { src: images.bg, name: '第一张', storyTile: true, tileSize: { w: 60, h: 40 } } },
    { id: 'ordinary-b', type: 'group', position: { x: 200, y: 220 }, data: { layerGroup: true } },
    { id: 'ordinary-image-b', type: 'image', parentId: 'ordinary-b', position: { x: 5, y: 5 }, data: { src: images.subject, name: '第二张', storyTile: true, tileSize: { w: 20, h: 24 } } },
  ];
  reset(ordinaryNodes); const ordinary = await direct({ nodeIds: ['ordinary-a', 'ordinary-b'], title: '普通组选区' });
  const ordinaryPsd = parsed(await fs.readFile(inside(ordinary.data.files[0].path)));
  check('多个普通组作为一个选区按绝对位置导出，不误当作多比例设计', () => { assert.equal(ordinary.data.files.length, 1); assert.equal(ordinaryPsd.width, 115); assert.equal(ordinaryPsd.height, 40); assert.deepEqual(ordinaryPsd.children.map(l => [l.name, l.left, l.top]), [['第一张', 0, 0], ['第二张', 95, 5]]); });
  check('原图倍率和实际尺寸说明随文件保存，并交回助手', () => { assert.match(ordinary.data.files[0].resolutionNote, /按原图分辨率导出.*115×40/); assert.match(ordinary.text, /按原图分辨率导出.*115×40/); assert.match(ordinary.data.files[0].resolutionNote, /第一张（120×80 → 60×40）/); });
  reset([
    { id: 'caption-source', type: 'image', position: { x: -1000, y: 0 }, data: { src: images.bg } },
    { id: 'caption-result', type: 'image', position: { x: 10, y: 20 }, data: { src: images.bg, caption: { text: '收到', sourceNodeId: 'caption-source', fontUsed: 'Microsoft YaHei', fontSize: 12, box: { x: 20, y: 60, w: 50, h: 18 } } } },
  ]);
  writesBefore = operations.filter(o => o.kind === 'write').length;
  fontHook = () => { selectedState.nodes[0].data.src = images.subject; };
  await assert.rejects(() => direct({ nodeIds: ['caption-result'], title: '来源变化' }), /变化/);
  check('未选中的配字原图变化也停止旧导出，清掉记录且不写文件', () => { assert.equal(operations.filter(o => o.kind === 'write').length, writesBefore); assert.deepEqual(selectedState.nodes.map(n => n.id), ['caption-source', 'caption-result']); assert.equal(assetState.items.length, 0); });
  check('全部流程无确认对话框、模型调用或网络请求', () => { assert.equal(dialogCalls, 0); assert.equal(nativeInvokes, 0); assert.equal(networkCalls, 0); assert.ok(operations.filter(o => o.kind === 'write').length >= 6); });
  await fs.writeFile(inside(path.join(out, 'summary.json')), JSON.stringify({ passed: checks.length, checks, direct: { path: directFile.path, layers: directFile.layerCount, editableText: directFile.editableTextCount }, agent: { path: agentFile.path, evidence: step.quality }, multi: multiFiles.map(f => ({ path: f.path, width: f.width, height: f.height })), fallback: fallbackFile.fallbackText, operations, nativeInvokes, dialogCalls, networkCalls }, null, 2));
  console.log(`PASS PSD真实宿主离线测试：${checks.length}项`);
} finally {
  Object.assign(globalThis, previousGlobals); delete globalThis.__psdHost;
}
