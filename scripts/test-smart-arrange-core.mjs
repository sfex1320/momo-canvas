/** 智能排列现场判断：手工矩形夹具，不依赖 DOM 或 store。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite'))('esbuild');
const out = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/ux-i/core');
await mkdir(out, { recursive: true });
const bundle = await build({ entryPoints: ['src/core/nodeArrange.ts'], bundle: true, platform: 'node', format: 'esm', write: false });
const api = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const node = (id, x = 100, y = 100, extra = {}) => ({ id, type: 'image', position: { x, y }, measured: { width: 100, height: 80 }, data: {}, selected: true, ...extra });
const neighbor = (id, x, y, extra = {}) => node(id, x, y, { selected: false, ...extra });
const edge = (source, target) => ({ source, target });
const overlap = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const results = [];
function check(name, fn) { try { fn(); results.push({ name, passed: true }); } catch (e) { results.push({ name, passed: false, error: e.stack }); process.exitCode = 1; } }
function layout(nodes, edges = [], options = {}) {
  const before = structuredClone(nodes), ids = nodes.filter(n => n.selected).map(n => n.id);
  const positions = api.arrangeNodes(nodes, edges, ids, 'smart', options);
  const details = api.planNodeArrangement(nodes, edges, ids, options);
  assert.deepEqual(positions, details.positions);
  assert.deepEqual(nodes, before, '纯函数不能改输入');
  const absolute = n => { let p = positions[n.id] ?? n.position, x = p.x, y = p.y, parent = n.parentId, seen = new Set([n.id]); while (parent && !seen.has(parent)) { seen.add(parent); const pnode = nodes.find(n => n.id === parent); if (!pnode) break; const q = positions[parent] ?? pnode.position; x += q.x; y += q.y; parent = pnode.parentId; } return { x, y, ...n.measured }; };
  const moved = nodes.filter(n => positions[n.id]);
  for (let i = 0; i < moved.length; i++) for (const other of nodes) {
    if (other.id === moved[i].id || other.parentId || moved[i].parentId === other.id || moved.some(n => n.id === other.id) && moved.indexOf(other) < i) continue;
    assert.ok(!overlap(absolute(moved[i]), absolute(other)), `${moved[i].id}/${other.id} 不能重叠`);
  }
  return { ...details, positions };
}
check('两个左右摆放的节点保留 B、A 顺序，顶边对齐并保留左上锚点', () => {
  const { positions: p, direction, gap } = layout([node('A', 360, 112), node('B', 100, 100)]);
  assert.deepEqual(p.B, { x: 100, y: 100 }); assert.deepEqual(p.A, { x: 248, y: 100 });
  assert.equal(direction, 'row'); assert.equal(gap, 48);
});
check('左右错开半身以内且上下分开时仍判为一列，按 y 排序', () => {
  const { positions: p, direction } = layout([node('A', 150, 300), node('B', 100, 100)]);
  assert.equal(direction, 'column'); assert.deepEqual(p.B, { x: 100, y: 100 }); assert.deepEqual(p.A, { x: 100, y: 228 });
});
check('重叠选区跟随邻居行，吸顶边并沿用间隙 80', () => {
  const r = layout([node('A', 100, 104), node('B', 100, 104), neighbor('N1', 500, 100), neighbor('N2', 680, 100), neighbor('N3', 860, 100)]);
  assert.equal(r.direction, 'row'); assert.equal(r.gap, 80); assert.equal(r.positions.A.y, 100); assert.equal(r.positions.B.y, 100);
  assert.equal(r.positions.B.x - r.positions.A.x - 100, 80); assert.match(r.message, /顶边对齐/);
});
check('对角选区跟随邻居列，吸左边并沿用纵向间隙 80', () => {
  const r = layout([node('A', 104, 100), node('B', 150, 150), neighbor('N1', 100, 500), neighbor('N2', 100, 660)]);
  assert.equal(r.direction, 'column'); assert.equal(r.gap, 80); assert.equal(r.positions.A.x, 100); assert.equal(r.positions.B.x, 100); assert.match(r.message, /左边对齐/);
});
check('邻居中线排列时跟随中线，超过 6 像素则保留锚点', () => {
  const n = [node('A', 100, 100), node('B', 300, 110), neighbor('N1', 550, 84, { measured: { width: 100, height: 120 } }), neighbor('N2', 730, 64, { measured: { width: 100, height: 160 } })];
  const r = layout(n); assert.equal(r.positions.A.y + 40, 144); assert.match(r.message, /中线对齐/);
  const far = layout(n.map(n => n.selected ? { ...n, position: { ...n.position, y: n.position.y + 20 } } : n));
  assert.equal(far.positions.A.y, 120); assert.doesNotMatch(far.message, /对齐/);
});
check('邻居间隙离散或超出 24–144 范围时回落默认值，远邻不参与', () => {
  for (const gaps of [[24, 144], [10, 10], [180, 180]]) {
    const r = layout([node('A', 100, 100), node('B', 300, 104), neighbor('N1', 500, 100), neighbor('N2', 600 + gaps[0], 100), neighbor('N3', 700 + gaps[0] + gaps[1], 100)]);
    assert.equal(r.gap, 48);
  }
  assert.equal(layout([node('A'), node('B', 300, 100), neighbor('N1', 4000, 100), neighbor('N2', 4180, 100)]).gap, 48);
});
check('邻居 24 像素可用于无边节点，有边节点至少留 48', () => {
  const n = [node('A'), node('B', 300, 100), neighbor('N1', 500, 100), neighbor('N2', 624, 100)];
  assert.equal(layout(n).gap, 24); assert.equal(layout(n, [edge('A', 'B')]).gap, 48);
});
check('有边时上下游覆盖当前顺序，周围纵向流占多数时改为上到下', () => {
  const n = [node('A', 300, 100), node('B', 100, 100)];
  const r = layout(n, [edge('A', 'B')]); assert.equal(r.direction, 'row'); assert.ok(r.positions.A.x < r.positions.B.x);
  const vertical = layout([...n, neighbor('N1', 600, 100), neighbor('N2', 600, 260), neighbor('N3', 600, 420)], [edge('A', 'B'), edge('N1', 'N2'), edge('N2', 'N3')]);
  assert.equal(vertical.direction, 'column'); assert.ok(vertical.positions.A.y < vertical.positions.B.y);
});
check('横向流、反向流或对角流不误判成纵向，有结论的当前摆放不被空位推翻', () => {
  const n = [node('A', 100, 100), node('B', 300, 102), neighbor('block', 250, 80, { measured: { width: 100, height: 100 } })];
  const r = layout(n); assert.equal(r.direction, 'row'); assert.ok(r.positions.A.x !== 100 || r.positions.A.y !== 100);
  for (const [x, y] of [[780, 100], [600, -60], [760, 260]]) {
    const q = layout([node('A'), node('B'), neighbor('N1', 600, 100), neighbor('N2', x, y)], [edge('A', 'B'), edge('N1', 'N2')]);
    assert.equal(q.direction, 'row');
  }
});
check('方向模糊且行会碰撞、列无需平移时选择列', () => {
  const r = layout([node('A'), node('B'), neighbor('block', 250, 80, { measured: { width: 100, height: 100 } })]);
  assert.equal(r.direction, 'column'); assert.deepEqual(r.positions.A, { x: 100, y: 100 });
});
check('3 个保持单行，5/8 个从第 5 个起折为至多 4 列，原有 2 列网格延续', () => {
  for (const count of [3, 5, 8]) {
    const r = layout(Array.from({ length: count }, (_, i) => node('N' + i, 100 + i * 180, 100 + i % 2 * 4)));
    assert.equal(r.columns, Math.min(4, count)); assert.equal(r.rows, Math.ceil(count / 4));
  }
  const r = layout(Array.from({ length: 8 }, (_, i) => node('N' + i, 100 + i % 2 * 180, 100 + Math.floor(i / 2) * 160)), [], { direction: 'row' });
  assert.equal(r.columns, 2); assert.equal(r.rows, 4); assert.ok(r.positions.N0.x < r.positions.N1.x && r.positions.N0.y < r.positions.N2.y);
});
check('5/8 个纵向排列折列，跟随邻居每列 3 个的格数', () => {
  const r = layout(Array.from({ length: 8 }, (_, i) => node('N' + i, 100, 100 + i * 160)), [], { direction: 'column' });
  assert.equal(r.rows, 4); assert.equal(r.columns, 2);
  const q = layout([...Array.from({ length: 5 }, (_, i) => node('S' + i, 100 + i * 160, 100)), ...[0, 1, 2].map(i => neighbor('R' + i, 900, 100 + i * 160))], [], { direction: 'column' });
  assert.equal(q.rows, 3); assert.equal(q.columns, 2);
});
check('纵向主轴的已有网格保持每列成员，不把同一行拆去另一列', () => {
  const r = layout(Array.from({ length: 8 }, (_, i) => node('N' + i, 100 + Math.floor(i / 4) * 180, 100 + i % 4 * 160)), [], { direction: 'column' });
  assert.equal(r.rows, 4); assert.equal(r.columns, 2); assert.equal(r.positions.N0.x, r.positions.N3.x); assert.ok(r.positions.N0.x < r.positions.N4.x);
});
check('无方向证据且两个方向均空闲时仍回落功能分栏', () => {
  const r = layout([node('R', 100, 100, { type: 'enhanceLocal' }), node('S', 100, 100, { type: 'prompt' })]);
  assert.ok(r.positions.S.x < r.positions.R.x);
});
check('近处成列的邻居优先于远处更长的行；少数纵向边不足以代表周围流向', () => {
  const r = layout([node('A'), node('B'), neighbor('C1', 100, 300), neighbor('C2', 100, 460), neighbor('R1', 450, 100), neighbor('R2', 600, 100), neighbor('R3', 750, 100)]);
  assert.equal(r.direction, 'column');
  const n = [node('A'), node('B'), neighbor('N1', 500, 100), neighbor('N2', 500, 260), neighbor('N3', 660, 420)];
  assert.equal(layout(n, [edge('A', 'B'), edge('N1', 'N2'), edge('N2', 'N3')]).direction, 'row');
});
check('组整体参与，子孙不拆开，分镜成员不独立移动，普通组相对坐标保持', () => {
  const n = [node('group', 100, 100, { type: 'group', measured: { width: 300, height: 240 } }), node('child', 20, 20, { parentId: 'group' }), node('story', 500, 100, { type: 'group', data: { storyOrder: ['tile'] }, measured: { width: 300, height: 240 } }), node('tile', 20, 20, { parentId: 'story', data: { storyTile: true } })];
  const r = layout(n); assert.deepEqual(Object.keys(r.positions).sort(), ['group', 'story']);
  assert.deepEqual(api.movableSelection(n, ['child', 'tile']).map(n => n.id), ['child']);
  const grouped = [neighbor('parent', 1000, 2000, { type: 'group', measured: { width: 1000, height: 1000 } }), node('A', 30, 40, { parentId: 'parent' }), node('B', 40, 300, { parentId: 'parent' }), neighbor('sibling', 300, 40, { parentId: 'parent' })];
  const q = layout(grouped); assert.deepEqual(q.positions.A, { x: 30, y: 40 }); assert.deepEqual(q.positions.B, { x: 30, y: 168 });
});
check('显式传入的邻域矩形与连线参与判断，远处/选中组后代不污染现场', () => {
  const r = layout([node('A'), node('B')], [edge('A', 'B')], { neighbors: [{ id: 'N1', x: 500, y: 100, width: 100, height: 80 }, { id: 'N2', x: 500, y: 260, width: 100, height: 80 }], neighborEdges: [edge('N1', 'N2')] });
  assert.equal(r.direction, 'column'); assert.equal(r.gap, 80);
});
check('显式换向不改上下游，有环和缺测量也有界，无变化时仍有结果说明', () => {
  const n = [node('A'), node('B', 300, 100)];
  const r = layout(n, [edge('A', 'B')], { direction: 'column' }); assert.equal(r.direction, 'column'); assert.ok(r.positions.A.y < r.positions.B.y);
  const q = layout(n.map(({ measured, ...n }) => n), [edge('A', 'B'), edge('B', 'A')]); assert.ok(Object.values(q.positions).every(p => Number.isFinite(p.x) && Number.isFinite(p.y)));
  assert.match(layout([node('A'), node('B', 248, 100)]).message, /已排成一行.*48/);
});
check('5/8 个节点的连续换向会转置网格，再换回来能恢复原布局', () => {
  for (const count of [5, 8]) {
    const n = Array.from({ length: count }, (_, i) => node('N' + i, 100 + i * 180, 100));
    const first = layout(n), moved = n.map(n => ({ ...n, position: first.positions[n.id] }));
    const second = layout(moved, [], { direction: 'column', span: first.columns });
    assert.equal(second.rows, first.columns); assert.equal(second.columns, first.rows); assert.notDeepEqual(second.positions, first.positions);
    const third = layout(n.map(n => ({ ...n, position: second.positions[n.id] })), [], { direction: 'row', span: second.rows });
    assert.equal(third.rows, first.rows); assert.equal(third.columns, first.columns); assert.deepEqual(third.positions, first.positions);
  }
});
check('最近的吸附线受阻时先试另一条可吸附线；不得直接平移离开原锚点', () => {
  const r = layout([node('A', 100, 104), node('B', 300, 104), neighbor('N1', 500, 100), neighbor('N2', 680, 108), neighbor('block', 100, -24)]);
  assert.deepEqual(r.positions.A, { x: 100, y: 108 }); assert.match(r.message, /顶边对齐/);
});
check('吸附后确实无空位时沿该对齐线整体避让，仍与外部邻居对齐', () => {
  const r = layout([node('A', 100, 104), node('B', 100, 104), neighbor('N1', 500, 100), neighbor('N2', 680, 100), neighbor('block', 100, 0)]);
  assert.equal(r.positions.A.y, 100); assert.equal(r.positions.B.y, 100); assert.ok(r.positions.A.x > 100); assert.match(r.message, /顶边对齐/);
});
check('功能回落形成的文字列按实际方向报告，再点能换成行；长文字列也要折格', () => {
  const n = Array.from({ length: 3 }, (_, i) => node('T' + i, 100, 100, { type: 'prompt' }));
  const first = layout(n); assert.equal(first.columns, 1); assert.equal(first.direction, 'column');
  const second = layout(n.map(n => ({ ...n, position: first.positions[n.id] })), [], { direction: 'row', span: first.rows });
  assert.equal(second.rows, 1); assert.equal(second.columns, 3);
  for (const count of [5, 8]) {
    const r = layout(Array.from({ length: count }, (_, i) => node('T' + i, 100, 100, { type: 'prompt' })));
    assert.ok(r.rows > 1 && r.columns > 1); assert.ok(Math.max(r.rows, r.columns) <= 4);
  }
});
await writeFile(resolve(out, 'results.json'), JSON.stringify(results, null, 2));
for (const r of results) console.log(`${r.passed ? 'PASS' : 'FAIL'} ${r.name}${r.error ? '\n' + r.error : ''}`);
console.log(`${results.filter(r => r.passed).length}/${results.length} 通过`);
