// 执行生产事件函数，只隔离服务启动、麦克风和媒体对象；不调用模型或外部进程。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
const require = createRequire(import.meta.url), ts = require('typescript');
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const bundled = await build({ stdin: { contents: 'export {DEFAULT_HOTKEYS,HOTKEY_LABEL} from "./src/core/types";export {matchHotkey} from "./src/core/utils";export {RETIRED_HOTKEY_ACTIONS} from "./src/core/hotkeys";', resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'esm', write: false });
const { DEFAULT_HOTKEYS, HOTKEY_LABEL, matchHotkey, RETIRED_HOTKEY_ACTIONS } = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].contents).toString('base64'));
const compile = text => ts.transpileModule(`(${text})`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
  // 生产已按需加载语音模块；VM 中仅将 import 语法接到下方明确的隔离端口。
  transformers: { before: [context => source => {
    const visit = node => ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
      ? context.factory.updateCallExpression(node, context.factory.createIdentifier('qaImport'), node.typeArguments, node.arguments)
      : ts.visitEachChild(node, visit, context);
    return ts.visitNode(source, visit);
  }] },
}).outputText;
async function extract(file, predicate) {
  const source = ts.createSourceFile(file, await readFile(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = [];
  const visit = node => { if (predicate(node, source)) found.push(node.getText(source)); ts.forEachChild(node, visit); };
  visit(source); assert.equal(found.length, 1, `${file} 必须唯一命中生产函数`);
  return found[0];
}
function event(combo, extra = {}) {
  const parts = combo.toLowerCase().split('+'), last = parts.pop();
  return { key: last === 'space' ? ' ' : last, ctrlKey: parts.includes('ctrl'), shiftKey: parts.includes('shift'), altKey: parts.includes('alt'), metaKey: false, repeat: false, defaultPrevented: false, isComposing: false,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...extra };
}
export async function runScopeQA(check, catalog) {
  const verified = new Map();
  await check('视频专用写回边界：固定发起画布，删除后拒绝迟到回调', async () => {
    const source = await extract('src/core/runner.ts', (n, s) => ts.isArrowFunction(n) && n.getText(s).startsWith('(nodeId:string,patch:Record<string,unknown>)') && n.getText(s).includes('frameWriteScope'));
    let deleted = false; const writes = [];
    const upd = runInNewContext(compile(source), { frameWriteScope: undefined, assertRunnerWrite: () => { if (deleted) throw new Error('原节点已删除'); return { boardId: 'origin' }; }, useBoard: { getState: () => ({ updateData: (...args) => writes.push(args) }) } });
    upd('node', { status: 'running' }); assert.equal(writes[0][2].boardId, 'origin');
    deleted = true; assert.throws(() => upd('node', { status: 'done' }), /原节点已删除/); assert.equal(writes.length, 1);
  });
  const handler = await extract('src/modules/canvas/SmartCanvas.tsx', (n, s) => ts.isArrowFunction(n) && n.getText(s).includes('const overlayOpen = hasBlockingPanel(ui)') && n.getText(s).startsWith('(e: KeyboardEvent)'));
  const log = [], record = name => (...args) => { log.push({ name, args }); return Promise.resolve(); };
  const ui = new Proxy({ directorOpen: false, groupDraw: false, galleryOpen: false, agentOpen: false, errlogOpen: false, runLogOpen: false }, { get: (t, k) => k in t ? t[k] : record(`ui.${k}`) });
  const node = { id: 'qa', type: 'image', selected: true, data: { src: 'qa-png' } };
  const board = { nodes: [node], edges: [], removeElements: record('board.removeElements'), duplicateSelected: record('board.duplicateSelected'), alignSelected: record('board.alignSelected'), newBoard: record('board.newBoard') };
  const settings = { settings: { hotkeys: DEFAULT_HOTKEYS, theme: 'dark' }, update: record('settings.update') };
  const context = { document: { activeElement: null }, useUi: { getState: () => ui }, useSettings: { getState: () => settings }, useBoard: { getState: () => board }, hasBlockingPanel: () => false, hasCanvasHotkeyOverlay: () => false, isTextEditingElement: () => false,
    shouldIgnoreCanvasHotkey: e => e.defaultPrevented || e.repeat || e.isComposing, matchHotkey,
    useAssets: { getState: () => ({ open: false, setOpen: record('assets.setOpen') }) }, useComfyRuntime: { getState: () => ({ launching: false, selecting: false }) }, useComfy: { getState: () => ({ online: 'off' }) },
    NODE_CATALOG: catalog, canvasReferenceImages: () => ['qa-png'], isVoiceCallActive: () => false, setDrawRect() {}, toast() {}, pushError: record('pushError'), errMsg: String };
  for (const name of ['toggleZen', 'undo', 'redo', 'duplicateNode', 'runAllFlows', 'runFlow', 'runSelectedNodes', 'arrangeSelection', 'markViewChange', 'fitView', 'zoomIn', 'zoomOut', 'toggleTool', 'groupAction', 'toggleIgnoreSelected', 'launchComfy', 'sendImagesToAgent', 'startVoiceCall', 'stopVoiceCall', 'addAtCenter']) context[name] = record(name);
  context.qaImport = async specifier => {
    if (specifier === '../../core/voiceChat') return { isVoiceCallActive: context.isVoiceCallActive, startVoiceCall: context.startVoiceCall, stopVoiceCall: context.stopVoiceCall };
    if (specifier === '../../core/multiSelectRuntime') return { runSelectedNodes: context.runSelectedNodes };
    assert.fail('不得加载未声明的动态依赖或真实执行服务：' + specifier);
  };
  // 动态入口带 then/catch；等待本次微任务链结束，再核对次数及长按保护。
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const onKey = runInNewContext(compile(handler), context);
  await check('退役 Alt+9 不新建节点', async () => {
    log.length = 0; onKey(event('alt+9')); assert.equal(log.length, 0);
    for (const action of RETIRED_HOTKEY_ACTIONS) assert.equal(DEFAULT_HOTKEYS[action], '', action);
  });
  const expected = { zen: 'toggleZen', undo: 'undo', redo: 'redo', duplicate: 'board.duplicateSelected', delete: 'board.removeElements', runAll: 'runAllFlows', runSelected: 'runSelectedNodes', fitView: 'fitView', zoomIn: 'zoomIn', zoomOut: 'zoomOut', assets: 'assets.setOpen', gallery: 'ui.setGalleryOpen', search: 'ui.setSearchOpen', spotlight: 'ui.setSpotlightOpen', moveTool: 'toggleTool', group: 'groupAction', ignore: 'toggleIgnoreSelected', popLock: 'ui.togglePopLock', align: 'board.alignSelected', smartArrange: 'arrangeSelection', agent: 'ui.setAgentOpen', settings: 'ui.openSettings', modelSettings: 'ui.openSettings', comfyLaunch: 'launchComfy', comfySync: 'ui.setComfySyncOpen', templateManager: 'ui.setTemplateMgr', skillManager: 'ui.setSkillMgrOpen', sendToAgent: 'sendImagesToAgent', errCenter: 'ui.setErrlogOpen', runLog: 'ui.setRunLogOpen', theme: 'settings.update', newBoard: 'board.newBoard', voiceCall: 'startVoiceCall', director: 'ui.setDirectorOpen' };
  for (const { hotkey } of catalog) expected[hotkey] = 'addAtCenter';
  for (const [action, target] of Object.entries(expected)) await check(`全量接线 ${action}：生产处理器恰好调用一次`, async () => {
    log.length = 0;
    const combo = DEFAULT_HOTKEYS[action] || 'ctrl+alt+q'; settings.settings.hotkeys = { ...DEFAULT_HOTKEYS, [action]: combo };
    onKey(event(combo)); await settle(); assert.equal(log.filter(x => x.name === target).length, 1, JSON.stringify(log));
    const count = log.length; onKey(event(combo, { repeat: true })); await settle(); assert.equal(log.length, count);
    verified.set(action, ['comfyLaunch', 'voiceCall'].includes(action) ? '隔离接线；原生启动/麦克风未验证' : '浏览器行为＋生产处理器接线');
  });
  await check('运行所选：统一入口只收到选中集合，拒绝交报错中心', async () => {
    const previousNodes = board.nodes, previousRun = context.runSelectedNodes;
    try {
      board.nodes = [node, { ...node, id: 'selected-second' }, { ...node, id: 'not-selected', selected: false }];
      context.runSelectedNodes = async ids => { log.push({ name: 'runSelectedNodes', args: [ids] }); throw Error('替身运行失败'); };
      settings.settings.hotkeys = { ...DEFAULT_HOTKEYS };
      log.length = 0; const e = event(DEFAULT_HOTKEYS.runSelected); onKey(e); await settle();
      assert.equal(e.defaultPrevented, true);
      assert.deepEqual(log.filter(row => row.name === 'runSelectedNodes').map(row => row.args), [[['qa', 'selected-second']]]);
      const errors = log.filter(row => row.name === 'pushError');
      assert.equal(errors.length, 1); assert.equal(errors[0].args[0], '运行所选'); assert.match(errors[0].args[1], /替身运行失败/);
    } finally { board.nodes = previousNodes; context.runSelectedNodes = previousRun; }
  });
  const down = await extract('src/modules/canvas/VectorRebuildPanel.tsx', (n, s) => ts.isArrowFunction(n) && n.getText(s).startsWith('(event: KeyboardEvent)') && n.getText(s).includes('hotkeys.vectorStageDirect'));
  const vectorCalls = [], vectorKey = runInNewContext(compile(down), { document: { activeElement: null, querySelector: () => null }, editable: () => false, matchHotkey, hotkeys: DEFAULT_HOTKEYS, DEFAULT_HOTKEYS, chooseStageTool: tool => vectorCalls.push(tool), discardDraw() {}, setSpaceHeld() {} });
  for (const [action, tool] of Object.entries({ vectorStageSelect: 'object', vectorStageDirect: 'direct', vectorStageHand: 'hand', vectorStageMove: 'move' })) await check(`矢量作用域 ${action}`, async () => {
    vectorCalls.length = 0; vectorKey(event(DEFAULT_HOTKEYS[action])); assert.deepEqual(vectorCalls, [tool]);
    vectorKey(event(DEFAULT_HOTKEYS[action], { repeat: true })); assert.equal(vectorCalls.length, 1);
    verified.set(action, '生产作用域接线；候选能力限制保留');
  });
  const anchor = await extract('src/modules/canvas/VectorDirectSelection.tsx', (n, s) => ts.isArrowFunction(n) && n.getText(s).startsWith('(e:KeyboardEvent)') && n.getText(s).includes('props.toggleKey'));
  let toggles = 0;
  const anchorKey = runInNewContext(compile(anchor), { interactive: true, document: { querySelector: () => null }, Element: class {}, props: { toggleKey: DEFAULT_HOTKEYS.vectorAnchorToggle }, matchHotkey, path: {}, ids: ['0:1'], drag: { current: null }, toggle: () => toggles++ });
  await check('矢量作用域 vectorAnchorToggle 长按仅执行一次', async () => {
    anchorKey(event(DEFAULT_HOTKEYS.vectorAnchorToggle)); anchorKey(event(DEFAULT_HOTKEYS.vectorAnchorToggle, { repeat: true })); assert.equal(toggles, 1);
    verified.set('vectorAnchorToggle', '生产作用域接线，长按保护');
  });
  const monitor = await extract('src/modules/studio/h3/H3Station.tsx', (n, s) => ts.isJsxAttribute(n) && n.name.getText(s) === 'onKeyDown' && n.initializer?.expression?.getText(s).includes("hit('dirPlayPause')"));
  // 只抽取 JSX 属性中的真实函数；不重新实现路由。
  const monitorSource = monitor.slice(monitor.indexOf('{') + 1, -1);
  const media = { paused: true, currentTime: 2, duration: 10, playbackRate: 1, play: record('play'), pause: record('pause') };
  const monitorKey = runInNewContext(compile(monitorSource), { matchHotkey, hotkeys: DEFAULT_HOTKEYS, videoRef: { current: media }, dur: 10, seg: { id: 'seg' }, take: { id: 'take' }, project: { id: 'project' }, busy: false, doneTakes: [{ id: 'take' }], ctx: { setTake: record('take') }, isTextEditingElement: () => false, hasCanvasHotkeyOverlay: () => false, step: record('step'), clipOverrideOf: () => ({}), patchClipOverride: record('trim'), approveTake: record('approve'), onGenerate: record('generate'), updateProject: record('prompt'), requestAnimationFrame() {} });
  for (const action of Object.keys(DEFAULT_HOTKEYS).filter(k => k.startsWith('dir') && k !== 'director')) await check(`导演台作用域 ${action}`, async () => {
    log.length = 0; media.currentTime = 2; const e = event(DEFAULT_HOTKEYS[action]); monitorKey({ nativeEvent: e, preventDefault: () => e.preventDefault(), stopPropagation() {} }); assert.ok(e.defaultPrevented, action);
    assert.ok(log.length > 0 || media.currentTime !== 2, action);
    const count = log.length; monitorKey({ nativeEvent: event(DEFAULT_HOTKEYS[action], { repeat: true }) }); assert.equal(log.length, count);
    verified.set(action, '生产监看器接线＋隔离媒体对象；无付费生成');
  });
  await check('固定键：监看器 J/K/L 控制播放速率与暂停', async () => {
    const key = combo => { const e = event(combo); monitorKey({ nativeEvent: e, preventDefault: () => e.preventDefault(), stopPropagation() {} }); assert.ok(e.defaultPrevented); };
    log.length = 0; media.playbackRate = 1; key('j'); assert.equal(media.playbackRate, .5); assert.equal(log.at(-1).name, 'play');
    key('k'); assert.equal(media.playbackRate, 1); assert.equal(log.at(-1).name, 'pause');
    key('l'); assert.equal(media.playbackRate, 2); assert.equal(log.at(-1).name, 'play');
  });
  await check('固定键：监看器数字选择 Take', async () => {
    log.length = 0; const e = event('1'); monitorKey({ nativeEvent: e, preventDefault: () => e.preventDefault(), stopPropagation() {} });
    assert.equal(log.length, 1); assert.equal(log[0].name, 'take'); assert.deepEqual(log[0].args, ['take']);
  });
  const groupsText = await extract('src/modules/settings/tabs/HotkeysTab.tsx', (n, s) => ts.isVariableDeclaration(n) && n.name.getText(s) === 'HOTKEY_GROUPS');
  const groups = runInNewContext(compile(groupsText.slice(groupsText.indexOf('=') + 1)));
  const listed = new Set(groups.flatMap(g => g.actions));
  for (const action of Object.keys(DEFAULT_HOTKEYS)) {
    if (RETIRED_HOTKEY_ACTIONS.includes(action)) verified.set(action, '已退役，保持解绑/兼容，不触发命令');
    else assert.ok(listed.has(action), `${action} 缺少设置分组`);
    assert.ok(verified.has(action), `${action} 未验收`);
  }
  return Object.keys(DEFAULT_HOTKEYS).map(action => ({ action, label: HOTKEY_LABEL[action], defaultKey: DEFAULT_HOTKEYS[action] || '未绑定', result: verified.get(action) }));
}
