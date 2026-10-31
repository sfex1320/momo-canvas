import type {AgentRuntimeRun,AgentInputConfigurationApproval,AgentInputRebindRecord,AgentComfyReferenceConfiguration,AgentComfyReferenceTransition,AppNode} from '../types';
import {semanticSignature} from '../canvasTask/plan';
import {agentFingerprint} from './fingerprint';
export const agentInputConfigurationBinding=(record:AgentInputRebindRecord)=>agentFingerprint(record);
const fields=['schemaVersion','id','recordId','runId','boardId','taskId','baseRevision','oldPolicySignature','policySignature','bindingFingerprint','reason','at'].sort().join();
/** 独立追加账本；不得在已提交输入回执上附写字段。 */
export function validateAgentInputConfigurations(run:AgentRuntimeRun){
 if(!run||typeof run!=='object')throw Error('配置批准缺少原任务');
 const rows=run.inputConfigurationApprovals;if(rows===undefined)return;
 if(!Array.isArray(rows)||rows.length>8)throw Error('配置批准必须是最多8项的有界追加账本');
 const records=new Map<string,AgentInputRebindRecord>();let record=run.inputRebind;
 for(let i=0;record;i++,record=record.previous){if(i>=32||records.has(record.id))throw Error('原配置绑定历史循环');records.set(record.id,record);}
 const ids=new Set<string>(),policies=new Map<string,string>();
 for(const a of rows){const r=records.get(a?.recordId);
  if(!a||Object.keys(a).sort().join()!==fields||a.schemaVersion!==1||!r||r.phase!=='committed'||r.consumerKind||r.groupInputs||r.referenceScope||r.downstreamScope||r.affected.length!==1||r.afterInputs.length!==1||a.runId!==run.id||a.runId!==r.runId||a.boardId!==run.boardId||a.boardId!==r.boardId||a.taskId!==r.taskId||!Number.isSafeInteger(a.baseRevision)||a.baseRevision<=r.baseRevision||a.baseRevision>=run.revision||a.oldPolicySignature!==(policies.get(r.id)??r.policySignature)||a.policySignature===a.oldPolicySignature||a.bindingFingerprint!==agentInputConfigurationBinding(r)||!Number.isFinite(a.at)||a.at<0)throw Error('Comfy配置批准与原绑定/来源或范围不一致');
  for(const [key,s] of Object.entries({id:a.id,oldPolicySignature:a.oldPolicySignature,policySignature:a.policySignature,bindingFingerprint:a.bindingFingerprint,reason:a.reason}))if(typeof s!=='string'||!s.trim()||s.length>(key==='reason'?1200:512))throw Error('配置批准内容无效');
  if(ids.has(a.id))throw Error('配置批准ID重复');ids.add(a.id);policies.set(r.id,a.policySignature);
 }
}
export function agentApprovedInputPolicy(run:AgentRuntimeRun,record:AgentInputRebindRecord){return run.inputConfigurationApprovals?.slice().reverse().find(a=>a.recordId===record.id)?.policySignature??record.policySignature;}
export function assertAgentInputConfigurationTransition(before:AgentInputConfigurationApproval[]|undefined,after:AgentInputConfigurationApproval[]|undefined){
 const old=before??[],next=after??[];
 if(next.length<old.length||next.length>old.length+1||old.some((a,i)=>agentFingerprint(a)!==agentFingerprint(next[i])))throw Error('既有配置批准不可删改，只允许逐项追加');
}

const configurationKeys=['templateId','variantId','params','paramsByVariant'] as const;
const same=(a:unknown,b:unknown)=>agentFingerprint(a)===agentFingerprint(b);
export function agentComfyConfiguration(data:Record<string,unknown>):AgentComfyReferenceConfiguration{return Object.fromEntries(configurationKeys.filter(k=>data[k]!==undefined).map(k=>[k,structuredClone(data[k])])) as AgentComfyReferenceConfiguration;}
export function agentComfyConfigurationData(data:Record<string,unknown>,configuration:AgentComfyReferenceConfiguration):Record<string,unknown>{const next={...data};for(const k of configurationKeys)delete next[k];return {...next,...structuredClone(configuration)};}
function validateConfiguration(c:AgentComfyReferenceConfiguration,after=false){if(!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).some(k=>!configurationKeys.includes(k as typeof configurationKeys[number]))||typeof c.templateId!=='string'||!c.templateId.trim()||c.templateId.length>128||c.variantId!==undefined&&(typeof c.variantId!=='string'||!c.variantId||c.variantId.length>128)||after&&c.paramsByVariant!==undefined)throw Error('首尾图配置只能明确模板/分支/参数，不能带运行字段或新分支记忆');
 const params=(p:unknown)=>{if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).length>512||Object.entries(p).some(([k,v])=>!k||k.length>512||!(typeof v==='string'&&v.length<=60000||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))))throw Error('首尾图模板参数无效');};params(c.params);if(c.paramsByVariant!==undefined){if(!c.paramsByVariant||typeof c.paramsByVariant!=='object'||Array.isArray(c.paramsByVariant)||Object.keys(c.paramsByVariant).length>32)throw Error('原分支记忆无效');Object.values(c.paramsByVariant).forEach(params);}}
export function agentComfyReferenceTransitionBinding(s:AgentComfyReferenceTransition){const {bindingFingerprint:_binding,...value}=s;return agentFingerprint(value);}
/** 新版本只允许保留原唯一首图并添加一条尾图边；不改变旧等基数解释。 */
export function validateAgentComfyReferenceTransition(r:AgentInputRebindRecord):boolean{const s=r.comfyReferenceTransition;if(s===undefined)return false;
 const fields=['bindingFingerprint','schemaVersion','kind','beforeConfig','beforeTaskConfig','afterConfig','beforePolicySignature','variantId','imageParamKeys','referenceOrder','positions'].sort().join();
 if(!s||Object.keys(s).sort().join()!==fields||s.bindingFingerprint!==agentComfyReferenceTransitionBinding(s)||s.schemaVersion!==1||s.kind!=='single-to-first-last'||r.consumerKind!==undefined||r.groupInputs||r.referenceScope||r.downstreamScope||r.afterBatchId||r.reversesId||r.affected.length!==1||r.affected[0]!==r.taskId)throw Error('首尾图转换版本或原独立叶范围无效');
 validateConfiguration(s.beforeConfig);validateConfiguration(s.beforeTaskConfig);validateConfiguration(s.afterConfig,true);
 let parent=r.previous;const seen=new Set<AgentInputRebindRecord>();while(parent&&parent.taskId!==r.taskId){if(seen.has(parent)||seen.size>=32)throw Error('首尾图父链循环');seen.add(parent);parent=parent.previous;}
 if(!parent||parent.phase!=='committed'||parent.consumerKind||parent.groupInputs||parent.referenceScope||parent.comfyReferenceTransition||parent.downstreamScope||parent.afterInputs.length!==1||parent.targetNodeId!==r.targetNodeId||!same(r.beforeInputs,parent.afterInputs)||!same(r.dependsOn,parent.dependsOn)||!same(r.oldSource,parent.newSource))throw Error('首尾图转换缺原完整committed单图父凭证');
 if(r.beforeInputs.length!==1||r.beforeInputs[0]!==r.oldSource.nodeId||!same(r.afterInputs,[r.oldSource.nodeId,r.newSource.nodeId])||r.oldSource.nodeId===r.newSource.nodeId||r.oldSource.asset.id===r.newSource.asset.id||r.oldSource.src===r.newSource.src||!same(s.referenceOrder,r.afterInputs)||s.imageParamKeys.length!==2||new Set(s.imageParamKeys).size!==2||s.imageParamKeys.some(k=>typeof k!=='string'||!k||k.length>512)||typeof s.variantId!=='string'||!s.variantId||s.variantId.length>128||typeof s.beforePolicySignature!=='string'||!s.beforePolicySignature||s.beforePolicySignature.length>512||s.beforePolicySignature===r.policySignature)throw Error('首尾图转换来源/槽职责或执行策略无效');
 const edge=(es:AgentInputRebindRecord['beforeEdges'])=>es.map(e=>[e.id,e.source,e.target,e.sourceHandle??'out',e.targetHandle??'in']);const added=r.afterEdges[r.afterEdges.length-1];
 if(!same(edge(r.beforeEdges),edge(parent.afterEdges))||r.afterEdges.length!==r.beforeEdges.length+1||!same(r.afterEdges.slice(0,-1),r.beforeEdges)||!added||added.source!==r.newSource.nodeId||added.target!==r.targetNodeId||r.beforeEdges.some(e=>e.id===added.id))throw Error('首尾图转换只允许保留全部原边并新增唯一尾图边');
 if(s.positions.length!==2||!same(s.positions.map(p=>p.nodeId),s.referenceOrder)||s.positions.some(p=>Object.keys(p).sort().join()!=='nodeId,position'||!p.position||Object.keys(p.position).sort().join()!=='x,y'||!Number.isFinite(p.position.x)||!Number.isFinite(p.position.y)))throw Error('首尾图转换位置证明无效');
 return true;
}
/** 原Board CAS只在本明确版本入口原子应用模板与尾边；真实SHA仍由await守卫前后核验。 */
export function validateAgentComfyReferenceSwap(r:AgentInputRebindRecord,board:{nodes:AppNode[];edges:AgentInputRebindRecord['beforeEdges']},target:AppNode,expected:AgentInputRebindRecord['beforeEdges'],replacement:AgentInputRebindRecord['afterEdges']){
 if(!validateAgentComfyReferenceTransition(r)||r.phase!=='prepared'||r.targetNodeId!==target.id||target.type!=='comfy'||target.parentId||!same(expected,r.beforeEdges)||!same(replacement,r.afterEdges)||!same(agentComfyConfiguration(target.data),r.comfyReferenceTransition!.beforeConfig)||semanticSignature(target,expected)!==r.targetSemantic)throw Error('首尾图CAS缺原完整before配置/边/版本');
 for(const p of [r.oldSource,r.newSource]){const node=board.nodes.find(n=>n.id===p.nodeId),position=r.comfyReferenceTransition!.positions.find(n=>n.nodeId===p.nodeId);if(!node||board.nodes.filter(n=>n.id===p.nodeId).length!==1||node.type!=='image'||node.parentId||node.data.ignored||['running','queued'].includes(String(node.data.status))||board.edges.some(e=>e.target===node.id)||node.data.src!==p.src||semanticSignature(node,board.edges)!==p.semantic||!same(node.position,position?.position))throw Error('首尾图CAS来源或位置已变化');}
}
