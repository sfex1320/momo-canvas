/**
 * 矢量重建核心快测（node入口、真实浏览器解析/解码，宿主IPC/文件边界隔离）
 * 覆盖：原位写回槽分派（writeMainImage 规则同源）、草稿守卫/中断标记/约束拒绝/
 *       规范化（operationRevision/枚举/数组边界）、SVG 完整解析审计与对象提取。
 * 运行：node scripts/test-vector-rebuild-core.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import http from 'node:http';

const require = createRequire(path.resolve('package.json'));
const esbuild = createRequire(require.resolve('vite'))('esbuild');
const outDir = (process.env.VECTOR_REBUILD_EVIDENCE_DIR || 'work/agent-runs/20261021-vector-rebuild') + '/core-checks';
await fs.mkdir(outDir, { recursive: true });

const built = await esbuild.build({
  stdin: {
    contents: [
      "export { planVectorRebuildPatch, VECTOR_REBUILD_EDITABLE_KINDS } from './src/core/vectorRebuild/writePlan';",
      "export * from './src/core/vectorRebuild/draft';",
      "export { auditSvg, extractSvgObjects } from './src/core/vectorRebuild/svgAudit';",
    ].join('\n'),
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const outPath = path.resolve(outDir + '/source.mjs');
await fs.writeFile(outPath, built.outputFiles[0].text);
const api = await import('file:///' + outPath.replaceAll('\\', '/'));

const tests = [];
async function test(name, fn) {
  try { await fn(); tests.push({ name, status: 'PASS' }); }
  catch (e) { tests.push({ name, status: 'FAIL', error: String(e && e.message || e) }); }
}

const node = (type, data) => ({ id: 'n1', type, position: { x: 0, y: 0 }, data });

/* ---------- 原位写回槽分派（与 nodeEdit.writeMainImage 同规则） ---------- */
await test('图片节点写 src 槽', () => {
  const p = api.planVectorRebuildPatch(node('image', { src: 'data:a', status: 'done' }), 'data:a', 'asset:new.png');
  assert.equal(p.src, 'asset:new.png');
  assert.equal(p.status, 'done');
});
await test('生成节点写当前选中 results[picked]（与预览同源回退）', () => {
  const n = node('imageGen', { results: ['r0', 'r1', 'r2'], picked: 1, status: 'done' });
  const p = api.planVectorRebuildPatch(n, 'r1', 'new');
  assert.deepEqual(p.results, ['r0', 'new', 'r2']);
  assert.equal(p.picked, 1);
  const p2 = api.planVectorRebuildPatch(node('imageGen', { results: ['r0', 'r1'], picked: 5, status: 'done' }), 'r0', 'new');
  assert.deepEqual(p2.results, ['new', 'r1']);
  assert.equal(p2.picked, 0);
  assert.throws(() => api.planVectorRebuildPatch(n, 'gone', 'new'), /当前图片已变化/);
});
await test('Comfy/打光/多角度走 results 槽；超清写 result 槽', () => {
  for (const type of ['comfy', 'relight', 'multiAngle']) {
    const p = api.planVectorRebuildPatch(node(type, { results: ['a'], picked: 0 }), 'a', 'b');
    assert.deepEqual(p.results, ['b']);
  }
  assert.equal(api.planVectorRebuildPatch(node('enhanceLocal', { result: 'a' }), 'a', 'b').result, 'b');
});
await test('电商长图写当前切片 slides.img；切片变化拒绝', () => {
  const d = { result: 'main', slides: [{ img: 's0' }, { img: 's1' }] };
  assert.equal(api.planVectorRebuildPatch(node('ecomImage', d), 'main', 'x').result, 'x');
  const p = api.planVectorRebuildPatch(node('ecomImage', d), 's1', 'x');
  assert.deepEqual(p.slides, [{ img: 's0' }, { img: 'x' }]);
  assert.throws(() => api.planVectorRebuildPatch(node('ecomImage', d), 'gone', 'x'), /切片已变化/);
});
await test('角色卡写当前交付物结果槽；素材变化拒绝', () => {
  const d = { deliverables: ['portrait'], results: { portrait: ['p0', 'p1'] } };
  const p = api.planVectorRebuildPatch(node('charCard', d), 'p1', 'x');
  assert.deepEqual(p.results.portrait, ['p0', 'x']);
  assert.throws(() => api.planVectorRebuildPatch(node('charCard', d), 'zz', 'x'), /角色素材已变化/);
});
await test('不支持的节点类型/outMode=prompt 一律抛错（不假成功）', () => {
  for (const type of ['vectorize', 'sceneComposite', 'group', 'prompt', 'videoGen', 'director']) {
    assert.throws(() => api.planVectorRebuildPatch(node(type, {}), 'cur', 'new'), /不支持原位图片编辑/, type);
  }
  assert.throws(() => api.planVectorRebuildPatch(node('image', { outMode: 'prompt', src: 'a' }), 'a', 'b'), /不支持原位图片编辑/);
  assert.throws(() => api.planVectorRebuildPatch(node('charCard', { genImages: false }), 'a', 'b'), /不支持原位图片编辑/);
  assert.throws(() => api.planVectorRebuildPatch(node('image', { src: 'a' }), '', 'b'), /没有可编辑的图片/);
});

/* ---------- 草稿守卫 + 规范化（operationRevision CAS 语义） ---------- */
const probe = { src: 'data:x', hash: 'h1', width: 100, height: 80, revision: 3 };
const draftOf = (over = {}) => ({
  schemaVersion: 1, id: 'vrd_1', boardId: 'b1', nodeId: 'n1',
  source: { src: 'data:x', hash: 'h1', width: 100, height: 80, revision: 3 },
  config: { engine: 'inkvec-quality', protectDetails: false, tolerance: 2, lockedPalette: [] },
  execution: 'done', attachment: 'draft', candidates: [], protectedRegions: [], selectedObjectIds: [],
  operationRevision: 2,
  ...over,
});
await test('源版本守卫：hash/尺寸/revision 任一变化即失配', () => {
  const d = draftOf();
  assert.ok(api.sourceMatches(d.source, probe));
  assert.ok(!api.sourceMatches(d.source, { ...probe, hash: 'h2' }));
  assert.ok(!api.sourceMatches(d.source, { ...probe, width: 101 }));
  assert.ok(!api.sourceMatches(d.source, { ...probe, revision: 4 }));
  assert.ok(api.sourceMatches(d.source, { ...probe, src: 'data:y' }));
});
await test('重新打开：旧 running 标 interrupted；同源复用不丢候选', () => {
  const d = draftOf({ execution: 'running', candidates: [{ id: 'c1' }] });
  const m = api.markInterruptedIfRunning(d);
  assert.equal(m.execution, 'interrupted');
  assert.equal(api.markInterruptedIfRunning({ ...d, execution: 'done' }).execution, 'done');
});
await test('源变化开新草稿：候选清空、保留引擎偏好、操作版本归零', () => {
  const prev = draftOf({ config: { engine: 'vtracer-baseline', protectDetails: true, tolerance: 1.2, lockedPalette: ['#fff'] }, operationRevision: 9 });
  const fresh = api.createVectorRebuildDraft({ nodeId: 'n1', boardId: 'b1', probe, previous: prev });
  assert.equal(fresh.candidates.length, 0);
  assert.equal(fresh.execution, 'idle');
  assert.equal(fresh.config.engine, 'vtracer-baseline');
  assert.equal(fresh.operationRevision, 0);
  assert.equal(fresh.source.hash, 'h1');
});
await test('草稿规范化：脏数据修复（旧缺 operationRevision 默认 0、坏枚举回退、数组过滤）', () => {
  const d = api.asVectorRebuildDraft(draftOf());
  assert.equal(d.operationRevision, 2);
  const legacy = api.asVectorRebuildDraft({ ...draftOf(), operationRevision: undefined, execution: 'weird', candidates: [{ id: 'x' }, 'garbage', null], config: { engine: 'nope' } });
  assert.equal(legacy.operationRevision, 0, '旧缺字段默认 0');
  assert.equal(legacy.execution, 'idle', '坏枚举回退 idle');
  assert.equal(legacy.candidates.length, 0, '坏候选条目被过滤');
  assert.equal(legacy.config.engine, 'inkvec-constrained', '坏引擎回退受约束默认');
  assert.equal(legacy.config.tolerance, 0.5);
  for (const bad of [null, {}, { schemaVersion: 2 }, { ...draftOf(), id: '' }, { ...draftOf(), source: { hash: 1 } }]) {
    assert.equal(api.asVectorRebuildDraft(bad), undefined);
  }
});
await test('规范化验证候选内部边界（quality 状态/对象字段/截断标记）', () => {
  const d = api.asVectorRebuildDraft(draftOf({
    candidates: [{
      id: 'c1', engine: 'inkvec-quality', svg: 's', preview: 'p', width: 20, height: 20, elapsedMs: 1,
      objects: [{ id: 'path#a', tag: 'path', path: 'M0 0', fillRule: 'evenodd', strokeWidth: 2, opacity: 0.5 }, { bogus: 1 }],
      objectsTruncated: true,
      quality: { status: 'WEIRD', profile: 'x', issues: [{ code: 'a', message: 'm', bounds: { x: 1, y: 2, width: 3, height: 4 } }] },
    }],
    selectedCandidateId: 'c1',
  }));
  assert.equal(d.candidates.length, 1);
  const c = d.candidates[0];
  assert.equal(c.quality.status, 'unchecked', '坏质量状态回退 unchecked');
  assert.equal(c.objects.length, 1, '坏对象被过滤');
  assert.equal(c.objects[0].fillRule, 'evenodd');
  assert.equal(c.objects[0].strokeWidth, 2);
  assert.equal(c.objectsTruncated, true);
  assert.equal(c.quality.issues[0].bounds.width, 3);
  assert.equal(d.selectedCandidateId, 'c1');
});
await test('带约束执行明确拒绝（保护/局部/对象/色盘，不静默忽略）', () => {
  assert.equal(api.constraintRefusal(draftOf()), null);
  assert.match(api.constraintRefusal(draftOf({ config: { ...draftOf().config, protectDetails: true } })), /路径保护/);
  assert.match(api.constraintRefusal(draftOf({ protectedRegions: [{ id: 'r', x: 0, y: 0, width: 1, height: 1 }] })), /路径保护/);
  assert.equal(api.constraintRefusal(draftOf({ selectedObjectIds: ['path#p0'] })), null, '选择不代表整图约束；局部请求另行验证');
  assert.match(api.constraintRefusal(draftOf({ config: { ...draftOf().config, lockedPalette: ['#f00'] } })), /锁定色板/);
});

/* ---------- 执行计划投影：非受约束引擎整图语义（保留数据、冻结实际执行值） ---------- */
const constrainedWithAll = () => draftOf({
  config: { engine: 'inkvec-constrained', protectDetails: true, tolerance: 0.5, lockedPalette: ['#1f6feb'] },
  protectedRegions: [{ id: 'r1', x: 1, y: 2, width: 3, height: 4 }],
  textRecovery: { schemaVersion: 1, sourceHash: 'h1', enabled: true, items: [] },
});
const executionDraft = d => {
  assert.equal(typeof api.getVectorRebuildExecutionPlan, 'function', '必须提供不修改权威草稿的执行计划');
  const { config, protectedRegions, textRecovery } = api.getVectorRebuildExecutionPlan(d);
  return { ...d, config, protectedRegions, textRecovery };
};
await test('执行计划（受约束）：保护/锁色/文字完整保留且全部参与本轮', () => {
  const d = constrainedWithAll();
  assert.equal(typeof api.getVectorRebuildExecutionPlan, 'function', '必须提供不修改权威草稿的执行计划');
  const plan = api.getVectorRebuildExecutionPlan(d);
  assert.deepEqual(plan.config, { engine: 'inkvec-constrained', protectDetails: true, tolerance: 0.5, lockedPalette: ['#1f6feb'] });
  assert.deepEqual(plan.protectedRegions, [{ id: 'r1', x: 1, y: 2, width: 3, height: 4 }]);
  assert.deepEqual(plan.textRecovery, { schemaVersion: 1, sourceHash: 'h1', enabled: true, items: [] });
  assert.deepEqual(plan.inactiveReasons, []);
});
await test('执行计划（质量/基线）：纯投影整图执行，实际冻结不带未支持约束', () => {
  for (const engine of ['inkvec-quality', 'vtracer-baseline']) {
    const d = constrainedWithAll();
    d.config.engine = engine;
    d.config.tolerance = engine === 'inkvec-quality' ? 3.5 : 0.2;
    const frozen = JSON.parse(JSON.stringify(d));
    assert.equal(typeof api.getVectorRebuildExecutionPlan, 'function', '必须提供不修改权威草稿的执行计划');
    const plan = api.getVectorRebuildExecutionPlan(d);
    assert.deepEqual(d, frozen, '纯函数：不得改写源草稿任何字段（含源/候选/CAS）');
    assert.equal(d.operationRevision, frozen.operationRevision);
    assert.equal(d.protectedRegions.length, 1); assert.equal(d.textRecovery.enabled, true);
    assert.equal(plan.config.engine, engine);
    assert.equal(plan.config.protectDetails, false);
    assert.deepEqual(plan.config.lockedPalette, []);
    assert.deepEqual(plan.protectedRegions, []);
    assert.equal(plan.textRecovery, undefined);
    assert.equal(plan.config.tolerance, engine === 'vtracer-baseline' ? 2 : 3.5, 'VTracer 固定旧协议兼容值 2；Quality 使用当前 τ');
    assert.deepEqual(plan.inactiveReasons, ['细节保护', '保护框 1 个', '锁定色板 1 色', '文字恢复']);
  }
});
await test('执行门：投影后的草稿放行非受约束整图；raw 非法约束与非法参数仍按原语义拒绝', () => {
  const d = constrainedWithAll();
  d.config.engine = 'inkvec-quality'; d.config.tolerance = 3.5;
  assert.match(api.constraintRefusal(d), /受约束重建引擎/, 'raw 草稿仍被原拒绝门拦下');
  assert.equal(api.constraintRefusal(executionDraft(d)), null, '投影后整图放行');
  const projected = executionDraft(d);
  assert.equal(projected.config.protectDetails, false);
  assert.deepEqual(projected.protectedRegions, []);
  assert.equal(projected.textRecovery, undefined);
  assert.equal(d.protectedRegions.length, 1); assert.equal(d.textRecovery.enabled, true); assert.equal(d.config.protectDetails, true, '投影不改写原草稿');
  d.config.tolerance = 9;
  assert.match(api.constraintRefusal(executionDraft(d)), /实验描摹参数范围/, 'τ 越界仍拒绝');
  d.config.tolerance = Number.NaN;
  assert.match(api.constraintRefusal(executionDraft(d)), /有限数值/, '非有限 τ 仍拒绝');
  d.config.engine = 'vtracer-baseline';
  assert.equal(api.constraintRefusal(executionDraft(d)), null, 'VTracer 有效容差固定 2，不受草稿值影响');
});

await test('平面Logo新草稿默认两色；旧稿和源变化保持原有分区偏好', () => {
  const fresh = api.createVectorRebuildDraft({ nodeId: 'n1', boardId: 'b1', probe });
  assert.equal(fresh.config.flatColors, 2, '无previous的新草稿默认主体与背景两色');
  const legacy = api.createVectorRebuildDraft({ nodeId: 'n1', boardId: 'b1', probe, previous: draftOf() });
  assert.equal(Object.hasOwn(legacy.config, 'flatColors'), false, '旧原色阶草稿换图仍不自动启用平面分区');
  const previous = draftOf({ config: { ...draftOf().config, flatColors: 4 } });
  const changed = api.createVectorRebuildDraft({ nodeId: 'n1', boardId: 'b1', probe, previous });
  assert.equal(changed.config.flatColors, 4);
  assert.deepEqual(changed.source, fresh.source);
});
await test('平面Logo规范化保留合法主体色上限，旧稿不注入新字段', () => {
  const legacy = api.asVectorRebuildDraft(draftOf());
  assert.equal(Object.hasOwn(legacy.config, 'flatColors'), false);
  for (const flatColors of [2, 3, 16]) {
    const d = api.asVectorRebuildDraft(draftOf({ config: { ...draftOf().config, flatColors } }));
    assert.equal(d?.config.flatColors, flatColors, '合法值不得在保存规范化时丢失');
  }
});
await test('平面Logo显式非法值拒绝整份草稿与原始执行，不静默改写', () => {
  for (const flatColors of [0, 1, 17, 2.5, Number.NaN, Infinity, '2', null, undefined]) {
    const d = draftOf({ config: { engine: 'inkvec-constrained', protectDetails: false, tolerance: .5, lockedPalette: [], flatColors } });
    assert.equal(api.asVectorRebuildDraft(d), undefined, `非法主体色上限${String(flatColors)}不得被静默裁掉`);
    assert.match(api.constraintRefusal(d), /主体色.*2.*16.*整数/);
  }
});
await test('平面Logo执行计划保留受约束分区、对照引擎删字段且明确告知', () => {
  const d = draftOf({ config: { engine: 'inkvec-constrained', protectDetails: false, tolerance: .5, lockedPalette: [], flatColors: 3 } });
  assert.equal(api.getVectorRebuildExecutionPlan(d).config.flatColors, 3);
  assert.equal(api.constraintRefusal(d), null);
  for (const engine of ['inkvec-quality', 'vtracer-baseline']) {
    d.config.engine = engine; d.config.tolerance = 2;
    const plan = api.getVectorRebuildExecutionPlan(d);
    assert.equal(Object.hasOwn(plan.config, 'flatColors'), false, '不能将本轮不支持的分区参数传入原生接口');
    assert.ok(plan.inactiveReasons.includes('平面主体色分区'));
    assert.equal(d.config.flatColors, 3, '原草稿保留偏好供切回');
    assert.match(api.constraintRefusal(d), /平面主体色分区.*受约束/);
    assert.equal(api.constraintRefusal({ ...d, config: plan.config }), null);
  }
});

// SVG 使用真实浏览器DOMParser，不给Node伪造XML解析实现。
const runtime = createRequire("C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/placeholder.js");
const { chromium } = runtime("playwright");
const server = http.createServer((_request, response) => response.end('<!doctype html><title>矢量核心隔离回归</title>'));
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const page = await browser.newPage();
const svgBuild = await esbuild.build({ entryPoints: ["src/core/vectorRebuild/svgAudit.ts"], bundle: true, write: false, platform: "browser", format: "iife", globalName: "vectorAudit" });
await page.goto(`http://127.0.0.1:${server.address().port}`);
await page.addScriptTag({ content: svgBuild.outputFiles[0].text });
const svgCall = (method, value) => page.evaluate(({ method, value }) => globalThis.vectorAudit[method](value), { method, value });
try {
// 真实 runner/store/runControl + 浏览器PNG解码/SHA；仅隔离IPC、board和文件边界。
const boundary = {
  'stores/boardStore': 'export const useBoard={getState:()=>globalThis.__execution.board.getState(),subscribe:fn=>globalThis.__execution.board.subscribe(fn)};',
  'stores/uiStore': 'export const toast=()=>{};export const pushError=()=>{};',
  'utils': 'export const isTauri=true;export const errMsg=e=>e instanceof Error?e.message:String(e);export const uid=()=>crypto.randomUUID();',
  'nodeImages': 'export const nodeMainImage=node=>node?.data.src;',
  'services/posterLocal': 'export const posterFonts=async()=>{globalThis.__execution.fontCalls++;return[];};export const recognizePoster=async()=>{throw Error("本用例不得调用OCR");};',
  'services/assetFiles': `export async function fetchBytes(src){const q=globalThis.__execution;q.reads.push(src);if(!q.inputs[src])throw Error("不应读取未启用的文字蒙版");return{bytes:new Uint8Array(q.inputs[src]),mime:"image/png"};}
    export const assetsDir=async()=>"G:/synthetic-vector-assets";export const assetUrl=src=>src;export const deleteAssetFile=async()=>{};
    export async function storeAssetFile(bytes){globalThis.__execution.inputs["preview-new"]=[...bytes];return{path:"preview-new"};}`,
  '@tauri-apps/api/core': `export class Resource{constructor(rid){this.rid=rid;}async close(){}};export class Channel{};export async function invoke(cmd,args){const q=globalThis.__execution;if(cmd==="vector_rebuild_cancel")return;const{onEvent,...payload}=args;q.payload=structuredClone(payload);return q.nativeResult;}`,
};
const runnerBuild = await esbuild.build({
  stdin: { contents: "export {runVectorRebuild,runVectorRebuildLocal} from './src/core/vectorRebuild/runner';export {asVectorRebuildDraft} from './src/core/vectorRebuild/draft';export {createStore} from 'zustand/vanilla';", resolveDir: process.cwd() },
  bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'executionReview',
  plugins: [{ name: '执行计划宿主边界', setup(builder) {
    builder.onResolve({filter:/.*/}, args => {
      if(args.path==='@tauri-apps/api/core')return{path:args.path,namespace:'execution-boundary'};
      if(!args.path.startsWith('.'))return;
      const resolved=path.resolve(path.dirname(args.importer),args.path).replaceAll('\\','/');
      const key=Object.keys(boundary).find(key=>resolved===path.resolve('src/core',key).replaceAll('\\','/'));
      return key?{path:key,namespace:'execution-boundary'}:undefined;
    });
    builder.onLoad({filter:/.*/,namespace:'execution-boundary'}, args=>({contents:boundary[args.path],loader:'js'}));
  }}],
});
await page.addScriptTag({content:runnerBuild.outputFiles[0].text});
for (const engine of ['inkvec-quality','vtracer-baseline']) await test(`真实runner ${engine}只提交有效约束并冻结实际候选，持久原草稿仍完整`, async()=>{
  const result=await page.evaluate(async engine=>{
    const canvas=document.createElement('canvas');canvas.width=20;canvas.height=20;canvas.getContext('2d').fillRect(0,0,20,20);
    const encoded=canvas.toDataURL('image/png').split(',')[1],bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
    const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><path d="M0 0H20V20H0Z" fill="#000000"/></svg>';
    const draft={schemaVersion:1,id:'execution-draft',boardId:'board',nodeId:'node',source:{src:'source',hash,width:20,height:20,revision:1},config:{engine,protectDetails:true,tolerance:engine==='inkvec-quality'?3.5:0.2,lockedPalette:['#1f6feb'],flatColors:4},protectedRegions:[{id:'region',x:1,y:1,width:4,height:4}],textRecovery:{schemaVersion:1,sourceHash:hash,enabled:true,items:[]},candidates:[],selectedObjectIds:[],execution:'done',attachment:'draft',operationRevision:0};
    const initial=structuredClone(draft),node={id:'node',type:'image',data:{src:'source',rev:1,vectorRebuild:draft}};
    const q=globalThis.__execution={inputs:{source:[...bytes]},reads:[],fontCalls:0,nativeResult:{engine,engineVersion:'isolated-boundary',svg,previewPngBase64:encoded,width:20,height:20,elapsedMs:1,objects:[],objectsTruncated:false,quality:{status:'NEEDS_REVIEW',profile:'isolated-boundary',issues:[]},log:[]}};
    q.board=executionReview.createStore(()=>({activeId:'board',nodes:[node],edges:[],boards:{board:{}},updateData(id,patch){q.board.setState(state=>({nodes:state.nodes.map(node=>node.id===id?{...node,data:{...node.data,...patch}}:node)}));}}));
    const progress=[];
    let completed,error;try{completed=await executionReview.runVectorRebuild(draft,msg=>progress.push(msg));}catch(e){error=e.message;}
    return{initial,completed,error,payload:q.payload,reads:q.reads,fontCalls:q.fontCalls,progress,persisted:q.board.getState().nodes[0].data.vectorRebuild};
  },engine);
  assert.equal(result.completed?.execution,'done',result.error??result.completed?.error??'必须完成真实runner整图路径');
  const config=result.payload.config,candidate=result.completed.candidates.at(-1);
  assert.equal(config.engine,engine);assert.equal(config.operation,'trace');assert.equal(config.protectDetails,false);
  assert.deepEqual(config.lockedPalette,[]);assert.deepEqual(config.protectedRegions,[]);assert.deepEqual(config.selectedFaces,[]);
  assert.equal(config.document,undefined);assert.equal(config.textRecovery,undefined);assert.equal(result.fontCalls,0);
  assert.ok(result.reads.every(src=>src==='source'),'不读取任何文字蒙版');
  assert.equal(config.tolerance,engine==='inkvec-quality'?3.5:2);
  assert.equal(Object.hasOwn(config,'flatColors'),false,'不支持的引擎native payload必须删除flatColors');
  assert.deepEqual(candidate.parameters,{engine,protectDetails:false,tolerance:engine==='inkvec-quality'?3.5:2,lockedPalette:[]});
  assert.deepEqual(candidate.protectedRegions,[]);assert.equal(candidate.textRecovery,undefined);assert.equal(candidate.operation,'trace');
  assert.deepEqual(result.persisted.config,result.initial.config);assert.deepEqual(result.persisted.protectedRegions,result.initial.protectedRegions);
  assert.deepEqual(result.persisted.textRecovery,result.initial.textRecovery);assert.deepEqual(result.persisted.source,result.initial.source);
  assert.ok(result.progress.some(msg=>msg.includes('本轮不参与')&&msg.includes('保护框')&&msg.includes('文字恢复')),'进度应明确保留但不参与的设置');
});
// 局部分区取权威旧文档，不把下一次整图偏好伪记成已经执行的值。
const runLocalProfile = profileCase => page.evaluate(async profileCase => {
  const canvas=document.createElement('canvas');canvas.width=20;canvas.height=20;canvas.getContext('2d').fillRect(0,0,20,20);
  const encoded=canvas.toDataURL('image/png').split(',')[1],bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><path d="M0 0H20V20H0Z" fill="#000000"/></svg>';
  const baseDocument={sourceHash:hash,generation:1,...(profileCase.present?{flatProfile:profileCase.profile}:{})};
  const base={id:'base-candidate',engine:'inkvec-constrained',engineVersion:'isolated-base',svg,preview:'base-preview',width:20,height:20,elapsedMs:1,objects:[{id:'face-1',tag:'path',path:'M0 0H20V20H0Z'}],document:baseDocument,objectsTruncated:false,quality:{status:'NEEDS_REVIEW',profile:'isolated-base',issues:[]}};
  const draft={schemaVersion:1,id:'local-profile-draft',boardId:'board',nodeId:'node',source:{src:'source',hash,width:20,height:20,revision:1},config:{engine:'inkvec-constrained',protectDetails:true,tolerance:.5,lockedPalette:[],flatColors:4},protectedRegions:[],textRecovery:{schemaVersion:1,sourceHash:hash,enabled:true,items:[]},candidates:[base],selectedCandidateId:base.id,selectedObjectIds:['face-1'],execution:'done',attachment:'draft',operationRevision:0};
  const initial=executionReview.asVectorRebuildDraft(draft),node={id:'node',type:'image',data:{src:'source',rev:1,vectorRebuild:initial}};
  const q=globalThis.__execution={inputs:{source:[...bytes]},reads:[],fontCalls:0,nativeResult:{engine:'inkvec-constrained',engineVersion:'isolated-boundary',svg,previewPngBase64:encoded,width:20,height:20,elapsedMs:1,document:baseDocument,objects:base.objects,objectsTruncated:false,quality:{status:'NEEDS_REVIEW',profile:'isolated-boundary',issues:[]},log:[]}};
  q.board=executionReview.createStore(()=>({activeId:'board',nodes:[node],edges:[],boards:{board:{}},updateData(id,patch){q.board.setState(state=>({nodes:state.nodes.map(node=>node.id===id?{...node,data:{...node.data,...patch}}:node)}));}}));
  let completed,error;try{completed=await executionReview.runVectorRebuildLocal(initial,()=>{});}catch(e){error=e.message;}
  return{initial,completed,error,payload:q.payload,fontCalls:q.fontCalls,persisted:q.board.getState().nodes[0].data.vectorRebuild};
},profileCase);
await test('真实局部runner沿文档分区冻结实际参数，下一次整图偏好不串入', async()=>{
  for(const profileCase of [{present:true,profile:{colors:2}},{present:false}]){
    const result=await runLocalProfile(profileCase);
    assert.equal(result.completed?.execution,'done',result.error??result.completed?.error??'真实局部runner应完成');
    const config=result.payload.config,candidate=result.completed.candidates.at(-1);
    if(profileCase.present){assert.equal(config.flatColors,2,'native局部参数应来自旧文档两色');assert.equal(candidate.parameters.flatColors,2);}
    else {assert.equal(Object.hasOwn(config,'flatColors'),false,'旧原色阶文档不接收下一次整图的平面偏好');assert.equal(Object.hasOwn(candidate.parameters,'flatColors'),false);}
    assert.equal(config.operation,'refit');assert.deepEqual(config.document,result.initial.candidates[0].document);assert.deepEqual(config.selectedFaces,['face-1']);
    assert.equal(candidate.operation,'refit');assert.equal(candidate.parentCandidateId,'base-candidate');
    assert.deepEqual(result.persisted.config,result.initial.config);assert.equal(result.persisted.config.flatColors,4);
    assert.deepEqual(result.persisted.source,result.initial.source);assert.deepEqual(result.persisted.candidates[0],result.initial.candidates[0]);
    assert.deepEqual(result.persisted.textRecovery,result.initial.textRecovery);assert.equal(config.textRecovery,undefined,'局部仍重放base候选文字，不采用新整图文字草稿');
  }
});
await test('真实局部runner拒绝损坏文档主体色证明，不提交native或改草稿', async()=>{
  for(const profile of [{colors:1},{colors:17},{colors:2.5},{colors:'2'},{},null]){
    const result=await runLocalProfile({present:true,profile});
    assert.equal(result.completed,undefined,'损坏文档应在执行前拒绝');assert.match(result.error??'',/原文档主体色.*2.*16.*整数/);
    assert.equal(result.payload,undefined,'错误flatProfile不得进入原生执行');assert.deepEqual(result.persisted,result.initial);
  }
});
await test('原生首次null/非有限质量指标规范化后不可冒充可显示数值', () => {
  const c = { id: 'null-q', engine: 'inkvec-constrained', svg: '<svg/>', preview: 'p', width: 20, height: 20, objects: [], quality: { status: 'NEEDS_REVIEW', profile: 'native-option', issues: [], rmse: null, edgeIou: NaN, alphaIou: Infinity } };
  const normalized = api.asVectorRebuildDraft(draftOf({candidates:[c]}));
  assert.equal(normalized.candidates[0].quality.rmse, undefined);
  assert.equal(normalized.candidates[0].quality.edgeIou, undefined);
  assert.equal(normalized.candidates[0].quality.alphaIou, undefined);
  assert.equal(normalized.candidates[0].quality.status, 'NEEDS_REVIEW');
});
/* ---------- SVG 完整解析审计（12 项攻击面 + 真实引擎输出） ---------- */
const wrap = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">${body}</svg>`;
await test('攻击用例全部拒绝（script/foreignObject/image/事件/DTD/实体/根外文本/PI/未知属性/重复属性/无引号/伪造命名空间）', async () => {
  const cases = [
    wrap('<script>alert(1)</script>'),
    wrap('<foreignObject><body>hi</body></foreignObject>'),
    wrap('<image href="https://evil.example/x.png"/>'),
    wrap('<path d="M0 0" onclick="x()"/>'),
    wrap('<path d="M0 0" fill="url(https://evil.example/g)"/>'),
    wrap('<path d="M0 0" fill="url(&#104;ttps://example.invalid/a.svg#p)"/>'),
    wrap('<path d="M0 0" style="fill:url(ftp://example.invalid/a.svg#p)"/>'),
    '<svg xmlns="https://example.invalid/fake"><path d="M0 0"/></svg>',
    wrap('<path d="M0 0L1 1" fill="red" fill="blue"/>'),
    wrap('<path d="M0 0L1 1" fill=red/>'),
    'injected' + wrap('<path d="M0 0"/>'),
    '<?xml-stylesheet href="https://example.invalid/a.css"?>' + wrap('<path d="M0 0"/>'),
    wrap('<path d="M0 0L1 1" arbitrary="value"/>'),
    '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>',
  ];
  for (const [i, svg] of cases.entries()) {
    const r = await svgCall("auditSvg", svg);
    assert.equal(r.ok, false, `case ${i} 应拒绝：${r.ok ? '却通过' : r.reason}`);
  }
});
await test('metadata 子树：RDF/DC经完整审计后剥离，SVG 元素/事件/style 拒绝', async () => {
  const real = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" width="160" height="160"><metadata><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:dc="http://purl.org/dc/elements/1.1/"><rdf:Description rdf:about=""><dc:creator>Inkvec (https://logolabs.org)</dc:creator><dc:source>https://github.com/logolabs/inkvec</dc:source></rdf:Description></rdf:RDF></metadata><defs><linearGradient id="g1" gradientUnits="userSpaceOnUse" x1="1" y1="80" x2="158" y2="80"><stop offset="0" stop-color="#1550ef"/><stop offset="1" stop-color="#da502b"/></linearGradient></defs><g id="grp"><path id="p0" d="M0 0L1 1Z" fill="url(#g1)"/><path id="p1" d="M2 2L3 3Z" fill="#1eb43c" fill-opacity="0.549"/></g></svg>';
  const r = await svgCall("auditSvg", real);
  assert.ok(r.ok, r.ok ? '' : r.reason);
  assert.ok(!r.svg.includes('rdf:RDF'), '合法metadata经审计后剥离');
  assert.ok(r.svg.includes('fill="url(#g1)"'), '本地渐变引用应保留');
  assert.ok(!r.svg.includes('<!--'), '注释不进入净化产物');
  for (const evil of [
    wrap('<metadata><script>alert(1)</script></metadata>'),
    wrap('<metadata><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" onclick="x()"><rdf:Description rdf:about=""><dc:creator>x</dc:creator></rdf:Description></rdf:RDF></metadata><path d="M0 0"/>'),
    wrap('<metadata><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" style="fill:red"><rdf:Description rdf:about=""><dc:creator>x</dc:creator></rdf:Description></rdf:RDF></metadata><path d="M0 0"/>'),
  ]) {
    assert.equal((await svgCall("auditSvg", evil)).ok, false, 'metadata 内脚本/事件/style 必须拒绝');
  }
});
await test('净化产物即返回 SVG（自解析保证良构，成对标签）', async () => {
  const messy = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><path d="M0 0L1 1"/><!-- c --><title>  t  </title></svg>';
  const r = await svgCall("auditSvg", messy);
  assert.ok(r.ok);
  assert.ok(!r.svg.includes('<!--'));
  assert.ok(r.svg.includes('<title>  t  </title>'));
  const again = await svgCall("auditSvg", r.svg);
  assert.ok(again.ok, '净化产物必须可再审计');
});
await test('结构缺陷拒绝：未闭合/深度超限/非 svg 根', async () => {
  assert.equal((await svgCall("auditSvg", '<svg><path d="M0 0">')).ok, false);
  assert.equal((await svgCall("auditSvg", '<path d="M0 0"/>')).ok, false);
  const deep = `<svg>${'<g>'.repeat(300)}<path d="M0 0"/></g>${'</g>'.repeat(300)}</svg>`;
  assert.equal((await svgCall("auditSvg", deep)).ok, false);
  assert.equal((await svgCall("auditSvg", '')).ok, false);
});
await test('辅助属性读取：审计后原始几何属性；权威归一化由native测试', async () => {
  const r = await svgCall("auditSvg", '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><g transform="translate(10,5)"><rect id="r0" x="1" y="1" width="5" height="5" fill="#ff0000"/><circle id="c0" cx="50" cy="50" r="8" fill-rule="evenodd" stroke="#000" stroke-width="2" opacity="0.5"/></g></svg>');
  assert.ok(r.ok, r.ok ? '' : r.reason);
  const objs = await svgCall("extractSvgObjects", r.svg);
  assert.equal(objs.length, 2);
  assert.equal(objs[0].id, 'r0');
  assert.equal(objs[0].fill, '#ff0000');
  assert.equal(objs[0].tag, 'rect');
  assert.equal(objs[1].fillRule, 'evenodd');
  assert.equal(objs[1].stroke, '#000');
  assert.equal(objs[1].strokeWidth, '2');
  assert.equal(objs[1].opacity, '0.5');
});

} finally { await browser.close(); await new Promise(resolve=>server.close(resolve)); }

const result = {
  at: new Date().toISOString(),
  scope: '实际vectorRebuild纯函数与runner/store/runControl；真实浏览器XML/PNG/SHA，board/IPC/文件边界隔离，非原生GUI和真实引擎验收',
  tests, pass: tests.filter(t => t.status === 'PASS').length, fail: tests.filter(t => t.status === 'FAIL').length,
};
await fs.writeFile(outDir + '/result.json', JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
if (result.fail) process.exitCode = 1;
