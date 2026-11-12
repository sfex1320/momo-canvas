// 多阶段节点的离线合同：不请求模型、不读取用户配置、不运行原生服务。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const root = process.cwd(), require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const cache = path.resolve('work/build-cache/p19-multi/native'), evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/multi/native');
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(evidence, { recursive: true });
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
let remoteCalls = 0; globalThis.fetch = async () => { remoteCalls++; throw Error('禁止真实网络'); };
const bundle = await build({ stdin: { contents: "export * from './src/core/agentRuntime/multiStepNative';export * from './src/core/agentRuntime/derivedCapabilities/multiNative';", resolveDir: root }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', plugins: [{ name: '不执行本地画布边界', setup(b) { b.onResolve({ filter: /stitchCanvas$/ }, () => ({ path: 'stitch', namespace: 'offline' })); b.onLoad({ filter: /.*/, namespace: 'offline' }, () => ({ contents: "export const stitchVertical=()=>{throw Error('测试必须显式注入拼接端口')};", loader: 'js' })); } }] });
const m = { exports: {} }; new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(m, m.exports, require); const api = m.exports;
const cases = []; async function test(name, f) { try { await f(); cases.push({ name, passed: true }); console.log('PASS ' + name); } catch (e) { cases.push({ name, passed: false, error: String(e.stack ?? e) }); console.error('FAIL ' + name + ': ' + e.message); } }
const shots = [{ time: '0-5秒', prompt: '第一镜，猫推门', line: '猫：你好' }, { time: '5-10秒', prompt: '第二镜，猫坐下' }];
const storyText = JSON.stringify({ shots }), storyData = { count: 2, shotSec: 5, style: '动画', modelId: 'fixed::image' };
const slides = [{ title: '主图', prompt: '红色杯子，开场', entryEdge: '#fff直线', exitEdge: '#abc曲线50%' }, { title: '细节', prompt: '红色杯子，细节', entryEdge: '#abc曲线50%', exitEdge: '#fff直线' }];
const ecomText = JSON.stringify({ product: { name: '杯子', color: '红色', styleTone: '暖色' }, slides }), ecomData = { sliceCount: 2, mode: 'product', aspect: '3:4', modelId: 'fixed::image' };
const charText = JSON.stringify({ profile: { name: '小鱼', appearance: ['黑发'], outfit: ['红衣'], palette: ['#ff0000'], keywords: ['开朗'] }, prompts: { turnaround: '同一黑发红衣女孩的三视图', portrait: '同一黑发红衣女孩的立绘', expressions: '表情' } });
const charData = { deliverables: ['turnaround', 'portrait'], style: 'auto', lang: 'zh', modelId: 'fixed::image' };
function harness(kind, data, texts, options = {}) {
  let current = { ...data }, index = 0; const calls = [], writes = [], imgs = new Map();
  const ports = { texts, images: ['source'], assertCurrent() { if (options.changed) throw Error('原输入变化'); }, confirmedSelection: options.confirmedSelection, signal: new AbortController().signal,
    update(p) { current = { ...current, ...p }; writes.push(structuredClone(p)); },
    async generate(r) { calls.push(structuredClone(r)); index++; if (options.throwAt === index) throw Object.assign(Error(options.error ?? '模型拒绝'), { unknown: options.unknown }); if (options.empty) return { src: '', w: 400, h: 600 }; const out = { src: 'output-' + index, w: 400, h: 600, assetId: 'asset-' + index }; imgs.set(out.src, { w: out.w, h: out.h }); return out; },
    async edge(src, side) { return `${src}-${side}-edge`; },
    async stitch(paths) { const value = { src: 'stitched', w: 400, h: paths.length * 600 }; imgs.set(value.src, { w: value.w, h: value.h }); return value; },
  };
  return { ports, calls, writes, imgs, get current() { return current; } };
}
await test('三种descriptor均提供完整schema和中文校验', () => {
  for (const c of [api.storyboardCapability, api.ecomImageCapability, api.charCardCapability]) {
    assert.equal(c.multiStage, true); assert.equal(c.costClass, 'paid'); assert.equal(c.outputKind, 'image');
    for (const f of c.fields) assert(c.fieldSchema(f), `${c.kind}.${f}`);
    assert(c.purpose.length > 20); assert(c.requiredChecks.length >= 4); assert.equal(typeof c.execute, 'function');
    c.validate(c.kind === 'storyboard' ? storyData : c.kind === 'ecomImage' ? ecomData : charData);
    assert.throws(() => c.validate({ ...(c.kind === 'storyboard' ? storyData : c.kind === 'ecomImage' ? ecomData : charData), unsupported: true }), /参数|字段/u);
  }
  assert.throws(() => api.storyboardCapability.validate({ count: 1 }), /分镜/u);
  assert.throws(() => api.ecomImageCapability.validate({ sliceCount: 9 }), /切片/u);
  assert.throws(() => api.charCardCapability.validate({ deliverables: ['portrait', 'portrait'] }), /素材/u);
  assert.throws(() => api.charCardCapability.validate({ deliverables: ['unknown'] }), /素材/u);
  for (const c of [api.storyboardCapability, api.ecomImageCapability, api.charCardCapability]) {
    const base = c.kind === 'storyboard' ? storyData : c.kind === 'ecomImage' ? ecomData : charData;
    for (const aspect of ['0:0', '0:1', '1:0', '-1:1', '3/4', '999:1']) assert.throws(() => c.validate({ ...base, aspect }), /比例/u);
    for (const resolution of ['0K', 'broken', '1080p', '']) assert.throws(() => c.validate({ ...base, resolution }), /分辨率/u);
    for (const quality of ['?', '900', '', 'true']) assert.throws(() => c.validate({ ...base, quality }), /质量/u);
    assert.equal(c.maxChecks, 256);
  }
});
await test('分镜解析保持正文数量、时间、对白，拒绝静默补镜删镜', () => {
  const p = api.prepareAgentNativeStages('storyboard', storyData, [storyText]); assert.deepEqual(p.shots.map(({ img, ...s }) => s), shots);
  assert.throws(() => api.prepareAgentNativeStages('storyboard', { ...storyData, count: 3 }, [storyText]), /数量/u);
  assert.throws(() => api.prepareAgentNativeStages('storyboard', storyData, [JSON.stringify({ shots: [shots[0], { time: '5-10秒' }] })]), /提示词/u);
  const raw = { content: [{ 时段: '0-5秒', 机位: '近景', 空间: '门前', 动作: '猫推门', 连续性: '右手开门' }, { 时段: '5-10秒', 机位: '中景', 空间: '室内', 动作: '猫坐下', 连续性: '门在左后' }] };
  const rendered = '# 分镜\n\n' + raw.content.map((s, i) => `${i + 1}. ` + Object.entries(s).map(([k, v]) => `${k}：${v}`).join('\n')).join('\n\n');
  for (const text of [JSON.stringify(raw), rendered]) { const prepared = api.prepareAgentNativeStages('storyboard', storyData, [text]); assert.equal(prepared.shots.length, 2); assert.match(prepared.shots[1].prompt, /门在左后/u); }
});
await test('电商规划复用原接缝字段但拒绝矛盾边界与裁掉多余切片', () => {
  const p = api.prepareAgentNativeStages('ecomImage', ecomData, [ecomText]); assert.equal(p.slides.length, 2); assert.equal(p.slides[1].entryEdge, p.slides[0].exitEdge);
  const broken = JSON.parse(ecomText); broken.slides[1].entryEdge = '冲突'; assert.throws(() => api.prepareAgentNativeStages('ecomImage', ecomData, [JSON.stringify(broken)]), /接缝/u);
  assert.throws(() => api.prepareAgentNativeStages('ecomImage', { ...ecomData, sliceCount: 3 }, [ecomText]), /数量/u);
  const tooMany = JSON.parse(ecomText); tooMany.slides = Array.from({ length: 9 }, () => ({ ...slides[0], entryEdge: 'same', exitEdge: 'same' })); assert.throws(() => api.prepareAgentNativeStages('ecomImage', { sliceCount: 8 }, [JSON.stringify(tooMany)]), /数量|切片/u);
});
await test('分镜每镜逐次生成并有图，固定提示词与引用顺序', async () => {
  const h = harness('storyboard', storyData, [storyText]), out = await api.runAgentNativeStages('storyboard', storyData, h.ports);
  assert.equal(h.calls.length, 2); assert.equal(out.outputs.length, 2); assert.deepEqual(h.current.shots.map(s => s.img), ['output-1', 'output-2']); assert.equal(out.facts.kind, 'storyboard');
  assert.match(h.calls[0].prompt, /第一镜/u); assert.match(h.calls[0].prompt, /你好/u); assert.deepEqual(h.calls[1].refs, ['source', 'output-1']);
  const fresh = await api.inspectAgentNativeStages('storyboard', h.current, { texts: [storyText], readImage: async src => h.imgs.get(src) }); assert(fresh.multiStepFacts.countPassed); assert(fresh.multiStepFacts.sourcePassed);
  const checks = api.storyboardCapability.outputChecks(h.current, { ...fresh, width: 400, height: 600, outputIndex: 0 }); assert(checks.every(c => c.passed));
  const swapped = JSON.stringify({ shots: [{ ...shots[0], prompt: '被换过的另一稿' }, shots[1]] }); const bad = await api.inspectAgentNativeStages('storyboard', h.current, { texts: [swapped], readImage: async src => h.imgs.get(src) }); assert.equal(bad.multiStepFacts.sourcePassed, false);
});
await test('电商顺序使用接缝裁条，最终长图尺寸符合原拼接算法', async () => {
  const h = harness('ecomImage', ecomData, [ecomText]), out = await api.runAgentNativeStages('ecomImage', ecomData, h.ports);
  assert.equal(h.calls.length, 2); assert.equal(out.outputs.length, 3); assert.equal(h.current.result, 'stitched'); assert.equal(h.current.slides[1].img, 'output-2');
  assert(h.calls[1].refs.includes('output-1-bottom-edge')); assert(h.calls[1].refs.includes('source')); assert.match(h.calls[1].prompt, /顶部入画边界|裁条|6%/u);
  const fresh = await api.inspectAgentNativeStages('ecomImage', h.current, { texts: [ecomText], readImage: async src => h.imgs.get(src) }); assert.equal(fresh.multiStepFacts.stitchedPassed, true); assert.equal(fresh.multiStepFacts.continuityPassed, true);
  const checks = api.ecomImageCapability.outputChecks(h.current, { ...fresh, width: 400, height: 1200, outputIndex: 2 }); assert(checks.every(c => c.passed));
  h.imgs.set('stitched', { w: 400, h: 1199 }); const bad = await api.inspectAgentNativeStages('ecomImage', h.current, { texts: [ecomText], readImage: async src => h.imgs.get(src) }); assert.equal(bad.multiStepFacts.stitchedPassed, false);
});
await test('角色卡等待素材确认，按实际勾选生成且保留外貌锚点', async () => {
  const h = harness('charCard', charData, [charText]); await assert.rejects(api.runAgentNativeStages('charCard', charData, h.ports), /确认/u); assert.equal(h.calls.length, 0);
  const good = harness('charCard', charData, [charText], { confirmedSelection: ['turnaround', 'portrait'] }), out = await api.runAgentNativeStages('charCard', charData, good.ports);
  assert.equal(good.calls.length, 2); assert.equal(out.outputs.length, 2); assert.deepEqual(Object.keys(good.current.results), ['turnaround', 'portrait']); assert.match(good.calls[0].prompt, /黑发|红衣/u); assert.match(good.calls[1].prompt, /完整全身/u);
  const fresh = await api.inspectAgentNativeStages('charCard', good.current, { texts: [charText], readImage: async src => good.imgs.get(src) }); assert.equal(fresh.multiStepFacts.selectionPassed, true);
  const changed = { ...good.current, deliverables: ['portrait'] }, bad = await api.inspectAgentNativeStages('charCard', changed, { texts: [charText], readImage: async src => good.imgs.get(src) }); assert.equal(bad.multiStepFacts.selectionPassed, false);
  const brokenProfile = JSON.parse(charText); brokenProfile.profile.palette = '不允许把色卡字符串交给界面'; assert.throws(() => api.prepareAgentNativeStages('charCard', charData, [JSON.stringify(brokenProfile)]), /列表/u);
});
await test('三种能力模型拒绝/失败都停止，不继续后续收费步骤', async () => {
  for (const [kind, data, text] of [['storyboard', storyData, storyText], ['ecomImage', ecomData, ecomText], ['charCard', charData, charText]]) {
    const h = harness(kind, data, [text], { throwAt: 2, confirmedSelection: charData.deliverables }); await assert.rejects(api.runAgentNativeStages(kind, data, h.ports), /模型拒绝/u); assert.equal(h.calls.length, 2); assert(!h.writes.some(p => p.productionReady === true));
    if (kind === 'storyboard') assert.equal(h.current.shots[0].img, 'output-1'); else if (kind === 'ecomImage') assert.equal(h.current.slides[0].img, 'output-1'); else assert.deepEqual(h.current.results.turnaround, ['output-1']);
  }
});
await test('三种能力拒绝坏输出与缺图，不报告完成', async () => {
  for (const [kind, data, text] of [['storyboard', storyData, storyText], ['ecomImage', ecomData, ecomText], ['charCard', charData, charText]]) {
    const h = harness(kind, data, [text], { empty: true, confirmedSelection: charData.deliverables }); await assert.rejects(api.runAgentNativeStages(kind, data, h.ports), /图片|输出/u); assert.equal(h.calls.length, 1); assert(!h.writes.some(p => p.productionReady === true));
  }
});
await test('未知费用与已提交未知均由统一端口拒绝，不自行重投', async () => {
  for (const [kind, data, text] of [['storyboard', storyData, storyText], ['ecomImage', ecomData, ecomText], ['charCard', charData, charText]]) for (const error of ['费用未知，需明确授权', '已提交未知结果，禁止重投']) {
    const h = harness(kind, data, [text], { throwAt: 1, error, confirmedSelection: charData.deliverables, unknown: true }); await assert.rejects(api.runAgentNativeStages(kind, data, h.ports), new RegExp(error)); assert.equal(h.calls.length, 1);
  }
});
await test('输入改变和素材选择改变在付费前被拒绝', async () => {
  const h = harness('storyboard', storyData, [storyText], { changed: true }); await assert.rejects(api.runAgentNativeStages('storyboard', storyData, h.ports), /输入变化/u); assert.equal(h.calls.length, 0);
  const c = harness('charCard', charData, [charText], { confirmedSelection: ['portrait'] }); await assert.rejects(api.runAgentNativeStages('charCard', charData, c.ports), /确认|勾选/u); assert.equal(c.calls.length, 0);
});
await test('参考图容量在首笔生成前验证，受限模型仍保留产品与接缝', async () => {
  const rejected = harness('ecomImage', ecomData, [ecomText]); rejected.ports.maxReferences = 1;
  await assert.rejects(api.runAgentNativeStages('ecomImage', ecomData, rejected.ports), /参考/u); assert.equal(rejected.calls.length, 0);
  const narrow = harness('ecomImage', ecomData, [ecomText]); narrow.ports.maxReferences = 2;
  await api.runAgentNativeStages('ecomImage', ecomData, narrow.ports); assert.deepEqual(narrow.calls[1].refs, ['output-1-bottom-edge', 'source']);
  assert.equal(JSON.stringify(narrow.current.multiStepFacts).includes('底部裁条'), false); assert.equal(JSON.stringify(narrow.current.multiStepFacts).includes('data:'), false);
  const fresh = await api.inspectAgentNativeStages('ecomImage', narrow.current, { texts: [ecomText], readImage: async src => narrow.imgs.get(src) }); assert.equal(fresh.multiStepFacts.continuityPassed, true);
  const altered = structuredClone(narrow.current); altered.multiStepFacts.continuityRequests[1].promptSha256 = 'spoof';
  const bad = await api.inspectAgentNativeStages('ecomImage', altered, { texts: [ecomText], readImage: async src => narrow.imgs.get(src) }); assert.equal(bad.multiStepFacts.continuityPassed, false);
});
assert.equal(remoteCalls, 0); const result = { passed: cases.filter(c => c.passed).length, failed: cases.filter(c => !c.passed).length, remoteCalls, cases }; await fs.writeFile(path.join(evidence, 'summary.json'), JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify({ passed: result.passed, failed: result.failed, remoteCalls })); if (result.failed) process.exitCode = 1;
