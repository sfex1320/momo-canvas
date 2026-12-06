/** 共享存储必须无损；超限清理只淘汰确定过期的内容，不能误删其他测试。 */
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile,readdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {compactResultsCache,readResultsCache,writeResultsCache} from './run-p13-integ.mjs';

const out=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/stk4-cache/storage-unit');
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??out);
await mkdir(out,{recursive:true});await mkdir(evidence,{recursive:true});
const root=await mkdtemp(join(out,'case-')),target=join(root,'results.json');
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64);
const reasons=['文件曾被目录枚举，按原始字节计算','测试入口、驱动或配置固定使用原始哈希','仅按模块加载，使用编译产物','未知原因\n引号"\\😀'];
const common=Array.from({length:100},(_,index)=>({path:'src/共享目录/模块-'+index+'.ts',sha256:a,rawSha256:index%3?b:a,hashKind:index%3?'compiled':'raw',hashReason:reasons[index%reasons.length],access:index%2?'module':'data',sources:index%2?['node-load','esbuild']:['fs']}));
common.push({path:'src/旧记录.ts',sha256:null},{path:'src/省略原始哈希.ts',sha256:c,hashKind:'raw',hashReason:'显式读取源码',access:'data',sources:[]});
// 相同 path+哈希也可能有不同访问方式、来源、原因、原始哈希及扩展字段，不能合并丢失。
common.push(...[...common.slice(0,1),{...common[0],access:'module'},{...common[0],sources:['fs','fs-directory']},{...common[0],hashReason:'另一原因'},{...common[0],rawSha256:b},{...common[0],extension:{future:true}}]);
const tests={},fingerprintEvidence={};
for(let index=0;index<40;index++){
 const files=structuredClone([...common,{path:'scripts/test-'+index+'.mjs',sha256:c}]);
 const entries=Object.fromEntries(files.map(row=>[row.path,row.sha256]));
 entries['metadata:夹具/带数组.json']=[true,index%2,null,'引号"\\\n'];
 const ref=hash(entries);fingerprintEvidence[ref]=entries;
 tests['test-'+index+'.mjs']={script:'test-'+index+'.mjs',status:'passed',fingerprint:hash(index),runtimeDependencies:{schemaVersion:3,mode:'runtime',files,directories:[]},fingerprintParts:{files:{hash:ref,entriesRef:ref}}};
}
const original={schemaVersion:2,node:process.version,tests,fingerprintEvidence},snapshot=structuredClone(original);
const packed=compactResultsCache(original),beforeBytes=Buffer.byteLength(JSON.stringify(original)),afterBytes=Buffer.byteLength(JSON.stringify(packed));
assert.ok(afterBytes<beforeBytes/4,'同文件记录跨清单共享后体积必须低于原来的四分之一，实际 '+afterBytes+'/'+beforeBytes);
assert.deepEqual(original,snapshot,'压缩不能修改调用方数据');
await writeResultsCache(target,original);
const restored=await readResultsCache(target);
assert.deepEqual(restored.tests,original.tests,'所有记录字段、顺序、重复项及原始哈希存在性须逐项无损还原');
assert.deepEqual(restored.fingerprintEvidence,original.fingerprintEvidence,'指纹证据的标量、数组与路径全部还原');
assert.deepEqual(compactResultsCache(JSON.parse(await readFile(target,'utf8'))),packed,'重复压缩须幂等');

// 合法编号被替换或重复也属于损坏，不能只拒绝越界编号。
const evidenceRef=original.tests['test-0.mjs'].fingerprintParts.files.entriesRef;
const corrupt=structuredClone(packed);
corrupt.fingerprintEvidence[evidenceRef][0]=corrupt.fingerprintEvidence[evidenceRef][1];
await writeFile(target,JSON.stringify(corrupt));
assert.equal((await readResultsCache(target)).tests['test-0.mjs'].cacheable,false,'证据索引损坏必须失去复用资格');
for(const damage of [
 value=>{value.dependencyFiles[Object.keys(value.dependencyFiles)[0]][0]=-1;},
 value=>{value.fileRecords[0][0]=value.fileMetadata.length;},
]){
 const broken=structuredClone(packed);damage(broken);await writeFile(target,JSON.stringify(broken));
 assert.equal((await readResultsCache(target)).tests['test-0.mjs'].runtimeDependencies.files,undefined,'文件或模板坏编号不能伪装成完整依赖');
}
for(const damage of [value=>{delete value.fileRecords;},value=>{value.storageFormat='future-format';}]){
 const broken=structuredClone(packed);damage(broken);await writeFile(target,JSON.stringify(broken));
 assert.equal(await readResultsCache(target),undefined,'缺共享表或未知存储格式按冷缓存读取');
}

// 旧完整数组、旧共享清单、其他 schema、坏 JSON 均不得导致读取崩溃。
await writeFile(target,JSON.stringify(original));assert.deepEqual((await readResultsCache(target)).tests,original.tests);
const files=common,ref=hash(files),legacy={schemaVersion:2,tests:{old:{runtimeDependencies:{schemaVersion:3,filesRef:ref}}},dependencyFiles:{[ref]:files}};
await writeFile(target,JSON.stringify(legacy));assert.deepEqual((await readResultsCache(target)).tests.old.runtimeDependencies.files,files);
for(const value of [{schemaVersion:1,tests:{old:{status:'passed'}}},{schemaVersion:999,tests:{}},'{bad-json']){
 await writeFile(target,typeof value==='string'?value:JSON.stringify(value));await readResultsCache(target);
}
assert.equal(await readResultsCache(join(root,'missing.json')),undefined);

// 相邻容量门分别证明：不存在测试先删，仍存在但未选择的测试保留，旧分片随后删除。
const row=(script,size)=>({script,status:'passed',fingerprint:hash(script),text:'x'.repeat(size)});
const current='test-live.mjs#shard-1-of-2',other='test-other.mjs',removed='test-gone.mjs',stale='test-live.mjs#shard-1-of-3';
const source={schemaVersion:2,tests:{[removed]:row(removed,5000),[stale]:row(stale,3000),[current]:row(current,100),[other]:row(other,100)},fingerprintEvidence:{orphan:{'旧指纹':'不再被引用'}}};
const noGone={...source,tests:{[stale]:source.tests[stale],[current]:source.tests[current],[other]:source.tests[other]}};
const noStale={...source,tests:{[current]:source.tests[current],[other]:source.tests[other]}};
const size=value=>JSON.stringify(compactResultsCache(value)).length;
const options={existingTests:new Set(['test-live.mjs',other]),currentTests:new Set([current]),rerunTests:[current],onError:()=>{}};
const cleaned=await writeResultsCache(target,source,{...options,maxCharacters:size(noGone)});
assert.equal(cleaned.written,true);let value=await readResultsCache(target);
assert.deepEqual(Object.keys(value.tests),[stale,current,other],'删除不存在测试后够用就停止，不额外淘汰其他记录');
assert.equal(cleaned.pruned.missingTests,1);
const reshaped=await writeResultsCache(target,source,{...options,maxCharacters:size(noStale)});
assert.equal(reshaped.written,true);value=await readResultsCache(target);
assert.deepEqual(Object.keys(value.tests),[current,other],'只删同测试过时的分片，保护当前和未选择的有效测试');
assert.equal(reshaped.pruned.obsoleteShards,1);
const failedName='test-old-failed.mjs',withFailure={...noStale,tests:{...noStale.tests,[failedName]:{...row(failedName,4000),status:'failed'}}};
const withoutFailure=await writeResultsCache(target,withFailure,{...options,existingTests:new Set([...options.existingTests,failedName]),maxCharacters:size(noStale)});
assert.equal(withoutFailure.written,true);assert.equal(withoutFailure.pruned.unusableResults,1,'前两级清理仍不够才丢弃旧的不可复用结果');
assert.deepEqual(Object.keys((await readResultsCache(target)).tests),[current,other]);
const old=await readFile(target,'utf8'),errors=[];
const failed=await writeResultsCache(target,source,{...options,maxCharacters:10,onError:message=>errors.push(message)});
assert.equal(failed.written,false);assert.equal(failed.rerunCount,1);
assert.match(errors.join('\n'),/本次结果未进缓存，下次将重跑 1 项/);
assert.equal(await readFile(target,'utf8'),old,'仍超限必须原样保留旧缓存');
assert.deepEqual((await readdir(root)).filter(name=>name.endsWith('.tmp')),[],'拒写不遗留临时文件');
const report={passed:true,beforeBytes,afterBytes,checks:['跨清单文件/证据去重','完整往返/不修改输入/幂等','各种原始哈希/原因/扩展字段','旧格式与错误读取','超限先删不存在测试再删旧分片','保护本轮与未选择的有效缓存','拒写保留旧文件并提示重跑数量']};
await writeFile(join(evidence,'cache-storage-results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
