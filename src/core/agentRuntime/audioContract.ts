import type {AgentAudioReviewReceipt,AgentAudioTrackCategory,AgentAudioTrackContract,AgentAudioTrackJudgment,AgentAudioContractBinding,AgentContentPolicy,AgentRuntimeRun,AgentRuntimeTask,AgentTaskAttempt} from '../types';
import {agentFingerprint} from './fingerprint';
const aliases:Record<string,AgentAudioTrackCategory>={'音效':'environment-sfx','环境音':'environment-sfx','环境音效':'environment-sfx','环境声音':'environment-sfx','environment sfx':'environment-sfx','environmental sound effects':'environment-sfx','对白':'dialogue','台词':'dialogue','dialogue':'dialogue','配音':'voiceover','旁白':'voiceover','解说':'voiceover','voiceover':'voiceover','voice-over':'voiceover','narration':'voiceover','歌声':'singing','唱歌':'singing','演唱':'singing','singing':'singing','背景音乐':'background-music','背景乐':'background-music','配乐':'background-music','音乐':'background-music','music':'background-music','background music':'background-music','bgm':'background-music','speech':'speech','spoken speech':'speech'};
/** 有界完整指令语法；不从引文、模型问题、Prompt片段或不完整并列串猜禁令。 */
export function agentAudioTrackContract(source:string):AgentAudioTrackContract|undefined{
 if(typeof source!=='string'||!source.trim()||source.length>48000)return;
 const heading=source.indexOf('用户已确认的补充要求：'),original=heading<0?source:source.slice(0,heading),masked=original.replace(/~~~[\s\S]*?(?:~~~|$)|\x60\x60\x60[\s\S]*?(?:\x60\x60\x60|$)|“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,s=>' '.repeat(s.length)),rules:AgentAudioTrackContract['rules']=[],unverifiedClauses:NonNullable<AgentAudioTrackContract['unverifiedClauses']>=[];
 for(const match of masked.matchAll(/[^。；;.\n]+/g)){
  const clause=match[0],start=match.index??0;if(/[?？]/.test(clause))continue;
  const m=clause.match(/^\s*(?:请\s*)?(?:只|仅)?(?:禁止|不得(?:有|出现|包含|加入)?|不要(?:有|出现|加入)?|不允许(?:有|出现|加入)?)\s*(?:任何\s*)?(.+?)\s*$/i)??clause.match(/^\s*(?:please\s+)?(?:no|without|forbid|forbidden|prohibit|prohibited)\s+(.+?)\s*$/i);
  if(!m)continue;
  const forbidden=m[1].split(/(?:，|,)?\s*(?:但是|但|保留|允许|however\b|but\b)/i)[0].trim(),items=forbidden.split(/\s*(?:、|\/|和|及|与|，|,|\band\b|\bor\b)\s*/i).filter(Boolean),categories=items.map(s=>aliases[s.toLowerCase()]);
  if(!items.length||categories.some(c=>!c)){unverifiedClauses.push({text:source.slice(start,start+clause.length),start,end:start+clause.length});continue;}
  for(const category of categories)if(!rules.some(r=>r.category===category&&r.source.start===start))rules.push({category,effect:'forbid',source:{text:source.slice(start,start+clause.length),start,end:start+clause.length}});
 }
 if(heading>=0)unverifiedClauses.push({text:source.slice(heading),start:heading,end:source.length});if(!rules.length)return;return{version:1,source,rules,...(unverifiedClauses.length?{unverifiedClauses}:{})};
}
const criterionCategory={spokenSpeech:'speech',singing:'singing',instrumentalMusic:'background-music'} as const;
/** 纯合同预览判定，未绑定原attempt提交证据，不能直接写任务PASS/FAIL或采用。 */
export function judgeAgentAudioTrackContract(contract:AgentAudioTrackContract|undefined,conclusions:AgentAudioReviewReceipt['conclusions']):AgentAudioTrackJudgment{
 const canonical=!contract||agentFingerprint(contract)===agentFingerprint(agentAudioTrackContract(contract.source)),uncertain=!canonical||!!contract?.unverifiedClauses?.length,rules=[...new Set((canonical?contract?.rules??[]:[]).map(r=>r.category))],observations:AgentAudioTrackJudgment['observations']=conclusions.map(c=>{const category=criterionCategory[c.criterion];return{...c,...(rules.includes(category)?{rule:category}:{}),verdict:!rules.includes(category)||c.status==='UNVERIFIED'?'UNKNOWN':c.status==='AUDIBLE'?'FAIL':'PASS',reason:!rules.includes(category)?'合同未禁止本类别；不能外推其它类别':c.status==='UNVERIFIED'?'观测未验证':'仅本禁止类别的外部观测预览'};});
 const checks=rules.map(category=>{const rows=observations.filter(o=>o.rule===category),verdict=!rows.length||rows.some(o=>o.verdict==='UNKNOWN')?'UNKNOWN' as const:rows.some(o=>o.verdict==='FAIL')?'FAIL' as const:'PASS' as const;return{category,verdict,reason:!rows.length?'本类别未抽样；generic speech不等于对白或配音':'只覆盖此禁止类别'};});
 return{verdict:uncertain?'UNVERIFIED':checks.some(c=>c.verdict==='FAIL')?'FAIL':rules.length&&checks.every(c=>c.verdict==='PASS')&&!contract?.unverifiedClauses?.length?'PASS':'UNVERIFIED',checks,observations};
}
type Input={run:Pick<AgentRuntimeRun,'id'|'boardId'|'revision'|'goal'|'questions'>;task:Pick<AgentRuntimeTask,'id'|'nodeId'|'inputSignature'>;attempt:Pick<AgentTaskAttempt,'id'|'signature'>;policy:AgentContentPolicy;assetId:string;assetSha256:string};
/** 只制作未验证提交时合同的作用域预览；现有video/comfy attempt没有该提交前快照。 */
export function agentAudioContractBinding(input:Input):AgentAudioContractBinding{
 const{run,task,attempt,policy}=input,answers=run.questions.filter(q=>q.answer),expected=run.goal+(answers.length?'\n\n用户已确认的补充要求：\n'+answers.map(q=>q.text+'：'+q.answer).join('\n'):'');
 if(policy.source!==expected||!policy.audioTrack||agentFingerprint(policy.audioTrack)!==agentFingerprint(agentAudioTrackContract(policy.source))||!Number.isInteger(run.revision)||run.revision<1||!/^[a-f0-9]{64}$/.test(input.assetSha256)||!task.inputSignature||task.inputSignature!==attempt.signature)throw Error('原用户来源/合同/版本/原attempt签名不足，不能绑定');
 const core={schemaVersion:1 as const,purpose:'unverified-contract-preview' as const,submissionVerified:false as const,runId:run.id,boardId:run.boardId,taskId:task.id,nodeId:task.nodeId,attemptId:attempt.id,sourceRevision:run.revision,attemptSignature:attempt.signature,source:policy.source,policyFingerprint:agentFingerprint(policy),assetId:input.assetId,assetSha256:input.assetSha256};return{...core,bindingFingerprint:agentFingerprint(core)};
}
export function validAgentAudioContractBinding(binding:AgentAudioContractBinding,input:Input):boolean{try{return agentFingerprint(binding)===agentFingerprint(agentAudioContractBinding(input));}catch{return false;}}
