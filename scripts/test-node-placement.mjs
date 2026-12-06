import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const { build, transform } = createRequire(require.resolve('vite'))('esbuild');
const out = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p18-w1/unit');
await mkdir(out, { recursive: true });
const entry = 'src/core/nodePlacement.ts';
assert.ok(await readFile(entry, 'utf8').catch(() => ''), '尚未实现共用的确定性空位放置模块');
const built = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', write: false });
const { findNodePlacement, nodePlacementRects, estimateNodeSize, canAutoConnect, hasAnyInput, visibleCanvasCenter } =
  await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);

// 端口规则取实际源码，避免在测试里复制一份过期的类型表。
const board = await readFile('src/core/stores/boardStore.ts', 'utf8');
const ast = ts.createSourceFile('boardStore.ts', board, ts.ScriptTarget.Latest, true);
const portSource = ast.statements.filter(n => ts.isFunctionDeclaration(n) && n.name?.text === 'outPortType' ||
  ts.isVariableStatement(n) && n.declarationList.declarations.some(d => d.name.getText(ast) === 'NODE_INPUTS'));
assert.equal(portSource.length, 2);
const ports = await transform(portSource.map(n => n.getText(ast)).join('\n'), { loader: 'ts', format: 'esm' });
const { outPortType, NODE_INPUTS } = await import(`data:text/javascript;base64,${Buffer.from(ports.code).toString('base64')}`);
const tests = [];
const check = (name, fn) => {
  try { fn(); tests.push({ name, ok: true }); }
  catch (e) { tests.push({ name, ok: false, error: e.stack }); process.exitCode = 1; }
};
const size = { width: 320, height: 220 }, anchor = { x: 100, y: 200 }, gap = 48;
const node = (id, x, y, width = size.width, height = size.height, extra = {}) =>
  ({ id, type: 'image', position: { x, y }, measured: { width, height }, data: {}, ...extra });
const overlaps = (a, b, margin = gap) => a.x < b.x + b.width + margin && a.x + a.width + margin > b.x &&
  a.y < b.y + b.height + margin && a.y + a.height + margin > b.y;
const assertClear = (p, nodes, newSize = size) => {
  for (const rect of nodePlacementRects(nodes)) assert.ok(!overlaps({ ...p, ...newSize }, rect), `与 ${rect.id} 重叠`);
};

check('空画布保持期望锚点', () => {
  assert.deepEqual(findNodePlacement({ nodes: [], anchor, size, gap }), anchor);
});
check('中心被占：避开实测矩形及间距，输入不变且结果确定', () => {
  const nodes = [node('center', 100, 200, 470, 370)], before = structuredClone(nodes);
  const p = findNodePlacement({ nodes, anchor, size, gap });
  assert.notDeepEqual(p, anchor); assertClear(p, nodes);
  assert.deepEqual(findNodePlacement({ nodes, anchor, size, gap }), p);
  assert.deepEqual(nodes, before);
});
check('连续添加 10 个，两两保留间距且每次选择最近网格空位', () => {
  const nodes = [];
  for (let i = 0; i < 10; i++) {
    const p = findNodePlacement({ nodes, anchor, size, gap });
    assertClear(p, nodes);
    const distance = (p.x - anchor.x) ** 2 + (p.y - anchor.y) ** 2;
    const radius = Math.ceil(Math.sqrt(distance) / 48), rects = nodePlacementRects(nodes);
    for (let y = -radius; y <= radius; y++) for (let x = -radius; x <= radius; x++) {
      if ((x * x + y * y) * 48 ** 2 >= distance) continue;
      const nearer = { x: anchor.x + x * 48, y: anchor.y + y * 48, ...size };
      assert.ok(rects.some(r => overlaps(nearer, r)), '不能跳过更近的可用网格位置');
    }
    nodes.push(node(String(i), p.x, p.y));
  }
  assert.equal(new Set(nodes.map(n => JSON.stringify(n.position))).size, 10);
});
check('嵌套组成员换算为绝对坐标；缺失父级与错误循环有界', () => {
  const nodes = [node('outer', 1000, 2000), node('group', 50, 60, 200, 150, { parentId: 'outer' }),
    node('child', 20, 30, 320, 220, { parentId: 'group' })];
  assert.deepEqual(nodePlacementRects(nodes).find(n => n.id === 'child'), { id: 'child', x: 1070, y: 2090, width: 320, height: 220 });
  assertClear(findNodePlacement({ nodes, anchor: { x: 1070, y: 2090 }, size, gap }), nodes);
  assert.equal(nodePlacementRects([node('orphan', 4, 5, 20, 30, { parentId: 'missing' })])[0].x, 4);
  assert.ok(Number.isFinite(nodePlacementRects([node('a', 1, 2, 20, 30, { parentId: 'b' }), node('b', 3, 4, 20, 30, { parentId: 'a' })])[0].x));
});
check('尺寸缺失按类型与 mediaNodeWidth 估算，实测尺寸优先', () => {
  assert.equal(estimateNodeSize({ type: 'image' }).width, 320);
  assert.equal(estimateNodeSize({ type: 'imageGen' }).width, 330);
  assert.equal(estimateNodeSize({ type: 'prompt' }).width, 290);
  assert.equal(estimateNodeSize({ type: 'image', data: { dims: { w: 1600, h: 900 } } }).width, 427);
  assert.equal(nodePlacementRects([node('measured', 0, 0, 431, 297)])[0].width, 431);
  const unmeasured = [{ id: 'new', type: 'image', position: anchor, data: {} }];
  assertClear(findNodePlacement({ nodes: unmeasured, anchor, size, gap }), unmeasured);
});
check('右侧空闲保持同一行，右侧被占只向下找', () => {
  const source = node('source', 10, 20), right = { x: 10 + size.width + gap, y: 20 };
  assert.deepEqual(findNodePlacement({ nodes: [source], anchor: right, size, gap, direction: 'down' }), right);
  const nodes = [source, node('occupied', right.x, right.y, 450, 400)];
  const p = findNodePlacement({ nodes, anchor: right, size, gap, direction: 'down' });
  assert.equal(p.x, right.x); assert.equal(p.y, right.y + 400 + gap); assertClear(p, nodes);
});
check('类型兼容才自动连线；动态输出按实际 data 判定', () => {
  const accepts = (from, to, data) => canAutoConnect(outPortType(from, data), NODE_INPUTS[to]);
  assert.equal(accepts('image', 'imageGen'), true);
  assert.equal(accepts('prompt', 'imageGen'), true);
  assert.equal(accepts('image', 'audioGen'), false);
  assert.equal(accepts('image', 'image'), false);
  assert.equal(accepts('note', 'imageGen'), false);
  assert.equal(accepts('relight', 'audioGen', { outMode: 'prompt' }), true);
  assert.equal(accepts('relight', 'audioGen', { outMode: 'image' }), false);
  assert.equal(accepts('comfy', 'videoDub', { videoResults: ['video.mp4'], results: [] }), true);
});
check('只有至少一个启用的输入端口才算有输入', () => {
  assert.equal(typeof hasAnyInput, 'function');
  assert.equal(hasAnyInput(undefined), false);
  assert.equal(hasAnyInput({}), false);
  assert.equal(hasAnyInput({ text: false, image: false, video: false, audio: false }), false);
  for (const kind of ['image', 'video', 'audio', 'prompt', 'stylePreset', 'note']) {
    assert.equal(hasAnyInput(NODE_INPUTS[kind]), false, kind);
  }
  assert.equal(hasAnyInput({ text: false, image: true }), true);
  assert.equal(hasAnyInput(NODE_INPUTS.imageGen), true);
  assert.equal(hasAnyInput(NODE_INPUTS.audioGen), true);
});
check('搜索上限回退有界、确定，连续添加不重合且仍避开已有矩形', () => {
  const nodes = [node('huge', -100000, -100000, 200000, 200000)];
  for (let i = 0; i < 10; i++) {
    const p = findNodePlacement({ nodes, anchor, size, gap, maxAttempts: 0 });
    assert.deepEqual(findNodePlacement({ nodes, anchor, size, gap, maxAttempts: 0 }), p);
    assertClear(p, nodes); nodes.push(node(`fallback-${i}`, p.x, p.y));
  }
});
check('可见区中心以画布卡片边界为准，不再次扣除侧栏宽度', () => {
  assert.deepEqual(visibleCanvasCenter({ width: 1400, height: 900 }), { x: 700, y: 473 });
  assert.deepEqual(visibleCanvasCenter({ width: 1400, height: 900, bounds: { left: 8, top: 46, right: 984, bottom: 892 } }), { x: 496, y: 469 });
  assert.deepEqual(visibleCanvasCenter({ width: 700, height: 700, bounds: { left: 8, top: 46, right: 692, bottom: 692 } }), { x: 350, y: 369 });
  assert.deepEqual(visibleCanvasCenter({ width: 1400, height: 900, bounds: { left: 28, top: 80, right: 944, bottom: 840 } }), { x: 486, y: 460 });
});
// 直接提取两个真实调用入口，验证卡片原点与当前视图换算，执行边界不进入测试。
for (const [file, name] of [['src/core/agentEngine.ts', 'canvasCenterPos'], ['src/core/capability/builtin.ts', 'agentCanvasPos']]) {
  const source = await readFile(file, 'utf8'), ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const declaration = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name);
  assert.ok(declaration, `${name} 真实入口必须存在`);
  const body = ts.transpileModule(declaration.getText(ast).replace(/^export\s+/, ''), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  for (const [mode, bounds] of [['split', { left: 9, top: 47, right: 1023, bottom: 891 }], ['overlay', { left: 9, top: 47, right: 791, bottom: 891 }]]) {
    check(`${name}：${mode} 使用卡片矩形、当前缩放和偏移，不重复扣侧栏`, () => {
      const current = { x: 80, y: -40, zoom: .75 }, saved = { x: 500, y: -200, zoom: .5 };
      const state = { activeId: 'card', boards: { card: { meta: { viewport: saved } } }, nodes: [] };
      const element = { getBoundingClientRect: () => bounds };
      const document = { querySelector: selector => selector === '.react-flow__viewport' ? {} : selector === '.react-flow' || selector === '.canvas-wrap' ? element : null };
      const run = new Function('useBoard', 'visibleCanvasCenter', 'findNodePlacement', 'estimateNodeSize', 'window', 'document', 'getComputedStyle', 'DOMMatrixReadOnly', body + `return ${name};`)(
        { getState: () => state }, visibleCanvasCenter, findNodePlacement, estimateNodeSize, { innerWidth: 1440, innerHeight: 900 }, document,
        () => ({ transform: 'matrix(.75, 0, 0, .75, 80, -40)' }), class { a = current.zoom; e = current.x; f = current.y; });
      const expected = { x: ((bounds.right - bounds.left) / 2 - current.x) / current.zoom - 165, y: ((bounds.bottom - bounds.top) / 2 - current.y) / current.zoom - 120 };
      assert.deepEqual(run(-165, -120), expected);
      assert.deepEqual(run(-165, -120), expected, '相同输入不能抖动或重复扣除侧栏');
    });
  }
}
const summary = { pass: tests.filter(t => t.ok).length, fail: tests.filter(t => !t.ok).length, tests };
await writeFile(resolve(out, 'unit.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
