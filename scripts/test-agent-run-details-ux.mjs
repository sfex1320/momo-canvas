import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// 使用今天的三条真实记录；只替换执行边界，不生成历史画布或交付证明。
const root = process.cwd().replaceAll('\\', '/');
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/stk4-ux');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk4-ux/details-ux');
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
await mkdir(cache, { recursive: true });
await mkdir(evidence, { recursive: true });
const require = createRequire(root + '/package.json');
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const fixturePath = resolve('work/build-cache/stk-fixtures/real-runs-today.json');
const fixtureText = await readFile(fixturePath, 'utf8');
const realRuns = JSON.parse(fixtureText);
assert(Array.isArray(realRuns) && realRuns.length === 3, '必须使用今天完整的三条真实记录');
assert(realRuns.some(r => r.goalSupervisor?.phase === 'completed'), '真实记录必须包含已完成任务');
assert(realRuns.some(r => r.goalSupervisor?.phase === 'stopped' && /negative_prompt/u.test([
  r.error, ...r.events.map(event => event.message), ...r.tasks.flatMap(task => [task.error, ...task.attempts.map(attempt => attempt.error)]),
].filter(Boolean).join('\n'))), '真实记录必须包含服务商拒绝 negative_prompt 的暂停任务');

const host = globalThis.__detailsUx = { runs: [], board: {}, buttons: [], calls: [], copied: [], assistantRunning: false, supervisionRunning: false };
const reject = name => `export const ${name}=async()=>{throw Error('本展示测试禁止执行：${name}');};`;
const stubs = {
  // 任务记录展示保留真实PSD卡片；点击导出涉及保存，不属于本专项授权。
  psd: ['inspectAgentPsdExport', 'executeAgentPsdExport', 'reviewAgentPsdExport', 'exportCanvasPsd'].map(reject).join('\n'),
  board: `const h=globalThis.__detailsUx;export const useBoard=Object.assign(f=>f(h.board),{getState:()=>h.board,subscribe:()=>()=>{}});export const flushBoards=()=>{throw Error('详细记录展示测试禁止PSD画布保存');};`,
  agent: `const h=globalThis.__detailsUx;const state=()=>({running:h.assistantRunning,conversationId:h.runs[0]?.conversationId});export const useAgent=Object.assign(f=>f(state()),{getState:state,subscribe:()=>()=>{}});`,
  runs: `const h=globalThis.__detailsUx;const state=()=>({runs:h.runs,loaded:true});export const useAgentRuns=Object.assign(f=>f(state()),{getState:state});export const getAgentRun=id=>h.runs.find(r=>r.id===id);export const loadAgentRuns=async()=>{};`,
  archives: `export const useAgentRunArchives=f=>f({counts:{},runBoards:{}});`,
  runtime: ['allowAgentUnknownCost', 'answerAgentGoal', 'recoverAgentCodexTask', 'retryAgentGoalPlanning', 'decideAgentRunCallLimit'].map(reject).join('\n')
    + `export const stopAgentRun=async id=>{globalThis.__detailsUx.calls.push({kind:'stop',id});};`,
  bridge: ['materializeAgentCanvasRun', 'executeAgentCanvasRun'].map(reject).join('\n'),
  supervisor: ['answerAgentPersistentGoal', 'continueAgentGoalSupervision', 'resumeAgentPersistentGoal'].map(reject).join('\n')
    + `export const isAgentGoalSupervisionRunning=()=>globalThis.__detailsUx.supervisionRunning;`,
  resume: `export const agentGoalHasPendingReceipt=()=>false;export const agentKnownGoalResumeBlockReason=()=>'';`,
  models: `export const safeAgentText=(text,max)=>String(text).slice(0,max);`,
  design: `export const agentDesignDeliveryPending=()=>false;`,
  delivery: reject('renderAgentDesignDeliveries'),
  codex: reject('codexOriginalTasks'),
  flow: `export const useReactFlow=()=>({fitView:()=>{throw Error('未授权定位操作');}});`,
  media: `export const AgentRunMedia=()=>null;`,
  jsx: `import * as real from 'react/jsx-runtime';const wrap=f=>(type,props,key)=>{if(type==='button')globalThis.__detailsUx.buttons.push(props);return f(type,props,key)};export const jsx=wrap(real.jsx),jsxs=wrap(real.jsxs),Fragment=real.Fragment;`,
};
const routes = {
  '/agentRuntime/psdExportHost': 'psd',
  '/stores/boardStore': 'board', '/stores/agentStore': 'agent', '/agentRuntime/store': 'runs',
  '/agentRuntime/boardLedger': 'archives', '/agentRuntime/runtime': 'runtime', '/agentRuntime/canvasBridge': 'bridge',
  '/agentRuntime/goalSupervisorHost': 'supervisor', '/agentRuntime/goalResume': 'resume', '/agentRuntime/models': 'models',
  '/agentRuntime/designVariantRework': 'design', '/agentRuntime/designDelivery': 'delivery', '/core/codexBridge': 'codex',
  '/AgentRunMedia': 'media',
};
const pending = {
  assetReplacement: 'hasPendingAgentAssetReplacement', inputRebind: 'hasPendingAgentInputRebind',
  seedUpdate: 'hasPendingAgentSeedUpdate', imageSizeUpdate: 'hasPendingAgentImageSizeUpdate',
  videoDurationUpdate: 'hasPendingAgentVideoDurationUpdate', groupInputs: 'hasPendingAgentGroupInput',
};
globalThis.fetch = () => { throw Error('本展示测试禁止网络'); };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async text => { host.copied.push(text); } } } });
const bundled = await build({
  stdin: { contents: `export {AgentRunFeed} from '${root}/src/modules/agent/AgentRunFeed.tsx';export {deriveAgentRunPresentation} from '${root}/src/modules/agent/agentRunPresentation.ts';export {agentQualityReportText} from '${root}/src/core/agentRuntime/qualityReportText.ts';export {agentDetailMessage} from '${root}/src/modules/agent/agentRunDetailModel.ts';`, resolveDir: root },
  bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', loader: { '.md': 'text' }, logLevel: 'error',
  external: ['react', 'react/jsx-runtime'],
  plugins: [{ name: '仅隔离执行边界', setup(b) {
    b.onResolve({ filter: /.*/ }, a => {
      const value = a.path.replaceAll('\\', '/').replace(/\.(?:tsx?|jsx?)$/u, '');
      if (value === 'react/jsx-runtime' && a.namespace !== 'details-stub') return { path: 'jsx', namespace: 'details-stub' };
      if (value === '@xyflow/react') return { path: 'flow', namespace: 'details-stub' };
      if (value.endsWith('.css')) return { path: value, namespace: 'details-css' };
      for (const [suffix, name] of Object.entries(routes)) if (value.endsWith(suffix)) return { path: name, namespace: 'details-stub' };
      for (const [file, name] of Object.entries(pending)) if (value.endsWith('/agentRuntime/' + file)) return { path: name, namespace: 'details-pending' };
    });
    b.onLoad({ filter: /.*/, namespace: 'details-stub' }, a => ({ contents: stubs[a.path], loader: 'tsx', resolveDir: root }));
    b.onLoad({ filter: /.*/, namespace: 'details-pending' }, a => ({ contents: `export const ${a.path}=()=>false;`, loader: 'ts' }));
    b.onLoad({ filter: /.*/, namespace: 'details-css' }, () => ({ contents: '', loader: 'js' }));
  } }],
});
const module = { exports: {} };
new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(module, module.exports, require);
const api = module.exports;

// SSR HTML 解析只读原生标签/文本，不依赖浏览器、额外包或 regex 截断嵌套 details。
const decode = text => text.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/giu, (all, dec, hex, name) => {
  if (dec || hex) return String.fromCodePoint(parseInt(dec ?? hex, dec ? 10 : 16));
  return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' })[name] ?? all;
});
function parse(html) {
  const document = { tag: 'document', attrs: {}, children: [] }, stack = [document];
  for (const token of html.match(/<[^>]*>|[^<]+/gu) ?? []) {
    if (token.startsWith('<!--') || /^<!/u.test(token)) continue;
    if (token.startsWith('</')) { stack.pop(); continue; }
    if (!token.startsWith('<')) { stack.at(-1).children.push(decode(token)); continue; }
    const name = /^<([\w-]+)/u.exec(token)?.[1];
    assert(name, '无法解析 SSR 原生标签');
    const attrs = {};
    for (const match of token.slice(name.length + 1, -1).matchAll(/([^\s=/>]+)(?:="([^"]*)")?/gu)) attrs[match[1]] = decode(match[2] ?? '');
    const element = { tag: name, attrs, children: [], parent: stack.at(-1) };
    stack.at(-1).children.push(element);
    if (!['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'].includes(name) && !token.endsWith('/>')) stack.push(element);
  }
  assert.equal(stack.length, 1, 'SSR 标签必须闭合');
  return document;
}
const hasClass = (node, value) => node.attrs?.class?.split(/\s/u).includes(value);
const descendants = (node, predicate) => node.children.flatMap(child => typeof child === 'string' ? [] : [...(predicate(child) ? [child] : []), ...descendants(child, predicate)]);
const classNodes = (node, name) => descendants(node, item => hasClass(item, name));
const text = (node, omit = () => false) => typeof node === 'string' ? node : omit(node) ? '' : node.children.map(child => text(child, omit)).join('');
const summary = node => node.children.find(child => typeof child !== 'string' && child.tag === 'summary');
const buttonText = props => decode(renderToStaticMarkup(React.createElement(React.Fragment, null, props.children))).replace(/<[^>]*>/gu, '').trim();
function render(run, assistantRunning = false) {
  host.runs = [run]; host.assistantRunning = assistantRunning; host.buttons = [];
  host.board = { activeId: run.boardId, nodes: [], onNodesChange: () => { throw Error('本测试不允许改动真实画布'); } };
  return parse(renderToStaticMarkup(React.createElement(api.AgentRunFeed, { runId: run.id })));
}
const tests = [];
async function test(name, fn) {
  try { await fn(); tests.push({ name, passed: true }); }
  catch (error) { tests.push({ name, passed: false, error: String(error.stack ?? error) }); }
}
const blacklist = /持久化|意图|候选|回执|账本|封存|指纹|revision|\brun\b|总控|programFacts|UNVERIFIED|attempt|调度|派生|宿主|签名|原内容审核|定位现有/iu;
const statusLabels = /✓|⚠|✗|通过|无法自动确认|未通过/u;
await test('检查说明拼接不出现「。；」：真实记录原句整理后保留文字', () => {
  const raw = fixtureText.match(/[^"]{0,40}无法核实两张场景不同。；[^"]{0,40}/u)?.[0];
  assert(raw, '真实夹具应含调试实例上看到的「。；」原句');
  const shown = api.agentDetailMessage([raw, '补充第二张已采用插图供核对。'].join('；'));
  assert(!/。\s*；|；\s*。|。。/u.test(shown), '重复标点未整理：' + shown);
  assert(shown.includes('无法核实两张场景不同；') && shown.endsWith('补充第二张已采用插图供核对。'), '整理只改标点：' + shown);
});
for (const original of realRuns) {
  const label = original.id;
  await test(`${label}：四层、逐步与逐条要求完整对应`, () => {
    const run = structuredClone(original), before = JSON.stringify(run), dom = render(run);
    const details = classNodes(dom, 'ag-run-details')[0]; assert(details, '缺详细记录入口');
    const technical = classNodes(details, 'ag-run-technical'); assert.equal(technical.length, 1, '技术记录必须单独成层');
    assert.equal(technical[0].tag, 'details'); assert(!('open' in technical[0].attrs), '技术记录默认折叠');
    for (const title of ['做了什么', '检查结果', '用量', '技术记录']) assert(text(details).includes(title), '缺层级：' + title);
    const firstLayer = text(details, node => hasClass(node, 'ag-run-technical') || hasClass(node, 'ag-run-prompt') || node.tag === 'details' && /给模型的要求/u.test(text(summary(node) ?? '')));
    assert(!blacklist.test(firstLayer), '普通层泄漏内部用语：' + firstLayer.match(blacklist)?.[0]);
    assert(!firstLayer.includes('{"model":'), '普通层不得显示提交参数 JSON');
    const rows = classNodes(details, 'ag-run-step');
    assert.equal(rows.length, original.tasks.length, '做了什么应保留每一步，不把失败/未执行步漏掉');
    assert.deepEqual(rows.map(row => row.attrs['data-task-id']).sort(), original.tasks.map(t => t.id).sort(), '每一步必须一一对应真实任务');
    const startTimes = new Map(original.tasks.map(task => [task.id, task.attempts[0]?.startedAt ?? task.acceptedStaticText?.acceptedAt ?? original.events.find(event => event.type === 'scheduler' && event.taskId === task.id)?.at ?? Infinity]));
    const actualTimes = rows.map(row => startTimes.get(row.attrs['data-task-id']));
    for (let index = 1; index < actualTimes.length; index++) assert(actualTimes[index - 1] <= actualTimes[index], '步骤必须依照记录的真实开始时间排序');
    const checks = classNodes(details, 'ag-run-check');
    assert.equal(checks.length, original.goalSupervisor.deliverables.length, '检查结果必须覆盖每条交付要求');
    assert.deepEqual(checks.map(row => row.attrs['data-requirement-id']), original.goalSupervisor.deliverables.map(d => d.id), '不得合并、漏掉或改绑交付要求');
    assert(checks.every(row => statusLabels.test(text(row))), '每条要求必须有可读检查状态');
    assert(!/。\s*；|；\s*。|。。/u.test(text(details, node => hasClass(node, 'ag-run-technical'))), '普通层说明不得出现「。；」等重复标点');
    assert.equal(JSON.stringify(run), before, '展示投影不得写入真实任务记录');
  });
  await test(`${label}：原报告、事件、JSON、停止原文在技术层且可完整复制`, async () => {
    const run = structuredClone(original), dom = render(run), technical = classNodes(dom, 'ag-run-technical')[0];
    assert(technical, '缺技术记录');
    const raw = text(technical);
    assert(raw.includes('排查问题时使用'));
    assert(raw.includes(api.agentQualityReportText(run)), '必须完整保留原质量报告全文');
    assert(raw.includes(run.goal), '必须保留原任务长句');
    for (const event of run.events) assert(raw.includes(event.technicalMessage ?? event.message), '原事件丢失：' + event.id);
    for (const task of run.tasks) for (const attempt of task.attempts) for (const request of attempt.imageRequests ?? []) if (request.sentParameters) assert(raw.includes(JSON.stringify(request.sentParameters)), '实际提交参数必须逐项保留 JSON');
    for (const row of run.goalSupervisor.deliverables) assert(raw.includes(row.id), '技术层缺交付要求编号');
    if (run.goalSupervisor.stopReason) assert(raw.includes(run.goalSupervisor.stopReason), '停止原因不得只保留改写版本');
    assert(raw.includes('总控') && raw.includes(String(run.goalSupervisor.round)), '技术层缺处理轮数');
    const button = host.buttons.find(props => /复制/u.test(buttonText(props)) && /技术|记录|全文|复制/u.test(props['aria-label'] ?? buttonText(props)));
    assert(button, '技术记录缺复制按钮');
    const count = host.copied.length; await button.onClick();
    assert.equal(host.copied.length, count + 1, '复制按钮必须写入全文');
    const copied = host.copied.at(-1);
    assert(copied.includes(api.agentQualityReportText(run)) && copied.includes(run.goal));
    for (const event of run.events) assert(copied.includes(event.technicalMessage ?? event.message), '复制内容缺原事件');
    if (run.goalSupervisor.stopReason) assert(copied.includes(run.goalSupervisor.stopReason));
  });
  await test(`${label}：中文参数、实际模型、用时和原要求可阅读`, () => {
    const run = structuredClone(original), details = classNodes(render(run), 'ag-run-details')[0];
    assert(details);
    const steps = classNodes(details, 'ag-run-step'); assert.equal(steps.length, run.tasks.length);
    for (const task of run.tasks) {
      const row = steps.find(row => row.attrs['data-task-id'] === task.id); assert(row, '缺实际任务步骤：' + task.id); const value = text(row);
      const attempts = task.attempts.filter(a => a.startedAt !== undefined && a.finishedAt !== undefined);
      if (attempts.length) assert(/秒|分|\d+:\d{2}/u.test(value), '缺真实用时：' + task.id);
      const model = task.attempts.at(-1)?.model;
      if (model) for (const part of model.split(' · ').filter(part => part !== '本机桥接')) assert(value.includes(part), '缺实际所用服务商/型号：' + task.id);
      const sent = task.attempts.flatMap(a => a.imageRequests ?? []).filter(request => request.sentParameters);
      if (sent.some(request => request.sentParameters.quality === 'low')) assert(/画质\s*低/u.test(value), '画质参数必须显示中文标签');
      if (sent.some(request => request.sentParameters.size === '1024x1024')) assert(value.includes('1024×1024'), '尺寸应显示乘号');
      if (sent.some(request => String(request.sentParameters.n) === '1')) assert(/1\s*张/u.test(value), '应显示实际请求张数');
      if (task.kind === 'llmText' && typeof task.data.custom === 'string') {
        const prompts = descendants(row, n => n.tag === 'details' && text(summary(n) ?? '').includes('给模型的要求'));
        assert(prompts.some(prompt => text(prompt).includes(task.data.custom)), '正文任务必须可展开原始 custom 要求');
      }
    }
    const usage = descendants(details, node => ['section', 'details'].includes(node.tag) && (text(summary(node) ?? '').startsWith('用量') || node.attrs['aria-label'] === '用量'))[0];
    assert(usage, '用量应有明确分区');
    const usageText = text(usage);
    assert(usageText.includes(String(run.limits.maxCalls)) && usageText.includes(String(run.limits.maxCost)), '缺调用/费用上限');
    assert(/未知|无法估算|未计价|待确认|费用不详|未确认/u.test(usageText), '存在未计价模型时不得把未知费用冒充零费用');
  });
}

await test('完成总结包含全部真实交付物，包含两张插图', () => {
  const run = structuredClone(realRuns.find(r => r.goalSupervisor.phase === 'completed'));
  const dom = render(run), message = text(classNodes(dom, 'ag-run-user-status')[0]);
  const view = api.deriveAgentRunPresentation(run, { boardId: run.boardId, nodes: [] });
  const outputs = view.results.filter(result => result.kind !== 'section' && result.overview !== false);
  assert(outputs.length > 3, '真实案例必须能检测只保留前三项的旧缺陷');
  for (const result of outputs) assert(message.includes(result.title), '完成总结漏掉成果：' + result.title);
  const media = outputs.filter(result => result.kind === 'media');
  assert.equal(media.length, 2); assert(media.every(result => message.includes(result.title)));
  assert(!blacklist.test(message), '完成总结不应显示内部术语');
});

await test('成果审核只显示简短可读状态，定位按钮不重复内部说明', () => {
  const run = structuredClone(realRuns.find(r => r.goalSupervisor.phase === 'completed')), dom = render(run);
  const cards = classNodes(dom, 'ag-run-result'); assert(cards.length >= 5);
  for (const card of cards) {
    const value = text(card, node => hasClass(node, 'ag-run-reading'));
    assert(/✓\s*已检查|⚠\s*待你确认/u.test(value), '每个成果必须有简短审核状态');
    assert(!blacklist.test(value), '成果卡泄漏内部说明：' + value.match(blacklist)?.[0]);
  }
});

await test('执行中及两轮处理之间都不闪现继续任务，真正停止才出现', () => {
  const completed = realRuns.find(r => r.goalSupervisor.phase === 'completed');
  const cases = [
    ['activeSince 与 ready', run => { run.status = 'ready'; run.activeSince = Date.now(); run.goalSupervisor.phase = 'ready'; }],
    ['总控正在检查', run => { run.status = 'ready'; run.goalSupervisor.phase = 'supervising'; }],
    ['总控正在执行', run => { run.status = 'paused'; run.goalSupervisor.phase = 'executing'; }],
    ['仍有步骤正在执行', run => { run.status = 'ready'; run.goalSupervisor.phase = 'ready'; run.tasks.at(-1).status = 'running'; }],
    ['任务执行态', run => { run.status = 'running'; run.goalSupervisor.phase = 'ready'; }],
  ];
  for (const [name, mutate] of cases) {
    const run = structuredClone(completed); mutate(run); render(run);
    assert(!host.buttons.some(props => ['继续任务', '继续交付'].includes(buttonText(props))), '执行期间出现继续按钮：' + name);
  }
  const betweenRounds = structuredClone(completed); betweenRounds.status = 'ready'; betweenRounds.goalSupervisor.phase = 'ready';
  host.supervisionRunning = true; render(betweenRounds);
  assert(!host.buttons.some(props => ['继续任务', '继续交付'].includes(buttonText(props))), '真实监督执行器仍在运行的两轮之间不得出现继续按钮');
  host.supervisionRunning = false;
  const stopped = structuredClone(completed); stopped.status = 'paused'; stopped.goalSupervisor.phase = 'stopped'; delete stopped.activeSince;
  render(stopped);
  assert(host.buttons.some(props => buttonText(props) === '继续任务'), '真正停下且满足条件时仍须提供原继续动作');
});

await test('规划显示预计时间、已用时且可停止，不启动模型', async () => {
  const run = structuredClone(realRuns[0]); run.status = 'planning'; run.createdAt = Date.now() - 65000;
  run.goalSupervisor.phase = 'planning'; run.goalSupervisor.createdAt = run.createdAt;
  run.tasks = []; run.events = [];
  const dom = render(run), value = text(dom);
  assert(/正在规划（通常 1[–—-]4 分钟）\s*·\s*已用\s*\d{2,}:\d{2}/u.test(value), '规划阶段须有明确预计时间及实时已用时间');
  const stop = host.buttons.find(props => buttonText(props) === '停止任务'); assert(stop && !stop.disabled);
  await stop.onClick(); assert.deepEqual(host.calls.at(-1), { kind: 'stop', id: run.id });
  assert(!host.buttons.some(props => buttonText(props) === '继续任务'));
});

await test('真实夹具逐字保留且未调用执行、模型、网络', async () => {
  assert.equal(await readFile(fixturePath, 'utf8'), fixtureText);
  assert(host.calls.every(call => call.kind === 'stop'), '只允许受控测试规划停止动作');
});
const result = { scope: '真实三条运行记录的只读 SSR 展示；空画布不伪造历史节点与交付证明；内存状态变体用于复现按钮闪现', tests, pass: tests.filter(row => row.passed).length, fail: tests.filter(row => !row.passed).length, fixture: 'work/build-cache/stk-fixtures/real-runs-today.json', modelCalls: 0, networkRequests: 0 };
await writeFile(resolve(evidence, 'summary.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
if (result.fail) process.exitCode = 1;
