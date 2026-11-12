/** Q2：真实 CLI 面对数万个本机证据文件时，默认输出仍可被 16MiB 缓冲读取。 */
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {spawn,spawnSync} from 'node:child_process';
import {resolve,join,relative,isAbsolute} from 'node:path';
const {restoreInputSet}=await import(new URL('./run-p13-integ.mjs',import.meta.url));

const out=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p16-q2/output-selftest');
assert.ok(/^G:[\\/]/i.test(out));
await mkdir(out,{recursive:true});
const root=await mkdtemp(join(out,'case-')),runner=resolve(process.env.MOMO_QA_OUTPUT_RUNNER??'scripts/run-p13-integ.mjs');
const env={...process.env,TEMP:root,TMP:root,TMPDIR:root,MOMO_QA_SPEED:'full',MOMO_QA_JOBS:'10',MOMO_QA_BROWSER_JOBS:'6',MOMO_QA_PORT:process.env.MOMO_QA_PORT??'1960',MOMO_QA_PORT_END:process.env.MOMO_QA_PORT_END??String(Number(process.env.MOMO_QA_PORT??'1960')+39),MOMO_QA_DIST:join(root,'work/dist'),MOMO_QA_CACHE:join(root,'work/cache'),MOMO_QA_EVIDENCE:join(root,'work/evidence'),MOMO_QA_RESULTS_CACHE:join(root,'work/state/results.json')};
const report={counts:[1000,80000],measurements:[],checks:[]};
const save=()=>writeFile(join(out,'output-results.json'),JSON.stringify(report,null,2));
const put=(file,text)=>writeFile(join(root,file),text);
async function cli(args,{parse=true,expectedCode=0}={}){
 const started=Date.now(),child=spawn(process.execPath,[runner,...args],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']}),chunks=[];
 let bytes=0,stderr='';
 child.stdout.on('data',chunk=>{bytes+=chunk.length;chunks.push(chunk);});
 child.stderr.on('data',chunk=>{stderr+=chunk;});
 const code=await new Promise((done,reject)=>{child.once('error',reject);child.once('close',done);});
 if(code!==expectedCode)await writeFile(join(out,'cli-failure.json'),JSON.stringify({args,code,bytes,stderr,stdout:Buffer.concat(chunks).toString().slice(0,6000)},null,2));
 assert.equal(code,expectedCode,stderr||Buffer.concat(chunks).toString().slice(0,2000));
 return {bytes,elapsedMs:Date.now()-started,...(parse?{value:JSON.parse(Buffer.concat(chunks).toString())}:{})};
}
async function grow(from,to){
 const roots=['docs/qa/synthetic','work/build-cache/parts-fixtures/synthetic'];
 for(const dir of roots)await mkdir(join(root,dir),{recursive:true});
 let next=from;
 await Promise.all(Array.from({length:32},async()=>{while(next<to){const i=next++;await put(roots[i%2]+'/'+String(i).padStart(5,'0')+'-'+('evidence-'.repeat(10))+'.json','{}');}}));
}
try{
 for(const dir of ['scripts/qa','src','work/state'])await mkdir(join(root,dir),{recursive:true});
 await put('package.json','{"type":"module"}');
 await put('src/entry.ts','export const value=1;');
 for(let i=0;i<6;i++)await put('scripts/test-parts-output-'+i+'.mjs',"import {build} from 'esbuild';await build({entryPoints:['src/entry.ts'],bundle:true,write:false});");
 let smallPlan;
 for(const [index,count]of report.counts.entries()){
  await grow(index?report.counts[index-1]:0,count);
  const compact=await cli(['--list']),verbose=await cli(['--list','--verbose']);
  const estimate=await cli(['--estimate']);
  report.measurements.push({files:count,listBytes:compact.bytes,fullPlanBytes:verbose.bytes,estimateBytes:estimate.bytes,listMs:compact.elapsedMs});
  if(!index)smallPlan=verbose.value;
  else{
   await save();
   // 与旧驱动完全相同的缓冲上限；不通过调大 maxBuffer 规避问题。
   const buffered=spawnSync(process.execPath,[runner,'--list'],{cwd:root,env,encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});
   report.buffered={status:buffered.status,error:buffered.error?.code,bytes:Buffer.byteLength(buffered.stdout??'')};
   await save();
   assert.equal(buffered.status,0,buffered.error?.message??buffered.stderr);
   // 保留旧输入分项，让 explain-cache 必须解释全部新增证据，而非只有 legacy 提示。
   await put('work/state/results.json',JSON.stringify({schemaVersion:2,fingerprintEvidence:smallPlan.fingerprintEvidence,tests:Object.fromEntries(smallPlan.tests.map(t=>[t.script,{status:'passed',exitCode:0,fingerprint:t.fingerprint,fingerprintParts:t.fingerprintParts}]))}));
   const explain=await cli(['--explain-cache']),fullExplain=await cli(['--explain-cache','--verbose']);
   report.explain={compactBytes:explain.bytes,fullBytes:fullExplain.bytes};
   await save();
   const bundle=await cli(['--bundle-check',...Array.from({length:6},(_,i)=>'test-parts-output-'+i+'.mjs')],{parse:false});
   const bundleReport=JSON.parse(await readFile(join(root,'work/evidence/bundle-check/summary.json'),'utf8'));
   report.bundle={stdoutBytes:bundle.bytes,reportBytes:(await readFile(join(root,'work/evidence/bundle-check/summary.json'))).length,passed:bundleReport.passed};
   assert.deepEqual(compact.value.tests.map(t=>t.script),smallPlan.tests.map(t=>t.script));
   assert.equal(compact.value.speed,'full');
   assert.deepEqual(compact.value.concurrency,{jobs:10,browserJobs:6});
   assert.equal(compact.value.port,Number(env.MOMO_QA_PORT));assert.equal(compact.value.portEnd,Number(env.MOMO_QA_PORT_END));
   assert.equal(compact.value.fingerprintEvidence,undefined);
   assert.equal(compact.value.tests[0].fingerprintParts,undefined);
   for(const fixture of Object.values(compact.value.fixtureSets))assert.equal(fixture.files,undefined);
   assert.equal(Object.values(verbose.value.fixtureSets).reduce((n,f)=>n+f.files.length,0),count);
   assert.ok(Object.keys(verbose.value.fingerprintEvidence).length>0);
   for(const row of compact.value.tests)assert.ok(restoreInputSet(compact.value.inputSets,row.inputs.fileSet).includes('src/entry.ts'),'保留驱动自测使用的源码依赖');
   for(const flag of ['--dry-run','--inputs']){
    const listed=await cli([flag]);
    assert.deepEqual(listed.value.tests,compact.value.tests);
    assert.ok(listed.bytes<128*1024,flag+' 不得输出夹具条目');
    const full=await cli([flag,'--verbose']);
    assert.deepEqual(full.value.fixtureSets,verbose.value.fixtureSets,flag+' 显式保留完整输入清单');
   }
   const changes=explain.value.tests.flatMap(t=>t.changes).filter(c=>c.component.startsWith('fixtures:'));
   assert.ok(changes.length>0);
   for(const change of changes){assert.equal(change.fileCount,39500);assert.equal(change.files.length,10);assert.equal(change.omittedFiles,39490);}
   for(const change of fullExplain.value.tests.flatMap(t=>t.changes).filter(c=>c.component.startsWith('fixtures:')))assert.equal(change.files.length,39500);
   assert.ok(explain.bytes<128*1024,'缓存解释默认只给差异摘要和有限路径样例');
   assert.ok(fullExplain.bytes>16*1024*1024,'完整缓存差异确实超过旧缓冲上限');
   assert.equal(bundleReport.exitCode,0);assert.equal(bundleReport.passed,6);
   assert.ok(bundle.bytes<16*1024,'预检 stdout 不展开报告输入清单');
  }
  await save();
  console.log(JSON.stringify(report.measurements.at(-1)));
 }
 const [small,large]=report.measurements;
 assert.ok(large.fullPlanBytes>small.fullPlanBytes*20,'完整计划随证据数量增长，确保不是空夹具复现');
 assert.ok(large.fullPlanBytes>16*1024*1024,'旧版直接序列化计划足以复现缓冲溢出');
 assert.ok(large.listBytes<128*1024);
 assert.ok(Math.abs(large.listBytes-small.listBytes)<4096,'默认计划体积不随夹具条目线性增长');
 assert.equal(large.estimateBytes,small.estimateBytes,'估算不展开夹具或指纹证据');
 await put('scripts/test-parts-output-0.mjs',`import {build} from 'esbuild';await build({stdin:{contents:"import 'bad';",resolveDir:process.cwd()},bundle:true,write:false,plugins:[{name:'q2-long-error',setup(b){b.onResolve({filter:/^bad$/},()=>{throw Error('长编译错误：'+'x'.repeat(50000));});}}]});`);
 const bad=await cli(['--bundle-check','test-parts-output-0.mjs'],{parse:false,expectedCode:1});
 const badReport=JSON.parse(await readFile(join(root,'work/evidence/bundle-check/summary.json'),'utf8'));
 report.errorOutput={expectedExitCode:1,stdoutBytes:bad.bytes,fullErrorChars:badReport.results[0].errors[0].error.length};
 assert.equal(badReport.exitCode,1);assert.ok(bad.bytes<4096);assert.ok(report.errorOutput.fullErrorChars>=50000,'完整编译错误仍保存在报告中');
 report.checks=['真实 CLI/80000 个夹具和证据文件','16MiB 缓冲原样保留','默认全速、路径、端口、源码依赖保留','list/dry-run/inputs 紧凑与 verbose 完整内容','缓存差异总数、有限样例与完整 verbose','估算体积稳定','预检摘要与完整报告分离','长编译错误保持非零码、stdout 有界、报告完整'];
 report.passed=true;await save();console.log(JSON.stringify(report));
}finally{
 const rel=relative(out,root);
 assert.ok(rel&&!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..\\')&&!rel.startsWith('../'),'仅清理本测试创建的临时目录');
 await rm(root,{recursive:true,force:true});
}
