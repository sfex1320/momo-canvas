/** P19：真实缓存读写与短合成项目，不执行产品回归。 */
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile,stat,readdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import * as runner from './run-p13-integ.mjs';

const out=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p19-integcache/cache-size-selftest');
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??out);
await mkdir(out,{recursive:true});await mkdir(evidence,{recursive:true});
const root=await mkdtemp(join(out,'case-'));
for(const dir of ['src','scripts','work'])await mkdir(join(root,dir),{recursive:true});
await writeFile(join(root,'package.json'),'{"type":"module"}');
await writeFile(join(root,'src/a.ts'),'export const value=1;');
const names=['test-a.mjs','test-b.mjs'];
for(const name of names)await writeFile(join(root,'scripts',name),"import '../src/a.ts';");
const port=Number(process.env.MOMO_QA_PORT??1510);
assert.ok(Number.isInteger(port)&&port>0&&port<=65535,'接受驱动分配的合法端口');
const env={...process.env,TEMP:out,TMP:out,TMPDIR:out,MOMO_QA_CACHE:join(root,'work/cache'),MOMO_QA_EVIDENCE:join(root,'work/evidence'),MOMO_QA_DIST:join(root,'work/dist'),MOMO_QA_RESULTS_CACHE:join(root,'work/results.json'),MOMO_QA_PORT:String(port),MOMO_QA_PORT_END:process.env.MOMO_QA_PORT_END??String(Math.min(65535,port+19))};
const plan=()=>runner.createPlan({root,env,args:['--skip-build'],tests:names,fixtureRoots:[]});
assert.equal((await runner.runPlan(await plan(),{env,verifyWorkspace:false})).failed,0);
// 通过正式读取器还原完整依赖，再造旧版本的完整说明，不依赖磁盘共享表布局。
const legacy=await runner.readResultsCache(env.MOMO_QA_RESULTS_CACHE);
delete legacy.dependencyFiles;
const files=Array.from({length:123},(_,i)=>({path:'scripts/变化-'+String(i).padStart(3,'0')+'.mjs',change:i<41?'added':i<81?'removed':i<121?'changed':'modified'}));
const decision={hit:false,reasons:['输入指纹变化'],changes:[{component:'files',reason:'指纹分项变化',files},{component:'environment:CI',reason:'指纹分项变化'},{component:'directories',reason:'指纹分项变化',files:files.slice(0,20)},{component:'empty',reason:'指纹分项变化',files:[]}]};
for(const row of Object.values(legacy.tests))row.cacheDecision=structuredClone(decision);
legacy.tests['test-duplicate.mjs']={...legacy.tests[names[0]],script:'test-duplicate.mjs'};
const legacyText=JSON.stringify(legacy,null,2);
await writeFile(env.MOMO_QA_RESULTS_CACHE,legacyText);
// 编译耗时是观测指标，不属于缓存命中语义；其余所有字段仍完整严格比较。
const cacheMeaning=({compilation,...value})=>value;
const before=await runner.explainCache(await plan(),{env});
assert.deepEqual(before.tests.map(t=>t.hit),[true,true],'旧完整说明不影响原有命中');
const warm=await runner.runPlan(await plan(),{env,verifyWorkspace:false});
assert.equal(warm.cached,2,'读旧缓存不能改变命中判断');
let text=await readFile(env.MOMO_QA_RESULTS_CACHE,'utf8'),packed=JSON.parse(text);
const savedDecision=packed.tests[names[0]].cacheDecision;
assert.equal(savedDecision.changes[0].files.length,20,'持久化说明必须限制为前20条，不能再次写回完整变化清单');
assert.deepEqual(savedDecision.changes[0].files,files.slice(0,20));
assert.deepEqual(savedDecision.changes[0].counts,{added:41,removed:40,changed:40,modified:2});
assert.equal(savedDecision.changes[0].fileCount,123);assert.equal(savedDecision.changes[0].truncated,true);
assert.equal(savedDecision.changes[2].truncated,false,'恰好20条不能标记截断');
assert.equal(savedDecision.changes[3].truncated,false,'空变化列表不能标记截断');
assert.deepEqual(savedDecision.reasons,decision.reasons);assert.equal(savedDecision.hit,decision.hit);
assert.deepEqual(savedDecision.changes[1],decision.changes[1],'没有路径列表的分项保持原样');
assert.deepEqual(warm.results[0].cacheDecision,savedDecision,'summary也不能带回旧的完整说明');
assert.equal(text,JSON.stringify(packed),'结果缓存必须为紧凑JSON');
assert.ok(text.length<legacyText.length/2,'读旧缓存后写回须明显缩小');
assert.equal(packed.tests[names[0]].runtimeDependencies.files,undefined);
assert.equal(packed.tests[names[0]].runtimeDependencies.filesRef,packed.tests['test-duplicate.mjs'].runtimeDependencies.filesRef,'相同依赖列表只保存一份');
assert.deepEqual(cacheMeaning(await runner.explainCache(await plan(),{env})),cacheMeaning(before),'压缩前后的命中解释逐项一致');
const expanded=await runner.readResultsCache(env.MOMO_QA_RESULTS_CACHE);
for(const name of Object.keys(legacy.tests)){
 assert.deepEqual(expanded.tests[name].runtimeDependencies,legacy.tests[name].runtimeDependencies,'依赖数组必须无损还原');
 assert.deepEqual(expanded.tests[name].fingerprintParts,legacy.tests[name].fingerprintParts);
 assert.equal(expanded.tests[name].fingerprint,legacy.tests[name].fingerprint);
}
assert.deepEqual(runner.compactResultsCache(packed),packed,'重复压缩不得丢掉原计数或引用');

// explain 必须实时比较当前文件，不能使用已截断的历史说明。
await writeFile(join(root,'src/a.ts'),'export const value=2;');
const changed=await runner.explainCache(await plan(),{env});
assert.deepEqual(changed.tests.map(t=>t.hit),[false,false]);
for(const row of changed.tests)assert.deepEqual(row.changes.find(c=>c.component==='files').files,[{path:'src/a.ts',change:'changed',hashKind:'compiled',reason:'编译后变了 → 重跑'}]);
await writeFile(env.MOMO_QA_RESULTS_CACHE,legacyText);
assert.deepEqual(cacheMeaning(await runner.explainCache(await plan(),{env})),cacheMeaning(changed),'旧、新格式对同一变化的完整路径解释必须一致');
await runner.writeResultsCache(env.MOMO_QA_RESULTS_CACHE,legacy);
packed=JSON.parse(await readFile(env.MOMO_QA_RESULTS_CACHE,'utf8'));
const badRef=packed.tests[names[0]].runtimeDependencies.filesRef;
delete packed.dependencyFiles[badRef];await writeFile(env.MOMO_QA_RESULTS_CACHE,JSON.stringify(packed));
assert.equal((await plan()).tests[0].inputs.mode,'conservative','缺失共享引用不能误判命中');
packed=runner.compactResultsCache(legacy);packed.fileRecords[packed.dependencyFiles[badRef][0]][2]='0'.repeat(64);
await writeFile(env.MOMO_QA_RESULTS_CACHE,JSON.stringify(packed));
assert.equal((await plan()).tests[0].inputs.mode,'conservative','被改坏的共享列表必须失去精确复用资格');

// 容量按JSON实际转义字符计算；边界拒绝发生在创建临时文件之前。
const target=join(root,'work/limited.json'),old='{"old":"保留"}';
await writeFile(target,old);
const value={schemaVersion:2,tests:{sample:{text:'中文\n"\\\u0000\ud800😀',omitted:undefined,number:NaN,array:[undefined,Infinity]}}};
const compactText=JSON.stringify(runner.compactResultsCache(value)),errors=[];
const rejected=await runner.writeResultsCache(target,value,{maxCharacters:compactText.length-1,onError:message=>errors.push(message)});
assert.equal(rejected.written,false);assert.match(errors.join('\n'),/缓存.*安全上限/);assert.match(errors.join('\n'),/保留旧缓存/);
assert.equal(await readFile(target,'utf8'),old,'超限不能覆盖旧文件');
assert.ok(!(await readdir(join(root,'work'))).some(name=>name.startsWith('limited.json.')&&name.endsWith('.tmp')));
assert.equal((await runner.writeResultsCache(target,value,{maxCharacters:compactText.length})).written,true,'安全上限允许等长写入');
assert.equal(await readFile(target,'utf8'),compactText);
await writeFile(env.MOMO_QA_RESULTS_CACHE,legacyText);
const previous=await readFile(env.MOMO_QA_RESULTS_CACHE,'utf8');
const limited=await runner.runPlan(await plan(),{env,verifyWorkspace:false,resultsCacheMaxCharacters:100});
assert.equal(limited.exitCode,0,'缓存超限不能让实际通过的回归崩溃');
assert.equal(limited.passed,2);assert.match(limited.cacheWriteError,/安全上限/);
assert.equal(limited.cacheWrite.rerunCount,2);assert.match(limited.cacheWriteError,/本次结果未进缓存，下次将重跑 2 项/);
assert.equal(await readFile(env.MOMO_QA_RESULTS_CACHE,'utf8'),previous);
const summaryText=await readFile(join(env.MOMO_QA_EVIDENCE,'summary.json'),'utf8'),summary=JSON.parse(summaryText);
assert.equal(summary.exitCode,0);assert.equal(summary.results.length,2);assert.match(summary.cacheWriteError,/保留旧缓存/);
assert.equal(summary.cacheWrite.rerunCount,2);assert.deepEqual([...summary.cacheWrite.uncachedTests].sort(),names,'未缓存名单严格包含两项，完成顺序由并发调度决定');
assert.ok(summaryText.includes('\n  '),'人读summary仍保留缩进');
assert.equal((await stat(env.MOMO_QA_RESULTS_CACHE)).size,Buffer.byteLength(previous));
// 旧大记录逐项被新记录替换后可能恢复写入，最终状态不能沿用早先的错误。
const recovering=JSON.parse(legacyText),recoveryLimit=JSON.stringify(runner.compactResultsCache(recovering)).length+6000;
for(const name of names)recovering.tests[name].obsoleteDiagnostic='x'.repeat(recoveryLimit);
await writeFile(env.MOMO_QA_RESULTS_CACHE,JSON.stringify(recovering));
const recoveryPlan=await runner.createPlan({root,env,args:['--skip-build'],tests:names,fixtureRoots:[],overrides:Object.fromEntries(names.map(name=>[name,{alwaysRun:true,lane:'serial'}]))});
const recovered=await runner.runPlan(recoveryPlan,{env,verifyWorkspace:false,resultsCacheMaxCharacters:recoveryLimit});
assert.equal(recovered.exitCode,0);assert.equal(recovered.cacheWriteError,undefined,'缓存恢复写入后须清除过期错误');
assert.equal(JSON.parse(await readFile(join(env.MOMO_QA_EVIDENCE,'summary.json'),'utf8')).cacheWriteError,undefined);
for(const name of names)assert.equal(JSON.parse(await readFile(env.MOMO_QA_RESULTS_CACHE,'utf8')).tests[name].obsoleteDiagnostic,undefined);
const report={passed:true,root,checks:['变化计数/前20条/截断边界','旧缓存命中不变/自动精简','共享依赖无损还原/坏引用保守回退','实时解释完整路径一致','紧凑JSON/字符转义容量边界','超限保留旧文件且summary正常输出','恢复写入后清除过期错误'],legacyBytes:Buffer.byteLength(legacyText),compactBytes:Buffer.byteLength(text)};
await writeFile(join(evidence,'cache-size-results.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report));

// 显式指定才读大副本；常规回归只运行上面的短合成验收。
const largeFile=process.argv.find(arg=>arg.startsWith('--large-cache='))?.slice('--large-cache='.length);
if(largeFile){
 const input=resolve(largeFile),output=join(out,'results-compacted.json');
 assert.ok(input.startsWith(process.cwd()+'\\')||input.startsWith(process.cwd()+'/'),'大缓存副本必须在本工作区');
 assert.notEqual(input,output,'只读原始副本');
 const started=Date.now(),original=await runner.readResultsCache(input),beforeStat=await stat(input);
 const converted=await runner.writeResultsCache(output,original);assert.equal(converted.written,true);
 const restored=await runner.readResultsCache(output);
 assert.deepEqual(restored.tests,original.tests,'真实副本的全部记录、完整依赖与分项指纹须无损还原');
 const largeEnv={...process.env,TEMP:out,TMP:out,TMPDIR:out,MOMO_QA_CACHE:join(out,'large-plan'),MOMO_QA_EVIDENCE:join(out,'large-plan'),MOMO_QA_DIST:join(out,'large-plan/dist'),MOMO_QA_RESULTS_CACHE:input};
 const samePlan=await runner.createPlan({env:largeEnv,args:['--explain-cache']});
 const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
 const decisions=async()=>{
  const result=await runner.explainCache(samePlan,{env:largeEnv});
  return {hits:result.hits,misses:result.misses,tests:result.tests.map(row=>({script:row.script,hit:row.hit,reasons:row.reasons,condition:row.condition,changesSha256:digest(row.changes),fileChanges:row.changes.reduce((n,c)=>n+(c.files?.length??0),0)}))};
 };
 const oldDecisions=await decisions();samePlan.resultsFile=output;const newDecisions=await decisions();
 assert.deepEqual(newDecisions,oldDecisions,'同一个plan的旧/新缓存，命中及每一条实时文件差异必须一致');
 const afterStat=await stat(input);
 assert.equal(afterStat.size,beforeStat.size);assert.equal(afterStat.mtimeMs,beforeStat.mtimeMs,'原始大缓存副本保持只读');
 const measured={passed:true,input,output,beforeBytes:beforeStat.size,afterBytes:(await stat(output)).size,characters:converted.characters,records:Object.keys(original.tests).length,elapsedMs:Date.now()-started,...newDecisions};
 await writeFile(join(evidence,'large-cache-results.json'),JSON.stringify(measured,null,2));
 console.log(JSON.stringify({...measured,tests:measured.tests.length}));
}
