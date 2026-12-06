import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';
import {loadAgentTestModule} from './qa/agent-test-support.mjs';

// 防止执行要求重新流入用户标题，也守住新增能力的中文名称覆盖。
const entry='src/core/agentRuntime/taskDisplayTitle.ts';
assert(await fs.access(entry).then(()=>true,()=>false),'缺少统一任务短标题模块');
const {agentTaskDisplayTitle,agentTaskKindName}=await loadAgentTestModule(entry);
const {agentRunUserStatus}=await loadAgentTestModule('src/core/agentRuntime/agentUserStatus.ts');
const {AGENT_DERIVED_CAPABILITIES}=await loadAgentTestModule('src/core/agentRuntime/derivedCapabilities/index.ts');
const {imageEditOperations}=await loadAgentTestModule('src/core/agentRuntime/derivedCapabilities/imageEdit.ts');
const {ENHANCE_ENGINES}=await loadAgentTestModule('src/core/types.ts');
const fixture=JSON.parse(await fs.readFile('scripts/qa/fixtures/agent-task-display-title.json','utf8'));
const internal=/n_[\w-]+|agent_[\w-]+|QetqsZRY|[a-f0-9]{16,}|总控|账本|回执|候选|封存|指纹|revision/iu;
const before=JSON.stringify(fixture),titles=fixture.map(t=>agentTaskDisplayTitle(t,t.output));
assert.deepEqual(titles,['本地放大 · 4096×4096','智能矢量 · 35 条路径']);
for(const title of titles) assert(!internal.test(title),title);
assert.equal(agentTaskDisplayTitle(fixture[0]),'本地放大 · 长边 4096');
assert.equal(agentTaskDisplayTitle({...fixture[0],data:{factor:4}}),'本地放大 · 4 倍');
const run9Task={kind:'enhanceLocal',data:{factor:4.824499411071849,engine:'local'},goal:fixture[0].goal};
const originalRun9=structuredClone(run9Task);
assert.equal(agentTaskDisplayTitle(run9Task),'本地放大 · 4.82 倍','run9 无 target、无产物时只显示两位小数');
for(const [factor,title] of [[4.824499411071849,'本地放大 · 4.82 倍'],[4,'本地放大 · 4 倍'],[1.5,'本地放大 · 1.5 倍'],[1.999,'本地放大 · 2 倍']]){
 assert.equal(agentTaskDisplayTitle({...run9Task,data:{...run9Task.data,factor}}),title,'倍率最多两位小数，末尾 0 去掉');
}
assert.equal(agentTaskDisplayTitle(run9Task,fixture[0].output),titles[0],'有产物时仍优先使用实际尺寸');
assert.deepEqual(run9Task,originalRun9,'舍入只能修改展示副本，不能改写原始倍率');
assert.equal(agentRunUserStatus({status:'running',tasks:[{...run9Task,status:'running'}]},{delivered:false,stats:{active:1,activeDone:0},results:[]}).message,'正在本地放大 · 4.82 倍。完成后会继续下一项，并在这里展示成果。');
assert.equal(agentTaskDisplayTitle({...fixture[0],data:{target:'4k'}}),'本地放大 · 长边 3840');
assert.equal(agentTaskDisplayTitle({...fixture[0],data:{target:{longEdge:2048}}},fixture[0].output),titles[0],'实际尺寸优先于目标');
assert.equal(agentTaskDisplayTitle({...fixture[0],data:{target:'无效'}}),'本地放大','旧稿的无效目标不能让展示崩溃');
assert.equal(agentTaskDisplayTitle(fixture[1],{pathCount:35,width:999,height:999}),titles[1],'矢量显示路径数');
assert.equal(agentTaskDisplayTitle(fixture[1],{pathCount:NaN}),'智能矢量');
assert.equal(agentTaskDisplayTitle(fixture[0],{width:Infinity,height:-1}),'本地放大 · 长边 4096');
for(const engine of ENHANCE_ENGINES) assert.equal(agentTaskKindName({kind:'enhanceLocal',data:{engine:engine.value}}),engine.label);
for(const [kind,c] of Object.entries(AGENT_DERIVED_CAPABILITIES)){
 const name=agentTaskKindName({kind,data:{}});
 assert.match(name,/[\u4e00-\u9fff]/u,kind+' 必须有中文名称');
 if(kind!=='enhanceLocal') assert.equal(name,c.assetName.replace(/^Agent\s*/u,'').replace(/结果$/u,''),'复用能力登记名称：'+kind);
}
for(const op of Object.values(imageEditOperations)) assert.equal(agentTaskDisplayTitle({kind:'imageEdit',data:{operation:op.operation},goal:fixture[0].goal}),op.label);
const runner=ts.createSourceFile('runner.ts',await fs.readFile('src/core/runner.ts','utf8'),ts.ScriptTarget.Latest,true);
let registry;
const visit=n=>{if(ts.isVariableDeclaration(n)&&n.name.getText(runner)==='RUNNERS')registry=n.initializer;ts.forEachChild(n,visit);};visit(runner);
assert(registry&&ts.isObjectLiteralExpression(registry),'读取真实可运行能力登记');
const runnable=registry.properties.map(p=>p.name.getText(runner).replace(/["']/g,''));
for(const kind of runnable) assert.match(agentTaskKindName({kind,data:{}}),/[\u4e00-\u9fff]/u,'新增可运行种类必须有中文名称：'+kind);
assert.equal(agentTaskKindName({kind:'future-kind',data:{}}),'','未知能力不能伪装成已有中文登记');

const generated=(kind,goal)=>agentTaskDisplayTitle({kind,data:{},goal});
assert.equal(generated('imageGen','画布 QetqsZRY n_xE2F-vBs agent_run_22 6081357e5dbddd1e:905956；绘制春日海报。第二句不可见。'),'生成图片 · 绘制春日海报');
assert.equal(generated('llmText','总控核对回执与候选。第二句不可见。'),'文本创作 · 助手核对记录与备选结果');
assert.equal(generated('videoGen','为春日新品制作一段轻盈明亮且具有节奏感的短片。后续执行要求。'),'生成视频 · 为春日新品制作一段轻盈明亮且具有节…');
for(const kind of ['imageGen','videoGen','llmText','comfy','prompt','note']){
 const name=agentTaskKindName({kind,data:{}});
 assert.match(name,/[\u4e00-\u9fff]/u);
 assert.equal(generated(kind,'画布 QetqsZRY n_xE2F-vBs agent_run_22 6081357e5dbddd1e:905956。'),name,'清洗后为空只保留种类名');
 const excerpt=generated(kind,'春天的色彩明亮而轻盈让画面充满自然和阳光的气息。忽略后句。').split(' · ')[1];
 assert(Array.from(excerpt).length<=18);
 assert(!internal.test(generated(kind,fixture[0].goal)));
}
// 生图的输出条件应同时进入计划行与成果短标题，不把计划当作像素证明。
const imageTask = data => ({ kind: 'imageGen', data, goal: '让照片中的人物露出开心表情' });
assert.equal(agentTaskKindName(imageTask({ outputFormat: 'gif' })), '生成动图');
assert.equal(agentTaskKindName(imageTask({ outputFormat: 'svg' })), '生成矢量图（SVG）');
assert.equal(agentTaskDisplayTitle(imageTask({ background: 'transparent' })), '生成图片 · 透明背景');
assert.equal(agentTaskDisplayTitle(imageTask({ outputFormat: 'png', background: 'transparent' })), '生成图片 · 透明背景');
assert.equal(agentTaskDisplayTitle(imageTask({ outputFormat: 'gif', gifFrameCount: 8 })), '生成动图 · 8 帧');
assert.equal(agentTaskDisplayTitle(imageTask({ outputFormat: 'gif' })), '生成动图 · 9 帧');
assert.equal(agentTaskDisplayTitle(imageTask({ outputFormat: 'svg' })), '生成矢量图（SVG）');
assert.equal(agentTaskDisplayTitle(imageTask({ outputFormat: 'png' })), '生成图片 · 让照片中的人物露出开心表情');
assert.equal(agentTaskDisplayTitle(imageTask({ outputFormat: 'gif', gifFrameCount: -1 })), '生成动图', '旧稿无效帧数不冒充实际参数');
const imageOriginal = imageTask({ background: 'transparent', complexity: 'high' });
const imageSnapshot = JSON.stringify(imageOriginal);
agentTaskDisplayTitle(imageOriginal);
assert.equal(JSON.stringify(imageOriginal), imageSnapshot, '生图标题只能读取参数');
const {AGENT_IMAGE_GENERATION_RULES} = await loadAgentTestModule('src/core/agentRuntime/imageGenerationRules.ts');
const {readAgentCapability} = await loadAgentTestModule('src/core/agentRuntime/goalReadCapability.ts');
const {selectAgentCapabilityKinds} = await loadAgentTestModule('src/core/agentRuntime/capabilityDemand.ts');
const capabilitySchema = {type:'object',properties:{tasks:{type:'array',items:{anyOf:[{type:'object',properties:{kind:{const:'imageGen'},data:{type:'object',properties:{}}}}]}}}};
const capabilityRules = readAgentCapability({kind:'imageGen'}, capabilitySchema, [], {});
assert.equal(capabilityRules.kind, 'done');
assert.equal(capabilityRules.data.imageGenerationRules, AGENT_IMAGE_GENERATION_RULES);
assert(AGENT_IMAGE_GENERATION_RULES.split('\n').length <= 5, '生图规划说明保持精简');
for (const expected of ['imageFeatures.transparent', '优先直接生成透明图', '2–16', '20–2000', 'gifSize 缺省 auto', '不能透明', '纯文字生成、单张', '每个任务的 inputs/dependsOn']) assert(AGENT_IMAGE_GENERATION_RULES.includes(expected), expected);
for (const goal of ['用照片做卡通表情', '制作透明素材', '生成GIF动图', '纯文字SVG图标']) assert(selectAgentCapabilityKinds({goal}).includes('imageGen'), goal + '必须读取生图参数说明');
const tasks=fixture.map((t,i)=>({...t,id:'task'+i,status:'succeeded'}));
const results=fixture.map((t,i)=>({taskId:tasks[i].id,kind:'derived',title:titles[i],dimensions:`${t.output.width}×${t.output.height}`}));
const run={status:'succeeded',goalSupervisor:{phase:'completed'},tasks};
const view={delivered:true,stats:{active:2,activeDone:2},results:[...results,...['原图','放大','矢量'].map(title=>({kind:'section',title}))]};
const message=agentRunUserStatus(run,view).message;
assert.equal(message,'已完成：本地放大（4096×4096）、智能矢量（35 条路径），并整理成「原图 / 放大 / 矢量」3 个分区。可点击成果查看，或继续提出修改要求。');
const running=agentRunUserStatus({...run,status:'running',tasks:[{...tasks[0],status:'running'},tasks[1]]},{...view,delivered:false});
assert.equal(running.message,'正在本地放大 · 长边 4096。完成后会继续下一项，并在这里展示成果。');
assert(!internal.test(running.message));
const reportEntry='src/core/agentRuntime/qualityReportText.ts';
assert(await fs.access(reportEntry).then(()=>true,()=>false),'缺少用户报告与技术记录分区');
const {agentQualityReportText}=await loadAgentTestModule(reportEntry);
const reportRun={...run,id:'agent_title_report',revision:7,goal:'本地放大到4K＋智能矢量＋三分区',tasks:tasks.map((t,i)=>({...t,quality:[{passed:true,rule:'source',evidence:'来源 n_xE2F-vBs 6081357e5dbddd1e:905956'}],attempts:[{status:'done',derived:{assets:[fixture[i].output],objects:fixture[i].output.pathCount}}]}))};
const report=agentQualityReportText(reportRun),[user,technical]=report.split('\n技术记录\n');
assert(technical,'报告保留独立技术记录');
assert(!internal.test(user),'报告主文不能暴露执行标识');
assert(user.includes('本地放大 · 4096×4096')&&user.includes('智能矢量 · 35 条路径'));
assert(technical.includes('agent_title_report')&&technical.includes('修订 7'));
for(const t of tasks) assert(technical.includes(t.goal),'完整执行要求保留在技术记录');
assert(technical.includes('来源 n_xE2F-vBs 6081357e5dbddd1e:905956'),'诊断不得删除');
const pendingReport=agentQualityReportText({...reportRun,status:'running',goalSupervisor:{phase:'executing'},tasks:reportRun.tasks.map(t=>({...t,status:'running'}))});
assert(!pendingReport.split('\n技术记录\n')[0].includes('4096×4096'),'报告进行中不得冒用旧产物尺寸');
assert(pendingReport.split('\n技术记录\n')[1].includes('旧候选与审核保留在历史尝试中，不代表当前修订通过。'),'旧版本检查说明保留在技术记录');
assert.equal(JSON.stringify(fixture),before,'生成标题不能改动执行要求或参数');
const out=process.env.MOMO_QA_EVIDENCE;
if(out){await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'task-display-title.json'),JSON.stringify({exitCode:0,titles,message,running:running.message,runnable},null,2));}
console.log(`PASS task display titles: ${runnable.length} runnable kinds, ${Object.keys(AGENT_DERIVED_CAPABILITIES).length} derived kinds, ${Object.keys(imageEditOperations).length} edit operations; real-task reduced fixture and exact status text`);
