/** 外围改动不得使业务测试冷跑；核心和本测试策略必须使它失效。 */
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,cp,readFile,writeFile,readdir} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {resolve,join} from 'node:path';

const out=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/stk5-speed/fingerprint-test');
await mkdir(out,{recursive:true});
const root=await mkdtemp(join(out,'project-'));
for(const dir of ['scripts/qa','src'])await mkdir(join(root,dir),{recursive:true});
for(const file of ['run-p13-integ.mjs','ts-resolve.mjs','ts-resolve-hook.mjs'])await cp(resolve('scripts',file),join(root,'scripts',file));
for(const file of await readdir('scripts/qa'))if(file.endsWith('.mjs'))await cp(resolve('scripts/qa',file),join(root,'scripts/qa',file));
const put=(path,text)=>writeFile(join(root,path),text);
await put('package.json','{"type":"module"}');
await put('src/input.mjs','export const value=1;');
for(const name of ['one','two'])await put('scripts/test-cache-'+name+'.mjs',"import assert from 'node:assert/strict';import {value} from '../src/input.mjs';assert.equal(value,1);");
const env={...process.env,TEMP:root,TMP:root,TMPDIR:root,NODE_OPTIONS:'',MOMO_QA_CACHE:join(root,'work/cache'),MOMO_QA_EVIDENCE:join(root,'work/evidence'),MOMO_QA_RESULTS_CACHE:join(root,'work/state/results.json'),MOMO_QA_DIST:join(root,'work/dist'),MOMO_QA_PORT:process.env.MOMO_QA_PORT??'3660',MOMO_QA_PORT_END:process.env.MOMO_QA_PORT_END??String(Number(process.env.MOMO_QA_PORT??'3660')+9),MOMO_QA_JOBS:'1',MOMO_QA_BROWSER_JOBS:'1'};
for(const key of ['MOMO_QA_NO_CACHE','MOMO_QA_RUN_LABEL','MOMO_QA_DURATIONS_FILE'])delete env[key];
async function cli(args){
 const child=spawn(process.execPath,['scripts/run-p13-integ.mjs','--normal','--skip-build',...args],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
 let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
 const code=await new Promise((done,reject)=>{child.once('error',reject);child.once('close',done);});
 assert.equal(code,0,stderr||stdout);return stdout;
}
await cli([]);
const explain=async()=>JSON.parse(await cli(['--explain-cache']));
let report=await explain();assert.equal(report.hits,2,JSON.stringify(report));
const checks=[];
async function edit(path,change,expectedHits,label){
 const original=await readFile(join(root,path),'utf8');
 try{await put(path,change(original));report=await explain();assert.equal(report.hits,expectedHits,label+'：'+JSON.stringify(report));checks.push({label,hits:report.hits,misses:report.misses});return report;}
 finally{await put(path,original);}
}
await edit('scripts/qa/results-cache.mjs',text=>text+'\n// 仅改变存储模块说明\n',2,'缓存存储属于外围');
await edit('scripts/qa/p13-integ-policy.mjs',text=>text.replace('export const testOverrides={',"export const testOverrides={\n 'test-cache-other.mjs':{timeoutMs:123456},"),2,'别的测试的策略');
report=await edit('scripts/qa/p13-integ-policy.mjs',text=>text.replace('export const testOverrides={',"export const testOverrides={\n 'test-cache-one.mjs':{timeoutMs:123456},"),1,'自己的时限策略');
assert.equal(report.tests.find(t=>t.script==='test-cache-one.mjs').hit,false);
assert.equal(report.tests.find(t=>t.script==='test-cache-two.mjs').hit,true);
// 核心测试启动代码是真实生产模块，不能只改一个未被执行器使用的版本号。
const core='scripts/qa/integ-execution.mjs';
await edit(core,text=>text+'\n// 执行核心有变化，保守失效\n',0,'执行核心');
await edit('scripts/qa/integ-execution-policy.mjs',text=>text+'\n// 实际资源规则变化\n',0,'资源上限核心');
for(const path of ['scripts/run-p13-integ.mjs','scripts/qa/integ-report.mjs','scripts/qa/integ-schedule.mjs','scripts/qa/integ-cache-io.mjs'])await edit(path,text=>text+'\n// 外围格式或排序调整\n',2,path);
await edit('src/input.mjs',text=>text.replace('value=1','value=2'),0,'真实间接依赖');
const full=JSON.parse(await cli(['--list','--verbose'])),structure=JSON.parse(await cli(['--list-structure','--verbose']));
const contracts=plan=>plan.tests.map(({script,baseScript,group,lane,timeoutMs,dependencies,shard,audit,redirects,expectedCases,expectedFailure})=>({script,baseScript,group,lane,timeoutMs,dependencies,shard,audit,redirects,expectedCases,expectedFailure}));
assert.equal(structure.fingerprintsComputed,false);
assert.deepEqual(contracts(structure),contracts(full),'免哈希清单必须保留全部执行合同');
// preview 的覆盖合同包括图片、字体、JSON 等原样复制的资源。
await put('scripts/test-enhance-worker.mjs','export {};');
await mkdir(join(root,'work/dist'),{recursive:true});
await put('work/dist/image.png','image one');
const productionFingerprint=async()=>JSON.parse(await cli(['--list','--verbose','--family=enhance'])).tests[0].fingerprint;
const beforeImage=await productionFingerprint();
await put('work/dist/image.png','image two');
assert.notEqual(await productionFingerprint(),beforeImage,'图片等非 JS 产物变化必须失效');
const beforeJson=await productionFingerprint();
await put('work/dist/data.json','{"value":2}');
assert.notEqual(await productionFingerprint(),beforeJson,'新增 JSON 产物也必须失效');
checks.push({label:'清单执行合同等价及完整生产资源指纹',passed:true});
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??out);await mkdir(evidence,{recursive:true});
await writeFile(join(evidence,'driver-fingerprint-results.json'),JSON.stringify({exitCode:0,checks},null,2));
console.log('驱动核心、外围、逐项策略与真实源码失效边界：通过');
