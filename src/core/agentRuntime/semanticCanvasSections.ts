import { agentTaskNodeKind, isAgentMultiStage } from './multiStepPolicy';
import type { AgentRuntimeRun, AgentRuntimeTask, AppNode } from '../types';
import { agentFingerprint as fp } from './fingerprint';
import { agentTextSourceFromLedger } from './textRepairSources';
import { readReusedAssetReceipt, reuseHashBytes } from './reusedAssetEvidence';
import { canvasNodeSize, isWorkbenchLayoutGroup } from './canvasLayout';
import { isAgentTaskDisposed } from './taskDisposition';
import { agentDerivedOutputKind } from './derivedCapabilities/index';
import { isAgentDerivedKind } from './derivedTask';
import { agentDerivedEvidenceCurrent, agentDerivedNodeOutputFingerprint } from './derivedQuality';
import { parseFrozenSemanticSections, mapTaskToSemanticSection, isSemanticSourceSection, type FrozenSemanticSection } from './semanticSectionRequirements';
export { parseFrozenSemanticSections } from './semanticSectionRequirements';

type ScriptCategory='history'|'script'|'explanation'|'reuse'|'records';
export type SemanticCategory=string;
export type SemanticCanvasProfile='script'|'work'|'custom';
export const SEMANTIC_TITLES:Record<ScriptCategory,string>={history:'历史保留内容',script:'本轮剧本',explanation:'交付说明',reuse:'复用图片',records:'任务定义/记录'};
export const REQUIRED_SECTIONS:SemanticCategory[]=['history','script','explanation','reuse'];
const WORK_TITLES={goal:'目标',work:'实际作品',material:'复用素材',delivery:'交付',records:'过程与其他保留节点'};
const WORK_REQUIRED_SECTIONS:SemanticCategory[]=['goal','work','material','delivery'];
const explicitOther=(sections:readonly FrozenSemanticSection[])=>sections.find(s=>s.title.normalize('NFKC').replace(/\s/gu,'')==='其他');
export const semanticTitlesFor=(profile:SemanticCanvasProfile,sections:readonly FrozenSemanticSection[]=[]):Readonly<Record<string,string>>=>profile==='custom'?Object.fromEntries([['records',explicitOther(sections)?'过程记录':'其他'],...sections.map(s=>[s.id,s.title])]):profile==='work'?WORK_TITLES:SEMANTIC_TITLES;
export const requiredSectionsFor=(profile:SemanticCanvasProfile,sections:readonly FrozenSemanticSection[]=[]):readonly SemanticCategory[]=>profile==='custom'?sections.map(s=>s.id):profile==='work'?WORK_REQUIRED_SECTIONS:REQUIRED_SECTIONS;
export type SemanticBoard={activeId:string;nodes:readonly AppNode[];edges:readonly {id?:string;source:string;target:string}[]};
export type SemanticState={conversationId:string;board:SemanticBoard;runs:readonly AgentRuntimeRun[]};
export type SemanticMember={nodeId:string;category:SemanticCategory;source:Record<string,unknown>};
export type SemanticSection={category:SemanticCategory;title:string;nodeIds:string[];unitIds:string[];groupId:string;bounds:{x:number;y:number;width:number;height:number}};
export type SemanticRecordSection={category:'delivery';runId:string;revision:number;fingerprint:string};
export type SemanticSectionSource={schemaVersion:1;runId:string;sourceStamp:string;originalNodeIds:string[];edgesFingerprint:string;dataFingerprint:string;text?:string;deliverableIds?:string[];notes?:string[];unmappedNodeIds?:string[];processNodeIds?:string[];recordSections?:SemanticRecordSection[]};
export type SemanticClassification={profile:SemanticCanvasProfile;runId:string;sourceStamp:string;originalNodeIds:string[];members:SemanticMember[];reuseSources:Array<{nodeId:string;nodeSourceHash:string;source:string}>;unmet:string[];notes?:string[];sectionDefinitions?:FrozenSemanticSection[];sectionText?:string;sectionDeliverableIds?:string[];direction?:'LR'|'TB';unmappedNodeIds?:string[];recordSections?:SemanticRecordSection[]};
/** 质量交付留在任务记录；画布只为真实节点建立分区，记录证明仍在验收时重算。 */
export const requiredCanvasSectionsFor=(c:Pick<SemanticClassification,'profile'|'sectionDefinitions'|'recordSections'>)=>requiredSectionsFor(c.profile,c.sectionDefinitions).filter(category=>!c.recordSections?.some(r=>r.category===category));
/** 自定义分区只有过程记录时，保留节点但不额外创建成果分区。 */
export function ungroupedProcessNodeIds(c:SemanticClassification):string[]|undefined{
  if(c.profile!=='custom'||explicitOther(c.sectionDefinitions??[])||c.unmappedNodeIds?.length)return;
  const records=c.members.filter(m=>m.category==='records');
  if(records.some(m=>m.source.kind!=='definition-or-unverified-record'))return;
  return records.map(m=>m.nodeId).sort();
}
const same=(a:unknown,b:unknown)=>fp(a)===fp(b);
const parse=(s:string|undefined)=>{try{return JSON.parse(s??'')}catch{return undefined}};
/** 只证明本轮检查记录的来源与版本；检查是否通过仍由作品及原交付门决定。 */
function deliveryRecord(run:AgentRuntimeRun,tasks:readonly AgentRuntimeTask[]):SemanticRecordSection|undefined{
  if(!run.applied||!Number.isSafeInteger(run.revision)||run.revision<1||!tasks.length||tasks.some(t=>!t.id||!t.nodeId||!Array.isArray(t.quality)||!Array.isArray(t.attempts)))return;
  return{category:'delivery',runId:run.id,revision:run.revision,fingerprint:fp({runId:run.id,boardId:run.boardId,conversationId:run.conversationId,revision:run.revision,applied:run.applied,tasks})};
}
function legacyCanvasProfile(run:Pick<AgentRuntimeRun,'goal'>):SemanticCanvasProfile|undefined{
  if(/分区/.test(run.goal)&&/历史(?:候选|保留内容)/.test(run.goal)&&/剧本/.test(run.goal)&&/交付说明/.test(run.goal)&&/复用[^。\n]{0,20}图片|复用图片/.test(run.goal))return 'script';
  if(/分区/.test(run.goal)&&['目标','实际作品','复用素材','交付'].every(word=>run.goal.includes(word)))return 'work';
}
export function semanticCanvasProfile(run:Pick<AgentRuntimeRun,'goal'|'goalSupervisor'>):SemanticCanvasProfile|undefined{
  const frozen=parseFrozenSemanticSections(run);
  if(frozen.requested){const legacy=legacyCanvasProfile({goal:frozen.sourceText??''});return legacy&&(!frozen.unmet.length||frozen.unmet.every(u=>u.startsWith('分区措辞无法唯一解析')))?legacy:'custom';}
  return run.goalSupervisor?.manifestFrozen?undefined:legacyCanvasProfile(run);
}
export const requiresSemanticCanvasSections=(run:Pick<AgentRuntimeRun,'goal'|'goalSupervisor'>)=>semanticCanvasProfile(run)!==undefined;
const outputFingerprint=(n:AppNode)=>fp(Object.fromEntries(Object.entries(n.data).filter(([key])=>['text','result','results','resultUrl','resultUrls','videoResults','textOut','picked'].includes(key))));
function textSource(run:AgentRuntimeRun,task:AgentRuntimeTask,node:AppNode){
  if(task.kind!=='llmText'||node.type!=='llmText')return;
  const rows=task.attempts.filter(a=>a.status==='done'&&a.textOutput===node.data.result&&a.outputFingerprint===outputFingerprint(node));
  for(const a of [...rows].reverse())try{if(agentTextSourceFromLedger(run,{...task,textContract:a.request?.contractSnapshot??task.textContract},a).body===node.data.result)return a;}catch{/* 无法证明的节点只保留为记录。 */}
}
function approved(run:AgentRuntimeRun,task:AgentRuntimeTask,node:AppNode,a:NonNullable<ReturnType<typeof textSource>>){
  const review=a.contentReviews?.[a.contentReviews.length-1],raw=parse(review?.responseText),input=parse(review?.request?.user),gen=parse(a.request?.user),s=input?.scope;
  return task.status==='succeeded'&&!task.contentReviewPending&&task.attempts[task.attempts.length-1]?.id===a.id&&task.outputFingerprint===a.outputFingerprint&&task.inputSignature===a.signature
    &&review?.status==='done'&&raw?.passed===true&&Array.isArray(raw.violations)&&raw.violations.length===0&&input?.candidateText===a.textOutput
    &&review.model===a.model&&same(review.request?.contractSnapshot,a.request?.contractSnapshot)&&same(a.request?.contractSnapshot,task.textContract)&&s?.runId===run.id&&s.boardId===run.boardId&&s.taskId===task.id&&s.nodeId===task.nodeId&&Number.isInteger(s.revision)&&s.revision>=gen?.scope?.revision&&s.revision<=run.revision
    &&input.originalRequirements===run.contentPolicy?.source&&gen.originalRequirements===run.contentPolicy?.source&&['op','customMode','modelId','custom'].every(k=>same(node.data[k],task.data[k]))
    &&review.checks?.some(q=>q.rule==='semantic-content'&&q.passed)&&![...(a.contentChecks??[]),...review.checks].some(q=>!q.passed&&q.severity!=='warning');
}
/** 只认真实源，不按name/placeholder分类。忽略新分区外壳后可在交付时重算同一stamp。 */
export function deriveSemanticCanvasSections(state:SemanticState,runId:string,ignoreGroups:readonly string[]=[]):SemanticClassification{
  const selected=state.runs.filter(r=>r.id===runId&&r.boardId===state.board.activeId&&r.conversationId===state.conversationId);
  if(selected.length!==1)throw Error('分区目标不属于当前唯一画布/对话');
  const run=selected[0],ignored=new Set([...ignoreGroups,...state.board.nodes.filter(isWorkbenchLayoutGroup).map(n=>n.id)]),nodes=state.board.nodes.filter(n=>!ignored.has(n.id)),members:SemanticMember[]=[],reuseSources:SemanticClassification['reuseSources']=[],unmet:string[]=[];
  const profile=semanticCanvasProfile(run);if(!profile)throw Error('本原目标没有明确分区要求');
  const frozen=parseFrozenSemanticSections(run),definitions=profile==='custom'?frozen.sections:undefined;
  if(profile==='custom')unmet.push(...frozen.unmet);
  const titles=semanticTitlesFor(profile,definitions),activeTasks=profile==='work'?run.tasks.filter(t=>!isAgentTaskDisposed(run,t.id)):[];
  const qualityRecord=profile==='work'?deliveryRecord(run,activeTasks):undefined;
  const otherCategory=explicitOther(definitions??[])?.id??'records';
  const sourceSections=(definitions??[]).filter(isSemanticSourceSection),inputTasks=profile==='custom'?run.tasks.filter(t=>!isAgentTaskDisposed(run,t.id)):[],runOutputIds=new Set(run.tasks.map(t=>t.nodeId));
  if(sourceSections.length)for(const tool of run.goalSupervisor?.toolReceipts??[])if(tool.tool==='assets.reuse'&&tool.status==='done'&&tool.result?.kind==='done')runOutputIds.add(readReusedAssetReceipt(run,tool.id).nodeId);
  for(const node of nodes){
    if(node.type==='group')continue;
    const owners=state.runs.filter(r=>r.boardId===state.board.activeId).flatMap(r=>r.tasks.filter(t=>t.nodeId===node.id).map(t=>({r,t})));
    if(owners.length>1)throw Error('节点有多个任务来源，不能猜分区归属');
    const owner=owners[0],a=owner&&textSource(owner.r,owner.t,node);let category:SemanticCategory='records',source:Record<string,unknown>={kind:'definition-or-unverified-record'};
    if(profile==='custom'){
      const referencedBy=inputTasks.filter(t=>t.inputs.includes(node.id));
      if(sourceSections.length&&referencedBy.length&&!runOutputIds.has(node.id)&&node.type==='image'&&typeof node.data.src==='string'&&node.data.src.trim()){
        if(sourceSections.length===1){category=sourceSections[0].id;source={kind:'run-input-node',runId,inputNodeId:node.id,nodeSource:fp(node.data.src),inputReferences:referencedBy.map(t=>({taskId:t.id,inputs:t.inputs}))};}
        else unmet.push(`输入节点 ${node.id} 对应多个来源分区，未猜归属`);
      }
      if(owner?.r.id===runId&&!isAgentTaskDisposed(run,owner.t.id)){
        const task=owner.t,last=task.attempts[task.attempts.length-1],derived=isAgentDerivedKind(task.kind),output=derived?agentDerivedNodeOutputFingerprint(node.data):outputFingerprint(node),text=a&&approved(run,task,node,a),media=node.type===agentTaskNodeKind(task.kind)&&task.status==='succeeded'&&!task.contentReviewPending&&last?.status==='done'&&last.outputFingerprint===output&&last.outputFingerprint===task.outputFingerprint&&(!derived||!!agentDerivedEvidenceCurrent(run,task))&&task.outputAssetIds.length>0&&(isAgentMultiStage(task.kind) ? task.outputAssetIds.every(id => last.assetIds?.includes(id)) : same([...new Set(task.outputAssetIds)].sort(),[...new Set(last.assetIds??[])].sort()))&&![...task.quality,...(last.contentChecks??[])].some(q=>!q.passed&&q.severity!=='warning'),staticText=['prompt','note'].includes(task.kind)&&node.type===agentTaskNodeKind(task.kind)&&task.status==='succeeded'&&!!task.acceptedStaticText&&task.acceptedStaticText.text===node.data.text&&task.acceptedStaticText.outputFingerprint===task.outputFingerprint&&task.outputFingerprint===outputFingerprint(node);
        if(text||media||staticText){const mapping=mapTaskToSemanticSection(task,run.goalSupervisor!.deliverables,frozen),unmapped=mapping.category==='records';category=unmapped?otherCategory:mapping.category;unmet.push(...mapping.unmet);source={kind:text?'saved-model-candidate':staticText?'run-static-output':'run-media-output',runId,taskId:task.id,attemptId:last?.id,output:task.outputFingerprint,assetIds:task.outputAssetIds,deliverableIds:mapping.deliverableIds,unmapped,taskReference:fp({goal:task.goal,data:task.data}),ledger:fp(task)};}
      }
    }else if(profile==='work'){
      if(owner?.r.id===runId&&activeTasks.some(t=>t.id===owner.t.id)){
        const task=owner.t,last=task.attempts[task.attempts.length-1],sink=!activeTasks.some(t=>t.id!==task.id&&t.dependsOn.includes(task.id));
        if(task.kind==='prompt'&&task.status==='succeeded'){category='goal';source={kind:'run-goal-definition',runId,taskId:task.id,text:fp(node.data.text)};}
        else if(a&&approved(run,task,node,a)){
          category=sink?'work':'records';const review=a.contentReviews?.[a.contentReviews.length-1];source={kind:'saved-model-candidate',runId,taskId:task.id,attemptId:a.id,request:fp(a.request),raw:fp(a.modelResponseText),body:fp(a.textOutput),signature:a.signature,output:a.outputFingerprint,status:task.status,review:review?fp(review):undefined,contract:fp(task.textContract),liveInput:fp(Object.fromEntries(['op','customMode','modelId','custom'].map(k=>[k,node.data[k]])))};
        }else if((['comfy','imageGen','videoGen'].includes(task.kind)||!!agentDerivedOutputKind(task.kind)&&!!agentDerivedEvidenceCurrent(run,task))&&node.type===agentTaskNodeKind(task.kind)&&task.status==='succeeded'&&!task.contentReviewPending&&last?.status==='done'&&last.outputFingerprint===(isAgentDerivedKind(task.kind)?agentDerivedNodeOutputFingerprint(node.data):outputFingerprint(node))&&last.outputFingerprint===task.outputFingerprint&&task.outputAssetIds.length>0&&(isAgentMultiStage(task.kind) ? task.outputAssetIds.every(id => last.assetIds?.includes(id)) : same([...new Set(task.outputAssetIds)].sort(),[...new Set(last.assetIds??[])].sort()))&&![...task.quality,...(last.contentChecks??[])].some(q=>!q.passed&&q.severity!=='warning')&&sink){
          category='work';source={kind:'run-media-output',runId,taskId:task.id,attemptId:last.id,output:last.outputFingerprint,assetIds:task.outputAssetIds};
        }
      }
      // 只保留历史便签的既有排版；便签文案不再担任交付证据，来源绑定本轮任务记录。
      if(qualityRecord&&node.id===`${runId}_quality`&&node.type==='note'&&node.data.name==='Agent 质量与交付报告'&&String(node.data.text).startsWith(`报告快照：任务 ${runId}；`)){category='delivery';source={kind:'run-delivery-record',runId,revision:run.revision,recordFingerprint:qualityRecord.fingerprint,text:fp(node.data.text)};}
    }else if(owner&&a){category='history';const review=a.contentReviews?.[a.contentReviews.length-1];source={kind:'saved-model-candidate',runId:owner.r.id,taskId:owner.t.id,attemptId:a.id,request:fp(a.request),raw:fp(a.modelResponseText),body:fp(a.textOutput),signature:a.signature,output:a.outputFingerprint,status:owner.t.status,review:review?fp(review):undefined,contract:fp(owner.t.textContract),liveInput:fp(Object.fromEntries(['op','customMode','modelId','custom'].map(k=>[k,node.data[k]])))};
      if(owner.r.id===runId&&approved(owner.r,owner.t,node,a)){if(owner.t.textContract?.kind==='script')category='script';else if(owner.t.textContract?.kind==='text'&&/交付说明|创作说明/.test(owner.t.textContract.instruction))category='explanation';}
    }
    members.push({nodeId:node.id,category,source});
  }
  for(const tool of run.goalSupervisor?.toolReceipts??[]){if(tool.tool!=='assets.reuse'||tool.status!=='done'||tool.result?.kind!=='done')continue;
    const receipt=readReusedAssetReceipt(run,tool.id);if(receipt.kind!=='image')continue;const node=nodes.find(n=>n.id===receipt.nodeId);
    if(!node||node.type!=='image'||typeof node.data.src!=='string'||!node.data.src.startsWith('data:image/'))throw Error('真实复用图片节点已缺失/换源');
    const m=members.find(m=>m.nodeId===node.id);if(!m||m.category!=='records')throw Error('复用节点与其它真实来源冲突');
    const mapping=profile==='custom'?mapTaskToSemanticSection({id:'reuse:'+tool.id,goal:(run.goalSupervisor?.coverage.filter(c=>c.toolReceiptIds?.includes(tool.id)).map(c=>c.deliverableId)??[]).join(' '),data:{}},run.goalSupervisor!.deliverables,frozen):undefined;
    const unmapped=mapping?.category==='records'&&!mapping.unmet.length;m.category=mapping?(unmapped?otherCategory:mapping.category):(profile==='work'?'material':'reuse');if(mapping)unmet.push(...mapping.unmet);m.source={kind:'actual-assets.reuse-receipt',receipt:fp(receipt),toolReceiptId:tool.id,nodeSource:fp(node.data.src),...(mapping?{deliverableIds:mapping.deliverableIds,unmapped}:{})};reuseSources.push({nodeId:node.id,nodeSourceHash:receipt.nodeSourceHash,source:node.data.src});
  }
  const recordSections=qualityRecord&&!members.some(m=>m.category==='delivery')?[qualityRecord]:undefined;
  for(const category of requiredSectionsFor(profile,definitions))if(!members.some(m=>m.category===category)&&!recordSections?.some(r=>r.category===category))unmet.push(`缺少可证明的${titles[category]}，未创建假组补数`);
  for(const category of profile==='custom'?[]:profile==='work'?['delivery']:['script','explanation'])if(members.filter(m=>m.category===category).length>1)unmet.push(`${titles[category]}不唯一，未猜采用哪一项`);
  const byId=new Map(state.board.nodes.map(n=>[n.id,n]));
  const contentParent=(node:AppNode)=>{const seen=new Set([node.id]);let p=node.parentId;while(p&&ignored.has(p)){if(seen.has(p))throw Error('分区父组层级成环');seen.add(p);p=byId.get(p)?.parentId;}return p;};
  const originalNodeIds=nodes.map(n=>n.id).sort(),structure=nodes.map(n=>({id:n.id,type:n.type,parentId:contentParent(n)})).sort((a,b)=>a.id.localeCompare(b.id));
  return{profile,runId,sourceStamp:fp({runId,...(profile==='custom'?{frozen,deliverables:run.goalSupervisor!.deliverables}:{goal:run.goal}),...(qualityRecord?{qualityRecord}:{}),boardId:state.board.activeId,conversationId:state.conversationId,structure,members:[...members].sort((a,b)=>a.nodeId.localeCompare(b.nodeId))}),originalNodeIds,members,reuseSources,unmet,...(recordSections?{recordSections}:{}),...(frozen.notes?.length?{notes:frozen.notes}:{}),...(profile==='custom'?{sectionDefinitions:definitions,sectionText:frozen.sourceText,sectionDeliverableIds:frozen.deliverableIds,direction:frozen.direction,unmappedNodeIds:members.filter(m=>m.source.unmapped===true).map(m=>m.nodeId).sort()}:frozen.sourceText?{sectionText:frozen.sourceText,sectionDeliverableIds:frozen.deliverableIds}:{})};
}
/** 真实哈希仍异步核对，最后await后须同步重读scope/source/CAS。 */
export async function assertSemanticReuseSources(c:SemanticClassification,signal:AbortSignal,assertCurrent:()=>void){for(const r of c.reuseSources){signal.throwIfAborted();if(await reuseHashBytes(new TextEncoder().encode(r.source))!==r.nodeSourceHash)throw Error('复用图片源哈希已变，不能用旧回执分区');assertCurrent();}signal.throwIfAborted();assertCurrent();}
export function semanticWorldBounds(node:AppNode,nodes:readonly AppNode[]){const seen=new Set([node.id]);let x=node.position.x,y=node.position.y,parent=node.parentId;while(parent){const p=nodes.find(n=>n.id===parent);if(!p||seen.has(parent))throw Error('分区父组缺失或成环');seen.add(parent);x+=p.position.x;y+=p.position.y;parent=p.parentId;}return{x,y,...canvasNodeSize(node,nodes)};}
export const semanticBoxesOverlap=(a:SemanticSection['bounds'],b:SemanticSection['bounds'])=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;
/** 不接受标题冒认；成员源、真实父组包含和world包围框都须仍匹配。 */
export function verifySemanticCanvasSections(state:SemanticState,runId:string,rows:unknown,source:unknown):boolean{try{
  if(!Array.isArray(rows)||!source||typeof source!=='object')return false;const stamp=source as SemanticSectionSource,sections=rows as SemanticSection[];
  if(stamp.schemaVersion!==1||stamp.runId!==runId||!sections.length||sections.length>25||new Set(sections.map(r=>r.category)).size!==sections.length||new Set(sections.map(r=>r.groupId)).size!==sections.length)return false;
  const groupIds=sections.map(r=>r.groupId),c=deriveSemanticCanvasSections(state,runId,groupIds);if(c.unmet.length||c.sourceStamp!==stamp.sourceStamp||!same(c.originalNodeIds,stamp.originalNodeIds))return false;
  if(!same(stamp.recordSections,c.recordSections))return false;
  const required=requiredCanvasSectionsFor(c),titles=semanticTitlesFor(c.profile,c.sectionDefinitions),nodes=state.board.nodes;if(sections.length<required.length||sections.length>required.length+1)return false;
  if(c.profile==='custom'&&(stamp.text!==c.sectionText||!same(stamp.deliverableIds,c.sectionDeliverableIds)||!same(stamp.unmappedNodeIds,c.unmappedNodeIds)||c.unmappedNodeIds?.some(id=>!sections.some(s=>s.category===(explicitOther(c.sectionDefinitions??[])?.id??'records')&&s.nodeIds.includes(id)))))return false;
  if(stamp.processNodeIds!==undefined){
    const process=ungroupedProcessNodeIds(c);if(!process||!same(stamp.processNodeIds,process)||sections.some(s=>s.category==='records'))return false;
    const boxes=process.map(id=>{const n=nodes.find(n=>n.id===id);if(!n||n.parentId)throw Error('过程记录仍在组内');return semanticWorldBounds(n,nodes);});
    if(boxes.some((a,i)=>boxes.some((b,j)=>i<j&&semanticBoxesOverlap(a,b))))return false;
    if(boxes.length&&!boxes.every(b=>b.x>=Math.max(...sections.map(s=>s.bounds.x+s.bounds.width)))&&!boxes.every(b=>b.y>=Math.max(...sections.map(s=>s.bounds.y+s.bounds.height))))return false;
  }else if(c.profile==='custom'&&!sections.some(s=>s.category==='records')&&(ungroupedProcessNodeIds(c)?.length??0)>0)return false;
  if(stamp.edgesFingerprint!==fp(state.board.edges)||stamp.dataFingerprint!==fp(nodes.filter(n=>!groupIds.includes(n.id)&&!isWorkbenchLayoutGroup(n)).map(n=>({id:n.id,data:n.data})).sort((a,b)=>a.id.localeCompare(b.id))))return false;for(const category of required)if(!sections.some(r=>r.category===category))return false;
  for(const row of sections){if(!Object.prototype.hasOwnProperty.call(titles,row.category)||row.title!==titles[row.category])return false;
    const group=nodes.find(n=>n.id===row.groupId);if(!group||group.type!=='group'||group.parentId||group.data.title!==row.title||!same(semanticWorldBounds(group,nodes),row.bounds))return false;
    const expected=c.members.filter(m=>m.category===row.category).map(m=>m.nodeId).sort();if(row.category!=='records'&&!same([...row.nodeIds].sort(),expected))return false;
    if(!row.nodeIds.length||new Set(row.nodeIds).size!==row.nodeIds.length||row.nodeIds.some(id=>!expected.includes(id)))return false;
    if(row.category==='records')for(const id of expected){let n=nodes.find(n=>n.id===id);const seen=new Set<string>();while(n?.parentId&&n.parentId!==group.id){if(seen.has(n.parentId))return false;seen.add(n.parentId);n=nodes.find(v=>v.id===n!.parentId);}if(n?.parentId===group.id&&!row.nodeIds.includes(id))return false;}
    for(const id of row.nodeIds){let n=nodes.find(n=>n.id===id);if(!n)return false;const b=semanticWorldBounds(n,nodes);while(n?.parentId&&n.parentId!==group.id)n=nodes.find(v=>v.id===n!.parentId);if(n?.parentId!==group.id||b.x<row.bounds.x||b.y<row.bounds.y||b.x+b.width>row.bounds.x+row.bounds.width||b.y+b.height>row.bounds.y+row.bounds.height)return false;}
    const actualUnits=nodes.filter(n=>n.parentId===group.id).map(n=>n.id).sort();if(!same([...row.unitIds].sort(),actualUnits))return false;
    for(const id of actualUnits){const b=semanticWorldBounds(nodes.find(n=>n.id===id)!,nodes);if(b.x<row.bounds.x||b.y<row.bounds.y||b.x+b.width>row.bounds.x+row.bounds.width||b.y+b.height>row.bounds.y+row.bounds.height)return false;}
  }
  if(sections.some((a,i)=>sections.some((b,j)=>i<j&&semanticBoxesOverlap(a.bounds,b.bounds))))return false;
  if(nodes.filter(n=>!n.parentId&&!groupIds.includes(n.id)).some(n=>sections.some(s=>semanticBoxesOverlap(semanticWorldBounds(n,nodes),s.bounds))))return false;
  return true;
}catch{return false;}}
