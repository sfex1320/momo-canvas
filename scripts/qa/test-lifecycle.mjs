/** 测试专用生命周期：只清理本进程实际启动且仍持有句柄的子树。 */
import {ChildProcess,spawnSync} from 'node:child_process';
import {appendFileSync,mkdirSync,readdirSync,readFileSync} from 'node:fs';
import {basename,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createServer as createViteServer} from './p13-integ-vite.mjs';

const key=Symbol.for('momo.qa.testLifecycle');
const state=globalThis[key]??={children:new Set(),routeErrors:[],fatal:false};
const preload='--import='+import.meta.url;
const message=error=>error?.stack??String(error);
function record(value){
 const dir=process.env.MOMO_QA_PROCESS_LOG;
 if(!dir)return;
 try{mkdirSync(dir,{recursive:true});appendFileSync(resolve(dir,process.pid+'.jsonl'),JSON.stringify({time:new Date().toISOString(),ownerPid:process.pid,...value})+'\n');}catch(error){console.error('进程清理记录写入失败：'+error.message);}
}
function killOwned(child){
 // ChildProcess 的存活句柄和 exit 状态均来自 spawn 本身，不凭名称或过期 PID 清进程。
 if(!child.pid||!child._handle||child.exitCode!==null||child.signalCode!==null)return;
 // esbuild 主动 unref，关闭本次拥有的输入管道即可让服务自行退出；其他 unref 子项照常清理。
 if(child._handle.hasRef?.()===false&&/^esbuild(?:\.exe)?$/i.test(basename(child.spawnfile??''))&&child.spawnargs.some(a=>a.startsWith('--service='))){child.stdin?.destroy();return;}
 const result=process.platform==='win32'?spawnSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,encoding:'utf8',timeout:4000}):{status:child.kill('SIGTERM')?0:1};
 record({event:'cleanup',pid:child.pid,command:child.spawnargs,status:result.status,error:result.error?.message});
 if(result.error||result.status!==0)console.error('本测试子树清理失败：'+JSON.stringify({pid:child.pid,command:child.spawnargs,status:result.status,error:result.error?.message,stderr:result.stderr}));
}
if(!state.installed){
 state.installed=true;
 const original=ChildProcess.prototype.spawn;
 ChildProcess.prototype.spawn=function(options){
  if(/^node(?:js)?(?:\.exe)?$/i.test(basename(options.file))){
   const pairs=options.envPairs??[],index=pairs.findIndex(s=>s.toUpperCase().startsWith('NODE_OPTIONS='));
   const existing=index<0?'':pairs[index].slice(pairs[index].indexOf('=')+1);
   if(!existing.includes(preload)){const value='NODE_OPTIONS='+[existing,preload].filter(Boolean).join(' ');if(index<0)pairs.push(value);else pairs[index]=value;}
   options={...options,envPairs:pairs};
  }
  const result=original.call(this,options);state.children.add(this);
  record({event:'spawn',pid:this.pid,command:this.spawnargs});
  this.once('exit',(code,signal)=>{record({event:'child-exit',pid:this.pid,code,signal});state.children.delete(this);});
  this.once('error',()=>{if(!this.pid)state.children.delete(this);});
  return result;
 };
 process.on('exit',code=>{for(const child of state.children)killOwned(child);record({event:'exit',code});});
 process.on('beforeExit',()=>{if(state.routeErrors.length)process.exitCode=1;});
}

async function bounded(action,label,ms=4000){
 let timer;
 try{return await Promise.race([Promise.resolve().then(action),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' 关闭超过 '+ms+'ms')),ms);})]);}
 finally{clearTimeout(timer);}
}

/** 将事件回调拒绝转换为可见失败，并打断主线等待，使其进入原有 finally。 */
export function guardPageRoutes(page){
 if(page.__momoGuardedRoutes)return page;
 page.__momoGuardedRoutes=true;const route=page.route.bind(page);
 page.route=(pattern,handler,...rest)=>route(pattern,async(request,...args)=>{
  try{return await handler(request,...args);}
  catch(error){
   state.routeErrors.push(error);process.exitCode=1;
   console.error('路由检查失败：'+String(pattern)+'\n'+message(error));
   await request.abort('failed').catch(()=>{});
   const context=page.context?.()??page,owner=context.browser?.()??context;
   await bounded(()=>owner.close(),'路由失败浏览器').catch(e=>console.error(message(e)));
  }
 },...rest);
 return page;
}

/** 兜住路由之外的进程级异常；正常路径仍由测试自己的 finally 保存结果。 */
export function installBrowserCleanup({browser,server}={}){
 const shutdown=async()=>{
  for(const [name,get] of [['浏览器',browser],['服务器',server]]){
   try{const value=get?.();if(value?.close)await bounded(()=>value.close(),name);}catch(error){console.error(name+'清理失败：'+message(error));}
  }
 };
 const fatal=error=>{
  console.error('测试进程异常：'+message(error));process.exitCode=1;
  if(state.fatal)return;state.fatal=true;
  void shutdown().finally(()=>process.exit(1));
 };
 process.on('unhandledRejection',fatal);process.on('uncaughtException',fatal);
 return shutdown;
}

/** Vite 自身会销毁连接；这里补充明确的连接记录和关闭时限。 */
export async function createServer(options){
 return protectViteServer(await createViteServer({configLoader:'runner',...options}));
}
export function protectViteServer(server){
 const sockets=new Set(),watcher=server.watcher,add=watcher.add;
 let stopping=false;
 // Vite 先关 watcher 再等待转换。迟到 addWatchFile 会使 Chokidar.closed 重新变成 false。
 watcher.add=function(...paths){
  if(stopping){record({event:'late-watch-rejected',paths});console.error('Vite 关闭中拒绝迟到文件监听：'+JSON.stringify(paths));return this;}
  return add.apply(this,paths);
 };
 server.httpServer?.on('connection',socket=>{sockets.add(socket);socket.once('close',()=>sockets.delete(socket));});
 const close=server.close.bind(server);let closing;
 server.close=()=>closing??=(async()=>{
  stopping=true;
  for(const socket of sockets)socket.destroy();
  server.httpServer?.closeAllConnections?.();
  await bounded(close,'Vite');
 })();
 return server;
}

/** 只在聚合入口启用后代记录；子 Node 自动继承此预加载，异常退出也会清自己的子树。 */
export function installSuiteLifecycle(){
 const base=process.env.MOMO_QA_EVIDENCE??process.env.MOMO_QA_CACHE??process.env.TEMP;
 if(!base||!/^G:[\\/]/i.test(resolve(base)))throw Error('套件进程记录必须位于 G 盘');
 process.env.MOMO_QA_PROCESS_LOG??=resolve(base,'qa-processes',randomUUID());
 record({event:'start',ppid:process.ppid,command:process.argv});
 installBrowserCleanup();
}

function diagnostics(){
 const handles=process._getActiveHandles().map(h=>({type:h.constructor.name,pid:h.pid,fd:h.fd,hasRef:h.hasRef?.(),localPort:h.localPort,remotePort:h.remotePort,command:h.spawnargs}));
 const children=[...state.children].map(child=>({pid:child.pid,command:child.spawnargs,exitCode:child.exitCode}));
 const dir=process.env.MOMO_QA_PROCESS_LOG,records=[];
 if(dir)try{for(const file of readdirSync(dir))for(const line of readFileSync(resolve(dir,file),'utf8').trim().split('\n'))if(line)records.push(JSON.parse(line));}catch(error){records.push({error:error.message});}
 return {resources:process.getActiveResourcesInfo(),handles,children,processRecords:records};
}

/** 不抢正常自然退出；仅在全部步骤结束后仍存活时输出泄漏证据并以失败码退出。 */
export async function finishSuite(code=process.exitCode??0){
 process.exitCode=code;
 const requestedGrace=Number(process.env.MOMO_QA_SUITE_EXIT_GRACE_MS);
 const grace=Number.isSafeInteger(requestedGrace)&&requestedGrace>0?requestedGrace:10000;
 const schedule=remaining=>{
  // Node 单次计时器不能超过 2^31-1 毫秒，分段避免超大正整数被缩成 1 毫秒。
  const delay=Math.min(remaining,2147483647);
  const timer=setTimeout(async()=>{
   if(remaining>delay){schedule(remaining-delay);return;}
   console.error('聚合套件已完成但 '+grace+' ms 后仍有活动资源，按失败处理（退出码 1）');
   console.error('聚合套件已完成，仍有活动资源：'+JSON.stringify(diagnostics()));
   for(const child of state.children)killOwned(child);
   const force=setTimeout(()=>process.exit(code||1),1000);force.unref();
   await Promise.all([process.stdout,process.stderr].map(stream=>new Promise(done=>stream.write('',done))));
   process.exit(code||1);
  },delay);timer.unref();
 };
 schedule(grace);
}
