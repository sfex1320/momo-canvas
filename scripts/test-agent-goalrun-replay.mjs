// 用户真实记录的最小离线回放：生产规划循环、质量检查、调度器及总控；模型与文件元数据由桩提供。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
const root = process.cwd(), require = createRequire(import.meta.url), ts = require('typescript');
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const label = process.argv.find(a => a.startsWith('--label='))?.slice(8) ?? 'green';
assert(/^[a-z0-9_-]+$/.test(label));
const cache = path.resolve(process.env.TEMP ?? 'work/build-cache/p19-goalrun/replay');
const evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/goalrun/replay', label);
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(evidence, { recursive: true });
const fixtureBytes = await fs.readFile('scripts/fixtures/p19-goalrun.json');
const fixture = JSON.parse(fixtureBytes), rows = [], observations = {};
let networkRequests = 0;
const originalFetch = globalThis.fetch, originalImage = globalThis.Image;
globalThis.fetch = async () => { networkRequests++; throw Error('离线回放禁止网络及真实模型请求'); };
// 只隔离浏览器的图片元数据加载；尺寸计算与来源检查仍执行生产代码。
globalThis.Image = class { naturalWidth = fixture.source.width; naturalHeight = fixture.source.height; set src(value) { assert.equal(value, 'data:image/png;base64,b2ZmbGluZQ=='); queueMicrotask(() => this.onload?.()); } };
const evaluate = text => { const mod = { exports: {} }; new Function('module', 'exports', 'require', text)(mod, mod.exports, require); return mod.exports; };
const entries = ['plan', 'planningReceipts', 'planningPolicy', 'planningOutput', 'localExecutionScope', 'derivedTask', 'derivedQuality', 'scheduler', 'goalPlan', 'goalMediaScope', 'goalSupervisor', 'goalReadOutput', 'content', 'capabilityDemand', 'psdRequirement', 'goalSource'];
const built = await build({ stdin: { contents: entries.map(n => `export * from './src/core/agentRuntime/${n}';`).join('\n') + "\nexport {agentDerivedRequirements} from './src/core/agentRuntime/derivedCapabilities/index';export {agentFingerprint} from './src/core/agentRuntime/fingerprint';export {parseJsonLoose} from './src/core/utils';export * from './src/core/capability';", resolveDir: root }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent' });
const api = evaluate(built.outputFiles[0].text);
const runtimeText = await fs.readFile('src/core/agentRuntime/runtime.ts', 'utf8');
const source = ts.createSourceFile('runtime.ts', runtimeText, ts.ScriptTarget.Latest, true);
let statements;
const visit = node => {
  if (ts.isVariableStatement(node) && node.declarationList.declarations.some(d => ts.isIdentifier(d.name) && d.name.text === 'draft')) {
    const siblings = node.parent.statements, index = siblings?.indexOf(node);
    if (index >= 0 && ts.isForStatement(siblings[index + 1])) statements = [node, siblings[index + 1], siblings[index + 2]];
  }
  ts.forEachChild(node, visit);
};
visit(source); assert.equal(statements?.length, 3, '必须执行原 proposeAgentGoal 的实际有限规划循环');
const printer = ts.createPrinter(), loopBody = statements.map(n => printer.printNode(ts.EmitHint.Unspecified, n, source)).join('\n');
const names = ['withAgentPsdExportPlan','agentGoalUserText','options','retrySource','agentGoalCanvasTasks','agentPlanningRequestError','agentPlanningRejection','agentPlanningInterruption','agentCapabilityValidationHint','planningCapabilities','sourceImageSizes','isAgentDerivedKind','agentDerivedRequirements','readCanvasNodeOutput','assertAgentContentTaskScope','assertAgentLocalExecutionScopeLive','assertAgentLocalExecutionTasks','localExecutionScope','taskSchema','freezeAgentLocalExecutionTask','assertAgentLocalComfyPlanInputs','controller','textRouting','signature','agentModelsSignature','modelAdmission','assertPlanningAdmission','agentModelAdmission','planningIdentity','id','planningBoardId','planningRevision','planningDeadlineAt','getAgentRun','changeAgentRun','event','planningScopeKey','expectedPlanningScope','assertPlanContext','useBoard','useComfy','skillCatalog','SYSTEM','planningSkill','confirmedInstructions','messages','planningTimeoutMs','agentPlanJsonSchema','uid','agentFingerprint','appendAgentPlanningReceipt','finishAgentPlanningReceipt','chatStream','useAgentRuns','assertPlanningCurrent','parseJsonLoose','validateAgentPlanResources','validateAgentPlan','validateAgentFollowupQuestions','validateAgentContentPlan','run','answeredQuestions','freezeAgentModel','assertAgentTextRoutingTask','agentTextContract','limits','safeAgentText','card','context','assertAgentPlanningTerminal','assertAgentPlanningFinalOutput'];
// bundle 保留循环内实际动态 derivedPlanResources / derivedPlanContext，不能把资源检查替换成恒通过。
const loopBuild = await build({ stdin: { contents: `module.exports=async function execute(env){const {${names.join(',')}}=env;let unconfirmedPlanningCalls;${loopBody}\nreturn {draft,successfulReceiptId};}`, resolveDir: path.join(root, 'src/core/agentRuntime'), loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent' });
const executePlanning = evaluate(loopBuild.outputFiles[0].text);
const hostText = await fs.readFile('src/core/agentRuntime/goalSupervisorHost.ts', 'utf8');
const hostSource = ts.createSourceFile('goalSupervisorHost.ts', hostText, ts.ScriptTarget.Latest, true);
let executeToolNode;
const findTool = node => { if (ts.isPropertyAssignment(node) && node.name.getText(hostSource) === 'executeTool' && ts.isArrowFunction(node.initializer)) executeToolNode = node.initializer; ts.forEachChild(node, findTool); };
findTool(hostSource); assert(executeToolNode, '必须使用真实 Host 的 executeTool 入口');
const toolBody = executeToolNode.getText(hostSource);
const toolNames = ['current','assertAgentLocalExecutionToolArgs','assertAgentGoalContinuationDecision','layoutPreviews','agentGoalRunProhibitedKinds','assertAgentGoalReadOutputArgs','readAgentGoalTaskOutput','agentTaskNode','safeAgentText','allowedTools','requiresSemanticCanvasSections','executeCapability','useBoard'];
const hostToolBuild = await build({ stdin: { contents: `module.exports=function(env){const {${toolNames.join(',')}}=env;return ${toolBody};}`, loader: 'ts' }, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const createHostExecuteTool = evaluate(hostToolBuild.outputFiles[0].text);
const task = (id, kind, data, inputs = ['source']) => ({ id, kind, data, goal: id === 'upscale_4k' ? '免费本地放大到4K' : '同一原图转智能矢量', dependsOn: [], inputs, agent: 'production', skills: [] });
const plan = data => ({ summary: '本地放大和矢量', assumptions: ['4K 使用本地放大节点的 4k 档位'], questions: [], tasks: [task('upscale_4k', 'enhanceLocal', data), task('vector', 'vectorize', { preset: 'line-art' })] });
const check = async (name, fn) => { try { await fn(); rows.push({ name, status: 'PASS' }); console.log('PASS ' + name); } catch (error) { rows.push({ name, status: 'FAIL', error: error.stack }); console.error('FAIL ' + name + ': ' + error.stack); } };
let acceptedDraft, failedRun;
try {
  await check('真实规划循环拒绝 factor:1 后，同模型仅校正一次为 target:4k', async () => {
    let sequence = 0, run = { id: fixture.runId, boardId: 'board', revision: 1, planningCalls: 1, events: [], questions: [], goal: fixture.goal, contentPolicy: api.agentContentPolicy(fixture.goal), limits: { maxCalls: 12 } };
    const controller = new AbortController(), messages = [{ role: 'user', text: fixture.goal }], requests = [], cards = [], noop = () => {};
    const card = { id: 'offline-member', model: 'fixed-chat', protocol: 'codex' };
    const taskSchema = api.agentGoalFutureTaskSchema(run, [], ['source']);
    const env = { ...api, options: undefined, taskSchema, planningCapabilities:api.projectAgentCapabilityContext({originalGoal:fixture.goal,taskSchema}),sourceImageSizes:{source:{w:849,h:849}}, controller, textRouting: undefined, signature: 'models', agentModelsSignature: () => 'models', modelAdmission: undefined, assertPlanningAdmission: noop, agentModelAdmission: {}, planningIdentity: undefined, id: run.id, planningBoardId: run.boardId, planningRevision: 1, planningDeadlineAt: Date.now() + 60000, getAgentRun: () => run, changeAgentRun: async (_id, fn) => { run = fn(run); }, event: (type, message) => ({ id: 'event-' + ++sequence, at: Date.now(), type, message }), planningScopeKey: () => 'scope', expectedPlanningScope: 'scope', assertPlanContext: noop, useBoard: { getState: () => ({ activeId: 'board', nodes: [], edges: [] }) }, useComfy: { getState: () => ({ templates: [] }) }, skillCatalog: [], SYSTEM: '只输出JSON计划', planningSkill: undefined, confirmedInstructions: '', messages, planningTimeoutMs: 60000, uid: () => 'receipt-' + ++sequence, readCanvasNodeOutput: id => { assert.equal(id, 'source'); return { images: ['data:image/png;base64,b2ZmbGluZQ=='], videos: [], texts: [] }; }, chatStream: async (actualCard, actualMessages, options) => { cards.push(actualCard); requests.push({ messages: structuredClone(actualMessages), schema: options.jsonSchema }); return { text: JSON.stringify(plan(requests.length === 1 ? fixture.badEnhance : fixture.correctedEnhance)) }; }, useAgentRuns: { getState: () => ({ runs: [run] }) }, assertPlanningCurrent: noop, run, answeredQuestions: [], freezeAgentModel: t => t.data, assertAgentTextRoutingTask: noop, limits: run.limits, safeAgentText: (s, max) => String(s).slice(0, max), card, context: { snapshot: { signatures: { source: 'source-signature' } } } };
    const result = await executePlanning(env); acceptedDraft = result.draft;
    assert.equal(requests.length, 2); assert.equal(cards[0], card); assert.equal(cards[1], card);
    assert.deepEqual(run.planningReceipts.map(r => r.status), ['invalid', 'received']);
    assert.match(run.planningReceipts[0].error, /放大倍率必须大于\s*1/);
    assert.match(requests[1].messages.at(-1).text, /target[：:]?\s*["“]?4k/i);
    assert.deepEqual(result.draft.tasks[0].data, fixture.correctedEnhance);
    assert.equal(run.planningCalls, 2); assert.deepEqual(requests[0].schema, requests[1].schema);
    observations.planning = { model: `${card.id}::${card.model}`, calls: requests.length, receipts: run.planningReceipts.map(r => ({ status: r.status, error: r.error })), acceptedData: result.draft.tasks[0].data };
  });
  await check('历史 factor:1 的849×849产物进入真实质量检查和调度器，状态为 needs_review', async () => {
    const data = { ...fixture.badEnhance, status: 'done', result: 'offline-enhance.png', resultW: 849, resultH: 849, target: { longEdge: 849 }, productionReady: true, qualityGate: 'passed', report: fixture.badOutput.report };
    const quality = api.agentDerivedOutputChecks('enhanceLocal', data, { width: 849, height: 849, sourceWidth: 849, sourceHeight: 849 });
    assert(quality.some(q => !q.passed && /未放大：输出与原图同尺寸/.test(q.evidence)), '必须明确拒绝未放大的实际产物');
    let run = { schemaVersion: 1, id: fixture.runId, boardId: 'board', conversationId: 'conversation', goal: fixture.goal, revision: 1, status: 'ready', mode: 'autonomous', applied: true, assumptions: [], questions: [], events: [], createdAt: 1, updatedAt: 1, planningCalls: 0, limits: { maxCalls: 12, maxCost: 0, maxRetries: 0, maxParallel: 1, perModelParallel: 1, timeoutMs: 60000, allowUnknownCost: false }, authorization: { revision: 1, confirmedAt: 1 }, tasks: [{ ...task('upscale_4k', 'enhanceLocal', fixture.badEnhance), nodeId: fixture.runId + '_upscale_4k', priority: 50, status: 'pending', attempts: [], outputAssetIds: [], quality: [], inputSignature: 'source-signature' }] };
    let executes = 0;
    await api.scheduleAgentRun({ get: () => run, change: async fn => { run = fn(structuredClone(run)); }, inspect: async t => ({ signature: t.inputSignature, resource: 'local', estimatedCost: 0, subscription: false }), execute: async (_task, beforeSubmit) => { await beforeSubmit(); executes++; return { status: 'done', outputs: ['offline-enhance.png'], assetIds: ['bad-output'], outputFingerprint: 'same-size-output', quality }; } }, new AbortController().signal);
    assert.equal(executes, 1); assert.equal(run.tasks[0].status, 'needs_review'); assert.equal(run.status, 'needs_review'); assert.equal(run.tasks[0].attempts.at(-1).status, 'done');
    observations.quality = { taskStatus: run.tasks[0].status, runStatus: run.status, checks: run.tasks[0].quality };
    failedRun = run;
  });
  await check('图片 read_output 反馈后同模型返工，真实调度器放大成功并允许随后排版', async () => {
    assert(failedRun, '质量回放必须先成功'); assert(acceptedDraft, '规划回放必须先成功');
    let run = structuredClone(failedRun), modelCalls = 0, reworks = 0, batches = 0, layouts = 0, reloads = 0;
    run.goalSupervisor = api.createAgentGoalState(run.goal, 'offline-member::fixed-chat', 'models'); run.goalSupervisor.manifestFrozen = true;
    const requests = [], originalLimits = structuredClone(run.limits), firstAttempt = run.tasks[0].attempts.at(-1).id;
    const decisions = [
      { action: 'tool', summary: '读取放大结果核对4K', tool: 'goal.read_output', args: { taskId: fixture.readOutput.taskId, attemptId: firstAttempt, offset: fixture.readOutput.offset, length: fixture.readOutput.length } },
      { action: 'rework', summary: '本地放大没有变大，修正目标', taskId: 'upscale_4k', instruction: '只用免费本地放大，设置 target:"4k"，达到4K' },
      { action: 'tool', summary: '继续按三个分区整理画布', tool: 'canvas.arrange', args: { operation: 'apply', scope: 'board', runId: run.id } },
      { action: 'wait', summary: '回放在合法下一步结束', question: { id: 'offline-finish', text: '离线回放已保存结果', options: ['查看结果'], requirementChange: false } },
    ];
    api.registerCapability({ id: 'canvas.arrange', title: '整理画布', description: '离线排版执行边界', risk: 'write', meta: { category: 'layout', costClass: 'none', goalCallable: true }, inputSchema: { type: 'object', properties: {} }, validate: args => args, confirm: () => ({ type: 'none' }), run: () => { layouts++; return { text: '离线排版端口已被调用', data: { applied: true } }; } });
    const hostExecuteTool = createHostExecuteTool({ ...api, current: () => run, layoutPreviews: new Map(), agentTaskNode: () => ({ data: { result: '' } }), safeAgentText: (s, max) => s.slice(0, max), allowedTools: () => api.agentGoalToolCatalog(), requiresSemanticCanvasSections: () => { throw Error('apply不应另造预览'); }, useBoard: { getState: () => ({ nodes: [] }) } });
    const save = async fn => {
      const next = fn(structuredClone(run)); api.assertAgentGoalTransition(run.goalSupervisor, next.goalSupervisor); api.validateAgentGoalRun(next); run = next;
      if (!reloads && run.goalSupervisor.phase === 'ready' && run.goalSupervisor.toolReceipts.at(-1)?.status === 'blocked') {
        const originalReceipts = structuredClone(run.goalSupervisor.receipts), originalTools = structuredClone(run.goalSupervisor.toolReceipts);
        run = api.recoverAgentRuns([JSON.parse(JSON.stringify(run))])[0]; reloads++;
        api.validateAgentGoalRun(run); assert.equal(run.goalSupervisor.phase, 'ready');
        assert.deepEqual(run.goalSupervisor.receipts, originalReceipts); assert.deepEqual(run.goalSupervisor.toolReceipts, originalTools);
        assert.equal(api.agentGoalObservation(run).decisionFeedback.source, 'persisted-tool-failure');
      }
    };
    const ports = { get: () => run, change: save, model: () => ({ key: 'offline-member::fixed-chat', signature: 'models', estimatedCost: 0 }), callModel: async request => { requests.push(JSON.parse(request.user)); const decision = decisions[modelCalls++]; assert(decision, '不允许额外或无限模型调用'); return JSON.stringify(decision); }, toolCatalog: () => [{ id: 'goal.read_output', risk: 'read' }, { id: 'canvas.arrange', risk: 'write' }], executeTool: hostExecuteTool, appendTasks: async () => { throw Error('本回放不可追加任务'); }, reworkTask: async (_run, id) => { reworks++; assert.equal(id, 'upscale_4k'); run.tasks[0].data = structuredClone(acceptedDraft.tasks[0].data); run.tasks[0].status = 'pending'; }, executeBatch: async () => { batches++; run.authorization = { revision: run.revision, confirmedAt: Date.now() }; await api.scheduleAgentRun({ get: () => run, change: async fn => { run = fn(structuredClone(run)); }, inspect: async t => ({ signature: t.inputSignature, resource: 'local', estimatedCost: 0, subscription: false }), execute: async (t, beforeSubmit) => { await beforeSubmit(); const quality = api.agentDerivedOutputChecks(t.kind, { ...t.data, status: 'done', result: 'offline-4k.png', resultW: 3840, resultH: 3840, productionReady: true, qualityGate: 'passed' }, { width: 3840, height: 3840, sourceWidth: 849, sourceHeight: 849 }); return { status: 'done', outputs: ['offline-4k.png'], assetIds: ['4k-output'], outputFingerprint: 'true-4k-output', quality }; } }, new AbortController().signal); } };
    try { await api.runAgentGoalSupervisor(ports, new AbortController().signal); }
    finally { api.unregisterCapability('canvas.arrange'); }
    observations.supervisor = { phase: run.goalSupervisor.phase, stopReason: run.goalSupervisor.stopReason, modelCalls, reworks, batches, layouts, reloads, taskStatus: run.tasks[0].status, toolReceipts: run.goalSupervisor.toolReceipts, feedback: requests[1]?.decisionFeedback };
    assert.equal(modelCalls, 4); assert.equal(reworks, 1); assert.equal(batches, 1); assert.equal(layouts, 1); assert.equal(reloads, 1);
    assert.equal(run.goalSupervisor.phase, 'waiting_user'); assert.equal(run.tasks[0].status, 'succeeded');
    assert.deepEqual(run.goalSupervisor.toolReceipts.map(r => r.status), ['blocked', 'done']);
    assert.equal(run.goalSupervisor.toolReceipts.some(r => r.status === 'unknown'), false);
    assert.equal(requests[1].decisionFeedback.source, 'persisted-tool-failure');
    assert.match(requests[1].decisionFeedback.failedReadTool.error, /该任务产物是图片，没有正文/);
    assert.match(requests[1].decisionFeedback.failedReadTool.error, /尺寸、文件和检查结果|返工该任务/);
    assert.deepEqual(run.limits, originalLimits);
    assert(run.goalSupervisor.receipts.every(r => r.model === 'offline-member::fixed-chat'));
  });
} finally {
  globalThis.fetch = originalFetch; globalThis.Image = originalImage;
  assert.equal(networkRequests, 0); assert.deepEqual(await fs.readFile('scripts/fixtures/p19-goalrun.json'), fixtureBytes);
  const result = { label, passed: rows.filter(r => r.status === 'PASS').length, failed: rows.filter(r => r.status === 'FAIL').length, rows, observations, networkRequests, realModelCalls: 0, fixtureSHA256: createHash('sha256').update(fixtureBytes).digest('hex'), runtimeLoopSHA256: createHash('sha256').update(loopBody).digest('hex'), hostExecuteToolSHA256: createHash('sha256').update(toolBody).digest('hex'), boundaries: ['模型传输与Store落盘为内存桩', '图片元数据由849×849桩提供，未运行GPU', '返工写入与排版执行为窄端口；实际规划循环、尺寸资源校验、派生检查、调度器、Host工具分支、正文读取和总控状态机使用生产代码'] };
  await fs.writeFile(path.join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ passed: result.passed, failed: result.failed, networkRequests, evidence }));
  if (result.failed) process.exitCode = 1;
}
