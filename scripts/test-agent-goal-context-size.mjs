// 用真实运行账本检查发给总控的视图；不读取账本内引用的本地资产，也不请求模型。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const root = process.cwd();
const source = JSON.parse(await readFile(resolve(root, 'scripts/fixtures/agent-real-derived-run-layout.json'), 'utf8'));
const bundled = await build({
  stdin: { resolveDir: root, contents: [
    "export * from './src/core/agentRuntime/goalContext';",
    "export * from './src/core/agentRuntime/goalSupervisor';",
    "export * from './src/core/agentRuntime/goalDeliveryEvidence';",
    "export * from './src/core/agentRuntime/goalDeliveryProtocol';",
    "export * from './src/core/agentRuntime/fingerprint';",
    "export * from './src/core/agentRuntime/plan';",
    "import './src/core/capability/builtin';",
    "export * from './src/core/capability/index';",
  ].join('\n') }, bundle: true, platform: 'node', format: 'cjs', write: false,
  loader: { '.md': 'text' }, logLevel: 'silent',
});
const mod = { exports: {} };
new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(mod, mod.exports, require);
const api = mod.exports;
const originalRun = structuredClone(source.run);
const originalBytes = JSON.stringify(originalRun);
const tests = [];
const metrics = {};
async function check(name, fn) {
  try { await fn(); tests.push({ name, status: 'PASS' }); }
  catch (error) { tests.push({ name, status: 'FAIL', error: error.stack ?? String(error) }); }
}

// 账本未携带资产库：只以账本中已有的 ID、路径与哈希构造隔离宿主输入，不读取任何真实文件。
function evidenceFixture(run = structuredClone(originalRun)) {
  const assets = run.tasks.flatMap(t => {
    const attempt = t.attempts.at(-1);
    return (attempt?.derived?.assets ?? []).map(p => ({
      id: p.assetId, kind: p.kind, path: p.path, boardId: run.boardId, nodeId: t.nodeId,
      agentRun: { runId: run.id, taskId: t.id, attemptId: attempt.id },
    }));
  });
  const ctx = {
    boardId: run.boardId, conversationId: run.conversationId,
    nodes: source.board.nodes.map(n => ({ ...n, data: n.data ?? {} })), edges: source.board.edges,
    assets, assetVersions: {}, nodeSourceHashes: {}, reuseSourceHashes: {},
    assetByteHashes: Object.fromEntries(run.tasks.flatMap(t => (t.attempts.at(-1)?.derived?.assets ?? []).map(p => [p.assetId, p.sha256]))),
    taskSources: Object.fromEntries(run.tasks.map(t => [t.id, { input: t.inputSignature, output: t.outputFingerprint }])),
  };
  return { run, ctx, assets };
}

await check('真实排版回执投影视图保留事实、去掉重复详情且不改账本', () => {
  const real = originalRun.goalSupervisor.toolReceipts.find(t => t.tool === 'canvas.arrange' && t.result?.data?.applied);
  assert(real, '真实账本必须含成功排版回执');
  const tool = structuredClone(real);
  // 生产工具在返回时可能带完整 data 文本，账本夹具中的文本已经被存档截断。
  tool.result.text = JSON.stringify(tool.result.data);
  const before = JSON.stringify(tool);
  const input = { tools: [tool] };
  const view = api.compactAgentGoalContext(input).tools[0];
  const data = tool.result.data, receipt = data.receipt;
  assert.equal(view.id, real.id);
  assert.equal(view.tool, 'canvas.arrange');
  assert.equal(view.status, 'done');
  assert.equal(view.result.kind, 'done');
  assert.deepEqual(view.result.data, {
    applied: true, scope: data.scope, satisfied: data.preview.satisfied,
    groupsCreated: data.groupsCreated,
    sections: receipt.sections.map(s => ({ category: s.category, title: s.title, nodeCount: s.nodeIds.length })),
    sectionSource: { text: receipt.sectionSource.text },
    unmappedNodeIds: receipt.sectionSource.unmappedNodeIds,
  });
  assert(!Object.hasOwn(view.result, 'text'));
  assert(!JSON.stringify(view).includes('nodePositions'));
  assert(!JSON.stringify(view).includes('"preview"'));
  assert.deepEqual(api.compactAgentGoalContext(api.compactAgentGoalContext(input)).tools[0], view, 'Host 和总控各投影一次时结果应保持一致');
  metrics.toolsBefore = JSON.stringify([tool]).length;
  metrics.toolsAfter = JSON.stringify([view]).length;
  assert(metrics.toolsAfter <= 2500, `排版工具视图过长：${metrics.toolsAfter}`);
  assert.equal(JSON.stringify(tool), before);
  assert.equal(JSON.stringify(originalRun), originalBytes);
});

await check('放大任务在总控视图中合并目标与倍数分支，原始校验 schema 不变', () => {
  const schema = api.agentPlanJsonSchema([], Object.keys(originalRun.contextSignatures));
  const before = JSON.stringify(schema);
  const view = api.compactAgentGoalContext({ taskSchema: schema }).taskSchema;
  const expand = value => {
    if (Array.isArray(value)) return value.map(expand);
    if (!value || typeof value !== 'object') return value;
    if (typeof value.$ref === 'string' && value.$ref.startsWith('#/$defs/')) return expand(view.$defs[value.$ref.slice(8)]);
    return Object.fromEntries(Object.entries(value).filter(([key]) => key !== '$defs').map(([key, item]) => [key, expand(item)]));
  };
  const variants = expand(view).properties.tasks.items.anyOf;
  const enhance = variants.filter(v => v.properties.kind?.const === 'enhanceLocal');
  assert.equal(enhance.length, 1);
  const data = enhance[0].properties.data;
  assert(data.properties.target && data.properties.factor);
  assert.deepEqual(data.oneOf, [{ required: ['target'] }, { required: ['factor'] }]);
  assert.equal(JSON.stringify(schema), before, '总控视图不能改动原始校验 schema');
  metrics.realTaskSchemaBefore = JSON.stringify(api.compactAgentGoalSchema(schema)).length;
  metrics.realTaskSchemaAfter = JSON.stringify(view).length;
  assert(metrics.realTaskSchemaAfter < metrics.realTaskSchemaBefore);
  // 对完整 schema 与投影执行同一组合法/非法输入，覆盖分支合并及公共外壳提取。
  const valid = (s, value) => {
    if (!s || typeof s !== 'object') return true;
    if (s.type) {
      const matches = type => type === 'object' ? value !== null && typeof value === 'object' && !Array.isArray(value) : type === 'array' ? Array.isArray(value) : type === 'integer' ? Number.isInteger(value) : type === 'number' ? typeof value === 'number' && Number.isFinite(value) : typeof value === type;
      if (!(Array.isArray(s.type) ? s.type : [s.type]).some(matches)) return false;
    }
    if ('const' in s && value !== s.const || s.enum && !s.enum.includes(value)) return false;
    if (s.anyOf && !s.anyOf.some(child => valid(child, value))) return false;
    if (s.oneOf && s.oneOf.filter(child => valid(child, value)).length !== 1) return false;
    if (s.not && valid(s.not, value)) return false;
    if (typeof value === 'string' && (s.minLength !== undefined && value.length < s.minLength || s.maxLength !== undefined && value.length > s.maxLength || s.pattern && !new RegExp(s.pattern).test(value))) return false;
    if (typeof value === 'number' && (s.minimum !== undefined && value < s.minimum || s.maximum !== undefined && value > s.maximum || s.exclusiveMinimum !== undefined && value <= s.exclusiveMinimum)) return false;
    if (Array.isArray(value) && (s.minItems !== undefined && value.length < s.minItems || s.maxItems !== undefined && value.length > s.maxItems || s.items && value.some(item => !valid(s.items, item)))) return false;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      if (s.required?.some(key => !Object.hasOwn(value, key))) return false;
      if (s.additionalProperties === false && Object.keys(value).some(key => !Object.hasOwn(s.properties ?? {}, key))) return false;
      for (const [key, child] of Object.entries(s.properties ?? {})) if (Object.hasOwn(value, key) && !valid(child, value[key])) return false;
    }
    return true;
  };
  const base={id:'task',goal:'目标',dependsOn:[],inputs:[],agent:'production',skills:[]};
  const cases=[
    ['enhanceLocal',{target:'4k'}],['enhanceLocal',{factor:2}],['enhanceLocal',{target:{longEdge:3840}}],
    ['enhanceLocal',{target:{mode:'print',wMm:200,hMm:300,dpi:300}}],['enhanceLocal',{}],['enhanceLocal',{target:'4k',factor:2}],
    ['enhanceLocal',{factor:17}],['enhanceLocal',{target:'2k'}],['enhanceLocal',{factor:2,engine:'model'}],
    ['vectorize',{}],['vectorize',{geometry:true,flatColors:3}],['vectorize',{geometry:'yes'}],
    ['prompt',{text:'目标'}],['note',{text:'记录'}],['llmText',{op:'custom',custom:'正文'}],['llmText',{op:'custom'}],
    ['llmText',{op:'optimize'}],['imageGen',{}],['videoGen',{duration:5}],['comfy',{templateId:'template'}],['unknown',{}],
  ];
  for (const [kind, taskData] of cases) for (const extra of [{},{unexpected:true},{inputs:['bad']},{skills:['bad']},{id:'!'}]) {
    const task={...base,kind,data:taskData,...extra};
    assert.equal(valid(expand(view).properties.tasks.items,task),valid(schema.properties.tasks.items,task),`${kind} ${JSON.stringify(taskData)} ${JSON.stringify(extra)}`);
  }
  const reserved=structuredClone(schema);reserved.$defs={existing:{type:'string'}};
  assert.deepEqual(api.compactAgentGoalContext({taskSchema:reserved}).taskSchema,reserved,'已有引用作用域时不能改写');
});

await check('real-run5 中可重建的请求部分逐项量取，完整证据表不变', () => {
  const f=evidenceFixture(),packet=api.buildAgentGoalDeliveryEvidence(f.run,f.ctx),schema=api.agentPlanJsonSchema([],Object.keys(f.run.contextSignatures));
  const catalog=api.compactAgentGoalCatalog(api.agentGoalToolCatalog().map(c=>({id:c.id,risk:c.risk,description:c.description,inputSchema:c.inputSchema,category:c.meta?.category,costClass:c.meta?.costClass})));
  const input={...api.agentGoalObservation(f.run),taskSchema:schema,deliveryEvidence:packet,capabilityCatalog:catalog};
  const view=api.compactAgentGoalContext(input),oldFeedback=structuredClone(view.decisionFeedback);
  if(oldFeedback){delete oldFeedback.previousRejected;delete oldFeedback.earlierRejected;delete oldFeedback.lastRejected.errorSuffix;delete oldFeedback.lastRejected.responseSuffix;}
  const before={...view,decisionFeedback:oldFeedback,taskSchema:api.compactAgentGoalSchema(schema)},after={...view,deliveryEvidence:api.compactAgentGoalEvidenceView(packet)};
  metrics.realRun5ReconstructedBefore=JSON.stringify(before).length;
  metrics.realRun5ReconstructedAfter=JSON.stringify(after).length;
  metrics.realRun5ReconstructedSaved=metrics.realRun5ReconstructedBefore-metrics.realRun5ReconstructedAfter;
  metrics.realRun5PartsBefore=Object.fromEntries(Object.entries(before).filter(([,v])=>v!==undefined).map(([k,v])=>[k,JSON.stringify(v).length]));
  metrics.realRun5PartsAfter=Object.fromEntries(Object.entries(after).filter(([,v])=>v!==undefined).map(([k,v])=>[k,JSON.stringify(v).length]));
  assert.deepEqual(api.expandAgentGoalEvidenceView(after.deliveryEvidence),packet);
  assert(metrics.realRun5ReconstructedSaved>=8000,`同一真实夹具至少再减 8000 字，实际 ${metrics.realRun5ReconstructedSaved}`);
});

await check('事实表压缩视图可无损还原，篡改默认值不能通过原指纹', () => {
  const f=evidenceFixture(),packet=api.buildAgentGoalDeliveryEvidence(f.run,f.ctx),before=JSON.stringify(packet);
  const view=api.compactAgentGoalEvidenceView(packet),expanded=api.expandAgentGoalEvidenceView(view);
  assert.deepEqual(expanded,packet);assert.equal(JSON.stringify(packet),before);
  assert(JSON.stringify(view).length<JSON.stringify(packet).length);
  assert.deepEqual(api.expandAgentGoalEvidenceView(packet),packet,'旧原始表兼容');
  const tampered=structuredClone(view);tampered._momoEvidenceView.rowDefaults.status='supported';
  assert.notEqual(api.agentFingerprint(api.agentGoalDeliveryPacketCore(api.expandAgentGoalEvidenceView(tampered))),packet.sourceFingerprint);
  const malformed=structuredClone(view);malformed._momoEvidenceView.rowDefaults=[];
  assert.throws(()=>api.expandAgentGoalEvidenceView(malformed),/证据.*视图/);
});

await check('纠错反馈保留最新完整错误和回包，前一轮保留错误及回包前缀，更早仅保留轮次及一句摘要', () => {
  const run=structuredClone(originalRun),template=run.goalSupervisor.receipts.find(r=>r.status==='invalid');
  run.goalSupervisor.receipts=[1,2,3,4].map(round=>({...structuredClone(template),id:'invalid-'+round,round,status:'invalid',error:`第${round}轮错误。第二句不在摘要内。`+'错'.repeat(1300),responseText:`第${round}轮回包`+'文'.repeat(1800)}));
  const before=JSON.stringify(run.goalSupervisor.receipts),feedback=api.agentGoalObservation(run).decisionFeedback;
  assert.equal(feedback.lastRejected.round,4);
  assert.equal(feedback.lastRejected.error+(feedback.lastRejected.errorSuffix??''),run.goalSupervisor.receipts[3].error);
  assert.equal(feedback.lastRejected.responsePrefix+(feedback.lastRejected.responseSuffix??''),run.goalSupervisor.receipts[3].responseText);
  assert.deepEqual(feedback.previousRejected.map(r=>r.round),[3]);
  assert.equal(feedback.previousRejected[0].error,run.goalSupervisor.receipts[2].error);
  assert.equal(feedback.previousRejected[0].responseText,run.goalSupervisor.receipts[2].responseText.slice(0,400)+'…（全文在账本）');
  assert.deepEqual(feedback.earlierRejected.map(r=>r.round),[1,2]);
  for(const item of feedback.earlierRejected){assert.match(item.summary,/^第\d轮错误。$/u);assert.deepEqual(Object.keys(item),['round','summary']);}
  assert.equal(JSON.stringify(run.goalSupervisor.receipts),before,'原始账本不能被压缩');
});

await check('两条 4300 字被拒决定：仅截断旧回包，完整错误与最新回包保留，反馈低于 7000 字', () => {
  const run=structuredClone(originalRun),template=run.goalSupervisor.receipts.find(r=>r.status==='invalid');
  const complete=(label)=>{const base={action:'complete',summary:label,assessments:{result:{verdict:'ambiguous',reason:''}}},length=JSON.stringify(base).length;base.assessments.result.reason='文'.repeat(4300-length);return JSON.stringify(base);};
  const older={...structuredClone(template),id:'prior-complete',round:3,status:'invalid',error:'上轮错误：'+'旧'.repeat(600),responseText:complete('旧决定')};
  const latest={...structuredClone(template),id:'latest-complete',round:4,status:'invalid',error:'本轮错误：'+'新'.repeat(500),responseText:complete('新决定')};
  assert.equal(older.responseText.length,4300);assert.equal(latest.responseText.length,4300);
  run.goalSupervisor.receipts=[older,latest];const before=JSON.stringify(run.goalSupervisor.receipts),feedback=api.agentGoalObservation(run).decisionFeedback;
  assert.equal(feedback.lastRejected.responsePrefix+(feedback.lastRejected.responseSuffix??''),latest.responseText);
  assert.equal(feedback.lastRejected.error+(feedback.lastRejected.errorSuffix??''),latest.error);
  assert.equal(feedback.previousRejected.length,1);assert.equal(feedback.previousRejected[0].error,older.error);
  assert.equal(feedback.previousRejected[0].responseText,older.responseText.slice(0,400)+'…（全文在账本）');
  metrics.twoRejectedFeedbackBefore=JSON.stringify({...feedback,previousRejected:[{...feedback.previousRejected[0],responseText:older.responseText}]}).length;
  metrics.twoRejectedFeedback=JSON.stringify(feedback).length;
  assert(metrics.twoRejectedFeedback<7000,`两条被拒决定反馈达到 ${metrics.twoRejectedFeedback} 字`);
  assert.equal(JSON.stringify(run.goalSupervisor.receipts),before,'原账本全文不得改变');
  const single=structuredClone(run);single.goalSupervisor.receipts=[latest];const only=api.agentGoalObservation(single).decisionFeedback;
  assert.deepEqual(only.lastRejected,feedback.lastRejected,'仅一条被拒决定时最新反馈保持原样');
  assert(!Object.hasOwn(only,'previousRejected'));assert(!Object.hasOwn(only,'earlierRejected'));
  for(const length of [0,399,400,401]){
    const current=structuredClone(run);current.goalSupervisor.receipts[0].responseText='字'.repeat(length);
    const text=api.agentGoalObservation(current).decisionFeedback.previousRejected[0].responseText;
    assert.equal(text,length>400?'字'.repeat(400)+'…（全文在账本）':'字'.repeat(length),`旧回包 ${length} 字`);
  }
  const unicode=structuredClone(run);unicode.goalSupervisor.receipts[0].responseText='字'.repeat(399)+'😀'+'尾'.repeat(10);
  assert.equal(api.agentGoalObservation(unicode).decisionFeedback.previousRejected[0].responseText,'字'.repeat(399)+'😀…（全文在账本）','截断不得拆开 Unicode 字符');
});

await check('排版未满足事实、未映射节点保留；失败和预览不丢失文本或句柄', () => {
  const tool = structuredClone(originalRun.goalSupervisor.toolReceipts.find(t => t.tool === 'canvas.arrange'));
  tool.result.data.preview.unmet = ['第三区缺少可用成果'];
  tool.result.data.receipt.sectionSource.unmappedNodeIds = ['unmapped-node'];
  const view = api.compactAgentGoalContext({ tools: [tool] }).tools[0];
  assert.deepEqual(view.result.data.unmet, ['第三区缺少可用成果']);
  assert.deepEqual(view.result.data.unmappedNodeIds, ['unmapped-node']);
  const preview = { ...tool, args: { operation: 'preview', scope: 'board' }, result: { kind: 'done', text: '预览正文', data: { handle: 'keep-handle', satisfied: false, unmet: ['缺少成果'] } } };
  const unapplied = { ...preview, args: { operation: 'apply', scope: 'board' } };
  const failed = { ...tool, status: 'failed', result: { kind: 'error', error: '未应用', text: '详细失败信息' } };
  assert.deepEqual(api.compactAgentGoalContext({ tools: [preview, unapplied, failed] }).tools, [preview, unapplied, failed]);
  const twoStep = structuredClone(tool);
  delete twoStep.result.data.preview;
  const twoStepData = api.compactAgentGoalContext({ tools: [twoStep] }).tools[0].result.data;
  assert(!Object.hasOwn(twoStepData, 'satisfied'), '两步 apply 无 satisfied 时不得凭空声称通过');
  assert.deepEqual(twoStepData.sections.map(s => s.title), ['原图', '放大', '矢量', '其他']);
});

await check('真实派生候选只精简通过项；警告保留完整证据及原来源指纹', () => {
  const f = evidenceFixture();
  const realCandidates = api.buildAgentGoalDeliveryEvidence(f.run, f.ctx).candidates.filter(c => c.kind === 'derived');
  metrics.checksBefore = JSON.stringify(f.run.tasks.map(t => t.attempts.at(-1).derived.checks)).length;
  metrics.checksAfter = JSON.stringify(realCandidates.map(c => c.facts.checks)).length;
  f.run.tasks[0].attempts.at(-1).derived.checks.push({ rule: 'optional-warning', passed: false, severity: 'warning', evidence: '未通过项必须完整保留此证据' });
  const packet = api.buildAgentGoalDeliveryEvidence(f.run, f.ctx);
  const candidates = packet.candidates.filter(c => c.kind === 'derived');
  assert.equal(candidates.length, 2);
  for (const c of candidates) {
    const t = f.run.tasks.find(t => t.id === c.taskIds[0]), a = t.attempts.at(-1), derived = a.derived;
    const asset = f.assets.find(v => v.id === c.assetIds[0]);
    assert.equal(c.sourceFingerprint, api.agentFingerprint({ t, a, derived, asset }));
    assert.deepEqual(c.facts.checks, derived.checks.map(q => q.passed ? { rule: q.rule, passed: true } : { rule: q.rule, passed: false, evidence: q.evidence }));
  }
  assert.deepEqual(candidates[0].facts.checks.at(-1), { rule: 'optional-warning', passed: false, evidence: '未通过项必须完整保留此证据' });
  assert.equal(JSON.stringify(originalRun), originalBytes);
});

await check('只有证据表中同 ID 且同原文的交付项才去除重复原文', () => {
  const f = evidenceFixture();
  const realObservation = api.agentGoalObservation(f.run), realPacket = api.buildAgentGoalDeliveryEvidence(f.run, f.ctx);
  metrics.deliverablesBefore = JSON.stringify(realObservation.deliverables).length;
  metrics.deliverablesAfter = JSON.stringify(api.compactAgentGoalContext({ ...realObservation, deliveryEvidence: realPacket }).deliverables).length;
  f.run.goalSupervisor.deliverables.push({ id: 'optional', title: '可选要求', kind: 'text', sourceText: '可选要求原文', required: false });
  const observation = api.agentGoalObservation(f.run);
  const packet = api.buildAgentGoalDeliveryEvidence(f.run, f.ctx);
  const without = api.compactAgentGoalContext(observation);
  assert.deepEqual(without.deliverables, observation.deliverables);
  const view = api.compactAgentGoalContext({ ...observation, deliveryEvidence: packet });
  for (const row of packet.rows) {
    const original = observation.deliverables.find(d => d.id === row.id);
    const actual = view.deliverables.find(d => d.id === row.id);
    assert.deepEqual(actual, Object.fromEntries(['id', 'title', 'kind', 'scope', 'minCount'].filter(k => Object.hasOwn(original, k)).map(k => [k, original[k]])));
    assert.equal(row.sourceText, original.sourceText);
  }
  assert.deepEqual(view.deliverables.find(d => d.id === 'optional'), observation.deliverables.find(d => d.id === 'optional'));
  const different = structuredClone(packet);
  different.rows[0].sourceText = '与冻结要求不同的原文';
  assert.deepEqual(api.compactAgentGoalContext({ ...observation, deliveryEvidence: different }).deliverables[0], observation.deliverables[0]);
});

function archivedFixture() {
  const f = evidenceFixture();
  f.run.goalSupervisor.deliverables = [f.run.goalSupervisor.deliverables.find(d => d.kind === 'image')];
  const packet = api.buildAgentGoalDeliveryEvidence(f.run, f.ctx);
  const candidate = packet.candidates.find(c => c.kind === 'derived' && c.currentSourceVerified);
  assert(candidate);
  return { ...f, packet, candidate };
}
function withArchive(run, packet, candidate) {
  const decision = { action: 'complete', summary: '测试归档', evidenceSchemaVersion: 1, evidenceFingerprint: packet.sourceFingerprint,
    assessments: Object.fromEntries(packet.rows.map(row => [row.id, { candidateIds: [candidate.id], verdict: 'supported', reason: '原任务派生产物' }])) };
  run.goalSupervisor.receipts = [{ id: 'complete-test', round: 1, status: 'accepted', request: { system: 'test', user: JSON.stringify({ deliveryEvidence: packet }) }, responseText: JSON.stringify(decision) }];
  return run;
}
await check('精简和旧格式归档均可验证，原账本中被省略的通过证据被改写仍拒绝', () => {
  const f = archivedFixture();
  assert.equal(api.archivedAgentGoalDeliveryCompletions(withArchive(structuredClone(f.run), f.packet, f.candidate)).length, 1);
  const compactRun=structuredClone(f.run);compactRun.goalSupervisor.deliverables.push(...Array.from({length:7},(_,i)=>({...compactRun.goalSupervisor.deliverables[0],id:'extra-image-'+i})));
  const compactFixture=evidenceFixture(compactRun),compactPacket=api.buildAgentGoalDeliveryEvidence(compactRun,compactFixture.ctx),compactCandidate=compactPacket.candidates.find(c=>c.kind==='derived'&&c.currentSourceVerified);
  const compacted=withArchive(compactRun,compactPacket,compactCandidate),compactView=api.compactAgentGoalEvidenceView(compactPacket);
  assert(compactView._momoEvidenceView,'归档测试必须实际使用压缩视图');
  compacted.goalSupervisor.receipts[0].request.user=JSON.stringify({deliveryEvidence:compactView});
  assert.equal(api.archivedAgentGoalDeliveryCompletions(compacted).length,1,'压缩请求归档仍须恢复并核验完整事实表');
  const forgedView=structuredClone(compacted),archived=JSON.parse(forgedView.goalSupervisor.receipts[0].request.user);
  archived.deliveryEvidence.sourceFingerprint='forged';forgedView.goalSupervisor.receipts[0].request.user=JSON.stringify(archived);
  assert.throws(()=>api.archivedAgentGoalDeliveryCompletions(forgedView),/事实表|指纹|语义判断/);
  const altered = withArchive(structuredClone(f.run), f.packet, f.candidate);
  altered.tasks.find(t => t.id === f.candidate.taskIds[0]).attempts.at(-1).derived.checks[0].evidence = '篡改原账本中被省略的通过证据';
  assert.throws(() => api.archivedAgentGoalDeliveryCompletions(altered), /派生候选/);
  const forged = structuredClone(f.packet), forgedCandidate = forged.candidates.find(c => c.id === f.candidate.id);
  forgedCandidate.facts.checks[0].rule = '篡改投影规则';
  forged.sourceFingerprint = api.agentFingerprint(api.agentGoalDeliveryPacketCore(forged));
  assert.throws(() => api.archivedAgentGoalDeliveryCompletions(withArchive(structuredClone(f.run), forged, forgedCandidate)), /派生候选/);
  const old = structuredClone(f.packet), oldCandidate = old.candidates.find(c => c.id === f.candidate.id);
  oldCandidate.facts.checks = structuredClone(f.run.tasks.find(t => t.id === oldCandidate.taskIds[0]).attempts.at(-1).derived.checks);
  delete oldCandidate.facts.checksFingerprint;
  old.sourceFingerprint = api.agentFingerprint(api.agentGoalDeliveryPacketCore(old));
  assert.equal(api.archivedAgentGoalDeliveryCompletions(withArchive(structuredClone(f.run), old, oldCandidate)).length, 1);
});

await check('真实总控完整采用压缩事实表，交付核验及归档可重新展开',async()=>{
  let run=structuredClone(originalRun);const image=run.goalSupervisor.deliverables.find(d=>d.kind==='image');
  run.goalSupervisor.deliverables=Array.from({length:8},(_,i)=>({...image,id:'image-'+i}));
  run.goalSupervisor.receipts=[];run.goalSupervisor.toolReceipts=[];run.goalSupervisor.phase='ready';run.status='paused';run.planningCalls=0;
  const f=evidenceFixture(run),ports={get:()=>run,change:async fn=>{run=fn(structuredClone(run));},
    model:()=>({key:run.goalSupervisor.modelKey,signature:run.goalSupervisor.modelsSignature,estimatedCost:0}),
    observation:()=>api.agentGoalObservation(run),toolCatalog:()=>[],deliveryEvidence:r=>api.buildAgentGoalDeliveryEvidence(r,f.ctx),
    appendTasks:async()=>{throw Error('禁止追加')},reworkTask:async()=>{throw Error('禁止返工')},executeBatch:async()=>{throw Error('禁止执行')},
    verifyDelivery:async()=>({ok:true}),callModel:async request=>{
      const advertised=JSON.parse(request.user).deliveryEvidence;assert(advertised._momoEvidenceView,'实际请求必须走压缩视图');
      const packet=api.expandAgentGoalEvidenceView(advertised);
      return JSON.stringify({action:'complete',summary:'实际证据已核对',evidenceSchemaVersion:1,evidenceFingerprint:packet.sourceFingerprint,
        assessments:Object.fromEntries(packet.rows.map(row=>[row.id,{candidateIds:[row.candidateIds[0]],verdict:'supported',reason:'本轮实际派生产物'}]))});
    }};
  await api.runAgentGoalSupervisor(ports,new AbortController().signal);
  assert.equal(run.goalSupervisor.phase,'completed',run.goalSupervisor.stopReason);assert.equal(run.status,'succeeded');
  assert.equal(api.archivedAgentGoalDeliveryCompletions(run).length,1);
  assert.doesNotThrow(()=>api.validateAgentGoalDeliveryFinalization(run));
});

function supervisorHarness(observation, catalog) {
  let run = structuredClone(originalRun), calls = 0;
  run.status = 'paused'; run.planningCalls = 0; run.goalSupervisor.phase = 'ready';
  run.goalSupervisor.receipts = []; run.goalSupervisor.toolReceipts = [];
  const ports = {
    get: () => run, change: async fn => { run = fn(structuredClone(run)); },
    model: () => ({ key: run.goalSupervisor.modelKey, signature: run.goalSupervisor.modelsSignature, estimatedCost: 0 }),
    observation: () => observation, toolCatalog: () => catalog,
    callModel: async () => { calls++; return JSON.stringify({ action: 'wait', summary: '测试暂停', question: { id: 'q', text: '测试问题', options: ['继续', '暂停'], requirementChange: false } }); },
    appendTasks: async () => { throw Error('不应执行'); }, reworkTask: async () => { throw Error('不应执行'); }, executeBatch: async () => { throw Error('不应执行'); },
  };
  return { ports, get: () => run, calls: () => calls };
}
await check('总控实际提交的请求应用证据表去重，同时保留完整证据表', async () => {
  const f = evidenceFixture(), packet = api.buildAgentGoalDeliveryEvidence(f.run, f.ctx);
  const observation = api.agentGoalObservation(f.run), h = supervisorHarness(observation, []);
  let sent;
  h.ports.deliveryEvidence = async () => packet;
  h.ports.callModel = async request => {
    sent = JSON.parse(request.user);
    return JSON.stringify({ action: 'wait', summary: '测试暂停', question: { id: 'q', text: '测试问题', options: ['继续', '暂停'], requirementChange: false } });
  };
  await api.runAgentGoalSupervisor(h.ports, new AbortController().signal);
  assert(sent, '总控应提交请求');
  assert.deepEqual(api.expandAgentGoalEvidenceView(sent.deliveryEvidence), JSON.parse(JSON.stringify(packet)));
  assert(!Object.hasOwn(sent.deliverables[0], 'sourceText'));
  assert.equal(api.expandAgentGoalEvidenceView(sent.deliveryEvidence).rows[0].sourceText, f.run.goalSupervisor.deliverables[0].sourceText);
  assert(!Object.hasOwn(sent.tools[0].result, 'text'));
});
await check('真实账本加合成目录的超限请求，经实际总控压缩后可以提交', async () => {
  const f = evidenceFixture(), packet = api.buildAgentGoalDeliveryEvidence(f.run, f.ctx), oldPacket = structuredClone(packet);
  for (const c of oldPacket.candidates.filter(c => c.kind === 'derived')) {
    c.facts.checks = structuredClone(f.run.tasks.find(t => t.id === c.taskIds[0]).attempts.at(-1).derived.checks);
    delete c.facts.checksFingerprint;
  }
  oldPacket.sourceFingerprint = api.agentFingerprint(api.agentGoalDeliveryPacketCore(oldPacket));
  const observation = structuredClone(api.agentGoalObservation(f.run));
  observation.tools[0].result.text = JSON.stringify(observation.tools[0].result.data);
  observation.taskSchema = { type: 'object', description: 's'.repeat(11300) };
  observation.modelContextPadding = '';
  const catalog = [{ id: 'synthetic-catalog', description: 'c'.repeat(16000) }];
  const baseline = () => JSON.stringify({ ...observation, deliveryEvidence: oldPacket, capabilityCatalog: catalog });
  const padding = 70000 - baseline().length;
  assert(padding > 0, '合成目录应留有正的填充空间');
  observation.modelContextPadding = 'm'.repeat(padding);
  metrics.syntheticRequestBefore = baseline().length;
  assert.equal(metrics.syntheticRequestBefore, 70000);
  const h = supervisorHarness(observation, catalog);
  let request;
  h.ports.deliveryEvidence = async () => packet;
  h.ports.callModel = async value => { request = value; return JSON.stringify({ action: 'wait', summary: '测试暂停', question: { id: 'q', text: '测试问题', options: ['继续', '暂停'], requirementChange: false } }); };
  await api.runAgentGoalSupervisor(h.ports, new AbortController().signal);
  assert(request, '去重后总控应提交而非超限停机');
  metrics.syntheticRequestAfter = request.user.length;
  assert(metrics.syntheticRequestAfter < 60000, `合成请求仍超限：${metrics.syntheticRequestAfter}`);
});
await check('超限停机文案包含准确字符数和最大的三项名称及大小', async () => {
  const observation = { taskSchema: 't'.repeat(19000), tools: 'u'.repeat(17000), other: 'o'.repeat(8000) };
  const catalog = ['c'.repeat(22000)];
  const request = { ...observation, decisionFeedback: undefined, capabilityCatalog: catalog };
  const h = supervisorHarness(observation, catalog);
  await api.runAgentGoalSupervisor(h.ports, new AbortController().signal);
  const reason = h.get().goalSupervisor.stopReason;
  assert.equal(h.calls(), 0);
  assert(reason.includes(String(JSON.stringify(request).length)), reason);
  for (const key of ['capabilityCatalog', 'taskSchema', 'tools']) assert(reason.includes(`${key} ${JSON.stringify(request[key]).length}`), reason);
  assert(reason.indexOf('capabilityCatalog') < reason.indexOf('taskSchema'));
  assert(reason.indexOf('taskSchema') < reason.indexOf('tools'));
});
await check('60000 字符准许提交，60001 字符保持停机', async () => {
  const base = JSON.stringify({ alpha: '', capabilityCatalog: [] }).length;
  for (const size of [60000, 60001]) {
    const h = supervisorHarness({ alpha: 'x'.repeat(size - base) }, []);
    await api.runAgentGoalSupervisor(h.ports, new AbortController().signal);
    assert.equal(h.calls(), size === 60000 ? 1 : 0, `实际请求 ${size} 字`);
  }
});

const failures = tests.filter(t => t.status === 'FAIL');
console.log(JSON.stringify({ passed: tests.length - failures.length, failed: failures.length, metrics, tests }, null, 2));
if (failures.length) process.exitCode = 1;
