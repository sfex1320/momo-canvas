/** 不执行产品回归，验证驱动本身的路径、依赖、分组与非零码分类。 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {dependencies,orderTests,classifyExit,nativeGroups,classifyContinuous,historicalFailures,continuousKnownFailures,testExecutionPolicy,runWithTimingRetry} from './qa/p13-integ-policy.mjs';
assert.equal(Object.keys(historicalFailures).filter(n=>n!=='test-run-task-coverage.mjs').length,11);assert.equal(continuousKnownFailures.length,6);
const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p13-integ-driver');
const env={...process.env,MOMO_QA_CACHE:join(cache,'config-cache'),MOMO_QA_EVIDENCE:join(cache,'config-evidence'),MOMO_QA_DIST:join(cache,'config-dist'),MOMO_QA_BASELINE_REF:'38cbc0a6de3cd379e12c9cc4d1cf4e0502fcbe4c',MOMO_QA_PORT:'1485'};
function list(e){const r=spawnSync(process.execPath,['scripts/run-p13-integ.mjs','--list'],{env:e,encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);}
const plan=list(env);assert.equal(plan.cache,env.MOMO_QA_CACHE);assert.equal(plan.evidence,env.MOMO_QA_EVIDENCE);assert.equal(plan.dist,env.MOMO_QA_DIST);assert.equal(plan.baseline,env.MOMO_QA_BASELINE_REF);assert.equal(plan.port,1485);
const defaults={...env};for(const key of ['MOMO_QA_CACHE','MOMO_QA_EVIDENCE','MOMO_QA_DIST','MOMO_QA_BASELINE_REF'])delete defaults[key];const p=list(defaults);assert.equal(p.cache,resolve('work/build-cache/p13-integ'));assert.equal(p.evidence,p.cache);assert.equal(p.dist,join(p.cache,'dist'));
const names=plan.tests.map(t=>t.script);for(const [name,deps]of Object.entries(dependencies))for(const dep of deps){assert.ok(names.indexOf(dep)>=0&&names.indexOf(dep)<names.indexOf(name),dep+' 必须先于 '+name);const subset=orderTests([name]);assert.ok(subset.indexOf(dep)<subset.indexOf(name));}
for(const name of ['test-vector-continuous-gradient','test-vector-continuous-gradient-real','test-vector-gradient-narrow-band','test-vector-gradient-cache','test-vector-optimize-visual-scan','test-vector-optimize-visible-blocks','test-vector-vguard-rollback','test-vector-structure-optimize-fallback','test-vector-structure-optimize-fallback-ui','test-vector-structure-optimize-alpha-real','test-vector-structure-optimize-ui','test-parts-text-quality','test-parts-text-quality-runtime','test-parts-text-color-real'])assert.ok(names.includes(name+'.mjs'),name+' 不得漏测');
for(const [script,group]of Object.entries(nativeGroups))assert.equal(plan.tests.find(t=>t.script===script)?.group,group);
assert.equal(classifyExit('test-parts-mask.mjs',{code:1},'ENOENT notext-p02.png'),'expected-failure');assert.equal(classifyExit('test-parts-mask.mjs',{code:0},''),'passed');assert.equal(classifyExit('test-parts-mask.mjs',{code:1},'AssertionError: 产品回归'),'failed');assert.equal(classifyExit('test-parts-mask.mjs',{code:124,timedOut:true},'ENOENT notext-p02.png'),'failed');assert.equal(classifyExit('any',{code:null,notRun:'缺环境'},''),'not-run');assert.equal(classifyExit('any',{code:1},'ENOENT'),'failed');
const bad=spawnSync(process.execPath,['scripts/run-p13-integ.mjs','--list'],{env:{...env,MOMO_QA_CACHE:'C:/outside'},encoding:'utf8',windowsHide:true});assert.equal(bad.status,1);assert.match(bad.stderr,/当前 G 盘工作区/);
const known=[{group:'qihang/2',gates:['mae']}],matrix={rows:['qihang','frame','vertical','newyear','arch'].flatMap(name=>['auto',2,4,8].map(colorCount=>({name,colorCount,gates:{mae:name!=='qihang'||colorCount!==2}}))),failures:['qihang/2: mae'],exits:['qihang','frame','vertical','newyear','arch'].map(name=>({name,exitCode:name==='qihang'?1:0}))};
assert.equal(classifyContinuous(matrix,'',{code:1},known).status,'expected-failure');assert.equal(classifyContinuous(matrix,'TypeError: 子进程异常',{code:1},known).status,'failed');assert.equal(classifyContinuous({...matrix,rows:matrix.rows.slice(1)},'',{code:1},known).status,'failed');assert.equal(classifyContinuous({...matrix,failures:[...matrix.failures,'frame/4: svg']},'',{code:1},known).status,'failed');assert.equal(classifyContinuous(matrix,'',{code:124,timedOut:true},known).status,'failed');
console.log('驱动配置、生产依赖、W14/W16/W17/W18清单、真实环境分组与严格失败分类：通过');

assert.equal(testExecutionPolicy('test-vector-structured-refit.mjs').timeoutMs,600000);
assert.equal(testExecutionPolicy('test-vector-optimize-visual-scan.mjs').timeoutMs,3600000,'32组大图实测超过30分钟，驱动须覆盖完整扫描');
const sensitive='test-vector-reference-redraw-budget.mjs';assert.equal(testExecutionPolicy(sensitive).timingSensitive,true);
for(const exits of [[1,0],[1,1],[0]]){
 let calls=0,retries=0;
 const actual=await runWithTimingRetry(sensitive,async()=>{const code=exits[calls++],child=spawnSync(process.execPath,['-e','process.exit('+code+')'],{windowsHide:true});return {code:child.status};},()=>{retries++;});
 assert.equal(actual.code,exits.at(-1));assert.equal(calls,exits.length);assert.equal(retries,exits.length-1);assert.deepEqual(actual.timingAttempts.map(r=>r.code),exits);assert.equal(actual.passedAfterRetry,exits.length===2&&exits[1]===0);
}
let normalCalls=0;const normal=await runWithTimingRetry('normal.mjs',async()=>{normalCalls++;return {code:1};});assert.equal(normalCalls,1);assert.equal(normal.code,1);assert.equal(normal.timingAttempts,undefined);
console.log('W21：新扫描已列入驱动，refit 600秒，计时敏感首次成功/重试成功/连续失败均保留真实结果');
