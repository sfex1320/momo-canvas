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
  assert.equal(fresh.config.engine, 'smart-vector');
  assert.equal(fresh.config.smart.preset, 'poster');
  assert.equal(fresh.config.smartBaseline, true);
  assert.equal(fresh.operationRevision, 0);
  assert.equal(fresh.source.hash, 'h1');
});
await test('T4旧基础/高保真草稿继续打开，历史SVG/预览/选择和背景偏好不丢失', () => {
  for (const engine of ['vtracer-baseline','inkvec-constrained','inkvec-quality']) {
    const c={id:'history',engine,engineVersion:'historical-engine',svg:'<svg/>',preview:'asset:history.png',width:100,height:80,elapsedMs:1,objects:[],objectsTruncated:false,quality:{status:'NEEDS_REVIEW',profile:'historical',issues:[]}};
    const normalized=api.asVectorRebuildDraft(draftOf({config:{engine,tolerance:2,protectDetails:false,lockedPalette:[],outputBackground:'#ffffff'},candidates:[c],selectedCandidateId:c.id}));
    assert.equal(normalized.config.engine,engine === 'vtracer-baseline' ? 'smart-vector' : 'structured-redraw');
    if(engine === 'vtracer-baseline') assert.deepEqual(normalized.config.smart,{preset:'poster',colorMode:'color',hierarchical:'stacked',colorPrecision:0,filterSpeckle:0,pathPrecision:2,geometry:false,quality:'balanced',flatColors:12,exportScale:4});
    assert.equal(normalized.config.outputBackground,'#ffffff');
    if(engine === 'vtracer-baseline') assert.equal(normalized.config.smartBaseline,true);
    assert.equal(normalized.selectedCandidateId,'history');assert.equal(normalized.candidates.length,1);
    assert.equal(normalized.candidates[0].svg,c.svg);assert.equal(normalized.candidates[0].preview,c.preview);assert.equal(normalized.candidates[0].engineVersion,'historical-engine');
  }
});
await test('草稿规范化：脏数据修复（旧缺 operationRevision 默认 0、坏枚举回退、数组过滤）', () => {
  const d = api.asVectorRebuildDraft(draftOf());
  assert.equal(d.operationRevision, 2);
  const legacy = api.asVectorRebuildDraft({ ...draftOf(), operationRevision: undefined, execution: 'weird', candidates: [{ id: 'x' }, 'garbage', null], config: { engine: 'nope' } });
  assert.equal(legacy.operationRevision, 0, '旧缺字段默认 0');
  assert.equal(legacy.execution, 'idle', '坏枚举回退 idle');
  assert.equal(legacy.candidates.length, 0, '坏候选条目被过滤');
  assert.equal(legacy.config.engine, 'structured-redraw', '坏引擎回退结构化默认');
  assert.equal(legacy.config.tolerance, 1);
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
await test('下线引擎仅新运行转结构化，约束偏好不修改权威旧稿', () => {
  for(const engine of ['inkvec-constrained','inkvec-quality']){
    const d=draftOf({config:{engine,tolerance:7,protectDetails:true,lockedPalette:['#ffffff'],flatColors:3},protectedRegions:[{id:'r',x:1,y:1,width:4,height:4}],textRecovery:{schemaVersion:1,sourceHash:'h1',enabled:true,items:[]}}),before=structuredClone(d);
    const plan=api.getVectorRebuildExecutionPlan(d);
    assert.deepEqual(d,before);assert.equal(plan.config.engine,'structured-redraw');assert.equal(plan.config.tolerance,1);
    assert.equal(plan.config.protectDetails,false);assert.deepEqual(plan.config.lockedPalette,[]);assert.equal(plan.config.flatColors,undefined);assert.deepEqual(plan.protectedRegions,[]);assert.equal(plan.textRecovery,undefined);
    assert.match(api.constraintRefusal(d),/已下线/);assert.equal(api.constraintRefusal({...d,...plan}),null);
    assert.ok(plan.inactiveReasons.includes('文字恢复'));assert.ok(plan.inactiveReasons.includes('平面主体色分区'));
  }
  assert.deepEqual(api.VECTOR_REBUILD_ENGINES,['structured-redraw','smart-vector','fine-vector','unlimited-svg','llm-svg']);
});
await test('新草稿不注入下线分区默认值；旧稿换图保留原有偏好', () => {
  const fresh = api.createVectorRebuildDraft({ nodeId: 'n1', boardId: 'b1', probe });
  assert.equal(Object.hasOwn(fresh.config,'flatColors'), false, '新草稿不再注入下线引擎分区参数');assert.equal(fresh.config.protectDetails,false);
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
await test('旧草稿非法分区值仍拒绝整份数据，合法值只保留不执行', () => {
  for(const flatColors of [0,1,17,2.5,NaN,Infinity,'2',null,undefined])assert.equal(api.asVectorRebuildDraft(draftOf({config:{engine:'inkvec-constrained',flatColors}})),undefined);
});
// SVG 使用真实浏览器DOMParser，不给Node伪造XML解析实现。
const runtime = createRequire("C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/placeholder.js");
const { chromium } = runtime("playwright");
const server = http.createServer((_request, response) => response.end('<!doctype html><title>矢量核心隔离回归</title>'));
await new Promise(resolve => server.listen(Number(process.env.MOMO_QA_PORT??0), '127.0.0.1', resolve));
const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const page = await browser.newPage();
const svgBuild = await esbuild.build({ entryPoints: ["src/core/vectorRebuild/svgAudit.ts"], bundle: true, write: false, platform: "browser", format: "iife", globalName: "vectorAudit" });
await page.goto(`http://127.0.0.1:${server.address().port}`, { timeout: 120000 });
await page.addScriptTag({ content: svgBuild.outputFiles[0].text });
const svgCall = (method, value) => page.evaluate(({ method, value }) => globalThis.vectorAudit[method](value), { method, value });
try {
// 真实 runner/store/runControl + 浏览器PNG解码/SHA；仅隔离IPC、board和文件边界。
const boundary = {
  // P18：本用例保留原范围，新文字宿主独立隔离；启用即失败，禁止模型调用。
  "vectorRebuild/structuredText":"export const structuredTextAvailability=async()=>({ready:false,lamaReady:false,fonts:[],message:\"本隔离用例不启用真字体\"});export async function prepareStructuredTextForRun(_pixels,_source,config){if(config?.textMode===\"font\")throw Error(\"本隔离用例禁止真字体任务\");return{};}export const recognizeStructuredText=async()=>{throw Error(\"本隔离用例禁止OCR\");};export const prepareStructuredTextInput=recognizeStructuredText;",
  'stores/boardStore': 'export const useBoard={getState:()=>globalThis.__execution.board.getState(),subscribe:fn=>globalThis.__execution.board.subscribe(fn)};',
  'stores/uiStore': 'export const toast=()=>{};export const pushError=()=>{};export const useUi={getState:()=>({})};',
  // 本用例不接视觉模型；新参考预处理入口与旧 shrinkForVision 一样调用即拒绝。
  'imageUpload': 'export const prepareImageReference=()=>{throw Error("本隔离用例禁止视觉参考转换")};',
  'utils': 'export const isTauri=true;export const errMsg=e=>e instanceof Error?e.message:String(e);export const uid=()=>crypto.randomUUID();export const parseJsonLoose=JSON.parse;export const dataUrlToBytes=s=>{const b=atob(s.slice(s.indexOf(",")+1));const u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u;};export const toDataUrl=()=>{throw Error("未授权图片转换");};export const shrinkForVision=toDataUrl;',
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
await test('旧引擎局部重算明确拒绝，无任何原生请求或草稿变化', async()=>{
  for(const profileCase of [{present:true,profile:{colors:2}},{present:false},{present:true,profile:{colors:17}}]){
    const r=await runLocalProfile(profileCase);assert.equal(r.completed,undefined);assert.match(r.error,/已下线/);assert.equal(r.payload,undefined);assert.deepEqual(r.persisted,r.initial);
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
