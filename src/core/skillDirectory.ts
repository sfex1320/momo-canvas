/** 文件夹导入与按需更新：来源永远只读，不创建 watcher，不读取脚本或二进制。 */
import type { MomoSkill } from './skillTypes';
import { importClaudeSkillZip, type ImportResult } from './skillImport';
import { prepareSkillReferences, referenceContentsOf } from './skillReferences';

export type SkillDirectoryFs = {
  readDir(path:string):Promise<Array<{name:string;isDirectory:boolean;isFile:boolean;isSymlink?:boolean}>>;
  readTextFile(path:string):Promise<string>;
  stat(path:string):Promise<{size:number}>;
};
const join=(a:string,b:string)=>`${a.replace(/[\\/]+$/,'')}/${b}`;
async function defaultFs():Promise<SkillDirectoryFs>{
  const fs=await import('@tauri-apps/plugin-fs');
  return {readDir:async p=>(await fs.readDir(p)).map(e=>({...e,isDirectory:!!e.isDirectory,isFile:!!e.isFile})),readTextFile:fs.readTextFile,stat:fs.stat};
}
function validRoot(path:string):void{if(!/^(?:[a-z]:[\\/]|\/)/i.test(path)||path.split(/[\\/]/).includes('..'))throw new Error('请选择本机绝对 Skill 文件夹路径');}
function hash(text:string):string{let h=0x811c9dc5;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0;}return h.toString(16).padStart(8,'0')+'_'+text.length.toString(36);}
/** 内容和配置共同记录编辑基线，启用/收藏不算用户正文修改。 */
export function skillEditableFingerprint(skill:MomoSkill):string{
  return hash(JSON.stringify([skill.instructions,skill.name,skill.description,skill.contexts,skill.phase,skill.purpose,skill.purposes,skill.validators,skill.variables,Object.entries(referenceContentsOf(skill)).sort(([a],[b])=>a.localeCompare(b))]));
}
export async function scanSkillDirectories(path:string,providedFs?:SkillDirectoryFs):Promise<Array<{path:string;name:string}>>{
  validRoot(path);const fs=providedFs??await defaultFs(),entries=await fs.readDir(path);
  if(entries.some(e=>e.isFile&&e.name.toLowerCase()==='skill.md'))return [{path,name:path.replace(/[\\/]+$/,'').split(/[\\/]/).pop()!}];
  const found:Array<{path:string;name:string}>=[];
  for(const e of entries.filter(e=>e.isDirectory&&!e.isSymlink).sort((a,b)=>a.name.localeCompare(b.name))){
    const child=join(path,e.name);if((await fs.readDir(child)).some(f=>f.isFile&&f.name.toLowerCase()==='skill.md'))found.push({path:child,name:e.name});
  }
  return found;
}
export async function importSkillDirectory(path:string,providedFs?:SkillDirectoryFs):Promise<ImportResult>{
  validRoot(path);const fs=providedFs??await defaultFs(),files=new Map<string,string>(),extraWarnings:string[]=[],fingerprintParts:string[]=[];
  const entries=(await fs.readDir(path)).sort((a,b)=>a.name.localeCompare(b.name)),main=entries.find(e=>e.isFile&&e.name.toLowerCase()==='skill.md'&&!e.isSymlink);
  if(!main)throw new Error('文件夹中没有 SKILL.md');
  const mainPath=join(path,main.name),mainStat=await fs.stat(mainPath);
  if(mainStat.size>256*1024)throw new Error('SKILL.md 超过 256KB 上限');
  const mainText=await fs.readTextFile(mainPath);files.set('SKILL.md',mainText);fingerprintParts.push('SKILL.md',mainText);
  let count=1,total=mainStat.size;
  const walk=async(rel:string,depth:number):Promise<void>=>{
    if(depth>8){extraWarnings.push(`目录过深，已忽略：${rel}`);return;}
    for(const e of (await fs.readDir(join(path,rel))).sort((a,b)=>a.name.localeCompare(b.name))){
      if(++count>100)throw new Error('Skill 包文件数量超过 100 上限');
      if(e.name.includes('/')||e.name.includes('\\')||e.name==='..'||e.isSymlink){extraWarnings.push(`忽略不安全条目：${e.name}`);continue;}
      const name=`${rel}/${e.name}`;
      if(e.isDirectory){await walk(name,depth+1);continue;}
      if(!e.isFile)continue;
      const size=(await fs.stat(join(path,name))).size;fingerprintParts.push(name,String(size));
      if(!/^references\//i.test(name)||!(/\.(md|txt|json|yaml)$/i.test(name))){files.set(name,'');continue;}
      if(size>256*1024||total+size>1024*1024){extraWarnings.push(`参考资料超过单文件 256KB 或单 Skill 1MB 上限，仅记录文件名：${name}`);files.set(name+'.__omitted__','');continue;}
      const text=await fs.readTextFile(join(path,name));total+=size;files.set(name,text);fingerprintParts.push(text);
    }
  };
  for(const e of entries){
    if(e.isSymlink)continue;
    if(e.isDirectory&&/^(references|scripts)$/i.test(e.name))await walk(e.name,0);
    else if(e.isFile&&e.name!==main.name&&/\.(py|js|mjs|exe|sh|ps1)$/i.test(e.name)){files.set(e.name,'');fingerprintParts.push(e.name);}
    else if(e.name!==main.name)extraWarnings.push(`只导入 SKILL.md 与 references 文本，未读取：${e.name}`);
  }
  const result=importClaudeSkillZip(files);
  // 用占位名称保留超限资料，绝不把空内容伪装成已加载。
  result.skill.references=result.skill.references?.map(n=>n.replace(/\.__omitted__$/,''));
  result.warnings=result.warnings.filter(w=>!w.includes('.__omitted__'));
  result.warnings.push(...extraWarnings);
  result.skill.sourceDirectory={path,fingerprint:hash(JSON.stringify(fingerprintParts)),importedFingerprint:skillEditableFingerprint(result.skill),referenceNames:result.skill.references??[],instructionLength:result.skill.instructions.length};
  return result;
}
export type SkillSourceUpdate={status:'current'|'updated'|'missing';next?:MomoSkill;warnings:string[];locallyModified:boolean;summary:{beforeChars:number;afterChars:number;added:string[];removed:string[]}};
export async function checkSkillSourceUpdate(skill:MomoSkill,fs?:SkillDirectoryFs):Promise<SkillSourceUpdate>{
  skill=await prepareSkillReferences(skill);
  const source=skill.sourceDirectory,base={warnings:[] as string[],locallyModified:source?skillEditableFingerprint(skill)!==source.importedFingerprint:false,summary:{beforeChars:skill.instructions.length,afterChars:skill.instructions.length,added:[] as string[],removed:[] as string[]}};
  if(!source)return {status:'current',...base};
  try{const imported=await importSkillDirectory(source.path,fs),next=imported.skill;
    return {...base,status:next.sourceDirectory!.fingerprint===source.fingerprint?'current':'updated',next,warnings:imported.warnings,summary:{beforeChars:skill.instructions.length,afterChars:next.instructions.length,added:(next.references??[]).filter(n=>!source.referenceNames.includes(n)),removed:source.referenceNames.filter(n=>!next.references?.includes(n))}};
  }catch(error){return {...base,status:'missing',warnings:[error instanceof Error?error.message:String(error)]};}
}
export function applySkillSourceUpdate(skill:MomoSkill,update:SkillSourceUpdate,replaceEdited=false):MomoSkill{
  if(update.locallyModified&&!replaceEdited)throw new Error('MOMO 中有修改，请明确选择保留或使用来源版本');
  if(!update.next||update.status!=='updated')return skill;
  return {...update.next,id:skill.id,createdAt:skill.createdAt,enabled:skill.enabled,starred:skill.starred};
}
