/** 不执行产品回归，验证驱动本身的路径、依赖、分组与非零码分类。 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {resolve,join} from 'node:path';
const {restoreInputSet}=await import(new URL('./run-p13-integ.mjs',import.meta.url));
import {dependencies,orderTests,classifyExit,nativeGroups,classifyContinuous,historicalFailures,continuousKnownFailures,testExecutionPolicy,runWithTimingRetry,testOverrides} from './qa/p13-integ-policy.mjs';
assert.equal(Object.keys(historicalFailures).filter(n=>n!=='test-run-task-coverage.mjs').length,0);assert.equal(continuousKnownFailures.length,6);
const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p13-integ-driver');
const env={...process.env,MOMO_QA_CACHE:join(cache,'config-cache'),MOMO_QA_EVIDENCE:join(cache,'config-evidence'),MOMO_QA_DIST:join(cache,'config-dist'),MOMO_QA_BASELINE_REF:'38cbc0a6de3cd379e12c9cc4d1cf4e0502fcbe4c',MOMO_QA_PORT:process.env.MOMO_QA_PORT??'1510'};
function list(e){const r=spawnSync(process.execPath,['scripts/run-p13-integ.mjs','--normal','--list-structure'],{env:e,encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);}
const plan=list(env);assert.equal(plan.cache,env.MOMO_QA_CACHE);assert.equal(plan.evidence,env.MOMO_QA_EVIDENCE);assert.equal(plan.dist,env.MOMO_QA_DIST);assert.equal(plan.baseline,env.MOMO_QA_BASELINE_REF);assert.equal(plan.port,Number(env.MOMO_QA_PORT));
const defaults={...env};for(const key of ['MOMO_QA_CACHE','MOMO_QA_EVIDENCE','MOMO_QA_DIST','MOMO_QA_BASELINE_REF'])delete defaults[key];const p=list(defaults);assert.equal(p.cache,resolve('work/build-cache/p13-integ'));assert.equal(p.evidence,p.cache);assert.equal(p.dist,join(p.cache,'dist'));
function listed(plan,script){
 const rows=plan.tests.filter(t=>t.baseScript===script||t.script===script||t.script.startsWith(script+'#shard-')),shards=testOverrides[script]?.shards;
 if(shards){
  const count=typeof shards==='number'?shards:shards[plan.speed];
  assert.deepEqual(rows.map(t=>t.script),Array.from({length:count},(_,i)=>script+'#shard-'+(i+1)+'-of-'+count),script+' 的分片不得漏测、重复或保留原名');
 }else assert.deepEqual(rows.map(t=>t.script),[script],script+' 不得漏测或重复');
 return rows;
}
for(const [script,options]of Object.entries(testOverrides))if(options.shards)listed(plan,script);
for(const [name,deps]of Object.entries(dependencies))for(const dep of deps){
 const consumers=listed(plan,name).map(t=>plan.tests.indexOf(t)),producers=listed(plan,dep).map(t=>plan.tests.indexOf(t));
 assert.ok(Math.max(...producers)<Math.min(...consumers),dep+' 的全部分片必须先于 '+name);
 const subset=orderTests([name]);assert.ok(subset.indexOf(dep)<subset.indexOf(name));
}
for(const pixel of listed(plan,'test-parts-pixel-worker.mjs')){assert.equal(pixel.lane,'browser','依赖采集钩子不得使普通 Vite 测试误入原生独占队');assert.ok(!restoreInputSet(plan.inputSets,pixel.inputs.fileSet).some(f=>f.startsWith('src-tauri/')),'纯浏览器测试不得因采集钩子附加 Rust 输入');}
for(const driver of listed(plan,'test-p13-integ-driver.mjs')){assert.equal(driver.lane,'cpu','策略说明中的工具名不得让驱动自测误入原生独占队');assert.ok(!restoreInputSet(plan.inputSets,driver.inputs.fileSet).some(f=>f.startsWith('src-tauri/')));}
for(const name of ['test-vector-continuous-gradient','test-vector-continuous-gradient-real','test-vector-gradient-narrow-band','test-vector-gradient-cache','test-vector-optimize-visual-scan','test-vector-optimize-visible-blocks','test-vector-vguard-rollback','test-vector-structure-optimize-fallback','test-vector-structure-optimize-fallback-ui','test-vector-structure-optimize-alpha-real','test-vector-structure-optimize-ui','test-parts-text-quality','test-parts-text-quality-runtime','test-parts-text-color-real'])listed(plan,name+'.mjs');
for(const [script,group]of Object.entries(nativeGroups)){
 if(plan.excluded[script]){assert.ok(plan.exclusionDetails[script].reason);assert.ok(!plan.tests.some(t=>t.baseScript===script),'逐项排除的真实环境测试不得进入离线队列');}
 else for(const row of listed(plan,script))assert.equal(row.group,group);
}
const guardedScript='test-vector-continuous-gradient-real.mjs',guardedShard=listed(plan,guardedScript)[0];
for(const tests of [plan.tests.filter(t=>t!==guardedShard),[...plan.tests,guardedShard],[...plan.tests,{...guardedShard,script:guardedScript}]])assert.throws(()=>listed({...plan,tests},guardedScript),assert.AssertionError,'漏片、重复片或原名不得通过清单检查');
assert.throws(()=>listed({...plan,tests:plan.tests.filter(t=>t.script!=='test-vector-continuous-gradient.mjs')},'test-vector-continuous-gradient.mjs'),assert.AssertionError,'未分片测试漏测也必须拒绝');
const classifySample={'test-parts-mask.mjs':{reason:'样例',signature:'ENOENT[\\s\\S]*notext-p02\\.png'}};assert.equal(classifyExit('test-parts-mask.mjs',{code:1},'ENOENT notext-p02.png',classifySample),'expected-failure');assert.equal(classifyExit('test-parts-mask.mjs',{code:0},'',classifySample),'passed');assert.equal(classifyExit('test-parts-mask.mjs',{code:1},'AssertionError: 产品回归',classifySample),'failed');assert.equal(classifyExit('test-parts-mask.mjs',{code:124,timedOut:true},'ENOENT notext-p02.png',classifySample),'failed');assert.equal(classifyExit('any',{code:null,notRun:'缺环境'},''),'not-run');assert.equal(classifyExit('any',{code:1},'ENOENT'),'failed');
const bad=spawnSync(process.execPath,['scripts/run-p13-integ.mjs','--normal','--list-structure'],{env:{...env,MOMO_QA_CACHE:'C:/outside'},encoding:'utf8',windowsHide:true});assert.equal(bad.status,1);assert.match(bad.stderr,/当前 G 盘工作区/);
const known=[{group:'qihang/2',gates:['mae']}],matrix={rows:['qihang','frame','vertical','newyear','arch'].flatMap(name=>['auto',2,4,8].map(colorCount=>({name,colorCount,gates:{mae:name!=='qihang'||colorCount!==2}}))),failures:['qihang/2: mae'],exits:['qihang','frame','vertical','newyear','arch'].map(name=>({name,exitCode:name==='qihang'?1:0}))};
assert.equal(classifyContinuous(matrix,'',{code:1},known).status,'expected-failure');assert.equal(classifyContinuous(matrix,'TypeError: 子进程异常',{code:1},known).status,'failed');assert.equal(classifyContinuous({...matrix,rows:matrix.rows.slice(1)},'',{code:1},known).status,'failed');assert.equal(classifyContinuous({...matrix,failures:[...matrix.failures,'frame/4: svg']},'',{code:1},known).status,'failed');assert.equal(classifyContinuous(matrix,'',{code:124,timedOut:true},known).status,'failed');
console.log('驱动配置、生产依赖、W14/W16/W17/W18清单、真实环境分组与严格失败分类：通过');

assert.equal(testExecutionPolicy('test-vector-structured-refit.mjs').timeoutMs,600000);
assert.ok(testExecutionPolicy('test-vector-structured-stage-cache.mjs').timeoutMs>=2700000,'约 2000 秒的阶段缓存检查应留足余量');
for(const script of ['test-vector-optimize-visual-scan.mjs','test-vector-continuous-gradient-real.mjs','test-vector-structured-stage-cache.mjs','test-vector-structured-stage-cache-limit.mjs'])for(const row of listed(plan,script))assert.notEqual(row.lane,'serial','只有耗时长或导入只读基线不得独占：'+row.script);
for(const script of ['test-parts-core-perf-runtime.mjs','test-vector-structured-stage-cache-bench.mjs','test-vector-reference-redraw-budget.mjs'])for(const row of listed(plan,script))assert.equal(row.lane,'serial','真实计时检查必须保留独占：'+row.script);
assert.equal(testExecutionPolicy('test-vector-optimize-visual-scan.mjs').timeoutMs,3600000,'32组大图实测超过30分钟，驱动须覆盖完整扫描');
const sensitive='test-vector-reference-redraw-budget.mjs';assert.equal(testExecutionPolicy(sensitive).timingSensitive,true);
for(const exits of [[1,0],[1,1],[0]]){
 let calls=0,retries=0;
 const actual=await runWithTimingRetry(sensitive,async()=>{const code=exits[calls++],child=spawnSync(process.execPath,['-e','process.exit('+code+')'],{windowsHide:true});return {code:child.status};},()=>{retries++;});
 assert.equal(actual.code,exits.at(-1));assert.equal(calls,exits.length);assert.equal(retries,exits.length-1);assert.deepEqual(actual.timingAttempts.map(r=>r.code),exits);assert.equal(actual.passedAfterRetry,exits.length===2&&exits[1]===0);
}
let normalCalls=0;const normal=await runWithTimingRetry('normal.mjs',async()=>{normalCalls++;return {code:1};});assert.equal(normalCalls,1);assert.equal(normal.code,1);assert.equal(normal.timingAttempts,undefined);
console.log('W21：新扫描已列入驱动，refit 600秒，计时敏感首次成功/重试成功/连续失败均保留真实结果');
