/** 缓存和 JSON 的持久化；不参与业务测试执行指纹。 */
import {readFile,mkdir,writeFile,stat,rename,unlink} from 'node:fs/promises';
import {resolve,dirname,relative,isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';
import {expandResultsCache,compactResultsCache,checkCacheCharacters,pruneResultsCache,resultsCacheMaxCharacters} from './results-cache.mjs';
import {testFile} from './p18-integ-discovery.mjs';
const within=(root,path)=>!isAbsolute(relative(root,path))&&!relative(root,path).split(/[\\/]/).includes('..');
const sort=values=>[...new Set(values)].sort();
/** 超限先清理确定过期的条目；仍拒写时明确报告本轮未缓存的执行项。 */
export async function writeResultsCache(path,value,{maxCharacters=resultsCacheMaxCharacters,onError=console.error,existingTests,currentTests=[],rerunTests=[],root}={}){
 let source=expandResultsCache(value),lastError;
 const pruned={missingTests:0,obsoleteShards:0,unusableResults:0};
 const oversized=error=>error.code==='MOMO_QA_CACHE_SIZE'||error instanceof RangeError;
 async function attempt(){
  try{
   const packed=compactResultsCache(source),characters=checkCacheCharacters(packed,maxCharacters);
   await writeJson(path,packed,{compact:true});return {written:true,characters,pruned,rerunCount:0};
  }catch(error){if(!oversized(error))throw error;lastError=error;}
 }
 let result=await attempt();if(result)return result;
 if(!existingTests&&root){
  existingTests=new Set(['tsc','build']);
  const bases=sort(Object.keys(source.tests??{}).map(name=>name.split('#')[0]));
  // 只查真实入口是否仍在；单项、family、quick 选择不会误删未选择的缓存。
  for(let at=0;at<bases.length;at+=16)await Promise.all(bases.slice(at,at+16).map(async name=>{
   const file=resolve(root,testFile(name));
   if(within(root,file)&&await stat(file).then(info=>info.isFile(),error=>!['ENOENT','ENOTDIR'].includes(error.code)))existingTests.add(name);
  }));
 }
 for(const stage of Object.keys(pruned)){
  const cleaned=pruneResultsCache(source,{stage,existingTests,currentTests});
  if(!cleaned.count)continue;
  source=cleaned.value;pruned[stage]=cleaned.count;
  result=await attempt();if(result)return result;
 }
 const rerunCount=new Set(rerunTests).size;
 const reason=lastError.code==='MOMO_QA_CACHE_SIZE'?lastError.message:'序列化超过安全上限（'+lastError.message+'）';
 const message='回归结果缓存未写入：'+reason+'；已保留旧缓存文件，回归结果仍正常输出 summary。本次结果未进缓存，下次将重跑 '+rerunCount+' 项。';
 onError(message);return {written:false,error:message,pruned,rerunCount,uncachedTests:[...new Set(rerunTests)]};
}
/** 所有 JSON 目标共享同一写队列；测试可在真实文件系统的 rename 边界注入短暂占用。 */
export function createJsonWriter({renameFile=rename,sleep=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 let tail=Promise.resolve();
 async function retry(action){for(let attempt=0;;attempt++)try{return await action();}catch(error){if(!['EPERM','EBUSY','EACCES'].includes(error.code)||attempt===9)throw error;await sleep(Math.min(250,20*2**attempt));}}
 return (path,value,{compact=false}={})=>{
  // 带缩进的整套 summary 可能超过 V8 字符串上限（曾在约 440 项时让回归崩溃）；超限时改紧凑格式，不中断回归。
  let json;try{json=JSON.stringify(value,null,compact?undefined:2);}catch(error){if(!(error instanceof RangeError)||compact)throw error;json=JSON.stringify(value);}
  const result=tail.catch(()=>{}).then(async()=>{
   await mkdir(dirname(path),{recursive:true});const tmp=path+'.'+process.pid+'.'+randomUUID()+'.tmp';
   try{await retry(()=>writeFile(tmp,json));await retry(()=>renameFile(tmp,path));}finally{await unlink(tmp).catch(error=>{if(error.code!=='ENOENT')throw error;});}
  });tail=result;return result;
 };
}
const writeJson=createJsonWriter();

export {writeJson};
