import { agentImageOutputChecksPassed } from './imageOutputChecks';
import { agentEnhanceDeliverableRequirements, agentEnhanceTaskSatisfies } from './enhanceRequirementEvidence';
import { isAgentMultiStage } from './multiStepPolicy';
import { agentDerivedEvidenceCurrent } from "./derivedQuality";
import { isAgentDerivedKind } from "./derivedTask";
import {agentGoalCurrentPassedTexts} from './goalPlan';
import {agentTextDeliverableRequirements,agentTextDeliverableTaskIds} from './textDeliverables';
import type {GoalQualityReport,GoalQualityFinding} from './goalQuality';
import {agentTextContract,agentTextExplanationContract} from './content';
import type {AgentRuntimeRun,AgentGoalCoverage,AppNode,AssetItem} from '../types';
import {agentFingerprint as fp} from './fingerprint';
import {isAgentTaskDisposed} from './taskDisposition';
import {readReusedAssetReceipt,isExactReuseRequirement,expectedReusedAssetKind} from './reusedAssetEvidence';
import {isReconciledNegativeImageReuse,negativeImageReconciliations} from './goalNegativeImage';
import {requiresSemanticCanvasSections,verifySemanticCanvasSections} from './semanticCanvasSections';
import {agentGoalDeliveryLedgerFingerprint,agentGoalDeliveryPacketCore,agentGoalDerivedChecksView,materializeAgentGoalDeliveryAssessment,type GoalDeliveryCandidate as Candidate,type GoalDeliveryEvidenceRow as EvidenceRow,type GoalDeliveryEvidencePacket,type GoalDeliveryEvidenceDecision,type GoalDeliveryProcessFacts} from './goalDeliveryProtocol';
export {agentGoalDeliveryLedgerFingerprint} from './goalDeliveryProtocol';
export type {GoalDeliveryAssessment,GoalDeliveryEvidencePacket,GoalDeliveryEvidenceDecision} from './goalDeliveryProtocol';

export type GoalDeliveryEvidenceContext={boardId:string;conversationId:string;nodes:readonly AppNode[];edges:readonly {id?:string;source:string;target:string}[];assets:readonly AssetItem[];assetVersions:Record<string,string>;nodeSourceHashes:Record<string,string>;assetByteHashes:Record<string,string>;reuseSourceHashes:Record<string,string>;taskSources:Record<string,{input:string;output:string;lifecycleSource?:string}>;runs?:readonly AgentRuntimeRun[]};
const same=(a:unknown,b:unknown)=>fp(a)===fp(b);
const core=agentGoalDeliveryPacketCore;
/** 仅投影审核结论；超限或媒体编码整条省略，不截断成残句。 */
function mediaReviewSummary(report:GoalQualityReport){
 const findings:Array<Pick<GoalQualityFinding,'criterion'|'status'|'evidence'|'advisory'>>=[];
 let length=2,omittedFindings=0;
 for(const {criterion,status,evidence,advisory} of report.findings){
  const item={criterion,status,evidence,...(advisory?{advisory}:{})},size=JSON.stringify(item).length+(findings.length?1:0);
  if(criterion.length>128||evidence.length>400||/data:[^,\s]*[,;]/i.test(criterion+evidence)||findings.length>=24||length+size>4000){omittedFindings++;continue;}
  findings.push(item);length+=size;
 }
 return{verdict:report.verdict,findings,...(omittedFindings?{omittedFindings,omission:'已整条省略超限或含媒体编码的审核发现，未截断；省略项不能据此判定支持'}:{})};
}
function textRoles(title:string,instruction:string):string[]{
 const head=title.split(/必须|需要|应该|包含|含有|出现|需|应/)[0];
 if(agentTextExplanationContract(head,instruction))return ['explanation'];
 // 标题显式并列的结构种类均可进入事实候选；逐项语义支持仍由原交付门判断。
 const alternatives=head.split(/[/／]/u).map(part=>agentTextContract(part,'')?.kind??'text');
 if(alternatives.length>1&&alternatives.every(kind=>kind!=='text'))return alternatives;
 const kind=agentTextContract(head,'')?.kind,source=agentTextContract('',instruction)?.kind;
 return kind&&kind!=='text'?[kind]:source&&source!=='text'?[source]:[];
}
function eligible(r:AgentRuntimeRun,row:EvidenceRow,c:Candidate):boolean{
 if(!c.currentSourceVerified||c.runId!==r.id)return false;
 const enhancements = agentEnhanceDeliverableRequirements(r, row);
 if(enhancements.length && row.kind !== 'goal' && row.kind !== 'delivery' && !enhancements.every(requirement => c.taskIds.some(id => { const task = r.tasks.find(t => t.id === id); return !!task && agentEnhanceTaskSatisfies(r, task, requirement); }))) return false;
 if(row.kind==='goal'||row.kind==='delivery')return c.kind==='creative'||c.kind==='media'||c.kind==='reuse'||c.kind==='derived';
 // 结构角色也可采用纯正文合同产物；说明仍专用，内容是否相符由总控逐行判断。
 if(row.kind==='text'){const writing=agentTextDeliverableRequirements(row.sourceText);if(writing.length&&!writing.every(requirement=>c.taskIds.some(id=>agentTextDeliverableTaskIds(requirement,r.tasks,r.goal).includes(id))))return false;const roles=textRoles(row.title,row.sourceText);return c.kind==='creative'&&(roles.length?roles.some(role=>c.facts.textRole===role)||!roles.includes('explanation')&&c.facts.textRole==='text':c.facts.textRole==='text');}
 if(row.kind==='layout')return c.kind==='layout'&&(row.scope==='board'?c.scope==='board':c.scope==='board'||c.scope==='task');
 if(['image','video','audio','assets'].includes(row.kind??'')){
  if(c.kind==='reuse'){const expected=row.kind==='image'?'image':row.kind==='video'?'video':row.kind==='audio'?'audio':expectedReusedAssetKind(row.sourceText);return c.mediaKind===expected&&(isExactReuseRequirement(row.sourceText)||isReconciledNegativeImageReuse(r,row.id,row.sourceText,c.toolReceiptIds));}
  if(row.kind==='assets'&&/定义|设定|清单|方案/.test(row.sourceText))return c.kind==='creative';
  return (c.kind==='media'||c.kind==='derived')&&(row.kind==='assets'||c.mediaKind===row.kind);
 }return false;
}
/** 只读事实表。候选存在、旧PASS或完整机械表都不是本项语义支持/最终交付通过。 */
export function buildAgentGoalDeliveryEvidence(r:AgentRuntimeRun,ctx?:GoalDeliveryEvidenceContext):GoalDeliveryEvidencePacket|undefined{
 const g=r.goalSupervisor;if(!g?.enabled||!g.manifestFrozen)return;
 const required=g.deliverables.filter(d=>d.required);if(!required.length||required.length>24||new Set(required.map(d=>d.id)).size!==required.length)throw Error('完整证据表的冻结要求无效');
 if(r.tasks.length>32)throw Error('完整证据表沿用原目标最多32项任务上限');
 const scope=!!ctx&&ctx.boardId===r.boardId&&ctx.conversationId===r.conversationId,candidates:Candidate[]=[];
 // 只读账本与宿主当前来源；静态任务无attempt时不补造执行时间。
 const process:GoalDeliveryProcessFacts={tasks:r.tasks.map(t=>{
  const a=t.attempts.filter(a=>a.status==='done').slice(-1)[0];
  return{taskId:t.id,agentRole:t.agent,kind:t.kind,status:t.status,nodeId:t.nodeId,...(a?{startedAt:a.startedAt,...(a.finishedAt!==undefined?{finishedAt:a.finishedAt}:{})}:{}),landedOnCanvas:!!scope&&!!t.outputFingerprint&&!!ctx?.nodes.some(n=>n.id===t.nodeId)&&ctx?.taskSources[t.id]?.output===t.outputFingerprint};
 }).sort((a,b)=>(a.finishedAt??Infinity)-(b.finishedAt??Infinity))};
 const passedTexts=new Set(agentGoalCurrentPassedTexts(r).map(t=>t.id));
 for(const t of r.tasks){
  if(isAgentTaskDisposed(r,t.id)||t.status!=='succeeded'||!t.outputFingerprint||t.contentReviewPending||['prompt','note'].includes(t.kind))continue;
  const a=t.attempts[t.attempts.length-1];if(!a||a.status!=='done'||a.outputFingerprint!==t.outputFingerprint||a.signature!==t.inputSignature)continue;
  if(t.kind==='imageGen'&&!agentImageOutputChecksPassed(t.data,t.quality,t.outputAssetIds.length))continue;
  const actual=ctx?.taskSources[t.id],current=!!scope&&actual?.input===a.signature&&actual.output===a.outputFingerprint;
  if(t.kind==='llmText'){
   const review=a.contentReviews?.[a.contentReviews.length-1],body=a.textOutput??'',checks=[...(a.contentChecks??[]),...t.quality];
   if(!body.trim()||review?.status!=='done'||!review.responseText||!review.checks?.some(c=>c.rule==='semantic-content'&&c.passed)||review.checks.some(c=>!c.passed&&c.severity!=='warning')||checks.some(c=>!c.passed&&c.severity!=='warning'))continue;
   const node=ctx?.nodes.find(n=>n.id===t.nodeId);
   if(!passedTexts.has(t.id))continue;
   if(!review.request||!a.request)continue;
   try{const input=JSON.parse(review.request.user),gen=JSON.parse(a.request!.user),snap=review.request.contractSnapshot;if(!same(snap,a.request?.contractSnapshot)||!same(snap,t.textContract)||review.model!==a.model||input.originalRequirements!==r.contentPolicy?.source||gen.originalRequirements!==r.contentPolicy?.source||input.currentContract?.kind!==snap?.kind||input.currentContract?.instruction!==snap?.instruction||!node||!['op','customMode','modelId','custom'].every(k=>same(node.data[k],t.data[k])))continue;}catch{continue;}
   const role=t.textContract?.kind&&t.textContract.kind!=='text'?t.textContract.kind:agentTextExplanationContract(t.goal,t.textContract?.instruction??'')?'explanation':'text';
   candidates.push({id:`task:${t.id}:${a.id}`,kind:'creative',runId:r.id,taskIds:[t.id],toolReceiptIds:[],assetIds:[],sourceFingerprint:fp({t,a}),currentSourceVerified:current&&node?.data.result===body,facts:{taskId:t.id,attemptId:a.id,nodeId:t.nodeId,textRole:role,taskGoal:t.goal,outputFingerprint:a.outputFingerprint,reviewId:review.id,reviewStatus:'done',reviewScope:'本任务最新正文，尚非逐要求语义支持',text:{content:body,length:body.length,complete:true,sourceRef:{taskId:t.id,attemptId:a.id,outputFingerprint:a.outputFingerprint}}}});
  }else if(isAgentDerivedKind(t.kind)){
   const derived=agentDerivedEvidenceCurrent(r,t);
   if(!derived||t.quality.some(q=>!q.passed&&q.severity!=='warning'))continue;
   for(const proof of derived.assets){const asset=ctx?.assets.find(v=>v.id===proof.assetId);
    if(!asset||asset.deletedAt||asset.path!==proof.path||asset.kind!==proof.kind||asset.boardId!==r.boardId||asset.nodeId!==t.nodeId||asset.agentRun?.runId!==r.id||asset.agentRun.taskId!==t.id||asset.agentRun.attemptId!==a.id)continue;
    candidates.push({id:`derived:${asset.id}:${a.id}`,kind:'derived',runId:r.id,taskIds:[t.id],toolReceiptIds:[],assetIds:[asset.id],...(proof.kind==='other'?{}:{mediaKind:proof.kind==='video'?'video':proof.kind==='audio'?'audio':'image'}),sourceFingerprint:fp({t,a,derived,asset}),currentSourceVerified:current&&ctx?.assetByteHashes[asset.id]===proof.sha256,facts:{taskId:t.id,attemptId:a.id,nodeId:t.nodeId,sourceTaskIds:derived.sourceTaskIds,inputNodeIds:derived.inputNodeIds,...(t.kind==='psdExport'&&Array.isArray(derived.facts?.files)?{psdFiles:derived.facts.files}:{}),executionReceipt:'DAG attempt',kind:t.kind,costClass:derived.costClass,engine:derived.engine,width:proof.width,height:proof.height,...(derived.facts?.audioFacts ? { audio: derived.facts.audioFacts } : {}),...(derived.facts?.dubFacts ? { audioTrack: derived.facts.dubFacts } : {}),objects:derived.objects,qualityScore:derived.qualityScore,checks:agentGoalDerivedChecksView(derived.checks),checksFingerprint:fp(derived.checks),outputFingerprint:derived.outputFingerprint,inspection:derived.costClass==='chat'?t.kind==='svgDraw'?'当前对话模型直接绘制SVG；安全、结构与可见像素检查通过，S3仍核对真实文件与来源':'对话模型仅定位目标；交付经本地确定性校验，S3仍核对真实文件与来源':derived.costClass==='paid'?proof.kind==='audio'?'已选音频模型生成；确定性检查核对格式、完整解码、时长与来源，声音内容和听感仍需实际验收':isAgentMultiStage(t.kind)?'沿原绘画模型逐笔生成，交付经确定性文件与数量检查；S3仍核对真实文件与来源':'已选绘画模型处理；确定性检查核对尺寸、编辑范围与来源，画面内容仍需实际验收':'本地确定性校验，无视觉模型调用；S3仍核对真实文件与来源'}});
   }
  }else if(['imageGen','videoGen','comfy'].includes(t.kind))for(const asset of ctx?.assets??[]){
   if(asset.deletedAt||!t.outputAssetIds.includes(asset.id)||!a.assetIds?.includes(asset.id)||asset.boardId!==r.boardId||asset.agentRun?.runId!==r.id||asset.agentRun.taskId!==t.id||asset.agentRun.attemptId!==a.id)continue;
   const review=r.goalLifecycle?.reviews.filter(v=>v.taskId===t.id&&v.attemptId===a.id).slice(-1)[0];if(review?.status!=='done'||review.report?.verdict!=='PASS')continue;
   candidates.push({id:`asset:${asset.id}:${a.id}`,kind:'media',runId:r.id,taskIds:[t.id],toolReceiptIds:[],assetIds:[asset.id],mediaKind:asset.kind,sourceFingerprint:fp({t,a,asset,review}),currentSourceVerified:current&&!!ctx?.assetByteHashes[asset.id]&&ctx?.taskSources[t.id]?.lifecycleSource===review.sourceSnapshot,facts:{taskId:t.id,attemptId:a.id,assetId:asset.id,kind:asset.kind,reviewId:review.id,review:mediaReviewSummary(review.report),fileInspection:'complete 后程序自动执行 S3 字节/文件核验；总控无需等待，按本审核结论判断内容支持'}});
  }
 }
 for(const tool of g.toolReceipts??[]){
  if(tool.status!=='done'||tool.result?.kind!=='done')continue;
  if(tool.tool==='assets.reuse')try{
   const receipt=readReusedAssetReceipt(r,tool.id),asset=ctx?.assets.filter(a=>a.id===receipt.assetId&&!a.deletedAt),node=ctx?.nodes.find(n=>n.id===receipt.nodeId);
   candidates.push({id:`reuse:${tool.id}`,kind:'reuse',runId:r.id,taskIds:[],toolReceiptIds:[tool.id],assetIds:[receipt.assetId],mediaKind:receipt.kind,sourceFingerprint:fp({tool,receipt}),currentSourceVerified:!!scope&&asset?.length===1&&ctx?.assetVersions[receipt.assetId]===receipt.assetVersion&&!!node&&ctx?.nodeSourceHashes[receipt.nodeId]===receipt.nodeSourceHash&&ctx?.reuseSourceHashes[tool.id]===receipt.sourceHash,facts:{toolReceiptId:tool.id,assetId:receipt.assetId,nodeId:receipt.nodeId,assetVersion:receipt.assetVersion,nodeSourceHash:receipt.nodeSourceHash,scope:'本目标原样复用，尚非语义/文件验收'}});
  }catch{/* 未知/错归属回执不进入候选。 */}
  if(tool.tool==='canvas.arrange'&&tool.args.operation==='apply'){
   const data=tool.result.data as any,p=data?.receipt;
   if(data?.applied!==true||p?.schemaVersion!==1||p.boardId!==r.boardId||p.runId!==undefined&&p.runId!==r.id||!['board','task'].includes(p.scope)||p.scope==='task'&&p.runId!==r.id||!Array.isArray(p.nodePositions)||!p.nodePositions.length||new Set(p.nodePositions.map((n:any)=>n.id)).size!==p.nodePositions.length||p.nodePositions.some((n:any)=>typeof n.id!=='string'||!Number.isFinite(n.x)||!Number.isFinite(n.y)))continue;
   const positions=!!scope&&p.nodePositions.every((n:any)=>ctx!.nodes.some(v=>v.id===n.id&&v.position.x===n.x&&v.position.y===n.y&&v.parentId===n.parentId))&&(p.scope!=='board'||ctx!.nodes.every(n=>p.nodePositions.some((v:any)=>v.id===n.id)));
   const semantic=!requiresSemanticCanvasSections(r)||!!ctx&&verifySemanticCanvasSections({conversationId:ctx.conversationId,runs:ctx.runs??[r],board:{activeId:ctx.boardId,nodes:ctx.nodes as AppNode[],edges:ctx.edges}},r.id,p.sections,p.sectionSource);
   candidates.push({id:`layout:${tool.id}`,kind:'layout',runId:r.id,taskIds:[],toolReceiptIds:[tool.id],assetIds:[],scope:p.scope,sourceFingerprint:fp(tool),currentSourceVerified:positions&&semantic,facts:{toolReceiptId:tool.id,boardId:p.boardId,scope:p.scope,...(p.runId!==undefined?{receiptRunId:p.runId}:{}),...(p.sectionSource?.runId?{sectionSourceRunId:p.sectionSource.runId}:{}),nodeCount:p.nodePositions.length,sections:p.sections?.map((s:any)=>s.category),inspection:'complete 后程序自动执行 S3 位置核验；当前范围真实 canvas.arrange apply 回执即排版证据'}});
  }
 }
 const rows:EvidenceRow[]=required.map(d=>{const row:EvidenceRow={id:d.id,title:d.title,kind:d.kind,sourceText:d.sourceText??'',...(d.scope?{scope:d.scope}:{}),...(d.minCount!==undefined?{minCount:d.minCount}:{}),effectiveMinCount:d.minCount??1,candidateIds:[],status:'unverified',reasons:[]};if(!row.sourceText||!r.goal.includes(row.sourceText))row.reasons.push('冻结要求原文来源无效');else row.candidateIds=candidates.filter(c=>eligible(r,row,c)).map(c=>c.id);const proof=negativeImageReconciliations(g).find(p=>p.requirementId===row.id&&isReconciledNegativeImageReuse(r,row.id,row.sourceText,p.receipts.map(x=>x.id)));if(proof)row.negativeReconciliation={proofRef:`negative-proof:${fp(proof)}`,positiveRequirementId:proof.positiveRequirementId,receiptIds:proof.receipts.map(x=>x.id)};if(!row.candidateIds.length)row.reasons.push('没有当前完整、同源且类型可用的证据候选');return row;});
 const p:GoalDeliveryEvidencePacket={schemaVersion:1,runId:r.id,boardId:r.boardId,conversationId:r.conversationId??'',revision:r.revision,ledgerFingerprint:agentGoalDeliveryLedgerFingerprint(r),contextFingerprint:fp(ctx?{board:ctx.boardId,conversation:ctx.conversationId,nodes:ctx.nodes.map(n=>({id:n.id,type:n.type,data:n.data,position:n.position,parentId:n.parentId,width:n.width,height:n.height})),edges:ctx.edges,assets:ctx.assets,assetVersions:ctx.assetVersions,nodeSourceHashes:ctx.nodeSourceHashes,assetByteHashes:ctx.assetByteHashes,reuseSourceHashes:ctx.reuseSourceHashes,taskSources:ctx.taskSources,peers:ctx.runs?.filter(peer=>peer.id!==r.id&&peer.boardId===r.boardId)}:null),sourceFingerprint:'',requiredIds:rows.map(x=>x.id),rows,candidates,process,assessments:Object.fromEntries(rows.map(x=>[x.id,{candidateIds:[],verdict:'unverified' as const,reason:'尚未进行本项内容判断'}])),authority:'facts-only-not-pass'};p.sourceFingerprint=fp(core(p));return p;
}
/** 只接受该次请求冻结的v1包及当前宿主重建包；模型不拥有task/receipt/status/hash字段。 */
export function resolveAgentGoalDeliveryEvidence(r:AgentRuntimeRun,frozen:GoalDeliveryEvidencePacket,current:GoalDeliveryEvidencePacket|undefined,input:GoalDeliveryEvidenceDecision):{ready:true;coverage:AgentGoalCoverage[]}|{ready:false;todo:string[]}{
 if(!current||frozen.schemaVersion!==1||current.schemaVersion!==1||frozen.sourceFingerprint!==fp(core(frozen))||current.sourceFingerprint!==fp(core(current))||!same(frozen,current)||current.ledgerFingerprint!==agentGoalDeliveryLedgerFingerprint(r))return{ready:false,todo:['本次证据版本、请求指纹或当前来源已变化，不能采用']};
 const mapped=materializeAgentGoalDeliveryAssessment(current,input,(row,c)=>eligible(r,row,c));if(!mapped.ready)return mapped;
 const {coverage}=mapped,todo:string[]=[];
 for(const row of current.rows){const c=coverage.find(c=>c.deliverableId===row.id);if(c&&isReconciledNegativeImageReuse(r,row.id,row.sourceText,c.toolReceiptIds??[])&&!isReconciledNegativeImageReuse(r,row.id,row.sourceText,c.toolReceiptIds??[],coverage))todo.push(`${row.id}：负约束凭证须与关联正向要求采用同一真实复用回执`);}
 return todo.length?{ready:false,todo}:{ready:true,coverage};
}
