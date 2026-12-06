import type { MomoSkill } from './skillTypes';
import { loadJSON, saveJSON } from './persist';
import {skillFingerprint} from './skillFingerprint';
export {skillFingerprint} from './skillFingerprint';

export const SKILL_REFERENCE_FILE_BYTES=256*1024;
export const SKILL_REFERENCE_TOTAL_BYTES=1024*1024;
const cache=new Map<string,Record<string,string>>();

export function collectReferenceContents(files:Map<string,Uint8Array|string>,root='',initialBytes=0):{names:string[];contents:Record<string,string>;warnings:string[]} {
  const names:string[]=[],contents:Record<string,string>={},warnings:string[]=[];let total=initialBytes;
  for(const [raw,value] of [...files.entries()].sort(([a],[b])=>a.localeCompare(b))){
    const path=raw.replace(/\\/g,'/');
    if(/(^|\/)\.\.(\/|$)/.test(path)||/^([/]|[a-z]:)/i.test(path)){warnings.push(`忽略路径不安全的条目：${raw}`);continue;}
    if(!path.startsWith(root))continue;
    const rel=path.slice(root.length);
    if(/(^|\/)scripts\//i.test(rel)||/\.(js|mjs|cjs|py|sh|bat|cmd|ps1|exe|dll|so|dylib)$/i.test(rel)){warnings.push(`不读取、不执行 Skill 脚本：${rel}`);continue;}
    if(!rel.startsWith('references/')||rel.endsWith('/'))continue;
    const name=rel.slice(11);names.push(name);
    const bytes=typeof value==='string'?new TextEncoder().encode(value).byteLength:value.byteLength;
    if(!/\.(md|txt|json|ya?ml)$/i.test(name)){warnings.push(`参考资料仅记录文件名，非文本未读取：${name}`);continue;}
    if(bytes>SKILL_REFERENCE_FILE_BYTES||total+bytes>SKILL_REFERENCE_TOTAL_BYTES){warnings.push(`参考资料超过单文件 256KB 或单 Skill 1MB 上限，仅记录文件名：${name}`);continue;}
    try{const text=typeof value==='string'?value:new TextDecoder('utf-8',{fatal:true}).decode(value);if(text.includes('\0'))throw new Error();contents[name]=text;total+=bytes;}
    catch{warnings.push(`参考资料不是 UTF-8 文本，仅记录文件名：${name}`);}
  }
  return {names,contents,warnings};
}
export function referenceContentsOf(skill:MomoSkill):Record<string,string>{return skill.referenceContents??(skill.referenceStorageKey?cache.get(skill.referenceStorageKey):undefined)??{};}
/** 写正文成功后才返回索引，防止索引引用未落盘资料。 */
export async function separateSkillReferences(skill:MomoSkill):Promise<MomoSkill>{
  if(!skill.referenceContents)return skill;
  const contents=skill.referenceContents,key=skillFingerprint(JSON.stringify(Object.entries(contents).sort(([a],[b])=>a.localeCompare(b))));
  await saveJSON(`skill-references-${key}.json`,'v1',contents,{throwOnError:true,release:true});cache.set(key,contents);
  const {referenceContents:_,...index}=skill;return {...index,referenceStorageKey:key};
}
export async function prepareSkillReferences(skill:MomoSkill):Promise<MomoSkill>{
  if(skill.referenceContents)return skill;
  if(!skill.referenceStorageKey)return skill;
  const key=skill.referenceStorageKey;
  if(!cache.has(key))cache.set(key,(await loadJSON<Record<string,string>>(`skill-references-${key}.json`,'v1'))??{});
  return {...skill,referenceContents:cache.get(key)};
}
