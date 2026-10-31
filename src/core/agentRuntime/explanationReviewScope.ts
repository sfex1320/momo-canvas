import type { AgentQualityCheck, AgentRuntimeRun, AgentRuntimeTask, AgentTextRequest } from '../types';
import type { AgentTextReviewContext } from './textReviewContext';
import { agentTextReviewQuotes } from './content';
import { agentTextSourceFromLedger } from './textRepairSources';
import { agentFingerprint } from './fingerprint';
type Span={source:'originalRequirements'|'currentContract.instruction';start:number;end:number;text:string};
type Constraint={id:string;ownerTaskId:string;subject:'current-text';criterion:'intent'|'visual-style'|'upstream-consistency'|'global-prohibition'|'global-execution';rule:'explicit-facts'|'completeness';source:Span;instruction:string};
export type AgentExplanationReviewScope={version:2;taskId:string;nodeId:string;attemptId:string;signature:string;currentInstruction:Span;originalDelivery:Span;constraints:Constraint[];approximateLength:{source:Span;target:number;approximate:true;han:number;visible:number;codepoints:number};relatedArtifacts:Array<{ownerTaskId:string;attemptId:string;reviewId:string;outputFingerprint:string|undefined;requirements:Span[]}>;execution:{op:unknown;customMode:unknown;frozenModelKey:unknown;outputKind:unknown};sourceFingerprint:string};
function requireScope(ok:unknown,why:string):asserts ok{if(!ok)throw Error('说明审核约束范围无效：'+why);}
const same=(a:unknown,b:unknown)=>agentFingerprint(a)===agentFingerprint(b);
function spans(text:string,re:RegExp,source:Span['source'],offset=0):Span[]{return [...text.matchAll(re)].map(m=>({source,start:offset+m.index!,end:offset+m.index!+m[0].length,text:m[0]}));}
function one(values:Span[],why:string):Span{requireScope(values.length===1,why);return values[0];}
// 这里只支持简单说明的三项语义；额外自有硬格式不静默丢弃，也不在此另造通用约束编译器。
const unsupportedOwn=/必须|务必|不得|禁止|只能|至少|至多|精确|恰好|不[少多]于|不超过|[【】]|末尾|结尾|开头|首行|标题行|单独成行|独立(?:行|段)|分[段行]|固定格式|标签|字段|以[^。；;\n]{0,80}(?:结束|收尾)|\d+\s*[–—~～-]\s*\d+\s*(?:个)?(?:字|汉字|字符)/;
/** 仅编译已冻结、最后明确说明指令及唯一已审核上游；不做任意项目要求的语义分解。 */
export function agentExplanationReviewScope(run:AgentRuntimeRun,task:AgentRuntimeTask,context:AgentTextReviewContext|undefined,text:string):AgentExplanationReviewScope|undefined{
  if(task.kind!=='llmText'||task.textContract?.kind!=='text'||task.textContract.repair)return;
  const local=context?.currentLocalInstruction;
  if(!local||!/^(?:当前(?:唯一)?交付[：:]|本项[^。；\n]{0,20}|(?:请)?(?:撰写|编写|写|输出|交付))[^。；\n]{0,200}(?:交付说明|创作说明)/.test(local.instruction))return;
  const a=task.attempts[task.attempts.length-1],contract=task.textContract,original=run.contentPolicy?.source,active=local.instruction,gen=a?.request&&JSON.parse(a.request.user);
  requireScope(context&&original&&a?.status==='done'&&a.id===context.upstreamSourceProvenance.attemptId&&task.inputSignature===a.signature&&context.upstreamSourceProvenance.signature===a.signature&&context.upstreamSourceProvenance.generationRequestFingerprint===agentFingerprint(a.request)&&same(gen?.upstreamSourceTexts,context.upstreamSourceTexts)&&a.textOutput===text&&agentTextSourceFromLedger(run,task,a).body===text,'候选或冻结生成来源不符');
  requireScope(local.source==='currentContract.instruction'&&local.start===contract.instruction.lastIndexOf(local.marker)+local.marker.length&&local.end===contract.instruction.length&&contract.instruction.slice(local.start,local.end)===active,'最新局部指令span不符');
  const currentInstruction:Span={source:'currentContract.instruction',start:local.start,end:local.end,text:active};
  const originalDelivery=one(spans(original,/(?:随后|然后|后续)[^。；;\n]{0,30}?(?:追加|撰写|编写|写|输出|交付)[^。；;\n]{0,30}?(?:交付说明|创作说明)[^。；;\n]*(?:[。；;]|$)/g,'originalRequirements'),'原项目说明条款不唯一，不猜跨工位适用性');
  const ownClauses=[...spans(original,/[^。；;\n]+(?:[。；;]|$)/g,'originalRequirements'),...spans(contract.instruction,/[^。；;\n]+(?:[。；;]|$)/g,'currentContract.instruction')].filter(s=>/交付说明|创作说明/.test(s.text));
  const following=original.slice(originalDelivery.end).match(/^[\s]*([^。；;\n]+(?:[。；;]|$))/)?.[1]??'';
  requireScope(!unsupportedOwn.test(active)&&!ownClauses.some(s=>unsupportedOwn.test(s.text))&&!unsupportedOwn.test(following),'说明含额外自有硬格式/标签/末尾/精确长度或适用性不明，未提交缩减范围审核');
  const parentsOfActive=spans(active,/[^。；;\n]+(?:[。；;]|$)/g,'currentContract.instruction',local.start);
  const intent=one(parentsOfActive.filter(s=>/创作意图/.test(s.text)),'创作意图来源不唯一'),visual=one(parentsOfActive.filter(s=>/预期(?:的)?视觉风格/.test(s.text)),'预期视觉来源不唯一'),upstream=one(parentsOfActive.filter(s=>/上游/.test(s.text)&&/依据|一致|基于/.test(s.text)),'上游事实依据来源不唯一');
  const lengths=[...originalDelivery.text.matchAll(/约\s*(\d{1,4})\s*(?:个)?(?:汉字|字|字符)/g)],activeLengths=[...active.matchAll(/约\s*(\d{1,4})\s*(?:个)?(?:汉字|字|字符)/g)];
  requireScope(lengths.length===1&&activeLengths.length===1&&lengths[0][1]===activeLengths[0][1]&&!run.contentPolicy?.textLength,'约数要求冲突/缺失或另有全局严格长度，不自动豁免');
  const lengthSource:Span={source:'originalRequirements',start:originalDelivery.start+lengths[0].index!,end:originalDelivery.start+lengths[0].index!+lengths[0][0].length,text:lengths[0][0]};
  requireScope(context.upstreamSourceTexts?.length===1,'只处理可唯一归属的冻结已审核剧本');
  const parents=run.tasks.filter(t=>task.dependsOn.includes(t.id)&&t.kind==='llmText'&&t.textContract?.kind==='script'&&t.attempts[t.attempts.length-1]?.textOutput===context.upstreamSourceTexts![0]);
  requireScope(parents.length===1,'上游owner不唯一');const parent=parents[0],pa=parent.attempts[parent.attempts.length-1],pr=pa.contentReviews?.[pa.contentReviews.length-1],verdict=pr?.responseText&&JSON.parse(pr.responseText);
  requireScope(parent.status==='succeeded'&&pa.status==='done'&&pr?.status==='done'&&verdict?.passed===true&&Array.isArray(verdict.violations)&&verdict.violations.length===0&&agentTextSourceFromLedger(run,parent,pa).body===context.upstreamSourceTexts[0],'上游真实已审核正文证据不完整');
  const parentGeneration=JSON.parse(pa.request!.user),parentReview=pr.request&&JSON.parse(pr.request.user),ps=parentReview?.scope;
  requireScope(parent.inputSignature===pa.signature&&parent.outputFingerprint===pa.outputFingerprint&&pr.model===pa.model&&parentReview?.candidateText===pa.textOutput&&parentReview?.currentContract?.kind===parent.textContract?.kind&&ps&&ps.runId===run.id&&ps.boardId===run.boardId&&ps.taskId===parent.id&&ps.nodeId===parent.nodeId&&Number.isInteger(ps.revision)&&ps.revision>=parentGeneration.scope.revision&&ps.revision<=run.revision,'上游当前签名/输出或PASS审核请求归属不符');
  const relatedRequirements=spans(original,/(?:仅|只)写[^。；;\n]*剧本[^。；;\n]*(?:[。；;]|$)/g,'originalRequirements');requireScope(relatedRequirements.length>0,'缺可回查的剧本条款归属');
  const constraints:Constraint[]=[];
  const add=(criterion:Constraint['criterion'],source:Span,instruction:string,rule:Constraint['rule']='explicit-facts')=>{requireScope(source.text.length<=1000,'单条范围来源过大，未截断');constraints.push({id:task.id+'/'+criterion+'/'+agentFingerprint(source).replace(':','_'),ownerTaskId:task.id,subject:'current-text',criterion,rule,source,instruction});};
  add('intent',intent,'本项必须是实际交付说明而非制作步骤、重写或夹带整份剧本/人物表/分镜，并有创作意图。结合approximateLength原文约数和完整双计数事实，实际评估约数要求与精炼程度，不自造精确容差/min/max；必要事实不能删除。举例不新增强制要素。');
  add('visual-style',visual,'须有预期视觉风格；可提出光影、色调、氛围方案，不要求这些计划词逐字存在于上游。','completeness');
  add('upstream-consistency',upstream,'只抓与冻结上游已确认人物、事件等事实的明确矛盾；不要求重复上游正文，不把新的合理预期视觉方案误当事实矛盾。');
  for(const prohibition of spans(original,/禁止(?:生成|联网|静态)[^。；;\n]+(?:[。；;]|$)/g,'originalRequirements'))add('global-prohibition',prohibition,'本项仍承担原全局禁令。结合冻结执行元数据与本项实际文字核对；文本描写/视觉计划不是媒体生成，不要求正文复述禁令或声明合规。执行权限继续由原运行闸负责。');
  for(const execution of spans(original,/(?:所有|全部)文字任务[^。；;\n]*必须[^。；;\n]*(?:[。；;]|$)/g,'originalRequirements'))add('global-execution',execution,'按本项真实冻结execution元数据核对所有文字任务的原参数/模型限制；这些是执行配置，不要求说明正文声明使用了什么模型或是否合规。原权限闸不变。');
  requireScope(constraints.length>=3&&constraints.length<=10,'说明范围数量超限，未删除或猜测要求');
  const scope={version:2 as const,taskId:task.id,nodeId:task.nodeId,attemptId:a.id,signature:a.signature,currentInstruction,originalDelivery,constraints,approximateLength:{source:lengthSource,target:Number(lengths[0][1]),approximate:true as const,han:[...text.matchAll(/\p{Script=Han}/gu)].length,visible:[...text.replace(/\s/g,'')].length,codepoints:[...text].length},relatedArtifacts:[{ownerTaskId:parent.id,attemptId:pa.id,reviewId:pr.id,outputFingerprint:parent.outputFingerprint,requirements:relatedRequirements}],execution:{op:task.data.op,customMode:task.data.customMode,frozenModelKey:task.data.modelId,outputKind:a.request!.outputKind}};
  return{...scope,sourceFingerprint:agentFingerprint({scope,context:context.sourceFingerprint,request:a.request,raw:a.modelResponseText,parentSource:{request:pa.request,raw:pa.modelResponseText,signature:pa.signature,outputFingerprint:pa.outputFingerprint,model:pa.model,review:pr}})};
}
export function withAgentExplanationReviewScope(request:AgentTextRequest,scope:AgentExplanationReviewScope|undefined):AgentTextRequest{
  if(!scope)return request;scopeIds(scope);const input=JSON.parse(request.user);requireScope(input.taskReviewScope===undefined,'不能覆盖现有范围声明');
  const user=JSON.stringify({...input,taskReviewScope:scope}),system=request.system+'\n本次按taskReviewScope.version=2逐项审核当前说明。checks必须是以每个constraint.id为必填key的对象，每个key只写一个检查结果，不能写数组或重复同项代替遗漏项。constraints是本task适用的非空检查清单，每项必须且只能出现一次；relatedArtifacts中的剧本格式要求属于对应上游owner，不是本说明的正文要求。保留全局禁令及原本地守卫。约数长度只按提供的原文和完整计数事实评估精炼程度，不得自造精确容差、最小值或最大值，更不能套上游长度。每个check和violation必须原样填写该constraint的ID/ownerTaskId/subject/sourceQuote/rule并引用真实候选quote。三项语义必须实际审核；合法范围内真实失败仍false。passed仅当全部checks都通过且violations为空；每项失败check须对应一条完全一致的violation（去掉passed字段）。不能用空checks、别的工位规则或无来源规则替代。';
  requireScope(user.length<=48000&&system.length<=16000,'范围加入后完整请求超限，未截断');return{...request,user,system};
}
function scopeIds(scope:AgentExplanationReviewScope):string[]{
  const ids=scope.constraints.map(c=>c.id);
  requireScope(scope.version===2&&ids.length>=3&&ids.length<=10&&new Set(ids).size===ids.length,'仅新v2非空唯一约束协议可构造或解析；旧请求不迁移');
  return ids;
}
function item(c:Constraint,text:string,checked:boolean,passed?:boolean){return{type:'object',additionalProperties:false,required:['constraintId','ownerTaskId','subject','sourceQuote','rule','quote','reason',...(checked?['passed']:[])],properties:{constraintId:{const:c.id},ownerTaskId:{const:c.ownerTaskId},subject:{const:c.subject},sourceQuote:{const:c.source.text},rule:{const:c.rule},quote:{type:'string',enum:agentTextReviewQuotes(text)},reason:{type:'string',minLength:1,maxLength:500},...(checked?{passed:passed===undefined?{type:'boolean'}:{const:passed}}:{})}};}
/** 每个分支均含完整必填key，不依赖数组去重或模型自行补齐；真假与逐条违例仍独立核对。 */
export function agentExplanationReviewSchema(scope:AgentExplanationReviewScope,text:string){
  const ids=scopeIds(scope),branch=(passed:boolean)=>({type:'object',additionalProperties:false,required:['passed','checks','violations'],properties:{passed:{const:passed},checks:{type:'object',additionalProperties:false,required:ids,properties:Object.fromEntries(scope.constraints.map(c=>[c.id,item(c,text,true,passed?true:undefined)]))},violations:{type:'array',minItems:passed?0:1,maxItems:passed?0:ids.length,items:{anyOf:scope.constraints.map(c=>item(c,text,false))}}}});
  return{anyOf:[branch(true),branch(false)]};
}
export function parseAgentExplanationReview(value:unknown,text:string,scope:AgentExplanationReviewScope):AgentQualityCheck[]{
  const ids=scopeIds(scope),v=value as {passed?:unknown;checks?:Record<string,Record<string,unknown>>;violations?:Array<Record<string,unknown>>};
  requireScope(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===3&&Object.prototype.hasOwnProperty.call(v,'passed')&&Object.prototype.hasOwnProperty.call(v,'checks')&&Object.prototype.hasOwnProperty.call(v,'violations')&&typeof v.passed==='boolean'&&v.checks&&typeof v.checks==='object'&&!Array.isArray(v.checks)&&Array.isArray(v.violations)&&Object.keys(v.checks).length===ids.length&&ids.every(id=>Object.prototype.hasOwnProperty.call(v.checks,id)),'回包结构或非空约束精确key覆盖错误');
  const quotes=agentTextReviewQuotes(text),failures:Array<Record<string,unknown>>=[],checks:Array<Record<string,unknown>>=[];
  for(const c of scope.constraints){const check=v.checks[c.id];requireScope(check&&typeof check==='object'&&!Array.isArray(check)&&Object.keys(check).length===8&&check.constraintId===c.id&&typeof check.passed==='boolean'&&check.ownerTaskId===c.ownerTaskId&&check.subject===c.subject&&check.sourceQuote===c.source.text&&check.rule===c.rule&&typeof check.quote==='string'&&quotes.includes(check.quote)&&typeof check.reason==='string'&&!!check.reason.trim()&&check.reason.length<=500,'检查key/ID/归属/subject/来源/候选引用错误、重复或缺证据');checks.push(check);if(!check.passed){const{passed:_status,...violation}=check;failures.push(violation);}}
  requireScope(v.passed===(failures.length===0)&&v.violations.length===failures.length,'检查覆盖或整体判定矛盾');
  for(const violation of v.violations){requireScope(violation&&Object.keys(violation).length===7&&failures.some(f=>same(f,violation)),'violation无对应失败检查或错归属');}
  requireScope(new Set(v.violations.map(x=>String(x.constraintId))).size===v.violations.length,'重复violation');
  const quality=checks.map(c=>({rule:'semantic-scoped-'+String(c.constraintId),passed:c.passed as boolean,evidence:`约束${c.constraintId}；源“${c.sourceQuote}”；正文“${c.quote}”；${c.reason}`}));
  return v.passed?[...quality,{rule:'semantic-content',passed:true,evidence:'冻结模型实际返回全部本项非空约束检查通过；不保证独立美学或模型理由正确性'}]:quality;
}
