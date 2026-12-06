import type {MomoSkill,SkillBinding,SkillPurpose} from '../skillTypes';
import {purposesOfSkill} from '../skillPurpose.ts';
/** 这里只匹配职能，不执行或改绑；确认卡是唯一写入口。 */
export const H3_SUITE_STAGES:ReadonlyArray<{id:string;purpose:SkillPurpose;label:string}>=[
  {id:'plan',purpose:'script-plan',label:'分段规划'},
  {id:'write',purpose:'segment-authoring',label:'分段写作'},
  {id:'compile',purpose:'compile-video-prompt',label:'提示词编译（本地 H3）'},
  {id:'validate',purpose:'validate',label:'校验'},
];
export function buildH3SuiteProposal(skills:readonly MomoSkill[]){
  const compatible=(sk:MomoSkill)=>!/与(?:本地\s*)?H3[^\n。]{0,30}(?:互斥|不同)|不(?:复用|使用)\s*H3|只(?:适用|用于)[^\n。]{0,12}(?:外调|远程|remote)/i.test(sk.instructions);
  const stages=H3_SUITE_STAGES.map(stage=>({...stage,skill:[...skills].sort((a,b)=>Number(a.source==='builtin')-Number(b.source==='builtin')).find(sk=>sk.enabled&&purposesOfSkill(sk).includes(stage.purpose)&&sk.contexts.some(c=>c==='director.project'||c==='director.segment'||c==='prompt.video')&&(stage.id!=='compile'||compatible(sk)))}));
  const bindings:SkillBinding[]=[];
  for(const stage of stages){if(!stage.skill||bindings.some(b=>b.skillId===stage.skill!.id))continue;const compiler=stages.some(s=>s.id==='compile'&&s.skill?.id===stage.skill!.id);const values=Object.fromEntries((stage.skill.variables??[]).filter(v=>v.default!==undefined).map(v=>[v.key,v.default!])) as SkillBinding['values'];bindings.push({skillId:stage.skill.id,enabled:true,values,scope:compiler?'local':'all',modelPattern:compiler?'H3,MiniMax':undefined});}
  const missing=stages.filter(s=>!s.skill).map(s=>s.label);
  return{stages,missing,bindings,complete:missing.length===0};
}
export function confirmH3SuiteProposal(proposal:ReturnType<typeof buildH3SuiteProposal>,confirmed:boolean):SkillBinding[]|undefined{return confirmed&&proposal.complete?proposal.bindings.map(b=>({...b,values:{...b.values}})):undefined;}
