/** 后台回归启动器：只运行秒级假驱动，所有锁和产物都在测试证据目录。 */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {access,appendFile,mkdir,mkdtemp,readFile,writeFile,unlink} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const launcher=join(root,'scripts/qa/run-integ-detached.mjs');
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??join(root,'work/build-cache/ux-o/launcher-test'));
assert.match(evidence,/^G:[\\/]/i,'测试证据必须位于 G 盘');
await mkdir(evidence,{recursive:true});
const run=await mkdtemp(join(evidence,'case-'));
const report={startedAt:new Date().toISOString(),run,cases:[],commands:[],status:'running'};
const knownRuns=[];
const exists=async path=>access(path).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;});
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const save=()=>writeFile(join(evidence,'launcher-test-results.json'),JSON.stringify(report,null,2)+'\n');
function alive(pid){try{process.kill(pid,0);return true;}catch(error){return error.code==='EPERM';}}
async function until(label,probe){
 const deadline=Date.now()+15000;
 while(Date.now()<deadline){const result=await probe();if(result)return result;await new Promise(done=>setTimeout(done,25));}
 assert.fail('等待超时：'+label);
}
async function cli(args,extraEnv={}){
 const startedAt=new Date().toISOString();
 const child=spawn(process.execPath,[launcher,...args],{cwd:root,env:{...process.env,...extraEnv},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let stdout='',stderr='';
 child.stdout.on('data',chunk=>{stdout+=chunk;});child.stderr.on('data',chunk=>{stderr+=chunk;});
 // 这里只防止测试死锁；分离验证不以固定毫秒数作为性能门槛。
 const timer=setTimeout(()=>child.kill(),15000);
 let code,signal;
 try{[code,signal]=await new Promise((done,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>done([code,signal]));});}
 finally{clearTimeout(timer);}
 const record={command:[process.execPath,launcher,...args],environmentOverrides:extraEnv,pid:child.pid,startedAt,endedAt:new Date().toISOString(),code,signal,stdout,stderr};
 report.commands.push(record);await appendFile(join(evidence,'launcher-commands.jsonl'),JSON.stringify(record)+'\n');await save();
 return record;
}
async function state(out){const value=await json(join(out,'launcher.json'));knownRuns.push(value);return value;}
async function finished(out,lock){
 const value=await until('监视器写入结束记录',async()=>{const value=await json(join(out,'launcher.json'));return value.endedAt&&value;});
 if(lock)await until('清除本次锁',async()=>!await exists(lock));
 return value;
}
function args(out,driver,summary,lock,driverArgs=[]){return [out,'--driver',driver,'--summary',summary,'--lock',lock,'--',...driverArgs];}

try{
 const driver=join(run,'fake-driver.mjs');
 await writeFile(driver,`import {access,writeFile} from 'node:fs/promises';
const [summary,completed,...args]=process.argv.slice(2);
console.log('stdout 第一行');console.error('stderr 测试行');console.log('stdout 第二行');
await new Promise(done=>setTimeout(done,Number(process.env.MOMO_LAUNCHER_TEST_DELAY??1600)));
if(process.env.MOMO_LAUNCHER_TEST_GATE){while(!await access(process.env.MOMO_LAUNCHER_TEST_GATE).then(()=>true,()=>false))await new Promise(done=>setTimeout(done,10));}
const result={ok:true,args,driverPid:process.pid,completedAt:new Date().toISOString(),env:{TEMP:process.env.TEMP,TMP:process.env.TMP,TMPDIR:process.env.TMPDIR,sentinel:process.env.MOMO_LAUNCHER_TEST_SENTINEL}};
await writeFile(summary,JSON.stringify(result));await writeFile(completed,'done');console.log('stdout 最后一行');process.exitCode=3;
`);
 const out=join(run,'normal'),summary=join(run,'source-summary.json'),completed=join(run,'driver-completed'),lock=join(run,'normal.lock');
 const expectedArgs=['--example=中文','保留 空格'];
 const first=await cli(args(out,driver,summary,lock,[summary,completed,...expectedArgs]),{MOMO_LAUNCHER_TEST_SENTINEL:'原样继承'});
 assert.equal(first.code,0,'后台启动器应成功就绪：'+first.stderr);
 const running=await state(out);
 assert.equal(running.endedAt,null,'启动器退出时驱动仍应处于运行中');
 assert.equal(await exists(completed),false,'驱动完成前启动器就应退出');
 assert.ok(alive(running.monitorPid)&&alive(running.driverPid),'启动器退出后监视器及驱动继续运行');
 assert.match(first.stdout,new RegExp(String(running.monitorPid)));assert.ok(first.stdout.includes(join(out,'regression.log')));
 const ownedLock=await json(lock);assert.equal(ownedLock.monitorPid??ownedLock.pid,running.monitorPid);
 const duplicate=await cli(args(join(run,'duplicate'),driver,summary,lock,[summary,completed]));
 assert.notEqual(duplicate.code,0,'活锁必须拒绝第二次启动');assert.match(duplicate.stderr,/锁|运行|启动/);
 assert.deepEqual(await json(lock),ownedLock,'拒绝第二次启动不能改写原任务锁');
 const done=await finished(out,lock),copied=await json(join(out,'summary.json'));
 const log=await readFile(join(out,'regression.log'),'utf8');
 assert.ok(log.includes('stdout 第一行')&&log.includes('stdout 第二行')&&log.includes('stderr 测试行'));
 assert.ok(log.trimEnd().endsWith('exit=3'),'日志末尾必须记录真实退出码');
 assert.deepEqual(copied,await json(summary));assert.deepEqual(copied.args,expectedArgs);
 assert.deepEqual(copied.env,{TEMP:process.env.TEMP,TMP:process.env.TMP,TMPDIR:process.env.TMPDIR,sentinel:'原样继承'});
 assert.equal(done.exitCode,3);assert.equal(done.signal,null);assert.equal(done.summaryCopied,true);
 for(const key of ['startedAt','endedAt','launcherPid','monitorPid','driverPid','driver','driverArgs','requestedArgs','logFile','lockFile'])assert.ok(done[key],key+' 必须完整记录');
 assert.ok(Date.parse(first.endedAt)<Date.parse(copied.completedAt),'前台退出时间必须早于驱动完成时间');
 report.cases.push({name:'前台退出后后台继续、活锁拒绝、日志与摘要完整',passed:true,output:out});

 // 两个启动器同时回收同一把死锁，也只能有一个驱动成功启动。
 await until('首个监视器退出',()=>!alive(done.monitorPid));
 const raceLock=join(run,'race.lock');await writeFile(raceLock,JSON.stringify({pid:done.monitorPid,monitorPid:done.monitorPid,token:'stale-fixture'}));
 const raceOuts=[join(run,'race-a'),join(run,'race-b')];
 const racers=await Promise.all(raceOuts.map((raceOut,index)=>cli(args(raceOut,driver,join(run,'race-summary-'+index+'.json'),raceLock,[join(run,'race-summary-'+index+'.json'),join(run,'race-completed-'+index)]),{MOMO_LAUNCHER_TEST_DELAY:'1000'})));
 assert.equal(racers.filter(item=>item.code===0).length,1,'竞争回收死锁时只能启动一个监视器');
 assert.equal(racers.filter(item=>item.code!==0).length,1);
 const winner=raceOuts[racers.findIndex(item=>item.code===0)];await state(winner);
 assert.equal((await finished(winner,raceLock)).exitCode,3);
 report.cases.push({name:'遗留死锁及并发启动',passed:true,output:winner});

 // 没有摘要也必须正常收尾；不应复制旧输出或保留锁。
 const noSummaryDriver=join(run,'no-summary.mjs');await writeFile(noSummaryDriver,"console.log('没有摘要');process.exitCode=0;\n");
 const noSummaryOut=join(run,'no-summary'),noSummaryLock=join(run,'no-summary.lock');
 assert.equal((await cli(args(noSummaryOut,noSummaryDriver,join(run,'absent-summary.json'),noSummaryLock))).code,0);
 await state(noSummaryOut);const noSummaryDone=await finished(noSummaryOut,noSummaryLock);
 assert.equal(noSummaryDone.exitCode,0);assert.equal(noSummaryDone.summaryCopied,false);assert.equal(await exists(join(noSummaryOut,'summary.json')),false);
 report.cases.push({name:'摘要缺失正常收尾',passed:true,output:noSummaryOut});

 // 非 G 盘或空的临时目录变量分别回落，不创建或沿用 C 盘路径。
 const fallbackOut=join(run,'fallback-temp'),fallbackLock=join(run,'fallback-temp.lock');
 assert.equal((await cli(args(fallbackOut,noSummaryDriver,join(run,'absent-summary.json'),fallbackLock),{TEMP:'C:/momo-launcher-unused',TMP:'relative-unused',TMPDIR:''})).code,0);
 await state(fallbackOut);const fallbackDone=await finished(fallbackOut,fallbackLock),fallbackTemp=join(root,'work/build-cache/tmp');
 assert.deepEqual(fallbackDone.tempEnvironment,{TEMP:fallbackTemp,TMP:fallbackTemp,TMPDIR:fallbackTemp});
 report.cases.push({name:'非 G 临时目录逐项回落',passed:true,output:fallbackOut});

 // 输出目录不能创建时，启动失败也要释放已经取得的测试锁。
 const badOut=join(run,'output-is-file'),badLock=join(run,'bad-output.lock');await writeFile(badOut,'不是目录');
 assert.notEqual((await cli(args(badOut,noSummaryDriver,join(run,'absent-summary.json'),badLock))).code,0);
 assert.equal(await exists(badLock),false,'启动异常必须清除自己取得的锁');
 report.cases.push({name:'启动异常清锁',passed:true});

 // 模拟锁已被其他任务替换，旧监视器结束时不能删除新所有者的锁。
 const foreignOut=join(run,'foreign-owner'),foreignLock=join(run,'foreign-owner.lock'),gate=join(run,'release-driver');
 const foreignSummary=join(run,'foreign-summary.json');
 assert.equal((await cli(args(foreignOut,driver,foreignSummary,foreignLock,[foreignSummary,join(run,'foreign-completed')]),{MOMO_LAUNCHER_TEST_DELAY:'0',MOMO_LAUNCHER_TEST_GATE:gate})).code,0);
 await state(foreignOut);const foreign={pid:process.pid,monitorPid:process.pid,token:'another-owner'};
 await writeFile(foreignLock,JSON.stringify(foreign));await writeFile(gate,'continue');
 assert.equal((await finished(foreignOut)).exitCode,3);assert.deepEqual(await json(foreignLock),foreign);
 await unlink(foreignLock);
 report.cases.push({name:'只清理自己拥有的锁',passed:true,output:foreignOut});
 report.status='passed';
}catch(error){report.status='failed';report.error=error.stack??String(error);throw error;}
finally{
 // 仅在本测试失败时终止记录中的假驱动，不触碰真实回归或用户进程。
 if(report.status==='failed'){
  for(const item of knownRuns)if(alive(item.driverPid))try{process.kill(item.driverPid);}catch{}
  for(const item of knownRuns)if(alive(item.monitorPid))await until('失败后的测试监视器退出',()=>!alive(item.monitorPid)).catch(()=>{try{process.kill(item.monitorPid);}catch{}});
 }
 report.endedAt=new Date().toISOString();await save();
}
console.log(JSON.stringify({status:report.status,cases:report.cases.length,evidence,run}));
