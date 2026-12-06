/** 将回归交给独立监视进程，前台只等待启动就绪，不持有驱动的终端句柄。 */
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {closeSync,copyFileSync,existsSync,mkdirSync,openSync,readFileSync,renameSync,rmdirSync,statSync,unlinkSync,writeFileSync,writeSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const self=fileURLToPath(import.meta.url),root=fileURLToPath(new URL('../../',import.meta.url));
const usage=`用法：node scripts/qa/run-integ-detached.mjs <输出目录> [驱动参数…]
后台执行 scripts/run-p13-integ.mjs；启动就绪后打印监视 PID、日志及记录路径。
输出包含 regression.log、launcher.json，以及存在时复制的 summary.json。
仅测试用：--driver <脚本>、--summary <摘要路径>、--lock <锁路径>；
锁路径也可由 MOMO_QA_DETACHED_LOCK 覆盖。-- 后的参数全部原样交给驱动。`;
const now=()=>new Date().toISOString();
const message=error=>error instanceof Error?error.message:String(error);
function alive(pid){
 if(!Number.isSafeInteger(pid)||pid<=0)return false;
 try{process.kill(pid,0);return true;}catch(error){return error.code!=='ESRCH'&&error.code!=='EINVAL';}
}
function environment(){
 const env={...process.env},fallback=join(root,'work/build-cache/tmp');let needsFallback=false;
 // 三个变量逐项继承，已有的 G 盘临时目录及其他环境变量都不改。
 for(const key of ['TEMP','TMP','TMPDIR'])if(!/^G:[\\/]/i.test(env[key]??'')){env[key]=fallback;needsFallback=true;}
 if(needsFallback)mkdirSync(fallback,{recursive:true});
 return env;
}
function options(raw){
 if(!raw.length||raw[0].startsWith('-'))throw Error('缺少输出目录。\n'+usage);
 const outputDir=resolve(raw[0]),config={root,outputDir,driver:join(root,'scripts/run-p13-integ.mjs'),summarySource:join(root,'work/build-cache/p13-integ/summary.json'),lockFile:resolve(process.env.MOMO_QA_DETACHED_LOCK??join(root,'work/build-cache/p13-integ/.detached.lock')),driverArgs:[],requestedArgs:raw,requestedAt:now(),launcherPid:process.pid};
 for(let index=1;index<raw.length;index++){
  const arg=raw[index];if(arg==='--'){config.driverArgs.push(...raw.slice(index+1));break;}
  const match=/^--(driver|summary|lock)(?:=(.*))?$/.exec(arg);
  if(!match){config.driverArgs.push(arg);continue;}
  const value=match[2]??raw[++index];if(!value||value.startsWith('--'))throw Error('--'+match[1]+' 缺少路径');
  config[{driver:'driver',summary:'summarySource',lock:'lockFile'}[match[1]]]=resolve(value);
 }
 config.logFile=join(outputDir,'regression.log');config.launcherFile=join(outputDir,'launcher.json');config.summaryFile=join(outputDir,'summary.json');
 return config;
}
function readLock(file){
 try{
  const raw=readFileSync(file,'utf8');let value;
  try{value=JSON.parse(raw);}catch{}
  if(typeof value==='number')value={pid:value,monitorPid:value};
  return {value,mtimeMs:statSync(file).mtimeMs};
 }catch(error){if(error.code==='ENOENT')return null;throw error;}
}
function requireDeadLock(lock,file){
 if(!lock)return;
 const owner=lock.value,monitorPid=owner?.monitorPid??owner?.pid;
 if(alive(monitorPid)||alive(owner?.driverPid))throw Error('已有后台回归正在运行，锁：'+file+'，监视 PID：'+(monitorPid??'未知'));
 // 新文件可能尚未写完；不能将另一个启动器刚创建的空锁误判为死锁。
 if((!Number.isSafeInteger(monitorPid)||monitorPid<=0)&&Date.now()-lock.mtimeMs<10000)throw Error('后台回归锁正在写入或格式不完整，请稍后检查：'+file);
}
function acquireLock(file,owner){
 mkdirSync(dirname(file),{recursive:true});
 const create=()=>writeFileSync(file,JSON.stringify(owner)+'\n',{flag:'wx'});
 try{create();return;}catch(error){if(error.code!=='EEXIST')throw error;}
 requireDeadLock(readLock(file),file);
 // 只序列化死锁回收；新锁仍用 wx 原子创建，竞争失败者绝不覆盖它。
 const reclaim=file+'.reclaim';
 try{mkdirSync(reclaim);}catch(error){if(error.code==='EEXIST')throw Error('另一启动器正在回收遗留锁，请稍后检查：'+reclaim);throw error;}
 try{
  const stale=readLock(file);requireDeadLock(stale,file);
  if(stale)unlinkSync(file);
  try{create();}catch(error){if(error.code==='EEXIST')throw Error('另一启动器已取得后台回归锁：'+file);throw error;}
 }finally{
  // 不递归清理；异常的非空回收目录保留供核查，不删除其他任务的内容。
  try{rmdirSync(reclaim);}catch(error){if(error.code!=='ENOENT')process.stderr.write('无法清除回收标记：'+message(error)+'\n');}
 }
}
function ownsLock(file,owner){return readLock(file)?.value?.token===owner.token;}
function releaseLock(file,owner){
 if(!ownsLock(file,owner))return false;
 unlinkSync(file);return true;
}
async function saveState(config,state){
 const pending=config.launcherFile+'.'+process.pid+'.tmp';
 writeFileSync(pending,JSON.stringify(state,null,2)+'\n');
 const deadline=Date.now()+2000;
 for(;;){
  try{renameSync(pending,config.launcherFile);return;}
  catch(error){
   // Windows 读取或扫描目标文件时可能短暂拒绝替换；保留原子写入并有界等待。
   if(process.platform!=='win32'||!['EPERM','EACCES','EBUSY'].includes(error.code)||Date.now()>=deadline)throw error;
   await new Promise(done=>setTimeout(done,25));
  }
 }
}
function notify(value){
 if(!process.connected)return;
 try{process.send(value,()=>{if(process.connected)process.disconnect();});}catch{if(process.connected)process.disconnect();}
}
function samePath(left,right){return process.platform==='win32'?left.toLowerCase()===right.toLowerCase():left===right;}
async function monitor(config){
 const owner={schemaVersion:1,pid:process.pid,monitorPid:process.pid,driverPid:null,token:randomUUID(),startedAt:now()};
 const state={schemaVersion:1,...config,node:process.execPath,command:[process.execPath,config.driver,...config.driverArgs],startedAt:owner.startedAt,endedAt:null,monitorPid:process.pid,driverPid:null,exitCode:null,signal:null,status:'starting',summaryCopied:false,tempEnvironment:Object.fromEntries(['TEMP','TMP','TMPDIR'].map(key=>[key,process.env[key]]))};
 let locked=false,outputReady=false,logFd,driver,completion,result={exitCode:1,signal:null},startupError,ready=false;
 const forward=signal=>{try{driver?.kill(signal);}catch(error){if(logFd!==undefined)writeSync(logFd,'监视器转发信号失败：'+message(error)+'\n');}};
 const onInt=()=>forward('SIGINT'),onTerm=()=>forward('SIGTERM');
 try{
  acquireLock(config.lockFile,owner);locked=true;
  mkdirSync(config.outputDir,{recursive:true});outputReady=true;
  logFd=openSync(config.logFile,'w');
  if(!samePath(config.summarySource,config.summaryFile))try{unlinkSync(config.summaryFile);}catch(error){if(error.code!=='ENOENT')throw error;}
  await saveState(config,state);
  driver=spawn(process.execPath,[config.driver,...config.driverArgs],{cwd:config.root,env:process.env,windowsHide:true,stdio:['ignore',logFd,logFd]});
  completion=new Promise(done=>{
   driver.once('error',error=>done({exitCode:1,signal:null,error:message(error)}));
   driver.once('close',(exitCode,signal)=>done({exitCode,signal}));
  });
  await new Promise((done,reject)=>{driver.once('spawn',done);driver.once('error',reject);});
  state.driverPid=owner.driverPid=driver.pid;
  if(ownsLock(config.lockFile,owner))writeFileSync(config.lockFile,JSON.stringify(owner)+'\n');
  state.status='running';await saveState(config,state);
  process.on('SIGINT',onInt);process.on('SIGTERM',onTerm);
  ready=true;notify({ok:true,monitorPid:process.pid,driverPid:driver.pid});
  result=await completion;
 }catch(error){
  startupError=message(error);state.error=startupError;
  // 已经生成驱动但尚未就绪时，先等待假启动收尾，再释放自己持有的锁。
  if(driver?.pid){try{driver.kill();}catch{}result=await completion;}else result={exitCode:1,signal:null};
 }finally{
  process.off('SIGINT',onInt);process.off('SIGTERM',onTerm);
  state.endedAt=now();state.exitCode=result.exitCode;state.signal=result.signal;state.status=startupError?'failed':'exited';
  if(result.error)state.error=result.error;
  const diagnostics=[];if(startupError)diagnostics.push('启动失败：'+startupError);
  if(outputReady){
   try{
    if(samePath(config.summarySource,config.summaryFile))state.summaryCopied=existsSync(config.summarySource);
    else{copyFileSync(config.summarySource,config.summaryFile);state.summaryCopied=true;}
   }catch(error){if(error.code!=='ENOENT'){state.summaryError=message(error);diagnostics.push('摘要复制失败：'+state.summaryError);}}
  }
  if(outputReady)try{await saveState(config,state);}catch(error){diagnostics.push('结束记录写入失败：'+message(error));}
  if(logFd!==undefined){
   try{for(const line of diagnostics)writeSync(logFd,'\n'+line+'\n');writeSync(logFd,'\nexit='+(state.signal??state.exitCode)+'\n');}finally{closeSync(logFd);}
  }
  // 锁消失就是完成屏障：摘要、结束记录和日志尾行均已写完，旧监视器不再写入。
  if(locked)try{releaseLock(config.lockFile,owner);}catch(error){process.stderr.write('锁清理失败：'+message(error)+'\n');}
  if(!ready)notify({ok:false,error:startupError??'监视器未能启动驱动'});
 }
 process.exitCode=state.exitCode??1;
}
async function launch(config){
 const child=spawn(process.execPath,[self,'--monitor',JSON.stringify(config)],{cwd:config.root,env:environment(),detached:true,windowsHide:true,stdio:['ignore','ignore','ignore','ipc']});
 child.unref();
 await new Promise((done,reject)=>{
  let settled=false;
  const finish=error=>{
   if(settled)return;settled=true;clearTimeout(timer);
   child.off('error',onError);child.off('exit',onExit);child.off('message',onMessage);
   if(child.connected)child.disconnect();child.unref();
   error?reject(error):done();
  };
  const onError=error=>finish(error),onExit=(code,signal)=>finish(Error('监视器在启动确认前退出：'+(signal??code)));
  const onMessage=value=>finish(value?.ok?null:Error(value?.error??'监视器启动失败'));
  // 超时只报告未知状态，不终止可能已在运行的独立监视器。
  const timer=setTimeout(()=>finish(Error('启动确认超时，请检查监视 PID '+child.pid+' 及 '+config.logFile)),10000);
  child.once('error',onError);child.once('exit',onExit);child.once('message',onMessage);
 });
 console.log('monitorPid='+child.pid+'\nlog='+config.logFile+'\nlauncher='+config.launcherFile);
}

try{
 const raw=process.argv.slice(2);
 if(raw[0]==='--monitor')await monitor(JSON.parse(raw[1]));
 else if(raw[0]==='--help'||raw[0]==='-h')console.log(usage);
 else await launch(options(raw));
}catch(error){console.error('无法启动后台回归：'+message(error));process.exitCode=1;}
