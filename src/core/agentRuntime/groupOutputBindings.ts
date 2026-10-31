import type {AgentRuntimeRun,AgentRuntimeTask,AgentGroupInputState,AgentGroupForeignScope,AgentGroupForeignFile,AgentGroupOutputRebinding,AgentGroupInputAdoptionRecord,AgentOutputConsumerReceipt} from '../types';
import {validateAgentGroupInputState} from './groupInputs';
import {validateAgentForeignGroupScope} from './foreignGroupScope';
import {agentFingerprint} from './fingerprint';

type Metadata={dependsOn:string[];groupInputs?:AgentGroupInputState};
type Proof={asset:AgentGroupForeignFile['asset'];byteLength:number};
const phases=new Set(['prepared','output_applied','board_saved','committed','abandoned','conflict']);
const ordered=(v:unknown):unknown=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,ordered(x)])):v;
const stable=(v:unknown)=>JSON.stringify(ordered(v));
const same=(a:unknown,b:unknown)=>stable(a)===stable(b);
function fail(message:string):never{throw Error('组输出绑定：'+message)}
function keys(value:unknown,allowed:string[]){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k)))fail('历史含未开放的DAG或绑定字段')}
function id(v:unknown):asserts v is string{if(typeof v!=='string'||!v.trim()||v.length>256)fail('原身份无效')}
function revision(v:unknown):asserts v is number{if(!Number.isSafeInteger(v)||Number(v)<1)fail('原发布版本无效')}
function metadata(t:AgentRuntimeTask):Metadata{return {dependsOn:[...t.dependsOn],...(t.groupInputs?{groupInputs:structuredClone(t.groupInputs)}:{})}}
function scopes(run:AgentRuntimeRun){return run.tasks.flatMap(t=>t.groupInputs?.bindings.flatMap(b=>b.foreignScope?[b.foreignScope]:[])??[])}
function taskMap(run:AgentRuntimeRun){
 id(run.id);id(run.boardId);revision(run.revision);
 if(!Array.isArray(run.tasks)||run.tasks.length>32||new Set(run.tasks.map(t=>t.id)).size!==run.tasks.length||new Set(run.tasks.map(t=>t.nodeId)).size!==run.tasks.length)fail('任务身份重复或越界');
 for(const t of run.tasks){id(t.id);id(t.nodeId);if(!Array.isArray(t.dependsOn))fail('原DAG缺失')}
 return new Map(run.tasks.map(t=>[t.id,t]));
}
function scoped(run:AgentRuntimeRun,s:AgentGroupForeignScope,taskId:string,groupId:string){
 validateAgentForeignGroupScope(s,agentFingerprint);const t=run.tasks.find(t=>t.id===taskId);
 if(!t||s.consumerRunId!==run.id||s.boardId!==run.boardId||s.consumerTaskId!==taskId||s.consumerNodeId!==t.nodeId||s.groupId!==groupId)fail('消费者run/task/node/group原身份不符');
}
function immutableScope(s:AgentGroupForeignScope){return {...s,signature:undefined,foreignSources:s.foreignSources.map(({runId,taskId,nodeId,boardId,kind})=>({runId,taskId,nodeId,boardId,kind}))}}
function assertScopeChange(run:AgentRuntimeRun,c:AgentGroupOutputRebinding['changes'][number]){
 id(c.taskId);id(c.groupId);scoped(run,c.before,c.taskId,c.groupId);scoped(run,c.after,c.taskId,c.groupId);
 if(!same(immutableScope(c.before),immutableScope(c.after))||same(c.before,c.after))fail('组输出只能推进原foreign版本/输出，不得改变结构、边或来源身份');
 for(let index=0;index<c.before.foreignSources.length;index++){
  const a=c.before.foreignSources[index],b=c.after.foreignSources[index];
  if(b.revision<a.revision||!same(a,b)&&b.revision===a.revision)fail('foreign来源改动没有推进原版本');
 }
}
function sourcePath(src:string,path:string){
 if(src===path)return true;
 // 原assetUrl在Tauri上仅包装本地路径；纯函数只解开已知asset协议，不接触window或文件。
 const wrapped=src.match(/^(?:asset:\/\/localhost\/|https?:\/\/asset\.localhost\/)(.*)$/u);
 if(!wrapped)return false;try{return decodeURIComponent(wrapped[1])===path}catch{return false}
}
function validateFiles(run:AgentRuntimeRun,files:AgentGroupForeignFile[]){
 if(!Array.isArray(files)||files.length>64)fail('完整外部文件证明缺失或越界');
 const expected=new Map<string,AgentGroupForeignScope['foreignSources'][number]>();
 for(const scope of scopes(run)){
  scoped(run,scope,scope.consumerTaskId,scope.groupId);
  for(const source of scope.foreignSources){const key=stable([source.runId,source.taskId,source.nodeId,source.revision]),old=expected.get(key);if(old&&!same(old,source))fail('同一外部来源版本有冲突声明');expected.set(key,source)}
 }
 const seen=new Set<string>(),matched=new Set<string>(),assets=new Map<string,Proof>();
 for(const f of files){
  for(const value of [f.runId,f.taskId,f.nodeId,f.asset?.id])id(value);revision(f.revision);
  const a=f.asset,key=stable([f.runId,f.taskId,f.nodeId,f.revision]),source=expected.get(key),fileKey=stable([key,a.id]);
  if(seen.has(fileKey)||!source||!source.outputAssetIds.includes(a.id)||!['image','video'].includes(a.kind)||typeof a.path!=='string'||!a.path||a.path.length>4096||!/^[a-f0-9]{64}$/u.test(a.sha256)||!Number.isSafeInteger(f.byteLength)||f.byteLength<=0)fail('外部文件缺原来源版本、输出ID或真实SHA');
  if(a.kind==='image'&&(!Number.isSafeInteger(a.width)||!Number.isSafeInteger(a.height)||Number(a.width)<1||Number(a.height)<1)||a.kind==='video'&&(!Number.isFinite(a.durationSec)||Number(a.durationSec)<=0))fail('外部媒体尺寸/时长缺失');
  const urls=a.kind==='image'?source.images:source.videos,hits=[...new Set(urls)].filter(src=>sourcePath(src,a.path));
  if(hits.length!==1)fail('文件路径/类型不属于原scope当前媒体');
  const mediaKey=stable([key,a.kind,hits[0]]);if(matched.has(mediaKey))fail('原scope当前媒体文件映射重复');matched.add(mediaKey);seen.add(fileKey);
  const proof={asset:a,byteLength:f.byteLength},prior=assets.get(a.id);if(prior&&!same(prior,proof))fail('同ID外部文件SHA或元数据不一致');assets.set(a.id,proof);
 }
 for(const [key,s] of expected)for(const [kind,urls] of [['image',s.images],['video',s.videos]] as const)for(const src of new Set(urls))if(!matched.has(stable([key,kind,src])))fail('完整外部文件证明遗漏当前媒体');
 return assets;
}
function remember(history:Map<string,Proof>,proofs:Iterable<Proof>){for(const proof of proofs){const old=history.get(proof.asset.id);if(old&&!same(old,proof))fail('同图库ID历史SHA/元数据不可洗掉，须显式新资产版本');history.set(proof.asset.id,structuredClone(proof))}}

/** 只覆盖原foreignScope；旧组采用记录、DAG、状态、预算与attempt均保持逐值不变。 */
export function applyAgentGroupOutputRebinding(run:AgentRuntimeRun,row:AgentGroupOutputRebinding):AgentRuntimeRun{
 keys(row,['runId','changes','beforeFiles','afterFiles','sourceAdvances']);validateAgentGroupSourceAdvances(row);
 taskMap(run);if(!row||row.runId!==run.id||!Array.isArray(row.changes)||!row.changes.length||row.changes.length>32||new Set(row.changes.map(c=>stable([c.taskId,c.groupId]))).size!==row.changes.length)fail('原组重绑定集合无效或错run');
 const before=validateFiles(run,row.beforeFiles),next=structuredClone(run);
 for(const c of row.changes){
  keys(c,['taskId','groupId','before','after']);
  assertScopeChange(run,c);const task=next.tasks.find(t=>t.id===c.taskId),binding=task?.groupInputs?.bindings.find(b=>b.groupId===c.groupId);
  if(!binding||!same(binding.foreignScope,c.before))fail('重绑定before没有逐字接原task/group当前scope');binding.foreignScope=structuredClone(c.after);
 }
 for(const task of next.tasks)validateAgentGroupInputState(next,task);
 const after=validateFiles(next,row.afterFiles);remember(before,after.values());return next;
}

type Event={id:string;baseRevision:number;kind:'adopt';record:AgentGroupInputAdoptionRecord}|{id:string;baseRevision:number;kind:'peer';receipt:AgentOutputConsumerReceipt};
/** 按真实发布revision合并原组采用与原peer回执，生成不回填旧记录的有效覆盖。 */
export function agentEffectiveGroupInputs(run:AgentRuntimeRun):{metadata:Record<string,Metadata>;foreignFiles:AgentGroupForeignFile[]}{
 const tasks=taskMap(run),initial:Record<string,Metadata>=Object.fromEntries(run.tasks.map(t=>[t.id,metadata(t)])),records:AgentGroupInputAdoptionRecord[]=[],events:Event[]=[],seen=new Set<string>();
 let child:AgentGroupInputAdoptionRecord|undefined;
 for(let r=run.groupInputAdoption;r;r=r.previous){
  if(records.length>=32||seen.has(r.id))fail('原组采用历史循环、重复或越界');seen.add(r.id);records.push(r);
  id(r.id);revision(r.baseRevision);if(r.schemaVersion!==1||r.runId!==run.id||r.boardId!==run.boardId||!['prepared','board_saved','committed','abandoned','conflict'].includes(r.phase)||r.baseRevision>run.revision||!Array.isArray(r.changes)||!r.changes.length||r.changes.length>32||new Set(r.changes.map(c=>c.taskId)).size!==r.changes.length)fail('原组采用历史身份/版本/变更集合无效');
  if(child&&(!['committed','abandoned'].includes(r.phase)||child.baseRevision<r.baseRevision+(r.phase==='committed'?1:0)))fail('原组采用父历史倒序或不是terminal');child=r;
  if(['committed','conflict'].includes(r.phase)){if(!Number.isFinite(r.finishedAt)||Number(r.finishedAt)<r.preparedAt||r.baseRevision+1>run.revision)fail('原组采用尚无真实发布版本');events.push({id:r.id,baseRevision:r.baseRevision,kind:'adopt',record:r})}
 }
 const initialized=new Set<string>();
 for(const r of [...records].reverse())for(const c of r.changes){
  const task=tasks.get(c.taskId);if(!task||!c.before||!c.after||!Array.isArray(c.before.dependsOn)||!Array.isArray(c.after.dependsOn))fail('原组历史伪task或缺before/after');
  for(const m of [c.before,c.after]){keys(m,['dependsOn','groupInputs']);validateAgentGroupInputState(run,{...task,...m,groupInputs:m.groupInputs})}
  if(!initialized.has(c.taskId)){initial[c.taskId]=structuredClone(c.before);initialized.add(c.taskId)}
 }
 for(const task of run.tasks)if(task.groupInputs&&!initialized.has(task.id))fail('当前组声明没有原采用历史起点');
 let lastPeer=-1;const receipts=run.outputConsumerReceipts??[];
 if(!Array.isArray(receipts)||receipts.length>64||new Set(receipts.map(r=>r.id)).size!==receipts.length)fail('peer历史重复或越界');
 for(const receipt of receipts){
  if(!receipt.groupRebinding)continue;
  id(receipt.id);id(receipt.ownerRunId);id(receipt.ownerTaskId);revision(receipt.baseRevision);
  if(receipt.runId!==run.id||receipt.boardId!==run.boardId||receipt.ownerRunId===run.id||!phases.has(receipt.phase)||receipt.baseRevision>run.revision||receipt.groupRebinding.runId!==run.id)fail('peer历史run/画布/版本身份错误');
  if(['committed','conflict'].includes(receipt.phase)&&receipt.finishedAt!==undefined){
   if(!Number.isFinite(receipt.finishedAt)||receipt.finishedAt<receipt.preparedAt||receipt.baseRevision+1>run.revision||receipt.baseRevision<=lastPeer)fail('peer真实发布版本缺失或历史倒序');lastPeer=receipt.baseRevision;
   if(seen.has(receipt.id))fail('组/peer发布意图ID重复');seen.add(receipt.id);events.push({id:receipt.id,baseRevision:receipt.baseRevision,kind:'peer',receipt});
  }
 }
 events.sort((a,b)=>a.baseRevision-b.baseRevision);for(let index=1;index<events.length;index++)if(events[index].baseRevision===events[index-1].baseRevision)fail('同一原run版本重复发布组绑定事件');
 let shadow:AgentRuntimeRun={...run,tasks:run.tasks.map(t=>({...t,...structuredClone(initial[t.id]),groupInputs:structuredClone(initial[t.id].groupInputs)}))},files:AgentGroupForeignFile[]=[];
 const history=new Map<string,Proof>();
 // 起点可有旧本地组，但不能凭空认领没有原文件历史的foreign绑定。
 validateFiles(shadow,files);
 for(const event of events){
  if(event.kind==='adopt'){
   const r=event.record;
   for(const c of r.changes){const task=shadow.tasks.find(t=>t.id===c.taskId)!;if(!same(metadata(task),c.before))fail('原组采用before未接前一有效metadata');Object.assign(task,structuredClone(c.after),{groupInputs:structuredClone(c.after.groupInputs)})}
   for(const task of shadow.tasks)validateAgentGroupInputState(shadow,task);
   if(!same(scopes(shadow),r.foreignScopes??[]))fail('原组采用完整foreign scope遗漏、错序或额外');
   files=structuredClone(r.foreignFiles??[]);const proofs=validateFiles(shadow,files);
   if(!Array.isArray(r.sourceFiles)||files.some(f=>!r.sourceFiles.some(s=>s.assetId===f.asset.id&&s.path===f.asset.path&&s.sha256===f.asset.sha256&&s.byteLength===f.byteLength)))fail('原组采用外部文件没有实际来源SHA');
   remember(history,proofs.values());remember(history,(r.contextFiles??[]).map(f=>({asset:f.asset,byteLength:f.byteLength})));
  }else{
   const receipt=event.receipt,row=receipt.groupRebinding!;
   if(!same(row.beforeFiles,files))fail('peer beforeFiles未逐值接前一完整外部证明');
   for(const c of row.changes){
    if(!receipt.affectedTaskIds.includes(c.taskId)||!c.before.foreignSources.some(s=>s.runId===receipt.ownerRunId||row.sourceAdvances?.some(a=>a.runId===s.runId&&a.taskId===s.taskId)))fail('peer绑定不是原生产者/受影响消费者');
    for(let index=0;index<c.before.foreignSources.length;index++)if(!same(c.before.foreignSources[index],c.after.foreignSources[index])&&c.before.foreignSources[index].runId!==receipt.ownerRunId&&!row.sourceAdvances?.some(a=>a.runId===c.before.foreignSources[index].runId&&a.taskId===c.before.foreignSources[index].taskId))fail('peer偷偷推进其他owner来源');
   }
   shadow=applyAgentGroupOutputRebinding(shadow,row);files=structuredClone(row.afterFiles);remember(history,validateFiles(shadow,files).values());
  }
 }
 return {metadata:Object.fromEntries(shadow.tasks.map(t=>[t.id,metadata(t)])),foreignFiles:structuredClone(files)};
}

/** 格式层只接受失效版本，不授权新媒体；all-runs层还须从原peer快照复算每一task签名。 */
export function validateAgentGroupSourceAdvances(row:AgentGroupOutputRebinding){
 if(row.sourceAdvances===undefined)return;if(!Array.isArray(row.sourceAdvances)||row.sourceAdvances.length>64||new Set(row.sourceAdvances.map(a=>stable([a.runId,a.taskId]))).size!==row.sourceAdvances.length)fail('来源失效证明缺失/重复/超界');
 for(const a of row.sourceAdvances){keys(a,['schemaVersion','kind','runId','taskId','nodeId','baseRevision','revision','beforeTaskSignature','afterTaskSignature']);for(const v of [a.runId,a.taskId,a.nodeId,a.beforeTaskSignature,a.afterTaskSignature])id(v);revision(a.baseRevision);revision(a.revision);if(a.schemaVersion!==1||a.kind!=='invalidation-only'||a.revision!==a.baseRevision+1||a.runId===row.runId)fail('来源失效版本没有恰好推进一次');let used=false;
  for(const c of row.changes)for(let x=0;x<c.before.foreignSources.length;x++){const before=c.before.foreignSources[x],after=c.after.foreignSources[x];if(before.runId!==a.runId||before.taskId!==a.taskId)continue;used=true;if(before.nodeId!==a.nodeId||after.nodeId!==a.nodeId||before.revision!==a.baseRevision||after.revision!==a.revision||before.taskSignature!==a.beforeTaskSignature||after.taskSignature!==a.afterTaskSignature||!same({...before,revision:undefined,taskSignature:undefined},{...after,revision:undefined,taskSignature:undefined}))fail('失效推进不能改变媒体/SHA归属、节点语义或其他原来源字段')}
  if(!used)fail('额外认领未变化的来源失效证明');
 }
}
