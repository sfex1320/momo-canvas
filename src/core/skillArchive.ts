import type {JSZipObject,JSZipStreamHelper} from 'jszip';
import {importClaudeSkillZip,importSkillPackage,type ImportResult} from './skillImport';

/** 解压时即限流；脚本和二进制只留名字，不取内容。 */
async function boundedText(entry:JSZipObject):Promise<Uint8Array|undefined>{
  return new Promise((resolve,reject)=>{
    let size=0,settled=false;const chunks:Uint8Array[]=[];
    // JSZip 3.10 提供此流方法，随包的 JSZipObject 声明遗漏了该方法。
    const stream=(entry as JSZipObject&{internalStream:(type:'uint8array')=>JSZipStreamHelper<Uint8Array>}).internalStream('uint8array');
    stream.on('data',chunk=>{
      if(settled)return;
      size+=chunk.length;
      if(size>256*1024){settled=true;stream.pause();resolve(undefined);return;}
      chunks.push(chunk);
    }).on('error',error=>{if(!settled){settled=true;reject(error);}}).on('end',()=>{
      if(settled)return;settled=true;const data=new Uint8Array(size);let at=0;
      for(const chunk of chunks){data.set(chunk,at);at+=chunk.length;}resolve(data);
    }).resume();
  });
}
export async function importSkillArchive(data:ArrayBuffer,momoPackage=false):Promise<ImportResult>{
  if(data.byteLength>20*1024*1024)throw Error('Skill 压缩包超过 20MB 上限');
  const JSZip=(await import('jszip')).default,zip=await JSZip.loadAsync(data);
  const entries=Object.entries(zip.files).filter(([,entry])=>!entry.dir);
  if(entries.length>100)throw Error('Skill 包文件数量超过 100 上限');
  const files=new Map<string,Uint8Array>(),skipped:string[]=[],warnings:string[]=[];
  for(const [rawPath,entry] of entries){
    const path=rawPath.replace(/\\/g,'/');
    const original=((entry as JSZipObject&{unsafeOriginalName?:string}).unsafeOriginalName??rawPath).replace(/\\/g,'/');
    const unsafe=/(^|\/)\.\.(\/|$)/.test(original)||/^(?:\/|[a-z]:)/i.test(original);
    const script=/(^|\/)scripts\//i.test(path)||/\.(?:js|mjs|cjs|py|sh|bat|cmd|ps1|exe|dll|so|dylib)$/i.test(path);
    const text=/(^|\/)(?:SKILL\.md|instructions\.md|skill\.json)$/i.test(path)||/(^|\/)references\/.*\.(?:md|txt|json|ya?ml)$/i.test(path);
    if(unsafe){warnings.push(`忽略路径不安全的条目：${original}`);continue;}
    if(script||!text){files.set(path,new Uint8Array());if(!script)warnings.push(`未读取二进制或非参考资料：${path}`);continue;}
    const bytes=await boundedText(entry);
    if(!bytes){
      if(/(^|\/)(?:SKILL\.md|instructions\.md|skill\.json)$/i.test(path))throw Error(`${path} 超过 256KB 上限`);
      skipped.push(path);warnings.push(`参考资料超过单文件 256KB 上限，仅记录文件名：${path}`);
    }
    files.set(path,bytes??new Uint8Array());
  }
  const result=momoPackage?importSkillPackage(files):importClaudeSkillZip(files);
  for(const name of Object.keys(result.skill.referenceContents??{}))if(skipped.some(p=>p.endsWith('/references/'+name)||p==='references/'+name))delete result.skill.referenceContents![name];
  return {...result,warnings:[...warnings,...result.warnings]};
}
