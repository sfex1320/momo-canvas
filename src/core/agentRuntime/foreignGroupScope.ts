import type {AgentRuntimeRun,AgentRuntimeTask,AppNode,AgentInputRebindEdge,AgentGroupForeignScope,AgentGroupForeignSource} from '../types';
import {semanticSignature} from '../canvasTask/plan';
import {isAgentMemberGroup,agentGroupMemberMode} from '../canvasTask/groupTraversal';

/** 普通组与显式图层成员来源证明：消费者仅绑定身份；外部任务严格绑定版本与媒体，不执行或落库。 */
export type ForeignGroupSelection={runId:string;taskId:string;nodeId:string;revision:number};
export type ForeignGroupRequest={consumerRunId:string;consumerTaskId:string;consumerRevision:number;consumerGroupSignature?:string;groupId:string;foreign:ForeignGroupSelection[]};
export type ForeignGroupBoard={activeId:string;nodes:readonly AppNode[];edges:readonly AgentInputRebindEdge[]};
type Fingerprint=(value:unknown)=>string;
type ForeignGroupScope=AgentGroupForeignScope;
type EdgeFact=AgentGroupForeignScope['groupStructure']['edges'][number];
type MemberFact=AgentGroupForeignScope['groupStructure']['members'][number];
type GroupFact=AgentGroupForeignScope['groupStructure']['groups'][number];
type ForeignGroupMediaProof=AgentGroupForeignSource;
const mediaKinds=new Set(['imageGen','videoGen','comfy']);
const localKinds=new Set(['prompt','llmText','imageGen','videoGen','comfy']);
const staticKinds=new Set(['prompt','image','video','note']);
const terminal=new Set(['committed','abandoned']);
function fail(message:string):never{throw Error('外部普通组来源：'+message);}
function ordered(value:unknown):unknown{return Array.isArray(value)?value.map(ordered):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,ordered(v)])):value;}
const same=(a:unknown,b:unknown)=>JSON.stringify(ordered(a))===JSON.stringify(ordered(b));
function identifier(value:unknown):asserts value is string{if(typeof value!=='string'||!value.trim()||value.length>256)fail('标识为空或过长');}
function revision(value:unknown):asserts value is number{if(!Number.isSafeInteger(value)||Number(value)<1)fail('原版本无效');}
const key=(s:Pick<ForeignGroupSelection,'runId'|'taskId'|'nodeId'>)=>JSON.stringify([s.runId,s.taskId,s.nodeId]);
function validateRequest(request:ForeignGroupRequest){
 if(!request||typeof request!=='object'||Array.isArray(request)||Object.keys(request).some(k=>!['consumerRunId','consumerTaskId','consumerRevision','consumerGroupSignature','groupId','foreign'].includes(k)))fail('请求结构含未知字段');
 if(request.consumerGroupSignature!==undefined)signatureText(request.consumerGroupSignature);
 for(const id of [request.consumerRunId,request.consumerTaskId,request.groupId])identifier(id);revision(request.consumerRevision);
 if(!Array.isArray(request.foreign)||!request.foreign.length||request.foreign.length>64)fail('必须逐项明确1–64项外部媒体');
 for(const source of request.foreign){if(!source||typeof source!=='object'||Array.isArray(source)||Object.keys(source).some(k=>!['runId','taskId','nodeId','revision'].includes(k)))fail('外部选择结构无效');for(const id of [source.runId,source.taskId,source.nodeId])identifier(id);revision(source.revision);}
 if(new Set(request.foreign.map(key)).size!==request.foreign.length||new Set(request.foreign.map(s=>s.nodeId)).size!==request.foreign.length)fail('外部选择重复或节点归属重名');
}
function assertRunIdle(run:AgentRuntimeRun){
 if(!run.applied||run.applying||run.activeSince||['running','planning','canceled'].includes(run.status))fail('参与run未落图、取消或仍在途');
 if(run.tasks.some(t=>t.status==='running'||t.attempts.some(a=>['submitted','unknown'].includes(a.status)||(a.contentReviews??[]).some(v=>['submitted','unknown'].includes(v.status)))))fail('参与run仍有未知生成或审核结果');
 for(const name of ['inputRebind','inputRebindBatch','assetReplacement','groupInputAdoption','staticTextAdoption','seedUpdate','imageSizeUpdate','videoDurationUpdate'] as const){const value=run[name];if(value&&!terminal.has(value.phase))fail('参与run有尚未完成的原事务');}
 if(run.outputConsumerReceipts?.some(p=>!terminal.has(p.phase)))fail('参与run有尚未完成的外部输出意图');
}
function media(node:AppNode):{images:string[];videos:string[]}{
 const data=node.data,images:string[]=[],videos:string[]=[];
 const source=(value:unknown)=>{if(typeof value!=='string'||!value.trim()||value.length>8192||/^(blob:|data:)/iu.test(value))fail('当前媒体为空或不是稳定的落库来源');return value;};
 // 与原runner.nodeOutput一致：绘画/Comfy只读picked图，视频只读resultUrl。
 if(node.type==='imageGen'||node.type==='comfy'){
  if(data.results!==undefined&&!Array.isArray(data.results))fail('当前图片结果结构无效');
  const picked=data.picked??0;if(!Number.isSafeInteger(picked)||Number(picked)<0)fail('原选图序号无效');
  const results=data.results as unknown[]|undefined;if(results?.length){if(Number(picked)>=results.length)fail('原选图已缺失');images.push(source(results[Number(picked)]));}
 }
 if(node.type==='videoGen'&&data.resultUrl)videos.push(source(data.resultUrl));
 if(node.type==='comfy'){
  if(data.videoResults!==undefined&&!Array.isArray(data.videoResults))fail('当前视频结果结构无效');
  for(const value of data.videoResults as unknown[]??[])videos.push(source(value));
 }
 if(!images.length&&!videos.length)fail('外部已完成任务缺当前有效媒体输出');
 return{images,videos};
}
/** 成员组树沿用原4层/16组/64成员上限；每个外部节点必须唯一映射真实原run/task。 */
export function agentForeignGroupSourceScope(runs:readonly AgentRuntimeRun[],board:ForeignGroupBoard,request:ForeignGroupRequest,fingerprint:Fingerprint):ForeignGroupScope{return buildForeignScope(runs,board,request,fingerprint)}
function buildForeignScope(runs:readonly AgentRuntimeRun[],board:ForeignGroupBoard,request:ForeignGroupRequest,fingerprint:Fingerprint,invalidation?:Map<string,AgentGroupForeignSource>):ForeignGroupScope{
 validateRequest(request);
 if(!Array.isArray(runs)||runs.length>200||!board||!Array.isArray(board.nodes)||!Array.isArray(board.edges))fail('原run或画布结构无效');identifier(board.activeId);
 const sign=(value:unknown)=>{const result=fingerprint(ordered(value));if(typeof result!=='string'||!result.trim()||result.length>512)fail('真实签名端口返回无效');return result;};
 const runMap=new Map<string,AgentRuntimeRun>(),nodes=new Map<string,AppNode>(),owners=new Map<string,Array<{run:AgentRuntimeRun;task:AgentRuntimeTask}>>();
 for(const run of runs){identifier(run.id);identifier(run.boardId);revision(run.revision);if(runMap.has(run.id)||!Array.isArray(run.tasks))fail('原run重复或任务结构无效');runMap.set(run.id,run);const ids=new Set<string>();for(const task of run.tasks){identifier(task.id);identifier(task.nodeId);if(ids.has(task.id)||!Array.isArray(task.attempts))fail('原task身份重复或缺原attempt');ids.add(task.id);const list=owners.get(task.nodeId)??[];list.push({run,task});owners.set(task.nodeId,list);}}
 for(const node of board.nodes){identifier(node.id);if(nodes.has(node.id)||!node.data||!node.position||!Number.isFinite(node.position.x)||!Number.isFinite(node.position.y))fail('画布节点重复或位置无效');nodes.set(node.id,node);}
 const edgeIds=new Set<string>();const edges:EdgeFact[]=board.edges.map(e=>{for(const id of [e.id,e.source,e.target])identifier(id);if(edgeIds.has(e.id)||!nodes.has(e.source)||!nodes.has(e.target))fail('物理边重复或端点缺失');edgeIds.add(e.id);return{id:e.id,source:e.source,target:e.target,sourceHandle:e.sourceHandle??'out',targetHandle:e.targetHandle??'in'};});
 const consumerRun=runMap.get(request.consumerRunId),consumer=consumerRun?.tasks.find(t=>t.id===request.consumerTaskId),consumerNode=consumer&&nodes.get(consumer.nodeId),root=nodes.get(request.groupId);
 if(!consumerRun||consumerRun.boardId!==board.activeId||consumerRun.revision!==request.consumerRevision||!consumer||!consumerNode||consumerNode.type!==consumer.kind||!['llmText','imageGen','videoGen','comfy'].includes(consumer.kind)||consumerNode.data.ignored)fail('消费者原run/task/版本/顶层归属已变化');
 if(consumerNode.parentId?request.consumerGroupSignature===undefined||request.consumerGroupSignature!==agentForeignConsumerGroupSignature(board,consumerNode.id,fingerprint):request.consumerGroupSignature!==undefined)fail('消费者普通组归属没有本次显式证明或已变化');
 if(owners.get(consumerNode.id)?.length!==1||!consumerRun.applied)fail('消费者节点没有唯一已落图原归属');
 if(!root||root.type!=='group'||root.parentId||root.data.ignored)fail('输入根必须是顶层有效普通组');
 if(edges.filter(e=>e.source===root.id&&e.target===consumerNode.id).length!==1)fail('消费者必须已有唯一原组入边');
 const nodeSignature=(node:AppNode)=>sign({semanticSignature:semanticSignature(node,[...board.edges]),edges:edges.filter(e=>e.source===node.id||e.target===node.id).sort((a,b)=>a.id.localeCompare(b.id))});
 const groups:GroupFact[]=[],members:MemberFact[]=[],foreignSources:ForeignGroupMediaProof[]=[],seen=new Set<string>(),selection=new Map(request.foreign.map(s=>[s.nodeId,s]));
 const usedRuns=new Set([consumerRun.id]);
 const visit=(group:AppNode,depth:number,disabled:boolean)=>{
  if(depth>4||groups.length>=16||seen.has(group.id)||seen.size>=65)fail('普通组树循环或超过4层/16组/64成员');
  if(!isAgentMemberGroup(group))fail('运行、画板或海报组不在成员传值范围');
  seen.add(group.id);const children=board.nodes.filter(n=>n.parentId===group.id).slice().sort((a,b)=>a.position.y-b.position.y||a.position.x-b.position.x);
  groups.push({groupId:group.id,parentId:group.id===root.id?null:group.parentId!,position:{...group.position},ignored:!!group.data.ignored,memberNodeIds:children.map(n=>n.id),...agentGroupMemberMode(group)});
  for(const node of children){
   if(node.id===consumerNode.id)fail('组包含消费者自身，禁止隐式循环');
   if(node.type==='group'){visit(node,depth+1,disabled||!!group.data.ignored);continue;}
   if(seen.has(node.id)||seen.size>=65||node.data.status==='running')fail('组成员重复、超过64项或仍在运行');seen.add(node.id);
   members.push({nodeId:node.id,type:node.type!,parentId:node.parentId!,position:{...node.position},ignored:!!node.data.ignored});
   if(disabled||group.data.ignored||node.data.ignored||node.type==='note')continue;
   const identities=owners.get(node.id)??[];if(identities.length>1)fail('组成员有重名原任务归属');const identity=identities[0];
   if(!identity){if(!staticKinds.has(node.type??'')||edges.some(e=>e.target===node.id))fail('组含未归属的动态来源');continue;}
   const{run,task}=identity;if(run.boardId!==board.activeId||task.kind!==node.type)fail('组成员原画布或类型错归属');
   if(run.id===consumerRun.id){if(!localKinds.has(task.kind))fail('本run组成员缺受支持的原输出语义');continue;}
   assertRunIdle(run);const recorded=invalidation?.get(key({runId:run.id,taskId:task.id,nodeId:node.id}));if((task.status!=='succeeded'&&!(task.status==='pending'&&recorded))||task.contentReviewPending)fail('foreign组成员尚未完成或正文审核待办');
   if(!mediaKinds.has(task.kind))fail('外部文字/动态任务不在媒体范围');const selected=selection.get(node.id);
   if(!selected||selected.runId!==run.id||selected.taskId!==task.id||selected.revision!==run.revision)fail('外部媒体漏选或原run/task/版本不符');
   if(!Array.isArray(task.outputAssetIds)||!task.outputAssetIds.length||task.outputAssetIds.length>64||new Set(task.outputAssetIds).size!==task.outputAssetIds.length)fail('外部输出资产ID缺失或重复');task.outputAssetIds.forEach(identifier);
   const current=media(node);if(task.outputAssetIds.length<current.images.length+current.videos.length)fail('外部当前媒体缺原输出资产ID');usedRuns.add(run.id);
   const proof:ForeignGroupMediaProof={runId:run.id,taskId:task.id,nodeId:node.id,boardId:run.boardId,revision:run.revision,kind:task.kind as ForeignGroupMediaProof['kind'],outputAssetIds:[...task.outputAssetIds],...current,taskSignature:sign(task),nodeSignature:nodeSignature(node)};if(recorded&&!same(recorded,proof))fail('失效来源不等于原实际pending任务/媒体证明');foreignSources.push(proof);
  }
 };
 visit(root,1,false);
 if(!foreignSources.length||foreignSources.length!==request.foreign.length||foreignSources.some(s=>!selection.has(s.nodeId))||usedRuns.size>8)fail('外部选择遗漏、额外或超过8个原run');
 // 与原组隐式边一致：成员向父组传值；消费者不可沿物理图回到本组。
 const reachable=new Set<string>();const cycle=(id:string)=>{if(reachable.has(id))return;reachable.add(id);if(seen.has(id))fail('消费者反馈到原组成员，形成隐式循环');for(const e of edges.filter(e=>e.source===id))cycle(e.target);const parent=nodes.get(id)?.parentId;if(parent)cycle(parent);};cycle(consumerNode.id);
 const groupStructure={groups,members,edges:edges.filter(e=>seen.has(e.source)||seen.has(e.target)).sort((a,b)=>a.id.localeCompare(b.id))};
 const value:Omit<ForeignGroupScope,'signature'>={schemaVersion:1,kind:'same-board-foreign-group',boardId:board.activeId,consumerRunId:consumerRun.id,consumerTaskId:consumer.id,consumerNodeId:consumerNode.id,...(request.consumerGroupSignature!==undefined?{consumerGroupSignature:request.consumerGroupSignature}:{}),groupId:root.id,foreignSources,groupStructure,groupSignature:sign(groupStructure)};
 const result={...value,signature:sign(value)};validateAgentForeignGroupScope(result,fingerprint);return result;
}

function exact(value:unknown,keys:readonly string[]):asserts value is Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value))||Object.keys(value).length!==keys.length||Object.keys(value).some(k=>!keys.includes(k)))fail('来源证明字段缺失或含未开放字段');
}
function signatureText(value:unknown):asserts value is string{if(typeof value!=='string'||!value.trim()||value.length>512)fail('完整签名格式无效');}
function position(value:unknown){exact(value,['x','y']);if(typeof value.x!=='number'||!Number.isFinite(value.x)||typeof value.y!=='number'||!Number.isFinite(value.y))fail('组位置格式无效');}
function idList(value:unknown,max:number):asserts value is string[]{if(!Array.isArray(value)||value.length>max||new Set(value).size!==value.length)fail('来源或组ID数组重复或越界');value.forEach(identifier);}
/** 纯格式和签名复算；不看store、不更新来源版本、不认领媒体字节证据。 */
export function validateAgentForeignGroupScope(value:unknown,fingerprint:Fingerprint):asserts value is AgentGroupForeignScope{
 let json:string|undefined;try{json=JSON.stringify(value);}catch{fail('来源证明不是可持久化JSON');}if(typeof json!=='string'||new TextEncoder().encode(json).byteLength>2*1024*1024)fail('来源证明为空或超过2MiB');
 exact(value,['schemaVersion','kind','boardId','consumerRunId','consumerTaskId','consumerNodeId','groupId','foreignSources','groupStructure','groupSignature','signature',...(Object.prototype.hasOwnProperty.call(value,'consumerGroupSignature')?['consumerGroupSignature']:[])]);
 const scope=value as unknown as AgentGroupForeignScope;
 if(scope.schemaVersion!==1||scope.kind!=='same-board-foreign-group')fail('长期来源证明版本或种类不符');for(const id of [scope.boardId,scope.consumerRunId,scope.consumerTaskId,scope.consumerNodeId,scope.groupId])identifier(id);
 signatureText(scope.signature);signatureText(scope.groupSignature);if(scope.consumerGroupSignature!==undefined)signatureText(scope.consumerGroupSignature);
 exact(scope.groupStructure,['groups','members','edges']);const{groups,members,edges}=scope.groupStructure;
 if(!Array.isArray(groups)||!groups.length||groups.length>16||!Array.isArray(members)||groups.length+members.length>65||!Array.isArray(edges)||edges.length>2048)fail('普通组树或相关边超出有界格式');
 const groupMap=new Map<string,GroupFact>(),memberMap=new Map<string,MemberFact>(),all=new Set<string>();
 for(const group of groups){
  exact(group,['groupId','parentId','position','ignored','memberNodeIds',...(Object.prototype.hasOwnProperty.call(group,'outputMode')?['outputMode']:[])]);if(Object.prototype.hasOwnProperty.call(group,'outputMode')&&group.outputMode!=='layer-members-v1')fail('组输出模式版本无效，不允许冒充合成结果');identifier(group.groupId);position(group.position);if(typeof group.ignored!=='boolean'||groupMap.has(group.groupId))fail('组ID重复或忽略标记无效');
  if(group.groupId===scope.groupId?group.parentId!==null||group.ignored:typeof group.parentId!=='string')fail('组根/父级归属无效');if(group.parentId!==null)identifier(group.parentId);idList(group.memberNodeIds,64);groupMap.set(group.groupId,group);all.add(group.groupId);
 }
 if(!groupMap.has(scope.groupId))fail('原普通根组缺失');
 for(const member of members){
  exact(member,['nodeId','type','parentId','position','ignored']);for(const id of [member.nodeId,member.parentId])identifier(id);position(member.position);
  if(typeof member.ignored!=='boolean'||!['prompt','llmText','imageGen','videoGen','comfy','image','video','note'].includes(member.type)||all.has(member.nodeId)||!groupMap.has(member.parentId))fail('成员身份、类型或父组无效');
  memberMap.set(member.nodeId,member);all.add(member.nodeId);
 }
 if(all.has(scope.consumerNodeId))fail('组结构包含消费者自身');
 const children=new Set<string>();for(const group of groups){
  for(const id of group.memberNodeIds){const child=groupMap.get(id)??memberMap.get(id);if(!child||id===scope.groupId||child.parentId!==group.groupId||children.has(id))fail('组成员列表缺失、重复或错父级');children.add(id);}
  let current:GroupFact|undefined=group;const visited=new Set<string>();while(current){if(visited.has(current.groupId)||visited.size>=4)fail('普通组树循环或超过4层');visited.add(current.groupId);if(current.groupId===scope.groupId)break;current=typeof current.parentId==='string'?groupMap.get(current.parentId):undefined;}if(!current)fail('普通组树没有连到原根');
 }
 if(children.size!==all.size-1)fail('组结构遗漏实际声明的子组或成员');
 const edgeIds=new Set<string>();for(const edge of edges){exact(edge,['id','source','target','sourceHandle','targetHandle']);for(const id of [edge.id,edge.source,edge.target,edge.sourceHandle,edge.targetHandle])identifier(id);if(edgeIds.has(edge.id)||!all.has(edge.source)&&!all.has(edge.target))fail('结构边重复或完全越出组');edgeIds.add(edge.id);}
 if(edges.filter(e=>e.source===scope.groupId&&e.target===scope.consumerNodeId).length!==1)fail('来源证明缺唯一原组到消费者入边');
 if(!Array.isArray(scope.foreignSources)||!scope.foreignSources.length||scope.foreignSources.length>64)fail('foreign来源集合缺失或越界');
 const sourceIds=new Set<string>(),taskIds=new Set<string>(),runIds=new Set([scope.consumerRunId]);
 for(const source of scope.foreignSources){
  exact(source,['runId','taskId','nodeId','boardId','revision','kind','outputAssetIds','images','videos','taskSignature','nodeSignature']);for(const id of [source.runId,source.taskId,source.nodeId,source.boardId])identifier(id);revision(source.revision);signatureText(source.taskSignature);signatureText(source.nodeSignature);
  const member=memberMap.get(source.nodeId),taskKey=JSON.stringify([source.runId,source.taskId]);if(source.runId===scope.consumerRunId||source.boardId!==scope.boardId||sourceIds.has(source.nodeId)||taskIds.has(taskKey)||!member||member.type!==source.kind||member.ignored||!mediaKinds.has(source.kind))fail('foreign来源归属、类型或唯一性不符');
  let parent=groupMap.get(member.parentId);while(parent){if(parent.ignored)fail('foreign来源位于已忽略的组');parent=parent.parentId?groupMap.get(parent.parentId):undefined;}
  idList(source.outputAssetIds,64);if(!source.outputAssetIds.length||!Array.isArray(source.images)||!Array.isArray(source.videos)||source.images.length>1||source.videos.length>64||!source.images.length&&!source.videos.length||source.outputAssetIds.length<source.images.length+source.videos.length)fail('foreign当前媒体或原输出资产缺失');
  for(const src of [...source.images,...source.videos])if(typeof src!=='string'||!src.trim()||src.length>8192||/^(blob:|data:)/iu.test(src))fail('foreign媒体来源不是稳定的原结果');
  if(source.kind==='imageGen'&&(source.images.length!==1||source.videos.length)||source.kind==='videoGen'&&(source.videos.length!==1||source.images.length))fail('foreign媒体与原runner类型错配');
  sourceIds.add(source.nodeId);taskIds.add(taskKey);runIds.add(source.runId);
 }
 if(runIds.size>8)fail('foreign证明超过8个原run');
 const expectedOrder:string[]=[];const visit=(id:string)=>{for(const child of groupMap.get(id)!.memberNodeIds){if(groupMap.has(child))visit(child);else if(sourceIds.has(child))expectedOrder.push(child);}};visit(scope.groupId);
 if(!same(expectedOrder,scope.foreignSources.map(s=>s.nodeId)))fail('foreign证明顺序与原组结构不符');
 const sign=(v:unknown)=>{const result=fingerprint(ordered(v));signatureText(result);return result;};if(sign(scope.groupStructure)!==scope.groupSignature)fail('普通组结构签名不符');const{signature,...payload}=scope;if(sign(payload)!==signature)fail('长期来源完整签名不符');
}
/** consumer用当前revision只核身份，foreign继续用原scope版本；合法本地执行不回填来源。 */
export function assertAgentForeignGroupSourceScopeCurrent(scope:AgentGroupForeignScope,runs:readonly AgentRuntimeRun[],board:ForeignGroupBoard,fingerprint:Fingerprint):void{
 validateAgentForeignGroupScope(scope,fingerprint);const consumer=runs.find(r=>r.id===scope.consumerRunId);if(!consumer)fail('原消费者run不存在');
 const request:ForeignGroupRequest={consumerRunId:scope.consumerRunId,consumerTaskId:scope.consumerTaskId,consumerRevision:consumer.revision,groupId:scope.groupId,...(scope.consumerGroupSignature!==undefined?{consumerGroupSignature:scope.consumerGroupSignature}:{}),foreign:scope.foreignSources.map(s=>({runId:s.runId,taskId:s.taskId,nodeId:s.nodeId,revision:s.revision}))};
 const current=agentForeignGroupSourceScope(runs,board,request,fingerprint);if(!same(current,scope))fail('原foreign来源或普通组结构已变化，不刷新旧来源证明');
}

/** 显式采用时冻结消费者普通祖先树；不含可合法更新的本地媒体、状态或React测量。 */
export function agentForeignConsumerGroupSignature(board:ForeignGroupBoard,nodeId:string,fingerprint:Fingerprint):string{
 const node=board.nodes.find(n=>n.id===nodeId);if(!node?.parentId)fail('消费者没有普通组归属');const ancestors=new Set<string>();let root=node.parentId;
 for(let parent:string|undefined=node.parentId;parent;){if(ancestors.has(parent)||ancestors.size>=4)fail('消费者祖先循环或超4层');ancestors.add(parent);const n=board.nodes.find(n=>n.id===parent);if(!isAgentMemberGroup(n)||n.data.ignored)fail('消费者祖先不是有效普通组');root=parent;parent=n.parentId}
 const groups:unknown[]=[],members:unknown[]=[],seen=new Set<string>();const visit=(id:string,depth:number)=>{const g=board.nodes.find(n=>n.id===id);if(!isAgentMemberGroup(g)||seen.has(id)||depth>4||groups.length>=16)fail('消费者普通组树无效/超界');seen.add(id);const children=board.nodes.filter(n=>n.parentId===id).slice().sort((a,b)=>a.position.y-b.position.y||a.position.x-b.position.x||a.id.localeCompare(b.id));groups.push({id:g.id,parentId:g.parentId??null,position:g.position,ignored:!!g.data.ignored,members:children.map(n=>n.id),...agentGroupMemberMode(g)});for(const n of children){if(n.type==='group')visit(n.id,depth+1);else{if(seen.has(n.id)||n.id!==nodeId&&n.data.status==='running')fail('消费者组成员重复或运行中');seen.add(n.id);members.push({id:n.id,type:n.type,parentId:n.parentId,position:n.position,ignored:!!n.data.ignored})}if(seen.size>65)fail('消费者组成员超64项')}};visit(root,1);
 const value={root,groups,members,edges:board.edges.filter(e=>seen.has(e.source)||seen.has(e.target)).map(e=>({id:e.id,source:e.source,target:e.target,sourceHandle:e.sourceHandle??'out',targetHandle:e.targetHandle??'in'})).sort((a,b)=>a.id.localeCompare(b.id))};const result=fingerprint(ordered(value));signatureText(result);return result;
}
/** 仅显式输出失效/反向事务捕获可用；普通执行始终使用上方严格succeeded守卫。 */
export function assertAgentForeignGroupInvalidationCurrent(scope:AgentGroupForeignScope,runs:readonly AgentRuntimeRun[],board:ForeignGroupBoard,fingerprint:Fingerprint):void{
 validateAgentForeignGroupScope(scope,fingerprint);const consumer=runs.find(r=>r.id===scope.consumerRunId);if(!consumer)fail('失效消费者消失');const allowed=new Map<string,AgentGroupForeignSource>();
 for(const source of scope.foreignSources){const run=runs.find(r=>r.id===source.runId),task=run?.tasks.find(t=>t.id===source.taskId);if(task?.status!=='pending')continue;
  const proof=(consumer.outputConsumerReceipts??[]).slice().reverse().find(p=>p.phase==='committed'&&p.groupRebinding?.changes.some(c=>c.taskId===scope.consumerTaskId&&c.groupId===scope.groupId&&same(c.after,scope))&&p.groupRebinding.sourceAdvances?.some(a=>a.runId===source.runId&&a.taskId===source.taskId&&a.nodeId===source.nodeId&&a.revision===source.revision&&a.afterTaskSignature===source.taskSignature));
  const owner=runs.find(r=>r.id===proof?.ownerRunId);let intent=owner?.assetReplacement;const visited=new Set<string>();while(intent&&intent.id!==proof?.id){if(visited.has(intent.id)||visited.size>=32)fail('失效原意图历史无效');visited.add(intent.id);intent=intent.previous}
  if(!proof||!intent?.sharedOutput?.scope.groupOutputs?.cascade||intent.phase!=='committed'||!same(intent.sharedOutput.groupRebindings?.find(r=>r.runId===consumer.id),proof.groupRebinding)||!same(source.taskSignature,fingerprint(ordered(task)))||source.revision!==run?.revision)fail('pending来源缺同ID原级联失效凭证');allowed.set(key(source),source);
 }
 const request:ForeignGroupRequest={consumerRunId:scope.consumerRunId,consumerTaskId:scope.consumerTaskId,consumerRevision:consumer.revision,groupId:scope.groupId,...(scope.consumerGroupSignature!==undefined?{consumerGroupSignature:scope.consumerGroupSignature}:{}),foreign:scope.foreignSources.map(s=>({runId:s.runId,taskId:s.taskId,nodeId:s.nodeId,revision:s.revision}))};if(!same(buildForeignScope(runs,board,request,fingerprint,allowed),scope))fail('原失效来源/组结构已变化');
}
