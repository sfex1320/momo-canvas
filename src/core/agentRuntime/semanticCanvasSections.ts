import type { AgentRuntimeRun, AgentRuntimeTask, AppNode } from '../types';
import { agentFingerprint as fp } from './fingerprint';
import { agentTextSourceFromLedger } from './textRepairSources';
import { readReusedAssetReceipt, reuseHashBytes } from './reusedAssetEvidence';
import { canvasNodeSize } from './canvasLayout';

export type SemanticCategory='history'|'script'|'explanation'|'reuse'|'records';
export const SEMANTIC_TITLES:Record<SemanticCategory,string>={history:'历史保留内容',script:'本轮剧本',explanation:'交付说明',reuse:'复用图片',records:'任务定义/记录'};
export const REQUIRED_SECTIONS:SemanticCategory[]=['history','script','explanation','reuse'];
export type SemanticBoard={activeId:string;nodes:readonly AppNode[];edges:readonly {id?:string;source:string;target:string}[]};
export type SemanticState={conversationId:string;board:SemanticBoard;runs:readonly AgentRuntimeRun[]};
export type SemanticMember={nodeId:string;category:SemanticCategory;source:Record<string,unknown>};
export type SemanticSection={category:SemanticCategory;title:string;nodeIds:string[];unitIds:string[];groupId:string;bounds:{x:number;y:number;width:number;height:number}};
export type SemanticSectionSource={schemaVersion:1;runId:string;sourceStamp:string;originalNodeIds:string[];edgesFingerprint:string;dataFingerprint:string};
export type SemanticClassification={runId:string;sourceStamp:string;originalNodeIds:string[];members:SemanticMember[];reuseSources:Array<{nodeId:string;nodeSourceHash:string;source:string}>;unmet:string[]};
const same=(a:unknown,b:unknown)=>fp(a)===fp(b);
const parse=(s:string|undefined)=>{try{return JSON.parse(s??'')}catch{return undefined}};
export const requiresSemanticCanvasSections=(run:Pick<AgentRuntimeRun,'goal'>)=>/分区/.test(run.goal)&&/历史(?:候选|保留内容)/.test(run.goal)&&/剧本/.test(run.goal)&&/交付说明/.test(run.goal)&&/复用[^。\n]{0,20}图片|复用图片/.test(run.goal);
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
  const run=selected[0],ignored=new Set(ignoreGroups),nodes=state.board.nodes.filter(n=>!ignored.has(n.id)),members:SemanticMember[]=[],reuseSources:SemanticClassification['reuseSources']=[],unmet:string[]=[];
  if(!requiresSemanticCanvasSections(run))throw Error('本原目标没有明确四类分区要求');
  for(const node of nodes){
    if(node.type==='group')continue;
    const owners=state.runs.filter(r=>r.boardId===state.board.activeId).flatMap(r=>r.tasks.filter(t=>t.nodeId===node.id).map(t=>({r,t})));
    if(owners.length>1)throw Error('节点有多个任务来源，不能猜分区归属');
    const owner=owners[0],a=owner&&textSource(owner.r,owner.t,node);let category:SemanticCategory='records',source:Record<string,unknown>={kind:'definition-or-unverified-record'};
    if(owner&&a){category='history';const review=a.contentReviews?.[a.contentReviews.length-1];source={kind:'saved-model-candidate',runId:owner.r.id,taskId:owner.t.id,attemptId:a.id,request:fp(a.request),raw:fp(a.modelResponseText),body:fp(a.textOutput),signature:a.signature,output:a.outputFingerprint,status:owner.t.status,review:review?fp(review):undefined,contract:fp(owner.t.textContract),liveInput:fp(Object.fromEntries(['op','customMode','modelId','custom'].map(k=>[k,node.data[k]])))};
      if(owner.r.id===runId&&approved(owner.r,owner.t,node,a)){if(owner.t.textContract?.kind==='script')category='script';else if(owner.t.textContract?.kind==='text'&&/交付说明|创作说明/.test(owner.t.textContract.instruction))category='explanation';}
    }
    members.push({nodeId:node.id,category,source});
  }
  for(const tool of run.goalSupervisor?.toolReceipts??[]){if(tool.tool!=='assets.reuse'||tool.status!=='done'||tool.result?.kind!=='done')continue;
    const receipt=readReusedAssetReceipt(run,tool.id);if(receipt.kind!=='image')continue;const node=nodes.find(n=>n.id===receipt.nodeId);
    if(!node||node.type!=='image'||typeof node.data.src!=='string'||!node.data.src.startsWith('data:image/'))throw Error('真实复用图片节点已缺失/换源');
    const m=members.find(m=>m.nodeId===node.id);if(!m||m.category!=='records')throw Error('复用节点与其它真实来源冲突');
    m.category='reuse';m.source={kind:'actual-assets.reuse-receipt',receipt:fp(receipt),toolReceiptId:tool.id,nodeSource:fp(node.data.src)};reuseSources.push({nodeId:node.id,nodeSourceHash:receipt.nodeSourceHash,source:node.data.src});
  }
  for(const category of REQUIRED_SECTIONS)if(!members.some(m=>m.category===category))unmet.push(`缺少可证明的${SEMANTIC_TITLES[category]}，未创建假组补数`);
  for(const category of ['script','explanation'] as const)if(members.filter(m=>m.category===category).length>1)unmet.push(`${SEMANTIC_TITLES[category]}不唯一，未猜采用哪一项`);
  const originalNodeIds=nodes.map(n=>n.id).sort(),structure=nodes.map(n=>({id:n.id,type:n.type,parentId:n.parentId&&!ignored.has(n.parentId)?n.parentId:undefined})).sort((a,b)=>a.id.localeCompare(b.id));
  return{runId,sourceStamp:fp({runId,goal:run.goal,boardId:state.board.activeId,conversationId:state.conversationId,structure,members:[...members].sort((a,b)=>a.nodeId.localeCompare(b.nodeId))}),originalNodeIds,members,reuseSources,unmet};
}
/** 真实哈希仍异步核对，最后await后须同步重读scope/source/CAS。 */
export async function assertSemanticReuseSources(c:SemanticClassification,signal:AbortSignal,assertCurrent:()=>void){for(const r of c.reuseSources){signal.throwIfAborted();if(await reuseHashBytes(new TextEncoder().encode(r.source))!==r.nodeSourceHash)throw Error('复用图片源哈希已变，不能用旧回执分区');assertCurrent();}signal.throwIfAborted();assertCurrent();}
export function semanticWorldBounds(node:AppNode,nodes:readonly AppNode[]){const seen=new Set([node.id]);let x=node.position.x,y=node.position.y,parent=node.parentId;while(parent){const p=nodes.find(n=>n.id===parent);if(!p||seen.has(parent))throw Error('分区父组缺失或成环');seen.add(parent);x+=p.position.x;y+=p.position.y;parent=p.parentId;}return{x,y,...canvasNodeSize(node,nodes)};}
export const semanticBoxesOverlap=(a:SemanticSection['bounds'],b:SemanticSection['bounds'])=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;
/** 不接受标题冒认；成员源、真实父组包含和world包围框都须仍匹配。 */
export function verifySemanticCanvasSections(state:SemanticState,runId:string,rows:unknown,source:unknown):boolean{try{
  if(!Array.isArray(rows)||!source||typeof source!=='object')return false;const stamp=source as SemanticSectionSource,sections=rows as SemanticSection[];
  if(stamp.schemaVersion!==1||stamp.runId!==runId||sections.length<4||sections.length>5||new Set(sections.map(r=>r.category)).size!==sections.length||new Set(sections.map(r=>r.groupId)).size!==sections.length)return false;
  const groupIds=sections.map(r=>r.groupId),c=deriveSemanticCanvasSections(state,runId,groupIds);if(c.unmet.length||c.sourceStamp!==stamp.sourceStamp||!same(c.originalNodeIds,stamp.originalNodeIds))return false;
  const nodes=state.board.nodes;if(stamp.edgesFingerprint!==fp(state.board.edges)||stamp.dataFingerprint!==fp(nodes.filter(n=>!groupIds.includes(n.id)).map(n=>({id:n.id,data:n.data})).sort((a,b)=>a.id.localeCompare(b.id))))return false;for(const category of REQUIRED_SECTIONS)if(!sections.some(r=>r.category===category))return false;
  for(const row of sections){if(!Object.prototype.hasOwnProperty.call(SEMANTIC_TITLES,row.category)||row.title!==SEMANTIC_TITLES[row.category])return false;
    const group=nodes.find(n=>n.id===row.groupId);if(!group||group.type!=='group'||group.parentId||group.data.title!==row.title||!same(semanticWorldBounds(group,nodes),row.bounds))return false;
    const expected=c.members.filter(m=>m.category===row.category).map(m=>m.nodeId).sort();if(row.category!=='records'&&!same([...row.nodeIds].sort(),expected))return false;
    if(!row.nodeIds.length||new Set(row.nodeIds).size!==row.nodeIds.length||row.nodeIds.some(id=>!expected.includes(id)))return false;
    for(const id of row.nodeIds){let n=nodes.find(n=>n.id===id);if(!n)return false;const b=semanticWorldBounds(n,nodes);while(n?.parentId&&n.parentId!==group.id)n=nodes.find(v=>v.id===n!.parentId);if(n?.parentId!==group.id||b.x<row.bounds.x||b.y<row.bounds.y||b.x+b.width>row.bounds.x+row.bounds.width||b.y+b.height>row.bounds.y+row.bounds.height)return false;}
    const actualUnits=nodes.filter(n=>n.parentId===group.id).map(n=>n.id).sort();if(!same([...row.unitIds].sort(),actualUnits))return false;
    for(const id of actualUnits){const b=semanticWorldBounds(nodes.find(n=>n.id===id)!,nodes);if(b.x<row.bounds.x||b.y<row.bounds.y||b.x+b.width>row.bounds.x+row.bounds.width||b.y+b.height>row.bounds.y+row.bounds.height)return false;}
  }
  if(sections.some((a,i)=>sections.some((b,j)=>i<j&&semanticBoxesOverlap(a.bounds,b.bounds))))return false;
  if(nodes.filter(n=>!n.parentId&&!groupIds.includes(n.id)).some(n=>sections.some(s=>semanticBoxesOverlap(semanticWorldBounds(n,nodes),s.bounds))))return false;
  return true;
}catch{return false;}}
