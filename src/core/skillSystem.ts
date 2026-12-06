/** 参考资料选择与预算是纯函数；执行器和预览共用。 */
import type { MomoSkill, SkillPurpose } from './skillTypes';
import { referenceContentsOf } from './skillReferences';

/** 额外资料最多 32000 字符（英文通常约 8k token），为故事、历史与输出留出上下文。 */
export const SKILL_REFERENCE_BUDGET_CHARS=32000;
export type SkillSystemOptions={mode?:string;purpose?:SkillPurpose;budgetChars?:number;availableSkills?:readonly MomoSkill[]};
export type SkillSystemDetail={system:string;usedReferences:string[];omittedReferences:Array<{name:string;reason:string}>;warnings:string[];budgetChars:number};

export function compatibilitySkillWarning(skill:MomoSkill,available:readonly MomoSkill[]):string|undefined{
  if(!/兼容入口|compatibility entry/i.test(skill.instructions+'\n'+skill.name))return;
  const targets=available.filter(s=>s.id!==skill.id&&s.enabled&&skill.instructions.includes(s.name));
  if(targets.length)return `这是兼容入口；库中已有真源 ${targets.map(s=>`「${s.name}」`).join('、')}，请改绑真源（不会自动替换）。`;
}

export function buildSkillSystemDetailed(skill:MomoSkill,values:Record<string,string|number|boolean>,options:SkillSystemOptions={}):SkillSystemDetail{
  let system=skill.instructions;
  const filled=skill.variables.filter(v=>values[v.key]!==undefined&&values[v.key]!==''&&!(v.type==='select'&&values[v.key]==='自动')).map(v=>`${v.label}（${v.key}）：${values[v.key]}`);
  if(filled.length)system+=`\n\n【本次参数】\n${filled.join('\n')}`;
  const budgetChars=Math.max(0,Math.min(options.budgetChars??SKILL_REFERENCE_BUDGET_CHARS,SKILL_REFERENCE_BUDGET_CHARS));
  const usedReferences:string[]=[],omittedReferences:SkillSystemDetail['omittedReferences']=[],warnings:string[]=[],contents=referenceContentsOf(skill);
  const mode=(options.mode??'').toLowerCase(),refMode=/^(r2v|ref2va|ref|full-reference)$/.test(mode),baseMode=/^(t2v|i2v|fl2v|l2v|t2va|i2va|fl2va|l2va)$/.test(mode);
  const names=[...new Set([...(skill.references??[]),...Object.keys(contents)])];
  const relevant=(name:string):boolean=>{
    // 只有正文点名的 base/ref 路由才作选择，不猜测其他包的同名资料。
    if(skill.instructions.includes('references/base-en.txt')&&skill.instructions.includes('references/ref-en.txt')){
      if(refMode&&/(^|\/)base-en\.txt$/.test(name))return false;
      if(baseMode&&/(^|\/)ref-en\.txt$/.test(name))return false;
    }
    if(options.purpose==='compile-video-prompt'&&/project-contract|momo-h5-contract/.test(name))return false;
    return true;
  };
  const sorted=names.map((name,index)=>({name,index,priority:skill.instructions.indexOf(name)})).sort((a,b)=>(a.priority<0?Infinity:a.priority)-(b.priority<0?Infinity:b.priority)||a.index-b.index);
  let remaining=budgetChars;
  for(const {name} of sorted){
    if(!relevant(name)){omittedReferences.push({name,reason:'与当前模式或职能无关'});continue;}
    const text=contents[name];
    if(text===undefined){omittedReferences.push({name,reason:'未保存正文（旧数据、超限或非文本），请重新导入或检查来源'});continue;}
    const heading=`\n\n【参考资料 references/${name}】\n`;
    if(remaining<=heading.length){omittedReferences.push({name,reason:'已达到参考资料总预算'});continue;}
    const available=remaining-heading.length,selected=text.slice(0,available);
    system+=heading+selected;remaining-=heading.length+selected.length;usedReferences.push(name);
    if(selected.length<text.length)omittedReferences.push({name,reason:`预算截取：已带 ${selected.length}/${text.length} 字符`});
  }
  const compatibility=compatibilitySkillWarning(skill,options.availableSkills??[]);if(compatibility)warnings.push(compatibility);
  return {system,usedReferences,omittedReferences,warnings,budgetChars};
}
