import rules from '../../../skills/poster-reconstruction/SKILL.md?raw';
import type {PosterJob,PosterRecognitionReport} from '../types';
import {chatStream} from '../services/llm';
import { resolveModelCard, providersOfRole } from '../stores/settingsStore';
import { splitModelKey, modelKey } from '../modelKeys';
import {useSkills} from '../stores/skillStore';
import {chatCaps} from '../modelMeta';
import {parseJsonLoose} from '../utils';
import {estimateCost} from '../pricing';
import {registerCapability,executeCapability} from '../capability';
import {runPosterRecognition,recognitionFingerprint} from './recognition';
import {posterOwnershipRules,posterMaskGuideRules} from './semantics';
import {posterPlanEngineRules} from './skillContract';

registerCapability({id:'poster.layout', meta: { category: "layout", costClass: "api", output: "text", landsOnCanvas: false },title:'海报分层规划',description:'在元素工坊生成待人工审阅的分层 JSON',risk:'spend',source:'builtin',agentCallable:false,
 inputSchema:{type:'object',properties:{job:{type:'object'}},required:['job']},
 validate(raw){
  const job=(raw as {job?:PosterJob})?.job;if(!job?.sourceSrc||job.texts.some(t=>!t.confirmed))throw Error('请先逐字校对文字');
  const config=job.recognitionConfig,reviewers=config?.reviewerIds??[];
  if(!Array.isArray(reviewers)||reviewers.length>2||reviewers.some(k=>typeof k!=='string'||!k.trim()))throw Error('最多选择两个交叉识别模型');
  const cards=[config?.modelId,...reviewers].map(key=>{
   if(key){const {pid,model}=splitModelKey(key);const p=providersOfRole('chat').find(p=>p.id===pid);if(!p||(model&&!p.models.chat?.models.includes(model)))throw Error('所选识别模型已不可用，请重新选择；未改用默认模型');}
   const card=resolveModelCard('chat',key);if(!chatCaps(card).vision)throw Error(`「${card.model}」未标记视觉能力，请选择支持看图的模型`);return card;
  });
  const unique=[...new Map(cards.map(c=>[JSON.stringify([c.protocol,c.baseUrl,c.model]),c])).values()];
  const models=unique.map(c=>({key:modelKey(c.id,c.model),label:`${c.name} · ${c.model}`,revision:JSON.stringify([c.protocol,c.baseUrl])}));
  const skill=useSkills.getState().getById('builtin-poster-reconstruction');if(skill&&!skill.enabled)throw Error('海报重建 Skill 已禁用，请在 Skill 管理器启用或手工规划');
  // 协议补充随应用升级生效，不覆盖用户保存的 Skill 正文与启停设置。
  const instructions=(skill?.instructions??rules)+'\n'+posterOwnershipRules+'\n'+posterMaskGuideRules+'\n'+posterPlanEngineRules(job.splitEngine);
  const dependency=instructions;
  return {job,cards:unique,models,instructions,dependency};
 },
 confirm:channel=>channel==='canvas'?{type:'immediate'}:{type:'inline',prompt:'将使用已配置视觉模型规划海报图层，是否继续？'},
 estimate:({job,cards,models,dependency})=>({cost:cards.reduce((sum,c,i)=>sum+(job.recognition?.candidates.some(v=>v.layers?.length&&!v.error&&v.key===models[i].key&&v.inputFingerprint===recognitionFingerprint(job,[models[i]],dependency))?0:estimateCost(c.model,{inTok:5000,outTok:2500})),0),label:`海报分层规划（${cards.length} 个模型）`}),
 async run({job,cards,models,instructions,dependency},ctx){
  const signal=ctx.signal??new AbortController().signal;
  const report=await runPosterRecognition(job,models,dependency,signal,async model=>{
   const card=cards[models.findIndex(m=>m.key===model.key)];
   // 各模型只看原图与确认文字，避免照抄另一模型的错误；不保存思考正文。
   const result=await chatStream(card,[{role:'user',text:`独立分析原图，识别主体、附属品、装饰、背景、独立光效及文字。原图${job.sourceSize.width}×${job.sourceSize.height}。确认文案与归一化[x,y,width,height]框如下（不可改字，不猜字体，返回全部box同样使用0至1归一化）：\n${JSON.stringify(job.texts.map(t=>({text:t.confirmedText,box:t.sourceBox.map((v,i)=>v/(i%2?job.sourceSize.height:job.sourceSize.width))})))}`,images:[job.sourceSrc!]}],{system:instructions,signal});
   return parseJsonLoose(result.text);
  });
  signal.throwIfAborted();
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(instructions));
  const skillFingerprint=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  return {text:report.candidates.some(c=>c.layers?.length)?'识别候选已生成；请检查范围、附属品和光效归属后确认规划':'本轮未获得有效计划；可换模型重试或手动规划，原计划保留',data:{report,skillFingerprint}};
 }
});
export async function planPoster(job:PosterJob,signal:AbortSignal){const result=await executeCapability('poster.layout',{job},{channel:'canvas',boardId:job.boardId,signal});signal.throwIfAborted();if(result.kind!=='done')throw Error(result.kind==='error'?result.error:result.kind==='blocked'?result.reason:result.prompt);return result.data as {report:PosterRecognitionReport;skillFingerprint:string};}
