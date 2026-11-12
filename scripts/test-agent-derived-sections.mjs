// P18-G2fix：旧账本快照的离线合同投影；不读取快照所列的 AppData 文件，不调用模型或原生放大。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {agentEvidenceDir} from './qa/agent-test-support.mjs';

const root=process.cwd(),require=createRequire(import.meta.url),ts=require('typescript');
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const out=agentEvidenceDir('derived-sections'),fixturePath=path.join(root,'scripts/fixtures/agent-real-derived-run.json');
const bytes=await fs.readFile(fixturePath),fixtureHash=createHash('sha256').update(bytes).digest('hex'),fixture=JSON.parse(bytes);
let network=0;
globalThis.fetch=()=>{network++;throw Error('派生分区测试禁止网络及模型调用');};
const hostFile=path.resolve('src/core/agentRuntime/goalSupervisorHost.ts'),hostImports=new Map();
const tree=ts.createSourceFile(hostFile,await fs.readFile(hostFile,'utf8'),ts.ScriptTarget.Latest,true);
for(const n of tree.statements){
  if(!ts.isImportDeclaration(n)||n.importClause?.isTypeOnly)continue;
  const spec=n.moduleSpecifier.text;if(['../capability','./semanticCanvasSections'].includes(spec))continue;
  hostImports.set(spec,[...new Set([...(hostImports.get(spec)??[]),...(n.importClause?.namedBindings?.elements??[]).filter(e=>!e.isTypeOnly).map(e=>(e.propertyName??e.name).text)])]);
}
// 保留真实工具信封和总控 blocked 映射，只隔离 Store、模型与文件运输边界。
const special={
  // 本测试只验证派生分区；登记关闭回调不执行它，误入实际等待仍明确失败。
  registerAgentLedgerSettler:'()=>{}',waitAgentLedgerIdle:'()=>{throw Error("本测试不执行画布任务收起")}',
  getAgentRun:'()=>globalThis.__derivedSections.run',
  useBoard:'{getState:()=>globalThis.__derivedSections.state.board}',
  useAgent:'{getState:()=>({conversationId:globalThis.__derivedSections.state.conversationId})}',
  createAgentAssetHandleHost:'()=>({})',assertAgentLocalExecutionScopeLive:'()=>{}',assertAgentLocalExecutionToolArgs:'()=>{}',
  agentGoalProhibitedKinds:'()=>new Set()',agentGoalReworkEligible:'()=>false',agentGoalReadOutputInputSchema:'{}',
  agentTaskOutputFingerprint:'(_run,t)=>globalThis.__derivedSections.output(t)',
};
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{resolveDir:root,loader:'ts',contents:[
  'semanticCanvasSections','semanticCanvasLayout','semanticSectionRequirements','workbenchTools','canvasLayout','derivedQuality','fingerprint',
].map(n=>`export * from './src/core/agentRuntime/${n}';`).join('\n')+"\nexport * from './src/core/capability/index';\nexport * from './src/modules/agent/agentRunPresentation';\nexport {createAgentGoalSupervisorPorts} from './src/core/agentRuntime/goalSupervisorHost';"},bundle:true,platform:'node',format:'cjs',packages:'external',write:false,plugins:[{name:'离线生产边界',setup(b){
  b.onResolve({filter:/.*/},a=>{
    if(a.kind==='dynamic-import')return{path:a.path,external:true};
    if(a.importer===hostFile&&hostImports.has(a.path))return{path:a.path,namespace:'host'};
    if(a.path.endsWith('/budget'))return{path:'budget',namespace:'off'};
  });
  b.onLoad({filter:/.*/,namespace:'off'},()=>({contents:'export const budgetGate=()=>{throw Error("禁止生成");};'}));
  b.onLoad({filter:/.*/,namespace:'host'},a=>({contents:hostImports.get(a.path).map(n=>`export const ${n}=${special[n]??'()=>{throw Error("禁止宿主边界：'+n+'")}'};`).join('\n')}));
}}]});
const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
const rows=[],snapshotAdaptations=[],realRunEvidence={rejectedParameters:[]};
async function test(name,fn){try{await fn();rows.push({name,status:'PASS'});console.log('PASS '+name);}catch(e){rows.push({name,status:'FAIL',error:e.stack});console.error('FAIL '+name+': '+e.message);}}

function stateFor(){
  const {run,board}=structuredClone(fixture);
  // 旧真实记录缺新放大证明，生产仍拒绝它；仅本地布局测试副本按快照尺寸生成当前合同投影。
  // 原图正文虽截断，PNG 的 IHDR 完整保留；只读头部，不接触其引用的用户文件。
  for(const t of run.tasks.filter(t=>t.kind==='enhanceLocal')){
    const a=t.attempts.at(-1),d=a.derived,node=board.nodes.find(n=>n.id===t.nodeId),source=board.nodes.find(n=>n.id===t.inputs[0]);
    assert.equal(api.agentDerivedEvidenceCurrent(run,t),undefined,'未适配旧记录缺新检查，必须继续被拒绝');
    assert.match(source.data.src,/^data:image\/png;base64,/u);
    const header=Buffer.from(source.data.src.split(',')[1].slice(0,44),'base64');assert.equal(header.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    const facts={sourceWidth:header.readUInt32BE(16),sourceHeight:header.readUInt32BE(20),width:d.assets[0].width,height:d.assets[0].height};
    assert.equal(node.data.resultW,facts.width);assert.equal(node.data.resultH,facts.height);
    const check=api.agentDerivedOutputChecks(t.kind,node.data,facts).find(c=>c.rule==='derived-upscale');assert.equal(check.passed,true);
    if(!snapshotAdaptations.some(row=>row.taskId===t.id&&row.kind==='required-upscale-test-projection'))snapshotAdaptations.push({kind:'required-upscale-test-projection',taskId:t.id,original:{checks:structuredClone(d.checks),missingRule:'derived-upscale'},snapshot:{facts,addedCheck:check},reason:'旧真实记录按新合同仍拒绝；仅离线布局测试副本通过生产检查生成尺寸证明，非原文件字节验收'});
    d.checks.push(structuredClone(check));t.quality.push(structuredClone(check));
  }
  // 快照已截断大字段，无法再现原文件指纹。仅在副本中为被截断的节点正文重建三处输出指纹；此步不改来源、检查或磁盘夹具。
  for(const t of run.tasks){
    const node=board.nodes.find(n=>n.id===t.nodeId),output=api.agentDerivedNodeOutputFingerprint(node.data);
    if(output===t.outputFingerprint)continue;
    assert(Object.values(node.data).some(v=>typeof v==='string'&&/…\[截断 \d+\]/u.test(v)),'只有截断快照允许重建测试指纹');
    const a=t.attempts.at(-1);
    if(!snapshotAdaptations.some(row=>row.taskId===t.id))snapshotAdaptations.push({taskId:t.id,original:t.outputFingerprint,snapshot:output,reason:'已截断快照正文；非原文件字节验收'});
    t.outputFingerprint=a.outputFingerprint=a.derived.outputFingerprint=output;
  }
  return{conversationId:run.conversationId,board:{loaded:true,...board},runs:[run]};
}
const requirement=(id,text)=>({id,title:text,sourceText:text,kind:'layout',required:true,source:'original-goal'});
function frozenFor(texts){return{goalSupervisor:{manifestFrozen:true,originalGoal:texts.join('。'),deliverables:texts.map((text,i)=>requirement('layout-'+i,text))}};}
function harness(state=stateFor()){
  const run=state.runs[0],ctx={channel:'assistant',boardId:run.boardId,signal:new AbortController().signal};let writes=0,nonce=0;
  const def=api.createAgentWorkbenchTools({read:async()=>state,peek:()=>state,nonce:()=>String(++nonce),apply:(boardId,fingerprint,tx)=>{
    assert.equal(boardId,state.board.activeId);assert.equal(fingerprint,api.workbenchBoardFingerprint(state.board.nodes,state.board.edges));writes++;
    state.board.nodes=api.materializeWorkbenchTransaction(state.board.nodes,state.board.edges,tx);
  }})[0];
  api.registerCapability(def);
  globalThis.__derivedSections={state,run,output:t=>api.agentDerivedNodeOutputFingerprint(state.board.nodes.find(n=>n.id===t.nodeId).data)};
  const host=api.createAgentGoalSupervisorPorts(run.id,1000);
  return{state,run,ctx,def,get writes(){return writes;},exec:args=>api.executeCapability(def.id,args,ctx),hostExec:args=>host.executeTool(run,def.id,args,ctx.signal)};
}
function titles(c){return Object.fromEntries(c.sectionDefinitions.map(s=>[s.title,c.members.filter(m=>m.category===s.id).map(m=>m.nodeId).sort()]));}

await test('未经适配的真实旧放大证据缺新检查，继续拒绝作为放大成果',()=>{
  const {run,board}=structuredClone(fixture),t=run.tasks.find(t=>t.kind==='enhanceLocal'),state={conversationId:run.conversationId,board:{loaded:true,...board},runs:[run]};
  assert(!t.attempts.at(-1).derived.checks.some(c=>c.rule==='derived-upscale'));assert.equal(api.agentDerivedEvidenceCurrent(run,t),undefined);
  const sections=api.deriveSemanticCanvasSections(state,run.id);assert.equal(sections.members.find(m=>m.nodeId===t.nodeId).category,'records');assert(sections.unmet.some(s=>/缺少可证明的放大/u.test(s)));
});

await test('适配后 run3 快照：原图/放大/矢量来源唯一，重复冻结行合并且无 unmet',()=>{
  const state=stateFor(),run=state.runs[0],c=api.deriveSemanticCanvasSections(state,run.id);
  realRunEvidence.classification={unmet:c.unmet,sections:titles(c),members:c.members.map(m=>({nodeId:m.nodeId,category:m.category,source:m.source})),deliverableIds:c.sectionDeliverableIds};
  assert.deepEqual(c.unmet,[]);
  assert.deepEqual(titles(c),{'原图':[run.tasks[0].inputs[0]],'放大':[run.tasks[0].nodeId],'矢量':[run.tasks[1].nodeId]});
  assert.equal(c.members.find(m=>m.nodeId===run.tasks[0].inputs[0]).source.kind,'run-input-node');
  assert.equal(c.sectionDeliverableIds.length,6);
  assert.equal(c.members.find(m=>m.nodeId===run.id+'_quality').category,'records');
});

await test('run7 冻结清单在模拟画布直接 apply：同源原图/放大/矢量三区，重复排版不套组',async()=>{
  const replay=JSON.parse(await fs.readFile(path.join(root,'scripts/fixtures/p19-sections-replay.json'),'utf8'));
  const state=stateFor(),run=state.runs[0];
  // 只回放 run7 的全部冻结要求；沿用上面的离线派生画布合同，不冒充 run7 原文件验收。
  run.goalSupervisor={...run.goalSupervisor,...replay.goalSupervisor};
  const x=harness(state),before=structuredClone(state.board),args={operation:'apply',scope:'board',runId:run.id};
  const r=await x.exec(args);assert.equal(r.kind,'done');assert.equal(r.data.applied,true,JSON.stringify(r.data.unmet));
  assert.equal(r.data.preview.satisfied,true);assert.equal(x.writes,1);
  const receipt=r.data.receipt,expected={'原图':[run.tasks[0].inputs[0]],'放大':[run.tasks.find(t=>t.kind==='enhanceLocal').nodeId],'矢量':[run.tasks.find(t=>t.kind==='vectorize').nodeId]};
  assert.deepEqual(receipt.sections.map(s=>s.title),['原图','放大','矢量']);
  assert.deepEqual(Object.fromEntries(receipt.sections.map(s=>[s.title,s.nodeIds])),expected);
  assert.deepEqual(receipt.sectionSource.deliverableIds,['full-goal','derived-4','layout-4','derived-19','layout-19','delivery']);
  assert.equal(api.verifySemanticCanvasSections(state,run.id,receipt.sections,receipt.sectionSource),true);
  assert.deepEqual(state.board.edges,before.edges);
  for(const old of before.nodes)assert.deepEqual(state.board.nodes.find(n=>n.id===old.id).data,old.data);
  for(const s of receipt.sections)for(const id of s.nodeIds)assert.equal(state.board.nodes.find(n=>n.id===id).parentId,s.groupId);
  const groups=state.board.nodes.filter(n=>n.type==='group');assert.equal(groups.length,3);assert(groups.every(n=>!n.parentId));
  const once=structuredClone(state.board.nodes),again=await x.exec(args);assert.equal(again.kind,'done');assert.equal(again.data.applied,true);
  assert.deepEqual(again.data.receipt.sections,receipt.sections);assert.deepEqual(state.board.nodes,once);
  realRunEvidence.run7FrozenReplay={projection:'run7 全部冻结清单＋既有离线派生画布合同；未访问原产物',sections:expected,deliverableIds:receipt.sectionSource.deliverableIds,groupCount:groups.length,nestedGroupCount:groups.filter(n=>n.parentId).length,writes:x.writes};
});

await test('run8 冻结清单直接 apply：补充歧义进详细记录，用户三区成功且不套组',async()=>{
  const replay=JSON.parse(await fs.readFile(path.join(root,'scripts/fixtures/p19-sections-source-priority.json'),'utf8')).runs.find(r=>r.label==='run8');
  const state=stateFor(),run=state.runs[0];
  // 只替换冻结清单；派生成果沿用原离线合同投影，不冒充 run8 原文件的质量验收。
  run.goalSupervisor={...run.goalSupervisor,...replay.goalSupervisor};
  const x=harness(state),before=structuredClone(state.board),args={operation:'apply',scope:'board',runId:run.id};
  const result=await x.exec(args);assert.equal(result.kind,'done');assert.equal(result.data.applied,true,JSON.stringify(result.data.unmet));
  assert.equal(result.data.preview.satisfied,true);assert.equal(x.writes,1);
  const receipt=result.data.receipt,expected={'原图':[run.tasks[0].inputs[0]],'放大':[run.tasks.find(t=>t.kind==='enhanceLocal').nodeId],'矢量':[run.tasks.find(t=>t.kind==='vectorize').nodeId]};
  assert.deepEqual(receipt.sections.map(s=>s.title),['原图','放大','矢量']);
  assert.deepEqual(Object.fromEntries(receipt.sections.map(s=>[s.title,s.nodeIds])),expected);
  assert.deepEqual(receipt.sectionSource.deliverableIds,['full-goal','derived-4','layout-4','derived-18','delivery']);
  assert(receipt.sectionSource.notes.some(note=>note.includes('按原图、放大、矢量的顺序整理为三个分区')));
  assert.equal(api.verifySemanticCanvasSections(state,run.id,receipt.sections,receipt.sectionSource),true);
  assert.deepEqual(state.board.edges,before.edges);
  for(const old of before.nodes)assert.deepEqual(state.board.nodes.find(n=>n.id===old.id).data,old.data);
  for(const s of receipt.sections)for(const id of s.nodeIds)assert.equal(state.board.nodes.find(n=>n.id===id).parentId,s.groupId);
  const groups=state.board.nodes.filter(n=>n.type==='group');assert.equal(groups.length,3);assert(groups.every(n=>!n.parentId));
  const once=structuredClone(state.board.nodes),again=await x.exec(args);assert.equal(again.kind,'done');assert.equal(again.data.applied,true);
  assert.deepEqual(again.data.receipt.sections,receipt.sections);assert.deepEqual(state.board.nodes,once);
  realRunEvidence.run8FrozenReplay={projection:'run8 全部冻结清单＋既有离线派生画布合同；未访问原产物',sections:expected,notes:receipt.sectionSource.notes,deliverableIds:receipt.sectionSource.deliverableIds,groupCount:groups.length,nestedGroupCount:groups.filter(n=>n.parentId).length,writes:x.writes};
});

for(const verb of ['整理成','整理为','分成','分为'])for(const [open,close] of [['“','”'],['「','」'],['『','』'],['"','"'],["'","'"],['《','》']])for(const unit of ['个分区','栏','列','组'])await test(`列举解析 ${verb}${open}…${close}三${unit}`,()=>{
  const text=`完成后将画布${verb}${open}原图、放大、矢量${close}三${unit}`,p=api.parseFrozenSemanticSections(frozenFor([text]));
  assert.equal(p.requested,true);assert.deepEqual(p.sections.map(s=>s.title),['原图','放大','矢量']);assert.deepEqual(p.unmet,[]);
  assert.equal(p.direction,/栏|列/u.test(unit)?'LR':undefined);
});
for(const text of ['整理成“原图”、“放大”、“矢量”3个分区','分为《原图》/《放大》/《矢量》三组','整理为「摄影和绘画」/「成片」两组','整理成三个分区：原图、放大、矢量'])await test('列举及名称内分隔符 '+text,()=>{
  const p=api.parseFrozenSemanticSections(frozenFor([text]));assert.deepEqual(p.unmet,[]);assert.equal(p.sections.length,text.includes('摄影')?2:3);
  if(text.includes('摄影'))assert.equal(p.sections[0].title,'摄影和绘画');
});
await test('同目标重复集可合并，数量/顺序/方向真冲突仍拒绝',()=>{
  const p=api.parseFrozenSemanticSections(frozenFor(['分区：原图、放大、矢量','整理为“原图、放大、矢量”三个分区']));
  assert.deepEqual(p.unmet,[]);assert.deepEqual(p.deliverableIds,['layout-0','layout-1']);
  for(const texts of [['整理为“原图、放大”三个分区'],['分区：原图、放大','分区：放大、原图'],['分成两行：原图、放大','整理成“原图、放大”两栏'],['分为“原图、原图”两组']])assert(api.parseFrozenSemanticSections(frozenFor(texts)).unmet.length);
});

for(const [name,mutate] of [
  ['缺少派生证明',t=>delete t.attempts.at(-1).derived],
  ['检查未通过',t=>t.attempts.at(-1).derived.checks.find(q=>q.rule==='derived-dimensions').passed=false],
  ['证明节点错误',t=>t.attempts.at(-1).derived.nodeId='foreign'],
  ['输入签名过期',t=>t.attempts.at(-1).derived.inputSignature='stale'],
  ['资产哈希无效',t=>t.attempts.at(-1).derived.assets[0].sha256=''],
  ['最新尝试未知',t=>t.attempts.push({id:'unknown',status:'unknown'})],
])await test(name+'：成功状态和普通输出字段不能冒认成果',()=>{
  const state=stateFor(),run=state.runs[0],t=run.tasks[0];assert(api.agentDerivedEvidenceCurrent(run,t));mutate(t);assert.equal(api.agentDerivedEvidenceCurrent(run,t),undefined);
  const c=api.deriveSemanticCanvasSections(state,run.id);assert.equal(c.members.find(m=>m.nodeId===t.nodeId).category,'records');assert(c.unmet.some(u=>u.includes('缺少可证明的放大')));
});
for(const field of ['resultW','productionReady','svg'])await test('派生输出字段 '+field+' 改动不能沿用旧证明',()=>{
  const state=stateFor(),run=state.runs[0],t=run.tasks[field==='svg'?1:0],n=state.board.nodes.find(n=>n.id===t.nodeId);
  n.data[field]=field==='svg'?'changed':field==='productionReady'?false:100;
  assert.equal(api.deriveSemanticCanvasSections(state,run.id).members.find(m=>m.nodeId===t.nodeId).category,'records');
});

for(const sourceTitle of ['原图','原稿','源图','原始图','素材','输入','参考图'])await test('来源分区 '+sourceTitle+' 只接任务引用的既有图片',()=>{
  const state=stateFor(),run=state.runs[0],text=`分区：${sourceTitle}、放大、矢量`;
  run.goalSupervisor={...run.goalSupervisor,...frozenFor([text]).goalSupervisor};
  const source=state.board.nodes.find(n=>n.id===run.tasks[0].inputs[0]);
  state.board.nodes.push({...structuredClone(source),id:'unreferenced',data:{...source.data,name:sourceTitle}});
  const c=api.deriveSemanticCanvasSections(state,run.id);assert.deepEqual(c.unmet,[]);assert.deepEqual(titles(c)[sourceTitle],[source.id]);assert.equal(c.members.find(m=>m.nodeId==='unreferenced').category,'records');
  assert(c.members.filter(m=>m.source.kind==='run-media-output').every(m=>m.category!=='section-1'));
});
await test('任务产出即使被 inputs 引用也不能冒认来源；非图片不算',()=>{
  const state=stateFor(),run=state.runs[0];run.tasks[1].inputs=[run.tasks[0].nodeId];
  state.board.nodes.find(n=>n.id===run.tasks[0].inputs[0]).type='prompt';
  const c=api.deriveSemanticCanvasSections(state,run.id);assert.deepEqual(titles(c)['原图'],[]);assert(c.unmet.some(u=>u.includes('缺少可证明的原图')));
});
await test('多个来源分区无法唯一承接同一输入，不复制成员补数',()=>{
  const state=stateFor(),run=state.runs[0];run.goalSupervisor={...run.goalSupervisor,...frozenFor(['分区：原图、素材、放大、矢量']).goalSupervisor};
  const c=api.deriveSemanticCanvasSections(state,run.id);assert(c.unmet.length);assert.equal(c.members.find(m=>m.nodeId===run.tasks[0].inputs[0]).category,'records');
});
for(const [kind,alias] of [['enhanceLocal','放大'],['enhanceLocal','高清'],['enhanceLocal','超清'],['enhanceLocal','超分'],['vectorize','矢量'],['vectorize','SVG']])await test('无唯一文字引用时按派生种类兜底 '+kind+'/'+alias,()=>{
  const sections=api.parseFrozenSemanticSections(frozenFor([`分区：原图、${alias}、其他成果`]));
  const mapping=api.mapTaskToSemanticSection({id:'derived',kind,goal:'核验并保留原图',data:{}},[],sections);
  assert.equal(mapping.category,'section-2');assert.deepEqual(mapping.unmet,[]);
});
await test('明确的交付引用优先于派生兜底；普通任务不按种类猜归属',()=>{
  const sections=api.parseFrozenSemanticSections(frozenFor(['分区：原图、放大、SVG、定稿']));
  assert.equal(api.mapTaskToSemanticSection({id:'v',kind:'vectorize',goal:'交付定稿',data:{}},[],sections).category,'section-4');
  assert.equal(api.mapTaskToSemanticSection({id:'x',kind:'imageGen',goal:'保留原图',data:{}},[],sections).category,'records');
});
await test('派生任务同时引用多个产物分区，唯一种类兜底可消除歧义',()=>{
  const sections=api.parseFrozenSemanticSections(frozenFor(['分区：原图、放大、矢量']));
  for(const [kind,expected] of [['enhanceLocal','section-2'],['vectorize','section-3']]){
    const mapping=api.mapTaskToSemanticSection({id:kind,kind,goal:'保留原图，与放大和矢量共同交付',data:{}},[],sections);
    assert.equal(mapping.category,expected);assert.deepEqual(mapping.unmet,[]);
  }
});
await test('派生兜底无唯一候选保持 records 并在回执列出',async()=>{
  const state=stateFor(),run=state.runs[0],extra=structuredClone(run.tasks[0]),n=structuredClone(state.board.nodes.find(n=>n.id===extra.nodeId));
  extra.id='unmapped-derived';extra.nodeId=n.id='unmapped-derived-node';extra.goal='核验并保留原图';
  extra.attempts.at(-1).derived.taskId=extra.id;extra.attempts.at(-1).derived.nodeId=n.id;run.tasks.push(extra);state.board.nodes.push(n);
  const text='分区：原图、放大、高清、矢量';run.goalSupervisor={...run.goalSupervisor,...frozenFor([text]).goalSupervisor};
  // 两个明确引用分别填满放大与高清；额外派生任务无唯一兜底，不猜到其中一栏。
  run.tasks[0].goal='交付放大';const hd=structuredClone(extra),hdNode=structuredClone(n);hd.id='hd';hd.nodeId=hdNode.id='hd-node';hd.goal='交付高清';hd.attempts.at(-1).derived.taskId=hd.id;hd.attempts.at(-1).derived.nodeId=hd.nodeId;run.tasks.push(hd);state.board.nodes.push(hdNode);
  const x=harness(state),r=await x.exec({operation:'apply',scope:'board',runId:run.id});assert.equal(r.kind,'done');assert.equal(r.data.applied,true);
  assert(r.data.receipt.sectionSource.unmappedNodeIds.includes(n.id));assert(r.data.receipt.sections.find(s=>s.category==='records').nodeIds.includes(n.id));
});

await test('适配后快照一步排版，逐成员验证来源；变更输入或证据后验证拒绝',async()=>{
  const x=harness(),before=structuredClone(x.state.board),r=await x.exec({operation:'apply',scope:'board',runId:x.run.id});
  assert.equal(r.kind,'done');assert.equal(r.data.applied,true);assert.equal(x.writes,1);const receipt=r.data.receipt;
  realRunEvidence.layout={writes:x.writes,receipt};
  assert.equal(api.verifySemanticCanvasSections(x.state,x.run.id,receipt.sections,receipt.sectionSource),true);
  assert.deepEqual(x.state.board.edges,before.edges);for(const n of before.nodes)assert.deepEqual(x.state.board.nodes.find(v=>v.id===n.id).data,n.data);
  for(const mutate of [s=>s.board.nodes.find(n=>n.id===x.run.tasks[0].inputs[0]).data.src+='changed',s=>s.runs[0].tasks[0].attempts.at(-1).derived.checks[0].passed=false,s=>s.runs[0].tasks[0].inputs=[]]){
    const changed=structuredClone(x.state);mutate(changed);assert.equal(api.verifySemanticCanvasSections(changed,x.run.id,receipt.sections,receipt.sectionSource),false);
  }
  const changed=structuredClone(receipt.sections);changed.find(s=>s.title==='原图').nodeIds=[x.run.tasks[0].nodeId];assert.equal(api.verifySemanticCanvasSections(x.state,x.run.id,changed,receipt.sectionSource),false);
});
await test('自定义三区只有过程记录时不生成其他组，记录留在分区外并完整核验',async()=>{
  const x=harness(),record=x.run.id+'_quality',r=await x.exec({operation:'apply',scope:'board',runId:x.run.id});
  assert.equal(r.kind,'done');assert.equal(r.data.applied,true);const receipt=r.data.receipt;
  assert.deepEqual(receipt.sections.map(s=>s.title),['原图','放大','矢量']);
  assert.deepEqual(receipt.sectionSource.processNodeIds,[record]);
  x.run.goalSupervisor.toolReceipts.push({id:'process-layout',tool:'canvas.arrange',status:'done',args:{operation:'apply'},result:{kind:'done',data:r.data}});
  assert.match(api.deriveAgentRunPresentation(x.run,{boardId:x.run.boardId,nodes:x.state.board.nodes}).layoutStatus,/1 个过程记录保留在成果分区外/);
  const n=x.state.board.nodes.find(n=>n.id===record);assert.equal(n.parentId,undefined);
  for(const s of receipt.sections)assert.equal(api.semanticBoxesOverlap(api.semanticWorldBounds(n,x.state.board.nodes),s.bounds),false);
  assert.equal(api.verifySemanticCanvasSections(x.state,x.run.id,receipt.sections,receipt.sectionSource),true);
  const forged=structuredClone(receipt.sectionSource);forged.processNodeIds=[];
  assert.equal(api.verifySemanticCanvasSections(x.state,x.run.id,receipt.sections,forged),false,'不能漏报过程节点');
  const changed=structuredClone(x.state);changed.board.nodes.find(n=>n.id===record).data.text+='篡改';
  assert.equal(api.verifySemanticCanvasSections(changed,x.run.id,receipt.sections,receipt.sectionSource),false,'过程节点来源仍须核验');
  const moved=structuredClone(x.state);moved.board.nodes.find(n=>n.id===record).position={x:receipt.sections[0].bounds.x,y:receipt.sections[0].bounds.y};
  assert.equal(api.verifySemanticCanvasSections(moved,x.run.id,receipt.sections,receipt.sectionSource),false,'过程节点不能与分区重叠');
  const wrongSide=structuredClone(x.state);wrongSide.board.nodes.find(n=>n.id===record).position={x:-99999,y:-99999};
  assert.equal(api.verifySemanticCanvasSections(wrongSide,x.run.id,receipt.sections,receipt.sectionSource),false,'过程节点须保留在成果区末侧');
});
await test('多个过程记录排在成果区同侧，彼此及成果区均不重叠',async()=>{
  const state=stateFor(),run=state.runs[0],note=state.board.nodes.find(n=>n.id===run.id+'_quality');
  for(let i=0;i<2;i++)state.board.nodes.push({...structuredClone(note),id:'extra-process-'+i});
  const x=harness(state),r=await x.exec({operation:'apply',scope:'board',runId:run.id});assert.equal(r.kind,'done');
  const receipt=r.data.receipt,ids=receipt.sectionSource.processNodeIds;assert.deepEqual(ids,[run.id+'_quality','extra-process-0','extra-process-1'].sort());
  const bounds=ids.map(id=>api.semanticWorldBounds(state.board.nodes.find(n=>n.id===id),state.board.nodes));
  for(let i=0;i<bounds.length;i++){
    assert(bounds[i].x>=Math.max(...receipt.sections.map(s=>s.bounds.x+s.bounds.width)));
    for(const s of receipt.sections)assert(!api.semanticBoxesOverlap(bounds[i],s.bounds));
    for(let j=0;j<i;j++)assert(!api.semanticBoxesOverlap(bounds[i],bounds[j]));
  }
  assert.equal(api.verifySemanticCanvasSections(state,run.id,receipt.sections,receipt.sectionSource),true);
});
await test('已在既有组内或固定且无法避碰的过程记录不拆组、不虚报三区成功',async()=>{
  for(const mode of ['existing-group','fixed-overlap']){
    const state=stateFor(),run=state.runs[0],note=state.board.nodes.find(n=>n.id===run.id+'_quality');
    if(mode==='existing-group'){note.parentId='existing-group';state.board.nodes.push({id:'existing-group',type:'group',position:{x:0,y:0},data:{status:'idle',title:'用户保留组'}});}
    else {note.data.locked=true;const second={...structuredClone(note),id:'fixed-process-overlap'};state.board.nodes.push(second);}
    const x=harness(state),before=structuredClone(state.board),r=await x.exec({operation:'apply',scope:'board',runId:run.id});
    assert.equal(r.kind,'done');assert.equal(r.data.satisfied,false);assert(r.data.unmet.some(s=>/过程记录/u.test(s)));assert.equal(x.writes,0);assert.deepEqual(state.board,before);
  }
});
await test('用户明确要求其他分区时保留原来的过程记录分组',async()=>{
  const state=stateFor(),run=state.runs[0],extra=structuredClone(run.tasks[0]),node=structuredClone(state.board.nodes.find(n=>n.id===extra.nodeId));
  extra.id='explicit-other';extra.nodeId=node.id='explicit-other-node';extra.goal='交付其他';
  extra.attempts.at(-1).derived.taskId=extra.id;extra.attempts.at(-1).derived.nodeId=node.id;run.tasks.push(extra);state.board.nodes.push(node);
  run.goalSupervisor={...run.goalSupervisor,...frozenFor(['分区：原图、放大、矢量、其他']).goalSupervisor};
  const x=harness(state),r=await x.exec({operation:'apply',scope:'board',runId:run.id});assert.equal(r.kind,'done');assert.equal(r.data.applied,true);
  assert(r.data.receipt.sections.some(s=>s.title==='其他'&&s.nodeIds.includes(node.id)));
  assert(r.data.receipt.sections.some(s=>s.title==='过程记录'&&s.nodeIds.includes(run.id+'_quality')));
  assert.equal(api.verifySemanticCanvasSections(state,run.id,r.data.receipt.sections,r.data.receipt.sectionSource),true);
});
for(const operation of ['preview','apply'])for(const field of ['names','groupTitle'])await test(operation+' '+field+' 前置拒绝经真实总控返回 blocked，零写入',async()=>{
  const x=harness(),before=structuredClone(x.state),args={operation,scope:'board',runId:x.run.id,[field]:field==='names'?{[x.run.tasks[0].inputs[0]]:'原图'}:'原图'};
  const r=await x.exec(args);assert.equal(r.kind,'error');assert.equal(r.phase,'precondition');assert.match(r.error,/分区由任务来源派生，请去掉 names\/groupTitle 直接调用/u);
  const hostResult=await x.hostExec(args);assert.equal(hostResult.kind,'blocked');assert.match(hostResult.reason,/未执行/u);
  realRunEvidence.rejectedParameters.push({operation,field,phase:r.phase,kind:hostResult.kind,reason:hostResult.reason,writes:x.writes});
  assert.equal(x.writes,0);assert.deepEqual(x.state,before);assert.match(x.def.description,/names\/groupTitle/u);
});
await test('预览后输入归属变化必须重新预览，不能提交旧分区',async()=>{
  const x=harness(),p=await x.exec({operation:'preview',scope:'board',runId:x.run.id});assert.equal(p.data.satisfied,true);
  x.run.tasks[0].inputs=[];const r=await x.exec({operation:'apply',handle:p.data.handle});assert.equal(r.phase,'precondition');assert.equal(x.writes,0);
});

assert.equal(createHash('sha256').update(await fs.readFile(fixturePath)).digest('hex'),fixtureHash,'磁盘快照必须保持原样');
assert.equal(network,0);
const report={passed:rows.filter(r=>r.status==='PASS').length,failed:rows.filter(r=>r.status==='FAIL').length,network,fixturePath:path.relative(root,fixturePath),fixtureHash,snapshotAdaptations,realRunEvidence,rows};
await fs.writeFile(path.join(out,'summary.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({passed:report.passed,failed:report.failed,network,out,snapshotAdaptations}));if(report.failed)process.exitCode=1;
