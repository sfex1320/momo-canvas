// P18-G2：真实纯模块与能力工厂；无网络、模型、桌面数据或历史夹具依赖。
import assert from 'node:assert/strict';
import { isolateLocalGoalTemplates } from './qa/agent-test-support.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';

const root=process.cwd(),require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const out=process.env.MOMO_QA_EVIDENCE??path.join(root,'work/build-cache/p18-g2/unit');
await fs.mkdir(out,{recursive:true});
globalThis.fetch=()=>{throw Error('G2 单测禁止网络与模型请求');};
const bundled=await build({stdin:{contents:[
  './src/core/agentRuntime/semanticCanvasSections','./src/core/agentRuntime/semanticCanvasLayout',
  './src/core/agentRuntime/workbenchTools','./src/core/agentRuntime/canvasLayout',
  './src/modules/agent/agentRunPresentation',
  './src/core/agentRuntime/fingerprint',
].map(p=>`export * from '${p}';`).join('\n'),resolveDir:root,loader:'ts'},bundle:true,platform:'node',format:'cjs',packages:'external',write:false,plugins:[{name:'应用边界隔离',setup(b){
  b.onResolve({filter:/.*/},a=>a.kind==='dynamic-import'?{path:a.path,external:true}:a.path.endsWith('/capability/index')?{path:'registry',namespace:'g2'}:undefined);
  b.onLoad({filter:/.*/,namespace:'g2'},()=>({contents:'export const registerCapability=()=>{};',loader:'ts'}));
}}]});
const module={exports:{}};new Function('module','exports','require',bundled.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
const rows=[];
async function test(name,fn){try{await fn();rows.push({name,status:'PASS'});console.log('PASS '+name);}catch(e){rows.push({name,status:'FAIL',error:e.stack});console.error('FAIL '+name+': '+e.message);}}
const requirement=(id,sourceText,kind='layout')=>({id,title:sourceText,sourceText,kind,required:true,source:'original-goal'});
function runFor(text){return {schemaVersion:1,id:'g2',boardId:'b',conversationId:'c',goal:text,revision:1,status:'paused',mode:'autonomous',applied:true,summary:'',assumptions:[],questions:[],events:[],tasks:[],limits:{maxCalls:24,maxCost:0,maxRetries:2,maxParallel:2,perModelParallel:1,timeoutMs:600000,allowUnknownCost:false},goalSupervisor:{enabled:true,schemaVersion:1,originalGoal:text,manifestFrozen:true,deliverables:[requirement('layout',text)],receipts:[],toolReceipts:[],coverage:[],phase:'ready',round:0,maxRounds:24,reworkCount:0,reworkedTaskIds:[],autoResume:true,modelKey:'qa',modelsSignature:'qa',createdAt:1,updatedAt:1}};}
const node=(id,type='prompt',data={text:id})=>({id,type,position:{x:700,y:500},width:320,height:220,data:{status:'idle',...data}});
function mediaTask(run,id,goal){const n=node('node-'+id,'imageGen',{results:['data:image/png;base64,'+id]}),output=api.agentFingerprint({results:n.data.results});const t={id,nodeId:n.id,kind:'imageGen',goal,data:{},dependsOn:[],inputs:[],skills:[],agent:'production',status:'succeeded',outputFingerprint:output,outputAssetIds:['asset-'+id],quality:[],attempts:[{id:'attempt-'+id,status:'done',outputFingerprint:output,assetIds:['asset-'+id],finishedAt:10}]};run.tasks.push(t);return n;}
function stateFor(text='分区：原图、放大、矢量'){
  const run=runFor(text);run.goalSupervisor.deliverables.push(requirement('source','原图：保留输入图片','image'),requirement('large','放大：交付高清图片','image'),requirement('vector','矢量：交付可编辑图形','image'));
  // 来源区使用任务实际引用的既有图片；任务产物不能冒认原图。
  const nodes=[node('node-a','image',{src:'data:image/png;base64,source'}),mediaTask(run,'b','交付 large'),mediaTask(run,'c','交付 vector')];run.tasks.forEach(t=>t.inputs=['node-a']);
  run.goalSupervisor.originalGoal += '。原图：保留输入图片。放大：交付高清图片。矢量：交付可编辑图形';
  return {conversationId:'c',board:{loaded:true,activeId:'b',nodes,edges:[]},runs:[run]};
}
function harness(state={conversationId:'c',board:{loaded:true,activeId:'b',nodes:[node('a'),node('b')],edges:[]},runs:[]},options={}){
  const ctx={channel:'assistant',boardId:'b',signal:new AbortController().signal},undo=[];let applies=0,nonce=0;
  const ports={peek:()=>state,read:async()=>{if(options.read)return options.read(state,ctx);return state;},nonce:()=>String(++nonce),apply:(id,fp,tx)=>{assert.equal(id,state.board.activeId);assert.equal(fp,api.workbenchBoardFingerprint(state.board.nodes,state.board.edges));const next=api.materializeWorkbenchTransaction(state.board.nodes,state.board.edges,tx);undo.push(structuredClone(state.board.nodes));applies++;state.board.nodes=next;}};
  const def=api.createAgentWorkbenchTools(ports)[0];
  return {state,ctx,undo,get applies(){return applies;},exec:args=>def.run(def.validate(args),ctx),def};
}

for(const text of ['分区：原图、放大、矢量','按 原图/放大/矢量 分组','分成三栏：原图，放大和矢量','分区: 原图,放大,矢量'])await test('解析冻结分区 '+text,()=>{
  const run=runFor(text);assert.equal(api.requiresSemanticCanvasSections(run),true);
  const p=api.parseFrozenSemanticSections(run);assert.deepEqual(p.sections.map(s=>s.title),['原图','放大','矢量']);assert.equal(p.sourceText,text);assert.deepEqual(p.unmet,[]);
});
for(const [text,titles,direction] of [
  ['分区：右：矢量、左：原图、中：放大',['原图','放大','矢量'],'LR'],
  ['分成两区：下方 放大、上方 原图',['原图','放大'],'TB'],
  ['左侧：原图，中间：放大，右侧：矢量',['原图','放大','矢量'],'LR'],
  ['分区：「摄影和绘画」/「成片」',['摄影和绘画','成片'],undefined],
])await test('方位及引用 '+text,()=>{assert.equal(typeof api.parseFrozenSemanticSections,'function');const p=api.parseFrozenSemanticSections(runFor(text));assert.deepEqual(p.sections.map(s=>s.title),titles);assert.equal(p.direction,direction);assert.deepEqual(p.unmet,[]);});
for(const text of ['分成三栏：原图、放大','分成两栏：下方 放大、上方 原图','分区：原图、原图','分区：左原图、右放大、下矢量','分区：左原图、左放大','分区：原图或放大、矢量','按内容自动分区'])await test('歧义返回 unmet '+text,()=>{assert.equal(typeof api.parseFrozenSemanticSections,'function');assert(api.parseFrozenSemanticSections(runFor(text)).unmet.length>0);});
await test('无分区走普通 DAG；不从可变目标伪造冻结要求',()=>{const r=runFor('生成一张图');assert.equal(api.requiresSemanticCanvasSections(r),false);r.goal='分区：原图、放大、矢量';assert.equal(api.requiresSemanticCanvasSections(r),false);assert.deepEqual(api.parseFrozenSemanticSections(r).sections,[]);});
await test('冲突分区声明拒绝；相同来源重叠可去重',()=>{const r=runFor('分区：原图、放大');r.goalSupervisor.deliverables.push(requirement('other','分区：放大、原图'));assert(api.parseFrozenSemanticSections(r).unmet.length);r.goalSupervisor.deliverables[1].sourceText='分区：原图、放大';assert.deepEqual(api.parseFrozenSemanticSections(r).unmet,[]);});
await test('交付行 ID 映射真实成果；中间产物不因被消费而丢失',()=>{const s=stateFor();s.runs[0].tasks[1].dependsOn=['b'];const c=api.deriveSemanticCanvasSections(s,'g2');assert.deepEqual(c.unmet,[]);assert.deepEqual(c.members.map(m=>m.category),['section-1','section-2','section-3']);assert.equal(c.members[0].source.kind,'run-input-node');assert.deepEqual(c.members[1].source.deliverableIds,['large']);});
await test('goal 原文和 deliverable 引用映射，不按节点名猜',()=>{const s=stateFor();s.runs[0].tasks[0].goal='交付放大';s.runs[0].tasks[1].goal='可编辑输出';s.runs[0].tasks[1].data.deliverable='vector';s.board.nodes[1].data.name='矢量';assert.deepEqual(api.deriveSemanticCanvasSections(s,'g2').members.map(m=>m.category),['section-1','section-2','section-3']);});
await test('A/B/C 分区按完整引用映射，drawing 中的 a 不冒认 A',()=>{
  const r=runFor('分区：A、B、C');r.goalSupervisor.deliverables.push(...['A','B','C'].map(title=>({...requirement('req-'+title.toLowerCase(),title,'image'),title})));
  const nodes=['A','B','C'].map(title=>mediaTask(r,title.toLowerCase(),'交付 req-'+title.toLowerCase()));nodes.push(mediaTask(r,'unknown','drawing'),mediaTask(r,'b-extra','Create drawing for B'));
  const c=api.deriveSemanticCanvasSections({conversationId:'c',board:{activeId:'b',nodes,edges:[]},runs:[r]},'g2');assert.deepEqual(c.unmet,[]);assert.equal(c.members.find(m=>m.nodeId==='node-unknown').category,'records');assert.equal(c.members.find(m=>m.nodeId==='node-b-extra').category,'section-2');assert.deepEqual(c.unmappedNodeIds,['node-unknown']);
});
await test('英文多词分区接受空白和全半角引用，Work 不命中 Workshop',()=>{
  const r=runFor('分区：Original image / Final Work');r.goalSupervisor.deliverables.push(requirement('req-original','Original image','image'),requirement('req-final','Final Work','image'));
  const nodes=[mediaTask(r,'original','交付 req-original'),mediaTask(r,'final','交付 Ｆｉｎａｌ　Ｗｏｒｋ'),mediaTask(r,'unknown','Final Workshop')],c=api.deriveSemanticCanvasSections({conversationId:'c',board:{activeId:'b',nodes,edges:[]},runs:[r]},'g2');
  assert.deepEqual(c.unmet,[]);assert.deepEqual(c.members.map(m=>m.category),['section-1','section-2','records']);
});
await test('映射不到的成果进其他，回执列节点和原句，完整重验',async()=>{const s=stateFor();s.board.nodes.push(mediaTask(s.runs[0],'d','未归类成果'));const x=harness(s),r=(await x.exec({operation:'apply',scope:'board',runId:'g2'})).data;assert.equal(r.applied,true);assert.equal(r.preview.satisfied,true);assert.equal(r.receipt.sectionSource.text,'分区：原图、放大、矢量');assert.deepEqual(r.receipt.sectionSource.unmappedNodeIds,['node-d']);assert.deepEqual(r.receipt.sections.map(s=>s.title),['原图','放大','矢量','其他']);assert.deepEqual(r.receipt.sections.at(-1).nodeIds,['node-d']);assert.equal(api.verifySemanticCanvasSections(s,'g2',r.receipt.sections,r.receipt.sectionSource),true);const corrupt=structuredClone(r.receipt.sectionSource);corrupt.text='分区：原图、放大';assert.equal(api.verifySemanticCanvasSections(s,'g2',r.receipt.sections,corrupt),false);});
await test('任务引用多个交付分区时不猜归属且零写入',async()=>{const s=stateFor();s.runs[0].tasks[0].goal='交付 large 和 vector';const x=harness(s),r=(await x.exec({operation:'apply',scope:'board',runId:'g2'})).data;assert.equal(r.satisfied,false);assert(r.unmet.some(u=>/b/.test(u)));assert.equal(x.applies,0);});
await test('方位要求决定实际布局方向，冲突方向 unmet',async()=>{const x=harness(stateFor('分区：左原图、中放大、右矢量'));const r=(await x.exec({operation:'apply',scope:'board',runId:'g2',direction:'TB'})).data;assert.equal(r.satisfied,false);assert.equal(x.applies,0);});
await test('原文已有其他分区时，未映射成果并入同区，不创建重名其他组',async()=>{const s=stateFor('分区：原图、放大、矢量、其他');s.board.nodes.push(mediaTask(s.runs[0],'d','未归类成果'));const x=harness(s),r=(await x.exec({operation:'apply',scope:'board',runId:'g2'})).data;assert.equal(r.applied,true);assert.deepEqual(r.receipt.sections.map(s=>s.title),['原图','放大','矢量','其他']);assert.deepEqual(r.receipt.sectionSource.unmappedNodeIds,['node-d']);assert.equal(api.verifySemanticCanvasSections(s,'g2',r.receipt.sections,r.receipt.sectionSource),true);});
await test('一步与两步结果相同；完整预览且只提交一次、一次撤销',async()=>{const x=harness(),before=structuredClone(x.state.board.nodes),one=(await x.exec({operation:'apply',scope:'board',direction:'TB',gap:90})).data;assert.equal(one.applied,true);assert.equal(x.applies,1);assert.equal(x.undo.length,1);assert(Array.isArray(one.preview.positions));const y=harness(),p=(await y.exec({operation:'preview',scope:'board',direction:'TB',gap:90})).data,two=(await y.exec({operation:'apply',handle:p.handle})).data;assert.deepEqual(x.state.board,y.state.board);assert.deepEqual(one.receipt,two.receipt);assert.deepEqual(one.preview.positions,p.positions);assert.deepEqual(x.undo.pop(),before);});
await test('普通 DAG 一步应用也在运行卡片投影里显示实际路线',async()=>{const x=harness(),r=runFor('整理画布'),result=await x.exec({operation:'apply',scope:'board'});r.goalSupervisor.toolReceipts=[{id:'layout',tool:'canvas.arrange',args:{operation:'apply',scope:'board'},status:'done',result:{kind:'done',data:result.data}}];const view=api.deriveAgentRunPresentation(r,{boardId:'b',nodes:x.state.board.nodes});assert.match(view.layoutStatus,/一次预览并应用/);});
for(const flag of [{locked:true},{status:'running'},{posterLayerId:'poster'}])await test('一步保留固定/运行/海报 '+JSON.stringify(flag),async()=>{const x=harness();Object.assign(x.state.board.nodes[0].data,flag);const before=structuredClone(x.state.board.nodes[0]);await x.exec({operation:'apply',scope:'board'});assert.deepEqual(x.state.board.nodes[0],before);});
await test('一步保留原组内部相对位置',async()=>{const x=harness(),g=node('group','group',{title:'原组'}),child=node('child');child.parentId='group';child.position={x:32,y:56};x.state.board.nodes.push(g,child);await x.exec({operation:'apply',scope:'board'});assert.deepEqual(x.state.board.nodes.find(n=>n.id==='child'),child);});
await test('一步读取期间身份变化/取消/节点集合变化均不提交',async()=>{for(const mode of ['identity','abort','nodes']){const x=harness(undefined,{read:async(s,ctx)=>{const captured=structuredClone(s);if(mode==='identity')s.conversationId='other';if(mode==='abort')throw new DOMException('已取消','AbortError');if(mode==='nodes')s.board.nodes.push(node('late'));return captured;}});await assert.rejects(x.exec({operation:'apply',scope:'board'}));assert.equal(x.applies,0);}});
await test('有 handle 的 apply 仍核对回显、不回退一步',async()=>{const x=harness(),p=(await x.exec({operation:'preview',scope:'board'})).data;await assert.rejects(x.exec({operation:'apply',handle:p.handle,direction:'TB'}),/回显/);assert.equal(x.applies,0);await assert.rejects(x.exec({operation:'apply',handle:'bad',scope:'board'}),/句柄/);});
let decisionApi;
async function decisionModule(){
  if(decisionApi)return decisionApi;
  const result=await build({stdin:{contents:"export {runAgentGoalSupervisor,assertDistinctAgentGoalOptions} from './src/core/agentRuntime/goalSupervisor';",resolveDir:root,loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'隔离规划副作用',setup(b){
    isolateLocalGoalTemplates(b);
    b.onResolve({filter:/goalPlan$/},()=>({path:'plan-boundary',namespace:'g2-wait'}));
    b.onLoad({filter:/.*/,namespace:'g2-wait'},()=>({contents:"export const appendAgentGoalPlan=()=>{throw Error('禁止规划写入')};export const freezeAgentGoalManifest=()=>{throw Error('禁止冻结写入')};export const verifyAgentGoalCompletion=()=>{throw Error('禁止完成写入')};export const agentGoalCurrentPassedTexts=()=>{throw Error('禁止交付证据查询')};",loader:'ts'}));
  }}]});
  const m={exports:{}};new Function('module','exports','require',result.outputFiles[0].text)(m,m.exports,require);return decisionApi=m.exports;
}
await test('选项按全半角、空白、大小写拒重，保留独立选项原文',async()=>{const api=await decisionModule();for(const options of [['继续',' 继 续 '],['ＡＢＣ','abc'],['Retry now',' retry\u3000NOW '],['é','e\u0301']])assert.throws(()=>api.assertDistinctAgentGoalOptions(options),/重复.*重发/);assert.doesNotThrow(()=>api.assertDistinctAgentGoalOptions(['继续','停止']));});
await test('真实总控在决定校验阶段拒绝重复选项，并持久反馈后接受重发',async()=>{
  const api=await decisionModule();
  let r=runFor('关键问题'),calls=0;const decisions=[['继续',' 继 续 '],['继续','停止']].map(options=>({action:'wait',summary:'询问操作选择',question:{id:'choice',text:'是否继续？',options,requirementChange:false}}));
  const ports={get:()=>r,change:async update=>{r=update(structuredClone(r));},model:()=>({key:'qa',signature:'qa',estimatedCost:0}),callModel:async request=>{assert(calls<2);if(calls===1)assert.match(JSON.parse(request.user).decisionFeedback.lastRejected.error,/重复.*重发/);return JSON.stringify(decisions[calls++]);},appendTasks:async()=>{throw Error('禁止追加')},reworkTask:async()=>{throw Error('禁止返工')},executeBatch:async()=>{throw Error('禁止执行')}};
  await api.runAgentGoalSupervisor(ports,new AbortController().signal);assert.equal(calls,2);assert.deepEqual(r.goalSupervisor.receipts.map(v=>v.status),['invalid','accepted']);assert.equal(r.goalSupervisor.phase,'waiting_user');assert.deepEqual(r.goalSupervisor.question.options,['继续','停止']);
});

function textTask(id,goal,texts){return {id,nodeId:'node-'+id,kind:'llmText',goal,data:{},dependsOn:[],inputs:[],agent:'script',skills:[],status:'succeeded',quality:[],outputAssetIds:[],attempts:texts.map((text,i)=>({id:id+'-'+i,status:'done',textOutput:text,finishedAt:10+i*10}))};}
await test('同任务已完成返工版本折叠，当前在上，旧版仍能定位',()=>{const r=runFor('写短文'),t=textTask('story','剧本',['旧文','新文']);r.tasks=[t];r.events=[{type:'repair',taskId:t.id,at:15,message:'局部返工'}];const board={boardId:'b',nodes:[node(t.nodeId,'llmText',{result:'新文'})]},v=api.deriveAgentRunPresentation(r,board);assert.deepEqual(v.results.filter(x=>x.kind==='text').map(x=>x.text),['新文']);assert.equal(v.oldVersions.length,1);assert.equal(v.oldVersions[0].versionNote,'已被第 2 版替换');assert.equal(v.oldVersions[0].title,'文本创作 · 剧本 · 第 1 版','旧版本保留完整短标题与版号');assert.equal(v.oldVersions[0].text,'旧文');assert.deepEqual(api.selectAgentRunResultNodes(v,board,t.nodeId),[t.nodeId]);});
await test('已保存 note 精确作废目标，不靠相似标题或自由说明猜测',()=>{const r=runFor('创作'),old=textTask('old','人物小传',['旧文']),fresh=textTask('new','人物小传修正',['新文']);const text='人物小传版本说明：节点「人物小传」为旧版，已作废，仅保留供对照；请以节点「人物小传修正」中的修正版为准。';r.tasks=[old,fresh,{id:'notice',nodeId:'notice',kind:'note',goal:'标记旧版',status:'succeeded',data:{text},attempts:[],acceptedStaticText:{text,source:'canvas-static'}}];const board={boardId:'b',nodes:r.tasks.map(t=>node(t.nodeId,t.kind,{result:t.attempts.at(-1)?.textOutput}))};let v=api.deriveAgentRunPresentation(r,board);assert.deepEqual(v.results.filter(x=>x.taskId).map(x=>x.taskId),['new']);assert.equal(v.oldVersions[0].versionNote,'已标作废');assert.equal(v.oldVersions[0].title,'文本创作 · 人物小传 · 第 1 版','作废旧稿保留任务短标题与版号');assert.deepEqual(api.selectAgentRunResultNodes(v,board),[fresh.nodeId]);assert.deepEqual(api.selectAgentRunResultNodes(v,board,old.nodeId),[old.nodeId]);r.tasks.at(-1).status='pending';v=api.deriveAgentRunPresentation(r,board);assert.equal(v.oldVersions.length,0);});
await test('失败或在途尝试不构成替换，普通故事里的作废字样无效',()=>{const r=runFor('创作'),t=textTask('story','剧本',['原文']);t.attempts.push({id:'new',status:'failed'});r.tasks=[t];const v=api.deriveAgentRunPresentation(r,{boardId:'b',nodes:[]});assert.deepEqual(v.oldVersions,[]);});
await test('新候选仍需核对时，不把生成完成推断为已替换旧稿',()=>{const r=runFor('创作'),t=textTask('story','剧本',['旧稿','待核对候选']);t.status='needs_review';r.tasks=[t];const v=api.deriveAgentRunPresentation(r,{boardId:'b',nodes:[]});assert.deepEqual(v.oldVersions,[]);});
await test('图片旧尝试也标替换；旧版节点缺失则不允许定位',()=>{const s=stateFor(),t=s.runs[0].tasks[0];t.attempts.unshift({id:'old-image',status:'done',assetIds:['old-asset'],finishedAt:1});const v=api.deriveAgentRunPresentation(s.runs[0],{boardId:'b',nodes:s.board.nodes});assert(v.oldVersions.some(v=>v.id.includes('old-image')&&v.versionNote==='已被第 2 版替换'));assert.deepEqual(api.selectAgentRunResultNodes(v,{boardId:'b',nodes:[]},t.nodeId),[]);});

const report={passed:rows.filter(r=>r.status==='PASS').length,failed:rows.filter(r=>r.status==='FAIL').length,rows};await fs.writeFile(path.join(out,'summary.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:report.passed,failed:report.failed}));if(report.failed)process.exitCode=1;
