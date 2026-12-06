import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const { build, transform } = createRequire(require.resolve('vite'))('esbuild');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/ux-a/core');
await mkdir(evidence, { recursive: true });
const load = async path => {
  const result = await build({ entryPoints: [path], bundle: true, platform: 'node', format: 'esm', write: false });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
};
const { arrangeNodes, movableSelection, planNodeArrangement } = await load('src/core/nodeArrange.ts');
const { planSelectionConnections, selectionConnectionIds, hasSelectionOutput } = await load('src/core/multiConnect.ts');
const { findNodePlacement, nodePlacementRects } = await load('src/core/nodePlacement.ts');
const board = await readFile('src/core/stores/boardStore.ts', 'utf8');
const ast = ts.createSourceFile('boardStore.ts', board, ts.ScriptTarget.Latest, true);
const sources = ast.statements.filter(n => ts.isFunctionDeclaration(n) && ['outPortType', 'wouldCycle'].includes(n.name?.text) ||
  ts.isVariableStatement(n) && n.declarationList.declarations.some(d => d.name.getText(ast) === 'NODE_INPUTS'));
const compiled = await transform(sources.map(n => n.getText(ast)).join('\n'), { loader: 'ts', format: 'esm' });
const { outPortType, wouldCycle, NODE_INPUTS } = await import(`data:text/javascript;base64,${Buffer.from(compiled.code).toString('base64')}`);
const results = [];
const check = async (name, fn) => {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error: error.stack }); process.exitCode = 1; }
};
const node = (id, type = 'image', x = 100, y = 200, width = 320, height = 220, extra = {}) =>
  ({ id, type, position: { x, y }, measured: { width, height }, selected: true, data: {}, ...extra });
const edge = (source, target) => ({ id: `${source}-${target}`, source, target });
const overlap = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const checkLayout = (nodes, edges = [], ids = nodes.filter(n => n.selected).map(n => n.id)) => {
  const before = structuredClone(nodes), positions = arrangeNodes(nodes, edges, ids);
  const moved = nodes.filter(n => positions[n.id]).map(n => ({ id: n.id, ...positions[n.id], ...n.measured }));
  for (let i = 0; i < moved.length; i++) for (let j = i + 1; j < moved.length; j++) assert.ok(!overlap(moved[i], moved[j]), `${moved[i].id}/${moved[j].id} 重叠`);
  assert.deepEqual(nodes, before);
  return positions;
};
await check('两个有边节点按流向左右摆放并垂直居中，锚点不漂移', () => {
  const nodes = [node('a', 'prompt', 500, 260, 260, 400), node('b', 'imageGen', 100, 200, 390, 180)];
  const p = checkLayout(nodes, [edge('a', 'b')]);
  assert.equal(p.a.x, 100); assert.equal(p.a.y, 200);
  assert.ok(p.b.x >= p.a.x + 260); assert.equal(p.a.y + 200, p.b.y + 90);
});
// ux-i：现场已有明确横向顺序时优先保留它，功能分栏只用于没有方向证据的回落。
await check('两个无边节点保持现有左右顺序，任意数组顺序结果稳定', () => {
  const nodes = [node('result', 'enhanceLocal', 100, 200), node('input', 'prompt', 500, 260)];
  const p = checkLayout(nodes); assert.ok(p.result.x < p.input.x);
  assert.deepEqual(checkLayout([...nodes].reverse()), p);
});
await check('链式节点每层在左到右，分叉合并无重叠且列宽取最大值', () => {
  const nodes = [node('a', 'prompt'), node('b', 'imageGen', 200, 300, 470, 330), node('c', 'imageGen', 400, 600, 230, 190), node('d', 'enhanceLocal')];
  const p = checkLayout(nodes, [edge('a', 'b'), edge('a', 'c'), edge('b', 'd'), edge('c', 'd')]);
  assert.ok(p.a.x < p.b.x && p.b.x === p.c.x && p.d.x >= p.b.x + 470);
  const chain = checkLayout(nodes, [edge('a', 'b'), edge('b', 'c'), edge('c', 'd')]);
  assert.ok(chain.a.x < chain.b.x && chain.b.x < chain.c.x && chain.c.x < chain.d.x);
});
await check('混合功能与尺寸按实际矩形排列，同类图片网格维持原行列关系', () => {
  const nodes = [node('p', 'prompt', 100, 200, 290, 350), node('t', 'llmText', 110, 600, 300, 280),
    node('i1', 'image', 500, 200, 470, 190), node('i2', 'image', 1000, 200, 230, 440),
    node('i3', 'image', 500, 800, 300, 200), node('i4', 'image', 1000, 800, 300, 200), node('g', 'imageGen')];
  const p = checkLayout(nodes);
  assert.ok(p.i1.x < p.i2.x && p.i3.x < p.i4.x && p.i1.y < p.i3.y);
  assert.equal(p.i1.y, p.i2.y); assert.ok(p.p.x < p.g.x);
});
await check('组整体参与，组内及分镜成员不单独移动', () => {
  const nodes = [node('group', 'group', 100, 200, 800, 600), node('child', 'image', 30, 40, 320, 220, { parentId: 'group' }),
    node('story', 'group', 1000, 200, 800, 600, { data: { frameless: true } }), node('tile', 'image', 20, 20, 320, 220, { parentId: 'story', data: { storyTile: true } }), node('p', 'prompt', 1200, 600)];
  const p = checkLayout(nodes); assert.ok(p.group && p.story && p.p); assert.equal(p.child, undefined); assert.equal(p.tile, undefined);
  assert.deepEqual(movableSelection(nodes, ['child', 'tile']).map(n => n.id), ['child']);
});
await check('与未选节点避让时只整体向右或下，未选节点不动', () => {
  const nodes = [node('p', 'prompt', 100, 200), node('g', 'imageGen', 100, 500), node('block', 'image', 450, 200, 900, 600, { selected: false })];
  const p = checkLayout(nodes, [edge('p', 'g')]); assert.equal(p.block, undefined);
  assert.ok(p.p.x >= 100 && p.p.y >= 200); assert.ok(p.p.x > 100 || p.p.y > 200);
  for (const n of nodes.filter(n => p[n.id])) assert.ok(!overlap({ ...p[n.id], ...n.measured }, { ...nodes[2].position, ...nodes[2].measured }));
});
await check('普通组内只选两个成员，未选兄弟以完整父组绝对坐标参与避让', () => {
  const nodes = [node('group', 'group', 1000, 2000, 1800, 1400, { selected: false }),
    node('a', 'prompt', 30, 40, 290, 280, { parentId: 'group' }), node('b', 'imageGen', 30, 500, 330, 240, { parentId: 'group' }),
    node('sibling', 'image', 360, 40, 470, 600, { parentId: 'group', selected: false })];
  const p = arrangeNodes(nodes, [edge('a', 'b')], ['a', 'b']);
  assert.equal(p.group, undefined); assert.equal(p.sibling, undefined);
  for (const n of nodes.filter(n => p[n.id])) assert.ok(!overlap({ ...p[n.id], ...n.measured }, { ...nodes[3].position, ...nodes[3].measured }));
  assert.ok(p.a.x >= 30 && p.a.y >= 40);
});
await check('旧图缺测量仍有有限有效坐标，左上锚点保持，循环输入有界', () => {
  const nodes = [node('a', 'prompt'), node('b', 'imageGen')].map(({ measured, ...n }) => n);
  const p = arrangeNodes(nodes, [edge('a', 'b'), edge('b', 'a')], ['a', 'b']);
  assert.equal(Math.min(...Object.values(p).map(v => v.x)), 100); assert.equal(Math.min(...Object.values(p).map(v => v.y)), 200);
  assert.ok(Object.values(p).every(v => Number.isFinite(v.x) && Number.isFinite(v.y)));
});
await check('六种对齐和横纵等距均按测量宽高计算', () => {
  const nodes = [node('a', 'image', 100, 200, 230, 200), node('b', 'image', 600, 600, 470, 300), node('c', 'image', 1400, 1000, 300, 400)];
  for (const mode of ['left', 'right', 'top', 'bottom', 'centerX', 'centerY', 'distributeX', 'distributeY']) {
    const p = arrangeNodes(nodes, [], ['a', 'b', 'c'], mode); assert.equal(Object.keys(p).length, 3);
    if (mode === 'right') assert.equal(p.a.x + 230, p.b.x + 470);
    if (mode === 'centerY') assert.equal(p.a.y + 100, p.b.y + 150);
    if (mode === 'distributeX') assert.equal(p.b.x - p.a.x - 230, p.c.x - p.b.x - 470);
    if (mode === 'distributeY') assert.equal(p.b.y - p.a.y - 200, p.c.y - p.b.y - 300);
  }
});
const plan = (nodes, edges, conn, originId, direction, selectedIds) => planSelectionConnections({ nodes, edges, conn, originId, direction, selectedIds,
  output: n => hasSelectionOutput(n, nodes, n => !!outPortType(n.type, n.data)), input: n => Object.values(NODE_INPUTS[n.type] ?? {}).some(Boolean), wouldCycle });
await check('多选输出到目标按 y/x 排序，未选起点仍只连一次', () => {
  const nodes = [node('a', 'image', 500, 600), node('b', 'prompt', 400, 200), node('c', 'image', 100, 200), node('target', 'imageGen', 1000, 200, 300, 300, { selected: false })];
  const p = plan(nodes, [], { source: 'a', target: 'target', sourceHandle: 'out', targetHandle: 'in' }, 'a', 'source');
  assert.deepEqual(p.connections.map(c => c.source), ['c', 'b', 'a']); assert.equal(p.skipped, 0);
  assert.deepEqual(selectionConnectionIds(nodes, 'target', 'source'), ['target']);
});
await check('从输入反向拖到上游，全部有输入节点连接，图片节点无输入跳过', () => {
  const nodes = [node('a', 'imageGen', 100, 200), node('b', 'enhanceLocal', 100, 600), node('skip', 'image'), node('up', 'prompt', 0, 0, 200, 200, { selected: false })];
  const p = plan(nodes, [], { source: 'up', target: 'a', targetHandle: 'in' }, 'a', 'target');
  assert.deepEqual(p.connections.map(c => c.target), ['a', 'b']); assert.equal(p.skipped, 1); assert.ok(p.reasons.includes('没有输入口'));
});
await check('重复边、循环、自连分别跳过，其余继续，并核验组隐式边', () => {
  const nodes = [node('a', 'imageGen'), node('b', 'imageGen'), node('c', 'imageGen'), node('target', 'imageGen'), node('ok', 'image')];
  const p = plan(nodes, [edge('a', 'target'), edge('target', 'b')], { source: 'a', target: 'target' }, 'a', 'source');
  assert.deepEqual(p.connections.map(c => c.source).sort(), ['c', 'ok']);
  assert.equal(p.skipped, 3); assert.deepEqual(new Set(p.reasons), new Set(['已有连线', '会形成循环', '不能连接自身']));
  const grouped = [node('group', 'group'), node('member', 'imageGen', 10, 20, 320, 220, { parentId: 'group' }), node('external', 'imageGen')];
  const q = plan(grouped, [edge('group', 'external')], { source: 'external', target: 'member' }, 'external', 'source', ['external']);
  assert.equal(q.connections.length, 0); assert.ok(q.reasons.includes('会形成循环'));
});
await check('空组没有输出口、组无输入口，逐项跳过不生成无效边', () => {
  const nodes = [node('empty', 'group'), node('note', 'note'), node('up', 'prompt'), node('target', 'imageGen', 1000, 200, 320, 220, { selected: false })];
  const p = plan(nodes, [], { source: 'up', target: 'target' }, 'up', 'source');
  assert.deepEqual(p.connections.map(c => c.source), ['up']); assert.equal(p.skipped, 2);
  const q = plan(nodes, [], { source: 'up', target: 'empty' }, 'up', 'source', ['up']);
  assert.equal(q.connected, 0); assert.deepEqual(q.reasons, ['没有输入口']);
});

// 抽取真实 store 方法和历史实现，用受控 persist/toast 验证事务边界，不触碰账户及用户数据。
const methods = new Map(); let snapshotSource, defaultDataSource;
const names = new Set(['connectSelection', 'addConnectedNode', 'arrangeSelected', 'duplicateSelected', 'cloneNodes', 'undo', 'redo']);
const visit = n => {
  if (ts.isPropertyAssignment(n) && names.has(n.name.getText(ast))) methods.set(n.name.getText(ast), n.getText(ast).replace('import("../nodeArrange")', 'loadArrange()'));
  if (ts.isVariableDeclaration(n) && n.name.getText(ast) === 'snapshot' && ts.isArrowFunction(n.initializer)) snapshotSource = n.parent.parent.getText(ast);
  if (ts.isFunctionDeclaration(n) && n.name?.text === 'defaultData') defaultDataSource = n.getText(ast).replace(/^export /, '');
  ts.forEachChild(n, visit);
}; visit(ast);
assert.equal(methods.size, names.size); assert.ok(snapshotSource && defaultDataSource);
const hostCode = await transform(`export function host(initial, deps) {
  const {planSelectionConnections,hasSelectionOutput,arrangeNodes,planNodeArrangement,loadArrange,findNodePlacement,nodePlacementRects,outPortType,NODE_INPUTS,wouldCycle}=deps;
  let state=structuredClone(initial),serial=0,writes=0,lastSnapAt=0,lastSoftSnapAt=0,past=[],future=[];
  const toasts=[],get=()=>state,set=patch=>{state={...state,...patch}},persist=()=>{writes++},uid=()=>String(++serial),genPrefFor=()=>({}),restoreRuntime=n=>n;
  const useUi={getState:()=>({toast:(msg,type)=>toasts.push({msg,type})})};
  ${defaultDataSource}
  ${snapshotSource}
  Object.assign(state,{${[...methods.values()].join(',')},restoreDirectorProjects:()=>{}});
  return {getState:get,setState:set,past:()=>past.length,future:()=>future.length,writes:()=>writes,toasts};
}`, { loader: 'ts', format: 'cjs' });
const hostModule = { exports: {} }; new Function('module', 'exports', hostCode.code)(hostModule, hostModule.exports);
const host = (nodes, edges = [], loadArrange = () => Promise.resolve({ arrangeNodes, planNodeArrangement })) => hostModule.exports.host({ nodes, edges, activeId: 'board', loaded: true },
  { planSelectionConnections, hasSelectionOutput, arrangeNodes, planNodeArrangement, loadArrange, findNodePlacement, nodePlacementRects, outPortType, NODE_INPUTS, wouldCycle });
await check('真实store输出多连线是一次强制快照，一步撤销/重做恢复全部边', () => {
  const nodes = [node('a', 'image'), node('b', 'prompt', 0, 0), node('target', 'imageGen', 1000, 200, 320, 220, { selected: false })];
  const h = host(nodes), before = h.getState();
  h.getState().connectSelection({ source: 'a', target: 'target' }, 'a', 'source');
  assert.equal(h.getState().edges.length, 2); assert.equal(h.past(), 1); assert.equal(h.toasts.length, 1);
  h.getState().undo(); assert.deepEqual(h.getState().edges, before.edges); assert.deepEqual(h.getState().nodes, before.nodes); assert.equal(h.past(), 0);
  h.getState().redo(); assert.equal(h.getState().edges.length, 2);
});
await check('真实store反向批量连接与跳过原因汇总，零成功不污染历史', () => {
  const nodes = [node('a', 'imageGen'), node('b', 'enhanceLocal'), node('image', 'image'), node('up', 'prompt', 0, 0, 300, 220, { selected: false })];
  const h = host(nodes), result = h.getState().connectSelection({ source: 'up', target: 'a' }, 'a', 'target');
  assert.equal(result.connected, 2); assert.equal(result.skipped, 1); assert.match(h.toasts[0].msg, /已连接 2 个，跳过 1 个：没有输入口/); assert.equal(h.past(), 1);
  h.getState().connectSelection({ source: 'up', target: 'a' }, 'a', 'target'); assert.equal(h.past(), 1);
  h.getState().undo(); assert.equal(h.getState().edges.length, 0);
});
await check('快速添加冻结多选：创建与全部接线一个撤销，跨板失效不写回', () => {
  const nodes = [node('a', 'image'), node('b', 'prompt', 0, 0)], h = host(nodes);
  const id = h.getState().addConnectedNode('imageGen', { x: 1000, y: 200 }, 'a', 'source', undefined, ['a', 'b'], 'board');
  assert.equal(h.getState().nodes.length, 3); assert.deepEqual(h.getState().edges.map(e => e.source), ['b', 'a']); assert.ok(h.getState().edges.every(e => e.target === id)); assert.equal(h.past(), 1);
  h.getState().undo(); assert.deepEqual(h.getState().nodes, nodes); assert.equal(h.getState().edges.length, 0);
  assert.throws(() => h.getState().addConnectedNode('imageGen', { x: 1000, y: 200 }, 'a', 'source', undefined, ['a', 'b'], 'other'), /画布已切换/); assert.equal(h.past(), 0);
});
await check('排列与前后其他动作独立成步，不移动未选节点，撤销恢复原位', async () => {
  const nodes = [node('a', 'prompt', 100, 200), node('b', 'imageGen', 100, 500), node('outside', 'image', 2000, 0, 320, 220, { selected: false })];
  const h = host(nodes, [edge('a', 'b')]); await h.getState().arrangeSelected();
  assert.equal(h.past(), 1); assert.deepEqual(h.getState().nodes[2], nodes[2]);
  h.getState().connectSelection({ source: 'outside', target: 'b' }, 'outside', 'source'); assert.equal(h.past(), 2);
  h.getState().undo(); assert.notDeepEqual(h.getState().nodes, nodes);
  h.getState().undo(); assert.deepEqual(h.getState().nodes, nodes); assert.deepEqual(h.getState().edges, [edge('a', 'b')]);
});
await check('排列模块加载期间切换画布或选区，不移动迟到节点、不增加历史', async () => {
  for (const mutation of ['board', 'selection']) {
    let release;
    const h = host([node('a', 'prompt'), node('b', 'image', 100, 600)], [], () => new Promise(resolve => { release = resolve; }));
    const pending = h.getState().arrangeSelected();
    if (mutation === 'board') h.setState({ activeId: 'other' });
    else h.setState({ nodes: h.getState().nodes.map(n => ({ ...n, selected: n.id === 'a' })) });
    const before = structuredClone(h.getState().nodes);
    release({ arrangeNodes, planNodeArrangement });
    assert.equal(await pending, undefined); assert.deepEqual(h.getState().nodes, before); assert.equal(h.past(), 0); assert.equal(h.writes(), 0);
  }
});
await check('副本保留内部边、整体避让且一次撤销；组成员相对位置不变', () => {
  const nodes = [node('a', 'prompt'), node('b', 'imageGen', 500, 200), node('external', 'image', 1100, 200, 320, 220, { selected: false })];
  const h = host(nodes, [edge('a', 'b'), edge('external', 'b')]); h.getState().duplicateSelected();
  const state = h.getState(), copies = state.nodes.filter(n => n.selected);
  assert.equal(copies.length, 2); assert.equal(state.edges.length, 3); assert.equal(h.past(), 1);
  assert.equal(copies[1].position.x - copies[0].position.x, 400);
  for (const copy of copies) for (const original of nodes) assert.ok(!overlap({ ...copy.position, ...copy.measured }, { ...original.position, ...original.measured }));
  h.getState().undo(); assert.deepEqual(h.getState().nodes, nodes); assert.equal(h.getState().edges.length, 2);
  const groupNodes = [node('group', 'group', 100, 200, 800, 600), node('child', 'image', 30, 40, 320, 220, { parentId: 'group', selected: false }), node('p', 'prompt', 1100, 200)];
  const g = host(groupNodes); g.getState().duplicateSelected();
  const child = g.getState().nodes.find(n => n.parentId && n.parentId !== 'group'); assert.deepEqual(child.position, { x: 30, y: 40 }); assert.equal(g.past(), 1);
});
await writeFile(resolve(evidence, 'pure-results.json'), JSON.stringify(results, null, 2));
for (const row of results) console.log(`${row.ok ? 'PASS' : 'FAIL'} ${row.name}${row.error ? `\n${row.error}` : ''}`);
console.log(`${results.filter(r => r.ok).length}/${results.length} 通过`);
