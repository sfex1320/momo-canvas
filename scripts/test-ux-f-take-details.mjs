import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), ts = require('typescript');
const { transform } = createRequire(require.resolve('vite/package.json'))('esbuild');
const { renderToStaticMarkup } = require('react-dom/server');
const React = require('react');
const source = readFileSync('src/modules/studio/h3/H3Station.tsx', 'utf8');
const tree = ts.createSourceFile('h3.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let component, precheckArrow, notice;
const visit = node => {
  if (ts.isFunctionDeclaration(node) && node.name?.getText(tree) === 'TakeRequestDetails') component = node.getText(tree);
  if (ts.isFunctionDeclaration(node) && node.name?.getText(tree) === 'notifyPrecheck') notice = node.getText(tree);
  if (ts.isVariableDeclaration(node) && node.name.getText(tree) === 'runWithPrecheck') precheckArrow = node.initializer.getText(tree);
  ts.forEachChild(node, visit);
};
visit(tree);
assert.ok(component, '选中版本须显示本次请求实际规格与参考快照');
const compiled = (await transform(component + '\nexports.Component = TakeRequestDetails;', { loader: 'tsx', jsx: 'automatic', format: 'cjs' })).code;
const module = { exports: {} };
new Function('exports', 'require', compiled)(module.exports, require);
const render = take => renderToStaticMarkup(React.createElement(module.exports.Component, {
  take, assets: [{ id: 'person', name: '人物甲' }, { id: 'relay', name: '桥接帧' }, { id: 'motion', name: '上一段动作' }],
}));
const html = render({
  id: 'take', requestedVideoSpec: { fps: 24, durationSec: 15, resolution: { label: '768p' } },
  appliedVideoSpec: { durationSec: 15 },
  videoSpecAdjustments: [{ field: 'fps', applied: null, reason: '模板没有帧率入口' }, { field: 'resolution', applied: null, reason: '模板没有分辨率入口' }],
  paramSnapshot: { __referenceWarnings: ['首帧未投喂；模板没有首帧入口'] },
  slotSnapshot: [{ semantic: 'referenceImage', assetIds: ['person'] }, { semantic: 'referenceVideo', assetIds: ['motion'] }, { semantic: 'referenceImage', assetIds: ['relay'], label: '上一段桥接帧' }],
});
for (const text of ['2 项未应用', '15 秒', '帧率未应用', '模板没有帧率入口', '首帧未投喂', 'Picture 1', '人物甲', 'Video 1', '上一段动作', 'Picture 2', '桥接帧']) assert.ok(html.includes(text), text);
assert.ok(!html.includes('24 fps'), '未应用的请求帧率不能显示为实际帧率');
assert.match(html, /<details/);
assert.ok(!html.includes('open='), '默认折叠');
const old = render({ id: 'old' });
assert.equal(old, '', '旧版本没有快照时保持原布局');
const missing = render({ id: 'missing', slotSnapshot: [{ semantic: 'firstFrame', assetIds: ['lost'] }] });
assert.ok(missing.includes('首帧') && missing.includes('素材已不在资产库'), '缺失旧资产如实说明');
assert.ok(notice && precheckArrow, '预检拦截应提供本地连接设置入口');
const precheckCode = (await transform(`${notice}\nconst runWithPrecheck = ${precheckArrow};\nexports.runWithPrecheck = runWithPrecheck;`, { loader: 'tsx', jsx: 'automatic', format: 'cjs' })).code;
const checkPrecheck = async (issues, blockedIds, expectedRuns, expectedAsks = 0) => {
  const messages = [], settings = [], asks = [], runs = [];
  const deps = {
    project: {}, errMsg: e => e.message,
    precheckBatch: async () => ({ issues, blockedSegIds: new Set(blockedIds), summary: '批量预检' }),
    collectBatchTasks: () => ['1','2','3'].map(id=>({segment:{id}})), setAsk: ask => asks.push(ask),
    useH3ValidatorSettings:{getState:()=>({init:async()=>{}})},
    validateBatchSegments:()=>({errors:[],warning:''}),skipInvalid:false,setBatchValidation:()=>{},
    useUi: { getState: () => ({ toast: (...args) => messages.push(args), openSettings: tab => settings.push(tab) }) },
  };
  const result = { exports: {} };
  new Function('exports', 'require', 'deps', `const { ${Object.keys(deps).join(',')} } = deps; ${precheckCode}`)(result.exports, require, deps);
  await result.exports.runWithPrecheck('missing', undefined, async () => runs.push(true));
  assert.equal(runs.length, expectedRuns);
  assert.equal(asks.length, expectedAsks);
  return { messages, settings };
};
const offline = await checkPrecheck([{ level: 'blocker', scope: 'project', message: 'ComfyUI 离线' }], ['1', '2', '3'], 0);
assert.equal(offline.messages.length, 1, '离线只提示批首一次');
assert.equal(offline.messages[0][2].label, '启动与连接设置');
offline.messages[0][2].run();
assert.deepEqual(offline.settings, ['comfy']);
const other = await checkPrecheck([{ level: 'blocker', scope: 'project', message: '时长不合法' }], ['1', '2', '3'], 0);
assert.equal(other.messages[0][2], undefined, '普通错误不附 ComfyUI 设置');
const recipe = await checkPrecheck([{ level: 'blocker', scope: 'segment', segmentId: '1', message: '没有可用配方，请到生成配方管理新建' }], ['1', '2', '3'], 0);
assert.match(recipe.messages[0][0], /请到生成配方管理新建/, '补缺全被拦时也应展示具体修复指引');
const warnings = await checkPrecheck([{ level: 'warn', scope: 'segment', message: '首帧未投喂' }, { level: 'warn', scope: 'segment', message: '参考超量' }], [], 1);
assert.equal(warnings.messages.length, 1);
assert.equal(warnings.messages[0][1], 'info');
assert.match(warnings.messages[0][0], /首帧未投喂.*另有 1 项/);
const billing = await checkPrecheck([{ level: 'warn', scope: 'project', message: '远程计费接口' }], [], 0, 1);
assert.equal(billing.messages.length, 0, '远程计费维持原确认流程');
console.log('通过：实际规格、未应用原因、参考编号、旧版本兼容、离线批首设置入口、汇总警告与原计费确认。');
