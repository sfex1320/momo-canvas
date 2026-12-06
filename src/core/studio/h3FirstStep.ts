import type {DirectorProject,DirectorSegment} from '../types';
import {useDirector} from '../stores/directorStore';
import {useSkills} from '../stores/skillStore';
import {splitScript,analyzeSegmentsWithLLM,refineSegmentPrompts,isExecutionLocked} from '../directorEngine';
import {generateZhReview} from './h3Bilingual';
import {planningSkillSystem} from './skillRoute';
import {prepareSkillReferences} from '../skillEngine';
import {runH3FirstStepCore,type FirstStepIssue,type FirstStepSegment} from './h3FirstStepCore';
import {validateProjectSegment} from './h3Validation';
import {useH3ValidatorSettings} from './h3ValidatorSettings';

function project(id:string):DirectorProject{const p=useDirector.getState().getById(id);if(!p)throw Error('项目不存在');return p;}
function segment(pid:string,sid:string):DirectorSegment{const s=project(pid).scenes.flatMap(s=>s.segments).find(s=>s.id===sid);if(!s)throw Error('片段已移除');return s;}
async function prepare(projectId:string){await useSkills.getState().init();await useH3ValidatorSettings.getState().init();for(const b of project(projectId).skillBindings??[]){const sk=useSkills.getState().getById(b.skillId);if(b.enabled&&sk?.enabled)await prepareSkillReferences(sk);}}

/** 只返回计划，不自动覆盖：确认并调整分段之后再继续第二阶段。 */
export async function planH3Story(projectId:string,story:string,signal?:AbortSignal){
  await prepare(projectId);signal?.throwIfAborted();const p=project(projectId);
  const result=await splitScript(story,p.targetDurationSec||60,14,planningSkillSystem(p)+'\n按剧情转折、动作因果、空间阈值与剪辑点决定分段，每段5–14整数秒；禁止按统一时长平均切割。',{signal,projectId});
  signal?.throwIfAborted();return result;
}
export function applyH3StoryPlan(projectId:string,plan:Awaited<ReturnType<typeof planH3Story>>){
  const p=project(projectId);if(p.scenes.some(s=>s.segments.length))throw Error('项目已有分段，请保留现有分段并使用「继续写作与校验」；新故事请新建项目');
  if(!plan.scenes.length||!plan.scenes.some(s=>s.segments.length))throw Error('分段规划为空，请补充分段后继续');
  const sceneIds=new Set<string>(),segmentIds=new Set<string>();
  for(const scene of plan.scenes){if(!scene.id||sceneIds.has(scene.id))throw Error('场景编号重复或缺失，请重新规划');sceneIds.add(scene.id);for(const seg of scene.segments){if(!seg.id||segmentIds.has(seg.id))throw Error('片段编号重复或缺失，请重新规划');segmentIds.add(seg.id);if(!Number.isInteger(seg.durationSec)||seg.durationSec<5||seg.durationSec>14)throw Error(`「${seg.summary||seg.id}」时长应为5–14整数秒，请调整分段后继续`);}}
  useDirector.getState().updateProject(projectId,{characters:plan.characters,scenes:plan.scenes});
}

async function refine(pid:string,sid:string,signal?:AbortSignal,issues?:FirstStepIssue[]){
  signal?.throwIfAborted();const before=segment(pid,sid);if((before.locks?.structure??before.locked)||isExecutionLocked(before)||before.locks?.reviewZh)throw Error('该片段已锁定，请先解锁');
  const result=await refineSegmentPrompts(pid,[sid],undefined,{signal,correction:issues?.map(p=>`${p.ruleId}${p.line?` 第${p.line}行`:''}：${p.message}`).join('\n'),acceptValidationErrors:true});
  signal?.throwIfAborted();if(!result.ok)throw Error('本段提示词编译未完成；请查看导演台任务详细记录');return segment(pid,sid);
}
export async function runH3FirstStep(projectId:string,options:{segmentIds?:string[];signal?:AbortSignal;onProgress?:(p:{stage:'write'|'review'|'validate'|'correct';segmentId:string;done:number;total:number})=>void}={}){
  await prepare(projectId);options.signal?.throwIfAborted();const p=project(projectId),ids=options.segmentIds??p.scenes.flatMap(s=>s.segments.map(s=>s.id));
  return runH3FirstStepCore<DirectorSegment>(ids,{
    getSegment:id=>project(projectId).scenes.flatMap(s=>s.segments).find(s=>s.id===id),
    write:async(s,signal)=>{
      if(!s.shots.length&&!s.dialogue.length){const r=await analyzeSegmentsWithLLM(projectId,[s.id],undefined,{signal});if(r.failed)throw Error('分段精读失败；已完成的其他片段保留');}
      return refine(projectId,s.id,signal);
    },
    review:async(s,signal)=>{await generateZhReview(projectId,s.id,{signal});return segment(projectId,s.id);},
    validate:s=>validateProjectSegment(project(projectId),s),
    correct:(s,issues,signal)=>refine(projectId,s.id,signal,issues),
  },options);
}

/** 手动修正一条只调用一次编译，不递归纠正。 */
export async function correctH3SegmentIssue(projectId:string,segmentId:string,issue:FirstStepIssue,signal?:AbortSignal){
  if(!issue.autoFixable)throw Error('该问题需要手动调整素材或规格');
  await prepare(projectId);await refine(projectId,segmentId,signal,[issue]);await generateZhReview(projectId,segmentId,{signal});signal?.throwIfAborted();
  return validateProjectSegment(project(projectId),segment(projectId,segmentId));
}

/** 修订记录使用原有 note 字段持久化，旧记录仍可直接打开。 */
export function h3SkillTrace(project:DirectorProject,segmentId:string){
  const rev=[...(project.promptRevisions??[])].reverse().find(r=>r.segmentId===segmentId&&r.note?.includes('"h3-skill"'));
  if(!rev?.note)return undefined;try{return JSON.parse(rev.note) as {kind:'h3-skill';mode:string;skills:Array<{skillId:string;name:string;version:string;fingerprint:string;usedReferences:string[];omittedReferences:Array<{name:string;reason:string}>;warnings:string[];budgetChars:number}>};}catch{return undefined;}
}
export type {FirstStepIssue,FirstStepSegment};
