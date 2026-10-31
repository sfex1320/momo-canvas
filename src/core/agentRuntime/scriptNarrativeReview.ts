import type { AgentQualityCheck, AgentRuntimeRun, AgentRuntimeTask, AgentTextRequest } from '../types';
import { agentTextLengthRequirement, agentTextReviewQuotes, agentTextReviewSchema, agentTextRuleChecks, agentProfessionalReferences } from './content';
import { agentTextSourceFromLedger } from './textRepairSources';
function requireFormat(ok:unknown,reason:string):asserts ok{if(!ok)throw Error('剧本机械约束复核：'+reason);}
const ordered=(value:unknown):unknown=>Array.isArray(value)?value.map(ordered):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,ordered(v)])):value;
function exactTitle(value:string,required:string):boolean{
  const pending=[value.trim()],seen=new Set<string>(),pairs=[['《','》'],['〈','〉'],['“','”'],['‘','’'],['「','」'],['『','』'],['"','"'],["'","'"]];
  while(pending.length&&seen.size<128){const current=pending.shift()!;if(seen.has(current))continue;seen.add(current);if(current===required)return true;
    if(/[。！？!?，,、：:；;.]$/.test(current))pending.push(current.slice(0,-1).trimEnd());
    for(const [open,close]of pairs)if(current.startsWith(open)&&current.endsWith(close)&&current.length>=open.length+close.length)pending.push(current.slice(open.length,-close.length).trim());
  }return false;
}
/** 仅本次明确授权的同候选审核；不改变旧工厂，不从软件默认格式或旧false创造要求。 */
export function agentScriptNarrativeMechanicalChecks(run:AgentRuntimeRun,task:AgentRuntimeTask):AgentQualityCheck[]{
  const a=task.attempts[task.attempts.length-1],contract=task.textContract,text=a?.textOutput;
  requireFormat(run.contentPolicy&&contract?.kind==='script'&&a?.status==='done'&&typeof text==='string','非原已知剧本候选');
  const value=agentTextSourceFromLedger(run,task,a).value,body=agentTextSourceFromLedger(run,task,a).body;
  requireFormat(body===text,'raw与完整renderer正文不符');
  const instruction=contract.instruction,length=agentTextLengthRequirement(run.contentPolicy,contract);
  requireFormat(length&&length.min<=length.max,'没有可追溯的唯一正文长度区间');
  const han=[...text.matchAll(/\p{Script=Han}/gu)].length,visible=[...text.replace(/\s/g,'')].length,codepoints=[...text].length;
  const counts=length.unit==='han'?[han]:length.unit==='visible'?[visible]:[han,visible,codepoints];
  const checks:AgentQualityCheck[]=[...agentTextRuleChecks(run.contentPolicy,contract,text),{rule:'script-mechanical-length',passed:counts.every(n=>n>=length.min&&n<=length.max),evidence:JSON.stringify({source:length.source,min:length.min,max:length.max,unit:length.unit,han,visible,codepoints,decision:'明确口径按原口径；未定义口径仅双计数及全字符均在原区间时允许这次复审，不猜测新阈值'})}];
  const labels=['标题','人物','分镜一','分镜二'];
  requireFormat(labels.every(name=>instruction.includes(`【${name}】`)),'当前合同未明确全部标识，不猜测额外格式');
  for(const name of labels){const label=`【${name}】`,start=text.indexOf(label),tail=start<0?'':text.slice(start+label.length).split(/【|\n(?:起因|发展|结果)[:：]/)[0].trim();checks.push({rule:'script-mechanical-label',passed:start>=0&&!!tail,evidence:JSON.stringify({sourceText:label,sourceIndex:instruction.indexOf(label),candidateIndex:start,nonempty:!!tail,requirement:'仅验证明确标识存在且非空，不要求独立行或次数'})});}
  const titles=[...instruction.matchAll(/(?:名为|题为|标题(?:为|是)?)\s*《([^》\n]{1,80})》/g)],titleValues=[...new Set(titles.map(m=>m[1]))];
  requireFormat(titleValues.length===1,'没有唯一可追溯的字面标题，不猜标题值');
  const titleAt=text.indexOf('【标题】'),titleRegion=titleAt<0?'':text.slice(titleAt+'【标题】'.length).split(/【|\n(?:起因|发展|结果)[:：]/)[0].trim();
  checks.push({rule:'script-mechanical-title',passed:exactTitle(titleRegion,titleValues[0]),evidence:JSON.stringify({sourceText:titles[0][0],sourceIndex:titles[0].index,title:titleValues[0],actualTitleRegion:titleRegion,requirement:'标题整值匹配，仅容忍外围书名/引号、空白和常用尾标点；不接受子串、否定或附加字，不要求独立标题行'})});
  const content=value.content as Record<string,unknown>|undefined;
  const mappings=[...instruction.matchAll(/(?:将)?(标题与人物|标题|人物|分镜一|分镜二)放在(起因|发展|结果)字段/g)];
  requireFormat(mappings.length>0,'没有明确的当前字段映射，不按默认字段猜测');
  for(const match of mappings)for(const name of match[1].split('与'))checks.push({rule:'script-mechanical-mapping',passed:typeof content?.[match[2]]==='string'&&String(content[match[2]]).includes(`【${name}】`),evidence:JSON.stringify({sourceText:match[0],sourceIndex:match.index,label:`【${name}】`,field:match[2]})});
  const ends=[...instruction.matchAll(/(?:最后|末尾|结尾)[^。；\n]{0,6}?以[“‘"]([^”’"\n]{1,40})[”’"](?:结束|结尾)/g)],values=[...new Set(ends.map(m=>m[1]))];
  requireFormat(values.length===1,'没有唯一明确的句末字面要求');
  checks.push({rule:'script-mechanical-ending',passed:text.endsWith(values[0]),evidence:JSON.stringify({sourceText:ends[ends.length-1][0],sourceIndex:ends[ends.length-1].index,literal:values[0],actualSuffix:text.slice(-values[0].length),method:'完整正文endsWith；不禁止句末之前出现“说：”等正文'})});
  const sound=instruction.match(/environmentSoundSources[^。；\n]{0,12}(?:空数组|\[\])/),footer=instruction.match(/不输出环境音尾注或引用尾注/);
  requireFormat(sound&&footer,'本路径缺少明确空环境音/无尾注原文，不自行推定静音或新格式');
  checks.push({rule:'script-mechanical-envelope',passed:Array.isArray(value.environmentSoundSources)&&value.environmentSoundSources.length===0&&!(a.request?.requiredAssetIds?.length)&&!/(?:^|\n)\s*(?:环境音|引用资产)[:：]/.test(text),evidence:JSON.stringify({sourceText:[sound[0],footer[0]],sourceIndex:[sound.index,footer.index],actualEnvironmentSoundSources:value.environmentSoundSources,requiredAssetIds:a.request?.requiredAssetIds??[],requirement:'核原raw与renderer无尾注，不要求正文声明“无”且不推断禁止剧情声源描述'})});
  return checks;
}
export function agentScriptNarrativeReviewRequest(run:AgentRuntimeRun,task:AgentRuntimeTask,version:1|2=2):AgentTextRequest{
  const a=task.attempts[task.attempts.length-1],checks=agentScriptNarrativeMechanicalChecks(run,task);
  requireFormat(checks.every(c=>c.passed||c.severity==='warning'),'字数、标识、映射、末尾或其他本地硬约束未过，禁止提交模型');
  const {skillScope:_audit,...leanContract}=task.textContract!;
  const request:AgentTextRequest={system:'MOMO_SCRIPT_NARRATIVE_REVIEW:1\n本次仅审核原文明示的剧情事实与剧情连贯性。依据originalRequirements和当前最后明确合同核对人物、事件、场景、因果推进与故事是否有实际内容，不新增未写的质量标准或其他工位交付要求。程序已按有来源的localMechanicalEvidence检查完整正文的字数、标识、当前字段映射、末尾字面和空环境音/无尾注；这些机械项不再由你重新裁决。标题人物按明确映射放在起因、分镜按明确映射放在发展和结果是允许的；不得从软件字段、旧审核或早期已被最后明确映射覆盖的措辞臆造独立标题行/独立段落要求。以指定字面结尾是endsWith，该字面前有“说：”等正文不影响句末。空environmentSoundSources与无尾注不要求正文显式写“无”；不得因未声明合规而拒绝。原文明示的真实剧情事实、实际因果与连贯性仍须严格核对，程序格式通过不代表剧情通过；不要评价未指定的风格、美学、独立段落或要求作者自证。不能把禁止生成媒体误作禁止剧本文字描述声源；原文真实声音事实限制仍按剧情事实核对。只返回实际JSON {"violations":[],"passed":true}或非空violations与passed=false。每项rule仅explicit-facts或completeness，quote须从allowedEvidenceQuotes逐字选择，reason只陈述最终成立的剧情事实或连贯性违例并指出原要求。不得猜测、编引用、输出推理或机械格式违例；若没有真实违例才passed=true。',user:JSON.stringify(ordered({originalRequirements:run.contentPolicy!.source,currentContract:version===1?task.textContract:leanContract,...(version===2&&task.textContract?.skillScope?{professionalSkillReferences:agentProfessionalReferences(task.textContract)}:{}),candidateText:a.textOutput,localMechanicalEvidence:checks,allowedEvidenceQuotes:agentTextReviewQuotes(a.textOutput!),scope:{runId:run.id,boardId:run.boardId,taskId:task.id,nodeId:task.nodeId,revision:run.revision}})),contractSnapshot:structuredClone(task.textContract!),enableThinking:false,ollamaNumPredict:8192};
  requireFormat(request.system.length<=16000&&request.user.length<=48000,'新审核完整上下文超限，未截断原文');return request;
}
export function agentScriptNarrativeReviewSchema(text:string,run:AgentRuntimeRun){const schema=agentTextReviewSchema(text,run.contentPolicy),v=schema.properties.violations,item=v.items;return{...schema,properties:{...schema.properties,violations:{...v,items:{...item,properties:{...item.properties,rule:{enum:['explicit-facts','completeness']}}}}}};}
