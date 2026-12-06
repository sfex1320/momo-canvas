/** 缓存写入期间完成的并发结果，不能被上一份成功快照清掉待保存标记。 */
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile,realpath} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute} from 'node:path';
import {createPlan,runPlan,readResultsCache,writeResultsCache} from './run-p13-integ.mjs';

const workspace=process.cwd(),taskCache=resolve(workspace,process.env.MOMO_QA_CACHE??'work/build-cache/stk5-speed/cache-persist');
const inside=(root,path)=>{const rel=relative(root,path);return !isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('../')&&!rel.startsWith('..\\');};
assert.ok(/^G:[\\/]/i.test(taskCache)&&inside(workspace,taskCache),'临时项目必须在本工作区的 G 盘任务缓存目录');
await mkdir(taskCache,{recursive:true});
assert.ok(inside(await realpath(workspace),await realpath(taskCache)),'任务缓存不得经链接跳出工作区');
const root=await mkdtemp(join(taskCache,'persist-case-'));
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??join(root,'evidence'));
assert.ok(/^G:[\\/]/i.test(evidence)&&inside(workspace,evidence),'证据必须在当前 G 盘工作区');
await mkdir(evidence,{recursive:true});
assert.ok(inside(await realpath(workspace),await realpath(evidence)),'证据不得经链接跳出工作区');
for(const directory of ['src','scripts','work'])await mkdir(join(root,directory),{recursive:true});
await writeFile(join(root,'package.json'),'{"type":"module"}');
await writeFile(join(root,'src/value.ts'),'export const value=1;');
const names=['test-persist-a.mjs','test-persist-b.mjs'];
await writeFile(join(root,'scripts',names[0]),"import '../src/value.ts';console.log('A 已完成');");
// 等第一份真实缓存落盘后再完成 B，保证 A 的已编码快照确实不包含 B。
// 第二轮已有这份缓存，B 只需短暂延时；两个脚本都由真实驱动等待退出。
await writeFile(join(root,'scripts',names[1]),`import '../src/value.ts';
import {access} from 'node:fs/promises';
const deadline=Date.now()+5000;
while(!await access(process.env.MOMO_QA_RESULTS_CACHE).then(()=>true,()=>false)){
 if(Date.now()>=deadline)throw Error('等待第一份缓存落盘超时');
 await new Promise(done=>setTimeout(done,10));
}
await new Promise(done=>setTimeout(done,200));
console.log('B 已完成');
`);
const port=Number(process.env.MOMO_QA_PORT??1510);
assert.ok(Number.isInteger(port)&&port>0&&port<=65535,'接受驱动分配的合法 MOMO_QA_PORT');
const env={...process.env,TEMP:root,TMP:root,TMPDIR:root,MOMO_QA_CACHE:join(root,'work/cache'),MOMO_QA_EVIDENCE:join(root,'work/evidence'),MOMO_QA_DIST:join(root,'work/dist'),MOMO_QA_RESULTS_CACHE:join(root,'work/results.json'),MOMO_QA_PORT:String(port),MOMO_QA_PORT_END:process.env.MOMO_QA_PORT_END??String(Math.min(65535,port+19)),MOMO_QA_JOBS:'2',MOMO_QA_BROWSER_JOBS:'1',MOMO_QA_SPEED:'normal'};
const plan=()=>createPlan({root,env,args:['--normal','--skip-build'],tests:names,fixtureRoots:[],logicalCores:2});
let first=true;
async function cacheWriter(path,value,options){
 if(!first)return writeResultsCache(path,value,{...options,maxCharacters:50});
 first=false;
 const written=await writeResultsCache(path,value,options),deadline=Date.now()+5000;
 // A 已经落盘，但把返回时机推迟至 B 真正完成入账，复现待保存集合的竞争窗口。
 while(!value.tests[names[1]]){
  if(Date.now()>=deadline)throw Error('等待 B 的实际执行记录超时');
  await new Promise(done=>setTimeout(done,10));
 }
 return written;
}
const terminalErrors=[],originalError=console.error;
let limited;
console.error=(...items)=>{terminalErrors.push(items.map(String).join(' '));originalError(...items);};
try{limited=await runPlan(await plan(),{env,verifyWorkspace:false,cacheWriter});}
finally{console.error=originalError;}
assert.equal(limited.exitCode,0,'缓存拒写不影响两项真实脚本通过');
assert.equal(limited.passed,2);assert.equal(limited.failed,0);assert.equal(limited.cached,0);
assert.equal(limited.cacheWrite.written,false);
assert.equal(limited.cacheWrite.rerunCount,1,'写入期间新完成的 B 仍须计入下次重跑');
assert.deepEqual(limited.cacheWrite.uncachedTests,[names[1]]);
assert.match(limited.cacheWriteError,/本次结果未进缓存，下次将重跑 1 项/);
assert.ok(terminalErrors.some(message=>message.includes('本次结果未进缓存，下次将重跑 1 项')),'终端必须明确报告 B 尚未进入缓存');
const summary=JSON.parse(await readFile(join(env.MOMO_QA_EVIDENCE,'summary.json'),'utf8'));
assert.equal(summary.exitCode,0);assert.equal(summary.passed,2);
assert.equal(summary.cacheWrite.rerunCount,1);assert.deepEqual(summary.cacheWrite.uncachedTests,[names[1]]);
assert.equal(summary.cacheWriteError,limited.cacheWriteError,'终端、返回值与 summary 的拒写状态一致');
const firstSaved=await readResultsCache(env.MOMO_QA_RESULTS_CACHE);
assert.deepEqual(Object.keys(firstSaved.tests),[names[0]],'拒写后磁盘只保留已经原子落盘的 A');
assert.equal(firstSaved.tests[names[0]].status,'passed');

const recovered=await runPlan(await plan(),{env,verifyWorkspace:false});
assert.equal(recovered.exitCode,0);assert.equal(recovered.passed,2);assert.equal(recovered.cached,1);
assert.equal(recovered.results.find(row=>row.script===names[0]).cached,true,'下轮继续命中此前已保存的 A');
assert.equal(recovered.results.find(row=>row.script===names[1]).cached,false,'下轮实际重跑未保存的 B');
assert.equal(recovered.cacheWrite.written,true);assert.equal(recovered.cacheWriteError,undefined);
const finalSaved=await readResultsCache(env.MOMO_QA_RESULTS_CACHE);
assert.deepEqual(Object.keys(finalSaved.tests),names,'恢复写入后磁盘包含两项成功记录');
assert.equal(finalSaved.tests[names[1]].fingerprint,recovered.results.find(row=>row.script===names[1]).fingerprint);
const finalSummary=JSON.parse(await readFile(join(env.MOMO_QA_EVIDENCE,'summary.json'),'utf8'));
assert.equal(finalSummary.cacheWrite.written,true);assert.equal(finalSummary.cacheWriteError,undefined);
const report={passed:true,root,checks:['真实并发脚本均退出并通过','A 写入期间 B 入账仍计为待保存','超限保留磁盘 A 且明确提示重跑 1 项','返回值/终端/summary 一致','恢复后 A 命中且只重跑 B'],limited:{passed:limited.passed,cached:limited.cached,cacheWrite:limited.cacheWrite,cacheWriteError:limited.cacheWriteError,diskTests:Object.keys(firstSaved.tests)},recovered:{passed:recovered.passed,cached:recovered.cached,cacheWrite:recovered.cacheWrite,diskTests:Object.keys(finalSaved.tests)},terminalErrors};
await writeFile(join(evidence,'cache-persist-results.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report));
