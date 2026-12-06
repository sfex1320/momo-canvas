import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {loadAgentTestModule} from './qa/agent-test-support.mjs';
import ts from 'typescript';

// 防止停止原因直接暴露内部错误，或只说明停下却不给用户下一步。
const entry='src/core/agentRuntime/agentUserStatus.ts';
assert(await fs.access(entry).then(()=>true,()=>false),'缺少普通话停止原因展示模块');
const source=await fs.readFile(entry,'utf8');
const imports=ts.preProcessFile(source,true,true).importedFiles.map(row=>row.fileName);
assert.deepEqual([...new Set(imports)],['../types','./planningPolicy','./agentPlainText','./taskDisplayTitle'],'文案只依赖核心类型与纯展示模块');
// 允许复用中文能力名后，继续检查全部静态依赖，防止间接引入 Store 或界面。
const pureModules=new Set();
async function checkPure(file){
 file=path.resolve(file);if(pureModules.has(file))return;pureModules.add(file);
 const rel=path.relative(path.resolve('src/core'),file).replaceAll('\\','/');
 assert(!rel.startsWith('..')&&!rel.split('/').includes('stores'),'展示依赖不得越层或引用 Store：'+rel);
 const ast=ts.createSourceFile(file,await fs.readFile(file,'utf8'),ts.ScriptTarget.Latest,true);
 for(const node of ast.statements){
  if(!(ts.isImportDeclaration(node)||ts.isExportDeclaration(node))||!node.moduleSpecifier||node.isTypeOnly||ts.isImportDeclaration(node)&&node.importClause?.isTypeOnly)continue;
  const ref=node.moduleSpecifier.text;
  assert(ref.startsWith('.'),'纯展示模块不得引入 React 或外部宿主：'+ref);
  await checkPure(path.resolve(path.dirname(file),ref+'.ts'));
 }
}
await checkPure(entry);
for(const file of ['src/core/agentEngine.ts','src/modules/agent/AgentPanel.tsx','src/modules/agent/AgentRunFeed.tsx','src/modules/agent/agentRunPresentation.ts']){
 const text=await fs.readFile(file,'utf8'),refs=new Set(ts.preProcessFile(text,true,true).importedFiles.map(row=>row.fileName).filter(name=>name.endsWith('/agentUserStatus')));
 // 延迟加载仍须指向同一真实模块，不能只检查静态 import。
 const ast=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);
 const visit=node=>{if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword&&node.arguments.length===1&&ts.isStringLiteral(node.arguments[0])&&node.arguments[0].text.endsWith('/agentUserStatus'))refs.add(node.arguments[0].text);ts.forEachChild(node,visit);};visit(ast);
 assert.equal(refs.size,1,file+' 必须使用同一个纯文案模块');
 assert.equal(path.resolve(path.dirname(file),[...refs][0]+'.ts'),path.resolve(entry),file+' 必须从核心层读取文案');
}
const {agentStopMessage,agentRunUserStatus,agentMessageText}=await loadAgentTestModule(entry);
assert.equal(typeof agentMessageText,'function','已有对话中的旧停止文案也应在展示时转换');
const legacy='已保留当前批次产物，目标交付尚未完成。总控上下文超过有界读取上限，未静默丢弃正文或目录';
assert(!/总控|有界/.test(agentMessageText(legacy)));
assert.equal(agentMessageText('请把这张图片中的文字“总控”放大。'),'请把这张图片中的文字“总控”放大。','普通创作内容不得被错误文案清洗');
assert.equal(agentStopMessage('网络连接失败. revision 27 ledger'), '网络连接失败。请查看已有成果和详细记录，确认剩余要求后再继续。', '未知原因也只显示中英文标点界定的第一句');
const cases=[
 ['总控上下文 63710 字超过有界读取上限（60000）：ledger 35000','记录太长'],
 ['连续两个总控决定未采用，已达到本段一次自动纠错上限，保留原回执','没有形成可执行'],
 ['真实产物质量/恢复状态阻断，保留产物待核','检查'],
 ['交付前准备未通过：质量未通过','检查'],
 ['用户停止持久目标；已保留产物和未知回执','已暂停'],
 ['存在未知提交结果，已停止且不会重发；请先核对原回执','结果尚未确认'],
 ['持久目标已达本地8轮上限，保留中间产物','次数上限'],
 ['持久目标已达到原总时限','时间上限'],
 ['达到原maxCalls上限，未调用总控模型','调用次数'],
 ['总控模型不可用：未配置','模型暂时不可用'],
 ['模型配置已变化，未静默切换或续用旧总控决定','模型设置已改变'],
 ['总控调用费用未知且原目标未授权未知费用','费用暂时无法估算'],
 ['达到原maxCost预算上限，未调用总控模型','费用上限'],
 ['完整证据预检未提交：sources changed','检查'],
 ['总控已取消；调用结果未知，不会重发','结果尚未确认'],
 ['总控调用结果未知：timeout','结果尚未确认'],
 ['总控决定未采用：交付门拒绝','还没通过'],
 ['总控决定未采用：参数不合法','没有形成可执行'],
 ['总控校验已取消：Aborted','已暂停'],
 ['工具要求用户确认：请确认修改','确认'],
 ['等待关键用户答案','回答'],
 ['工具结果超出18000字，请收窄查询或分段读取','内容太多'],
 ['批次执行已停止；保留已提交回执，不自动重发','已暂停'],
 ['批次执行或增量落图停止：正文读取参数无效','读取内容'],
 ['用户取消持久目标；保留全部产物，未提交结果仍需核对','已停止'],
 ['用户暂停或手动接管；保留原目标和全部产物','已暂停'],
 ['应用中断，原总控结果未知；禁止自动重发','结果尚未确认'],
 ['新版交付已接受但终提交未完成，保留原回执且禁止自动重发','保存尚未完成'],
 ['应用重载，已启动续做窗口永久封口','继续机会已用完'],
 ['原资产复用意图已以一次真实新查询及复用完成；原unknown和调用保留，可显式继续原目标','图片已核对'],
 ['原目标调用预算已耗尽，不能通过继续重置','调用次数'],
 ['原目标总时限已耗尽，不能通过继续重置','时间上限'],
 ['原目标总控轮数已耗尽，不能通过继续重置','次数上限'],
 ['原目标费用已超过预算，不能通过继续放宽','费用上限'],
 ['当前画布仍有节点执行中，请等待结束后再继续。','执行'],
 ['请在原目标的画布和对话中继续','原来的画布'],
 ['有调用结果尚未确认，已保留原任务；不会重新提交。','结果尚未确认'],
 ['组输入变更尚待核对，请在当前对话中核对原记录；不会自动恢复或重新提交。','修改'],
 ['任务或画布已变化，请查看当前进度后继续。','变化'],
 ['网络连接失败。总控回执 revision 27 不匹配','网络连接失败'],
 ['总控 ledger receipt fingerprint revision unknown','任务暂时停下'],
];
const internal=/总控|账本|回执|候选|封存|指纹|revision|maxCalls|maxCost|有界|ledger|receipt|fingerprint|unknown/i;
const rows=cases.map(([reason,expected])=>{
 const message=agentStopMessage(reason);
 assert(message.includes(expected),reason+' → '+message);
 assert(!internal.test(message),'普通话结果仍含内部术语：'+message);
 assert(/请|点击|点「|可在|可以|建议/.test(message),'缺少下一步：'+message);
 return {reason,message};
});
const legacyMessage='任务记录太长，上次停在这里。点「继续任务」会先整理记录再接着做，已有成果都保留。';
assert.equal(agentStopMessage(cases[0][0]),legacyMessage,'旧的上下文超限应说明继续时先整理记录');
assert.equal(agentMessageText(legacy),legacyMessage,'旧气泡也应使用相同的继续说明');
const newReason='任务内容太多，整理后仍无法一次处理；已保留全部成果，请精简较长的补充要求，或引用现有成果分步继续。';
assert.equal(agentStopMessage(newReason),newReason,'整理后仍超限的新原因应原样显示');
const run={status:'succeeded',goalSupervisor:{phase:'stopped'},tasks:[]};
assert.notEqual(agentRunUserStatus(run,{delivered:false,stats:{active:2,activeDone:2},results:[]}).label,'已完成','执行全成功不能冒充持久目标完成');
assert.equal(agentRunUserStatus({...run,goalSupervisor:{phase:'completed'}},{delivered:true,stats:{active:2,activeDone:2},results:[]}).label,'已完成');
assert.equal(agentRunUserStatus({...run,status:'running',goalSupervisor:{phase:'executing'}},{delivered:false,stats:{active:2,activeDone:1},results:[]}).label,'进行中');
const approval=agentRunUserStatus({...run,status:'waiting_approval',goalSupervisor:undefined},{delivered:false,stats:{active:2,activeDone:0},results:[]});
assert(approval.message.includes('继续任务')&&!approval.message.includes('回答'),'无问题的计划确认应指向继续按钮');
const retiredFailure={...run,status:'paused',tasks:[{id:'retired',status:'failed',error:'旧模型失败'},{id:'active',status:'succeeded'}]};
assert.equal(agentRunUserStatus(retiredFailure,{delivered:false,stats:{active:1,activeDone:1},results:[],plan:[{id:'active'}]}).label,'已暂停','已归档失败不应变成当前失败状态');
const incompleteStatuses=[['待做','pending','paused','stopped','已暂停'],['进行中','running','running','executing','进行中'],['失败','failed','failed','stopped','未完成'],['返工中','running','running','executing','进行中']];
for(const [name,status,runStatus,phase,label] of incompleteStatuses){
 const current={...run,status:runStatus,goalSupervisor:{phase},tasks:[{id:'current',status,goal:'修改海报',...(status==='failed'?{error:'模型连接中断'}:{}),attempts:[{status:'done',assetIds:['old-image']},...(name==='返工中'?[{status:'running'}]:[])]}]};
 const visible=agentRunUserStatus(current,{delivered:false,stats:{active:1,activeDone:0},plan:[{id:'current'}],results:[{kind:'derived',title:'旧海报',dimensions:'3840×3840'}]});
 assert.equal(visible.label,label,name+' 不能因旧成果存在而显示已完成');
 assert(!visible.message.includes('3840×3840'),name+' 的状态提示不能把旧成果尺寸描述为本轮产物');
}
const count=rows.length+10+9+incompleteStatuses.length*2;
const out=process.env.MOMO_QA_EVIDENCE;
if(out){await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'user-status.json'),JSON.stringify({checks:count,rows,incompleteStatuses,imports,exitCode:0},null,2));}
console.log(`PASS ${count} 普通话原因、核心分层及严格完成状态检查`);
