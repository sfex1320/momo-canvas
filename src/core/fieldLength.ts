import type {AgentQualityCheck} from './types';
export type AgentFieldLength={field:string;min:number;max:number;unit:'han'};
let cachedHanClass:string|undefined;
/** 与本机JS硬计数使用同一Unicode Script=Han集合；不把标点/ASCII算成汉字。 */
export function agentFieldLengthPattern(rule:AgentFieldLength):string{
 if(cachedHanClass===undefined){const han=/\p{Script=Han}/u,ranges:string[]=[];let start=-1,last=-1;
  const flush=()=>{if(start>=0)ranges.push(start===last?String.fromCodePoint(start):String.fromCodePoint(start)+'-'+String.fromCodePoint(last));start=-1;};
  for(let n=0;n<=0x10ffff;n++){if(han.test(String.fromCodePoint(n))){if(start<0)start=n;last=n;}else flush();}flush();cachedHanClass=ranges.join('');
 }
 const h=cachedHanClass;return `^(?:[^${h}]*[${h}]){${rule.min},${rule.max}}[^${h}]*$`;
}
/** 只提取无歧义的单字段严格汉字区间；整稿/约数/多字段仍交原合同处理。 */
export function agentFieldLengthRequirements(instruction:string,fields:readonly string[]):AgentFieldLength[]{
 if(fields.length!==1)return [];
 const matches=[...instruction.matchAll(/(?:此|该)字段严格\s*([0-9]{1,4})\s*[–—~-]\s*([0-9]{1,4})\s*个汉字/g)];
 if(matches.length!==1)return [];const min=Number(matches[0][1]),max=Number(matches[0][2]);
 if(min<1||max<min||max>12000)return [];
 return [{field:fields[0],min,max,unit:'han'}];
}
export function agentFieldLengthChecks(rules:readonly AgentFieldLength[],fields:Record<string,string>):AgentQualityCheck[]{
 return rules.map(rule=>{const text=fields[rule.field],count=typeof text==='string'?(text.match(/\p{Script=Han}/gu)?.length??0):0;
  return {rule:'field-text-length',passed:typeof text==='string'&&count>=rule.min&&count<=rule.max,severity:'error',evidence:`字段${rule.field}实测${count}个汉字；该字段要求${rule.min}–${rule.max}汉字，仅统计字段值，不含程序标题、字段名、标点、数字和空白`};});
}
