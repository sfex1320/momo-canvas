/** 回归缓存只压缩磁盘表示；内存仍使用完整依赖记录和逐路径指纹证据。 */
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

export const resultsCacheMaxCharacters=200_000_000;
const format='shared-records-v1',cacheChangeLimit=20;
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const expandedCaches=new WeakSet();
const own=(value,key)=>Object.hasOwn(value??{},key);

export function summarizeCacheDecision(decision){
 if(!decision)return decision;
 return {...decision,changes:decision.changes?.map(change=>{
  if(!Array.isArray(change.files))return change;
  const counts=change.truncated&&change.counts?change.counts:change.files.reduce((all,file)=>{all[file.change]=(all[file.change]??0)+1;return all;},{});
  const fileCount=change.truncated&&Number.isSafeInteger(change.fileCount)?change.fileCount:change.files.length;
  return {...change,counts,fileCount,files:change.files.slice(0,cacheChangeLimit),truncated:fileCount>cacheChangeLimit};
 })};
}

/** 任何坏索引只使相应记录失去复用资格，不把残缺清单当作完整依赖。 */
export function expandResultsCache(value){
 if(value?.schemaVersion!==2)return value;
 if(expandedCaches.has(value))return value;
 let saved=value;
 if(value.storageFormat){
  if(value.storageFormat!==format)return undefined;
  const {storageFormat,fileRecords,fileMetadata,evidenceEntries,evidenceChecksums,...rest}=value;
  if(!Array.isArray(fileRecords)||!Array.isArray(fileMetadata)||!Array.isArray(evidenceEntries))return undefined;
  const decoded=new Map(),bad=Symbol('损坏引用');
  const index=(table,id)=>Number.isSafeInteger(id)&&id>=0&&id<table.length;
  function file(id){
   if(!index(fileRecords,id))return bad;
   if(decoded.has(id))return decoded.get(id);
   const tuple=fileRecords[id],meta=Array.isArray(tuple)&&fileMetadata[tuple[0]];
   if(!index(fileMetadata,tuple?.[0])||!Array.isArray(meta?.keys)||!Array.isArray(meta?.values)||tuple.length<3||tuple.length>4)return bad;
   const row={};let at=0;
   for(const key of meta.keys){
    if(typeof key!=='string'||own(row,key))return bad;
    const item=key==='path'?tuple[1]:key==='sha256'?tuple[2]:key==='rawSha256'?tuple.length===4?tuple[3]:tuple[2]:meta.values[at++];
    Object.defineProperty(row,key,{value:item,enumerable:true,writable:true,configurable:true});
   }
   if(at!==meta.values.length)return bad;
   decoded.set(id,row);return row;
  }
  const dependencyFiles={};
  for(const [ref,ids]of Object.entries(rest.dependencyFiles??{})){
   if(!Array.isArray(ids))continue;
   const rows=[];let valid=true;
   for(const id of ids){const row=file(id);if(row===bad){valid=false;break;}rows.push(row);}
   if(valid)dependencyFiles[ref]=rows;
  }
  const fingerprintEvidence={};
  for(const [ref,ids]of Object.entries(rest.fingerprintEvidence??{})){
   if(!Array.isArray(ids))continue;
   const entries=[];let valid=true;
   for(const id of ids){const pair=evidenceEntries[id];if(!index(evidenceEntries,id)||!Array.isArray(pair)||pair.length!==2||typeof pair[0]!=='string'){valid=false;break;}entries.push(pair);}
   if(valid){
    const restored=Object.fromEntries(entries);
    // entriesRef 的原始哈希可能包含夹具元数据，另存还原内容校验和以拒绝合法编号被换位。
    if(hash(restored)===evidenceChecksums?.[ref])fingerprintEvidence[ref]=restored;
   }
  }
  saved={...rest,dependencyFiles,fingerprintEvidence};
 }
 const verified=new Map(),tests={};
 for(const [name,row]of Object.entries(saved.tests??{})){
  let deps=row.runtimeDependencies;
  if(deps?.filesRef){
   const {filesRef,...rest}=deps;
   if(!verified.has(filesRef)){
    const files=saved.dependencyFiles?.[filesRef];
    verified.set(filesRef,Array.isArray(files)&&hash(files)===filesRef?files:undefined);
   }
   deps={...rest,files:verified.get(filesRef)};
  }
  const badEvidence=value.storageFormat&&Object.values(row.fingerprintParts??{}).some(part=>part.entriesRef&&!own(saved.fingerprintEvidence,part.entriesRef));
  tests[name]={...row,...(deps?{runtimeDependencies:deps}:{}),...(row.cacheDecision?{cacheDecision:summarizeCacheDecision(row.cacheDecision)}:{}),...(badEvidence?{cacheable:false}:{})};
 }
 const result={...saved,tests};expandedCaches.add(result);return result;
}

/** 兼容旧完整数组、旧共享清单；未知格式或损坏 JSON 按冷缓存处理。 */
export async function readResultsCache(path){
 try{return expandResultsCache(JSON.parse(await readFile(path,'utf8')));}catch{return undefined;}
}

/** 文件模板保留字段存在性和顺序；相同原始哈希只用模板中的位置还原。 */
export function compactResultsCache(value){
 if(value?.storageFormat===format)return value;
 const saved=expandResultsCache(value),dependencyFiles={},tests={},references=new Set();
 const fileRecords=[],fileMetadata=[],evidenceEntries=[],metadataIds=new Map(),fileIds=new Map(),entryIds=new Map(),memo=new WeakMap();
 function internFile(row){
  const keys=Object.keys(row),values=[];
  for(const key of keys)if(!['path','sha256','rawSha256'].includes(key))values.push(row[key]);
  const meta={keys,values},metaKey=JSON.stringify(meta);
  let metaId=metadataIds.get(metaKey);
  if(metaId===undefined){metaId=fileMetadata.length;fileMetadata.push(meta);metadataIds.set(metaKey,metaId);}
  const tuple=[metaId,row.path,row.sha256];
  if(own(row,'rawSha256')&&row.rawSha256!==row.sha256)tuple.push(row.rawSha256);
  const key=JSON.stringify(tuple);let id=fileIds.get(key);
  if(id===undefined){id=fileRecords.length;fileRecords.push(tuple);fileIds.set(key,id);}
  return id;
 }
 for(const [name,row]of Object.entries(saved.tests??{})){
  let deps=row.runtimeDependencies;
  if(Array.isArray(deps?.files)){
   const {files,...rest}=deps;
   if(!memo.has(files))memo.set(files,hash(files));
   const filesRef=memo.get(files);
   if(!own(dependencyFiles,filesRef))dependencyFiles[filesRef]=files.map(internFile);
   deps={...rest,filesRef};
  }
  tests[name]={...row,...(deps?{runtimeDependencies:deps}:{})};
  for(const part of Object.values(row.fingerprintParts??{}))if(part.entriesRef)references.add(part.entriesRef);
 }
 const fingerprintEvidence={},evidenceChecksums={};
 for(const ref of references)if(own(saved.fingerprintEvidence,ref)){
  const ids=[];
  for(const [key,value]of Object.entries(saved.fingerprintEvidence[ref])){
   if(!entryIds.has(key))entryIds.set(key,new Map());
   const byValue=entryIds.get(key),serialized=JSON.stringify(value);let id=byValue.get(serialized);
   if(id===undefined){id=evidenceEntries.length;evidenceEntries.push([key,value]);byValue.set(serialized,id);}
   ids.push(id);
  }
  fingerprintEvidence[ref]=ids;evidenceChecksums[ref]=hash(saved.fingerprintEvidence[ref]);
 }
 return {...saved,storageFormat:format,tests,dependencyFiles,fingerprintEvidence,fileRecords,fileMetadata,evidenceEntries,evidenceChecksums};
}

/** 超限才逐级淘汰；筛选后的执行列表仅用于识别旧分片，不用于判定测试已删除。 */
export function pruneResultsCache(value,{stage,existingTests,currentTests=[]}={}){
 const current=new Set(currentTests),existing=existingTests&&new Set(existingTests),bases=new Set([...current].map(name=>name.split('#')[0]));
 let count=0;const tests={};
 for(const [name,row]of Object.entries(value.tests??{})){
  const base=name.split('#')[0];let drop=false;
  if(!current.has(name)&&!['tsc','build'].includes(name)){
   if(stage==='missingTests')drop=!!existing&&!existing.has(base);
   if(stage==='obsoleteShards')drop=name.includes('#shard-')&&bases.has(base);
   if(stage==='unusableResults')drop=row.cacheable===false||row.timedOut||row.notRun||row.status&&!['passed','expected-failure'].includes(row.status);
  }
  if(drop)count++;else tests[name]=row;
 }
 return {value:{...value,tests},count};
}

/** 按 JSON 实际转义数字符；拒写发生在构造整份字符串和创建临时文件之前。 */
export function checkCacheCharacters(value,limit){
 let length=0;
 function add(size){length+=size;if(length>limit)throw Object.assign(Error('估算至少 '+length+' 字符，超过安全上限 '+limit+' 字符'),{code:'MOMO_QA_CACHE_SIZE'});}
 function string(text){
  add(text.length+2);
  for(const match of text.matchAll(/["\\\u0000-\u001f\ud800-\udfff]/g)){
   const code=match[0].charCodeAt(0),index=match.index;
   if(code>=0xd800&&code<=0xdbff&&text.charCodeAt(index+1)>=0xdc00&&text.charCodeAt(index+1)<=0xdfff||code>=0xdc00&&code<=0xdfff&&text.charCodeAt(index-1)>=0xd800&&text.charCodeAt(index-1)<=0xdbff)continue;
   add(code===34||code===92||[8,9,10,12,13].includes(code)?1:5);
  }
 }
 function visit(item){
  if(typeof item==='string'){string(item);return;}
  if(item===null||typeof item!=='object'){add((JSON.stringify(item)??'null').length);return;}
  if(Array.isArray(item)){add(2+Math.max(0,item.length-1));for(const child of item)visit(child);return;}
  add(2);let count=0;
  for(const key of Object.keys(item))if(!['undefined','function','symbol'].includes(typeof item[key])){if(count++)add(1);string(key);add(1);visit(item[key]);}
 }
 visit(value);return length;
}
