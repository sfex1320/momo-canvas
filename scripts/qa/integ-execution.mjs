/** 测试启动、隔离环境、超时与结果判定；本模块全部进入执行指纹。 */
import {mkdir,readFile,unlink} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {spawn} from 'node:child_process';
import {resolve,join,relative,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {sharedServers,historicalFailures,classifyExit,classifyContinuous,runWithTimingRetry} from './p13-integ-policy.mjs';
import {readDependencyReport,dependencySchemaVersion} from './deps-hook.mjs';
import {classifyOutsideFailure,testFile} from './p18-integ-discovery.mjs';
import {classifyContinuousShard,mergeContinuousShards} from './continuous-gradient-shards.mjs';
import {summarizeCacheDecision} from './results-cache.mjs';
import {nextScheduled} from './integ-schedule.mjs';
import {schedulingPhases} from './integ-execution-policy.mjs';
import {slash,hash,local,testDir,within,hookURL,runnerFile,fingerprint,cacheDecision,hashCounts,artifacts,updateInputs,conservativeFiles,sourceFiles,sort} from './integ-inputs.mjs';
function stopChild(child,stream){
 if(child.exitCode!==null||child.signalCode!==null)return Promise.resolve({alreadyExited:true});
 if(process.platform!=='win32')return Promise.resolve({sent:child.kill('SIGKILL')});
 return new Promise(done=>{const killer=spawn('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:['ignore','pipe','pipe']});let message='';
  for(const output of [killer.stdout,killer.stderr])output.on('data',bytes=>{message+=bytes.toString();});
  killer.once('error',error=>done({error:error.message}));killer.once('close',code=>{if(code!==0)stream?.write('\n终止子进程失败，等待其实际退出，不复用结果：'+message+'\n');done({exitCode:code,...(code!==0?{error:message}:{})});});
 });
}
function execute(command,argv,{root,env,stream,timeoutMs}){return new Promise(done=>{
 const child=spawn(command,argv,{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});let timedOut=false,error,termination;
 child.stdout.pipe(stream,{end:false});child.stderr.pipe(stream,{end:false});
 const timer=setTimeout(()=>{timedOut=true;stream.write('\n回归超时，记录为失败，不计作通过。\n');termination=stopChild(child,stream);},timeoutMs);
 child.once('error',e=>{error=e.stack;stream.write(error+'\n');});child.once('close',async(code,signal)=>{clearTimeout(timer);done({code:timedOut?124:code,processExitCode:code,pid:child.pid,signal,timedOut,...(termination?{termination:await termination}:{}),...(error?{error}:{})});});
});}
async function sharedServer(plan,env,stream){
 const module=pathToFileURL(join(plan.root,'scripts/qa/p13-integ-vite.mjs')).href;
 const code=`import {createServer} from ${JSON.stringify(module)};import {observeViteServer} from ${JSON.stringify(hookURL)};const server=observeViteServer(await createServer({configFile:false,root:process.cwd(),esbuild:{jsx:'automatic'},optimizeDeps:{entries:['scripts/qa/quick-elements.html','scripts/qa/parts-p9a.html','scripts/qa/vector-rebuild.html']},server:{host:'::1',hmr:false,open:false},logLevel:'error'}));await server.listen();console.log('MOMO_QA_SERVER_READY');const close=async()=>{await server.close();process.exit(0);};for(const signal of ['SIGINT','SIGTERM'])process.once(signal,close);process.on('message',message=>{if(message==='close')close();});`;
 const child=spawn(process.execPath,['--input-type=module','-e',code],{cwd:plan.root,env,windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});
 const close=()=>new Promise(done=>{if(child.exitCode!==null||child.signalCode!==null)return done();const timer=setTimeout(()=>{stopChild(child,stream);},10000);child.once('close',()=>{clearTimeout(timer);done();});if(child.connected)child.send('close');else stopChild(child,stream);});
 try{await new Promise((done,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('共享 Vite 启动超时')),120000);child.stdout.pipe(stream,{end:false});child.stderr.pipe(stream,{end:false});child.stdout.on('data',data=>{output+=data;if(output.includes('MOMO_QA_SERVER_READY')){clearTimeout(timer);done();}});child.once('error',e=>{clearTimeout(timer);reject(e);});child.once('close',code=>{clearTimeout(timer);reject(Error('共享 Vite 提前退出：'+code));});});return {close,pid:child.pid};}catch(error){await close();throw error;}
}
function testEnvironment(plan,test,env,port){
 const dir=testDir(plan,test.script),runId=randomUUID(),common={...env,TEMP:dir,TMP:dir,TMPDIR:dir,MOMO_P13_INTEG:'1',MOMO_QA_PHASE:'after',MOMO_QA_BASELINE_REF:plan.baseline,MOMO_QA_PORT:String(port),QA_PORT:String(port),MOMO_QA_DIST:plan.dist,MOMO_QA_BUNDLE_REPORT:join(plan.cache,'production-bundle.json'),MOMO_QA_NATIVE_PDF_CACHE:join(plan.cache,'native-pdf'),MOMO_QA_NODE_MODULES:env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',npm_config_cache:join(dir,'npm-cache'),PATH:'C:/Program Files/Git/mingw64/bin;'+env.PATH,MOMO_QA_CACHE:dir,MOMO_QA_EVIDENCE:dir,MOMO_QA_OUT:dir,MOMO_QA_VITE_CACHE:join(dir,'vite'),MOMO_QA_DEPS_OUT:join(dir,'deps-'+runId+'.jsonl'),MOMO_QA_DEPS_ROOT:plan.root,MOMO_QA_DEPS_RUN:runId,MOMO_QA_DEPS_FIXTURES:JSON.stringify(test.inputs.fixtureRoots),NODE_OPTIONS:[env.NODE_OPTIONS,'--import='+hookURL].filter(Boolean).join(' '),VECTOR_REFERENCE_PROJECT:plan.root,VECTOR_STRUCTURE_PROJECT:plan.root,VECTOR_REBUILD_EVIDENCE_DIR:dir,MOMO_QA_COLOR_RESULTS:join(testDir(plan,'test-parts-text-color-real.mjs'),'color-real.json'),MOMO_QA_REAL_CACHE:testDir(plan,'test-vector-structure-optimize-real.mjs'),VECTOR_PROJECTIVE_INTEGRATION_OUT:join(plan.cache,'projective-fixture'),VECTOR_PROJECTIVE_FILE_EVIDENCE:join(plan.cache,'projective-fixture'),VECTOR_PROJECTIVE_UI_OUT:dir};
 if(test.requiresDist)common.MOMO_QA_DEPS_DIST=plan.dist;else delete common.MOMO_QA_DEPS_DIST;
 for(const key of ['MOMO_QA_URL','QA_URL','P13_CONTINUOUS_FIXTURE','P13_CONTINUOUS_CHILD','P13_CONTINUOUS_CASE','P13_CONTINUOUS_COLORS','P13_CONTINUOUS_BASELINE','P13_CONTINUOUS_PREFIX'])delete common[key];
 for(const key of ['VECTOR_GLYPH_EVIDENCE_DIR','VECTOR_PROJECTION_EVIDENCE_DIR','VECTOR_PROJECTIVE_EVIDENCE_DIR','VECTOR_VISIBILITY_EVIDENCE_DIR','VECTOR_REFERENCE_EDITOR_EVIDENCE_DIR','VECTOR_SOURCE_REFERENCE_OUT'])common[key]=dir;
 for(const route of Object.values(test.redirects??{}))for(const [key,value]of Object.entries(route.environment??{}))common[key]=local(plan.root,join(dir,value),key);
 delete common.MOMO_QA_SHARD_INDEX;delete common.MOMO_QA_SHARD_COUNT;
 if(test.shard){common.MOMO_QA_SHARD_INDEX=String(test.shard.index);common.MOMO_QA_SHARD_COUNT=String(test.shard.count);}
 if(test.baseScript==='test-vector-reference-projective-integration.mjs'){common.MOMO_QA_EVIDENCE=join(plan.cache,'projective-fixture');common.MOMO_QA_OUT=common.MOMO_QA_EVIDENCE;}
 if(test.isolateEvidence){common.MOMO_QA_EVIDENCE=join(dir,'runs',runId);common.MOMO_QA_OUT=common.MOMO_QA_EVIDENCE;}
 if(test.script==='test-vector-vguard-snapshot-real.mjs'){common.MOMO_QA_CACHE=testDir(plan,'p13-vguard-snapshot-fixtures.mjs');common.MOMO_QA_OUT=common.MOMO_QA_CACHE;common.MOMO_QA_EVIDENCE=common.MOMO_QA_CACHE;}return common;
}
async function caseResults(dir,test,result,log){
 let bytes;
 try{bytes=await readFile(join(dir,'case-results.json'));}catch(error){if(error.code==='ENOENT'&&!test.shard)return {};return {status:'failed',caseResultsError:error.code==='ENOENT'?'分片缺少 case-results.json':error.message};}
 try{
  const rows=JSON.parse(bytes),ids=new Set();
  if(!Array.isArray(rows)||rows.some(r=>!r||typeof r.case!=='string'||!r.case.trim()||!['passed','failed'].includes(r.status)||r.error!==undefined&&typeof r.error!=='string'||ids.has(r.case)||!ids.add(r.case)))throw Error('case-results.json 必须为唯一 case id、passed/failed 和可选 error 的数组');
  const failed=rows.filter(r=>r.status==='failed'),known=new Set((test.expectedCases??[]).map(r=>r.case));
  const clean=!result.notRun&&!result.timedOut&&!result.signal&&!result.error&&[0,1].includes(result.code)&&!/(?:^|\n)(?:Node\.js v\d|(?:TypeError|ReferenceError|SyntaxError|RangeError):)/.test(log);
  const status=clean&&result.code===0&&!failed.length?'passed':clean&&result.code===1&&failed.length&&failed.every(r=>known.has(r.case))?'expected-failure':'failed';
  return {status,caseResults:rows,caseResultsSha256:hash(bytes)};
 }catch(error){return {status:'failed',caseResultsError:error.message};}
}
export function mergeShards(test,rows){
 rows.sort((a,b)=>a.shard.index-b.shard.index);const cases=rows.flatMap(r=>r.caseResults??[]),duplicates=cases.filter((r,i)=>cases.findIndex(v=>v.case===r.case)!==i).map(r=>r.case);
 const status=duplicates.length||rows.some(r=>!['passed','expected-failure'].includes(r.status))?'failed':rows.some(r=>r.status==='expected-failure')?'expected-failure':'passed';
 const executed=rows.filter(r=>!r.cached),exitCode=rows.every(r=>r.exitCode===0)?status==='failed'?1:0:rows.find(r=>r.exitCode!==0).exitCode??1;
 const merged={script:test.baseScript,group:test.group,status,code:exitCode,exitCode,elapsedMs:executed.length?Math.max(...executed.map(r=>Date.parse(r.time)))-Math.min(...executed.map(r=>Date.parse(r.startedAt))):0,workMs:rows.reduce((n,r)=>n+r.elapsedMs,0),cached:rows.every(r=>r.cached),lane:test.lane,shards:rows.map(r=>r.script),caseResults:cases,fingerprint:hash(JSON.stringify(rows.map(r=>[r.script,r.fingerprint,r.status,r.caseResultsSha256,...(r.continuousResultSha256?[r.continuousResultSha256]:[])]))),...(duplicates.length?{caseResultsError:'分片重复 case id：'+duplicates.join('、')}:{})};
 merged.fingerprintParts={shards:{hash:merged.fingerprint,entries:Object.fromEntries(rows.map(r=>[r.script,r.fingerprint]))}};
 if(test.baseScript==='test-vector-continuous-gradient-real.mjs'){Object.assign(merged,mergeContinuousShards(rows));if(duplicates.length)merged.status='failed';if(merged.status==='failed'&&merged.exitCode===0)merged.code=merged.exitCode=1;}return merged;
}
export async function executeTest(context,test,port,{command,argv,startReady=Promise.resolve(),releaseStart=()=>{}}={}){
  const {plan,env,records,byName,onEvent,recordResult,persist,dependencyInputs,phase}=context;
  const dir=testDir(plan,test.script);await mkdir(dir,{recursive:true});const effective=testEnvironment(plan,test,env,port),dependencyResults=await dependencyInputs(test),inputs=await fingerprint(plan,test,{dependencyResults});let notRun;
  test.fingerprint=inputs.fingerprint;
  if(test.group!=='offline'&&env['MOMO_QA_RUN_'+test.group.toUpperCase()]!=='1')notRun='未启用真实 '+test.group+' 环境（MOMO_QA_RUN_'+test.group.toUpperCase()+'=1）；隔离桩不能代替真实验收';
  if(test.group==='python'&&!notRun){if(!effective.MOMO_QA_PYTHON||!effective.MOMO_POSTER_MODELS)notRun='缺少显式 Python / OCR / LaMa 模型路径';else{local(plan.root,effective.MOMO_QA_PYTHON,'MOMO_QA_PYTHON');local(plan.root,effective.MOMO_POSTER_MODELS,'MOMO_POSTER_MODELS');}}
  const blocked=test.dependencies.find(dep=>byName.get(dep)?.status!=='passed');if(blocked)notRun='前置生产者失败：'+blocked;
  if(test.requiresDist&&byName.get('build')?.status!=='passed')notRun='生产构建未成功，未执行产物验收';
  await mkdir(effective.MOMO_QA_EVIDENCE,{recursive:true});
  const previous=records[test.script],caseFile=join(effective.MOMO_QA_EVIDENCE,'case-results.json');
  const continuousFile=test.shard&&test.baseScript==='test-vector-continuous-gradient-real.mjs'?join(dir,'after-real-results.json'):undefined;
  await startReady;
  const decision=await cacheDecision(plan,test,previous,inputs,{notRun});
  if(decision.hit){
   releaseStart();const row={...previous,cached:true,lane:test.lane,elapsedMs:0,reusedFrom:previous.time,reuseDecision:summarizeCacheDecision(decision),runtimeDependencies:{...previous.runtimeDependencies,files:inputs.files}};records[test.script]={...row,elapsedMs:previous.elapsedMs};recordResult(test,row);console.log('缓存 '+test.script+' '+row.status+' exit='+row.exitCode);await persist();return row;
  }
  const logPath=join(dir,phase+'.log'),stream=createWriteStream(logPath),started=Date.now();let result,server,didStart=false;command??=process.execPath;argv??=[...(test.script.endsWith('.test.ts')?['--import',pathToFileURL(join(dirname(runnerFile),'ts-resolve.mjs')).href,'--experimental-strip-types']:[]),testFile(test.script),...(test.script.includes('#native')?['--native']:[])];const timeoutMs=Number(env.MOMO_QA_TEST_TIMEOUT_MS??test.timeoutMs);
  const startEvent=()=>{if(!didStart){didStart=true;onEvent({type:'start',script:test.script,lane:test.lane,port});}};
  try{
   if(notRun){releaseStart();stream.write('未执行：'+notRun+'\n');result={code:null,notRun};}
   else{
    if(sharedServers.has(test.baseScript??test.script)){startEvent();const opening=sharedServer(plan,effective,stream);releaseStart();server=await opening;}
    const run=async(runEnv=effective)=>{for(const file of [caseFile,continuousFile].filter(Boolean))await unlink(file).catch(error=>{if(error.code!=='ENOENT')throw error;});startEvent();const running=execute(command,argv,{root:plan.root,env:runEnv,stream,timeoutMs});releaseStart();return running;};
    if(test.script==='test-parts-core-perf-runtime.mjs'){const before=await run({...effective,MOMO_QA_PHASE:'before'});result=before.code===0?{...await run(),baseline:before}:{...before,baseline:before};}
    else result=await runWithTimingRetry(test.baseScript??test.script,async attempt=>{const at=Date.now();if(test.timingSensitive)stream.write('\n计时敏感：第 '+attempt+' 次实际执行\n');return {...await run(),elapsedMs:Date.now()-at};},()=>{stream.write('\n计时敏感首次失败，重试一次。\n');console.log('RETRY '+test.script);});
   }
  }catch(error){result={code:1,error:error.stack};stream.write(error.stack+'\n');}
  finally{await server?.close();await new Promise(r=>stream.end(r));if(didStart)onEvent({type:'end',script:test.script,lane:test.lane,port});}
  const log=await readFile(logPath,'utf8'),row={script:test.script,baseScript:test.baseScript,...(test.shard?{shard:test.shard}:{}),command:[command,...argv],group:test.group,...result,exitCode:result.code,elapsedMs:Date.now()-started,startedAt:new Date(started).toISOString(),outputDir:slash(relative(plan.root,effective.MOMO_QA_EVIDENCE)),log:slash(relative(plan.root,logPath)),status:test.expectedFailure?classifyOutsideFailure(test.expectedFailure,result,log):classifyExit(test.baseScript??test.script,result,log),cached:false,lane:test.lane,port,fingerprint:inputs.fingerprint,fingerprintParts:inputs.fingerprintParts,hashCounts:hashCounts(inputs.files),cacheDecision:summarizeCacheDecision(decision),time:new Date().toISOString()};
  if(!result.notRun)Object.assign(row,await caseResults(effective.MOMO_QA_EVIDENCE,test,result,log));
  if(row.status==='passed'&&(test.expectedFailure||historicalFailures[test.baseScript]))console.log('预期失败已通过，请清除登记：'+test.baseScript);
  if(continuousFile&&!result.notRun){try{const bytes=await readFile(continuousFile);row.continuousResult=JSON.parse(bytes);row.continuousResultSha256=hash(bytes);Object.assign(row,classifyContinuousShard(row.continuousResult,row,log));if(row.caseResultsError)row.status='failed';}catch(error){row.status='failed';row.matrixError=error.message;}}
  if(test.script==='test-vector-continuous-gradient-real.mjs'&&!result.notRun&&!row.caseResults&&!row.caseResultsError){try{Object.assign(row,classifyContinuous(JSON.parse(await readFile(join(dir,'after-real-results.json'),'utf8')),log,result));}catch(error){row.status='failed';row.matrixError=error.message;}}
  if(!['tsc','build'].includes(test.script)&&['passed','expected-failure'].includes(row.status)&&!row.timedOut){
   const pids=[result.pid,server?.pid,...(result.timingAttempts??[]).map(a=>a.pid),result.baseline?.pid],report=await readDependencyReport(effective.MOMO_QA_DEPS_OUT,{root:plan.root,runId:effective.MOMO_QA_DEPS_RUN,pids,entry:testFile(test.script),fixtureRoots:test.inputs.fixtureRoots});
   await updateInputs(plan,test,report.mode==='runtime'?report.files:await conservativeFiles(plan),report.mode,report.reasons,report.mode==='runtime'?report.directories:[],report.fixtureInputs,report.fileAccess,report.directoryNames,report.fixtureCollection);
   const final=await fingerprint(plan,test,{dependencyResults});row.fingerprint=final.fingerprint;row.fingerprintParts=final.fingerprintParts;test.fingerprint=final.fingerprint;
   row.runtimeDependencies={schemaVersion:dependencySchemaVersion,mode:report.mode,reasons:report.reasons,files:final.files,directories:test.inputs.directories,directoryNames:report.directoryNames,fixtureInputs:report.fixtureInputs,fixtureCollection:report.fixtureCollection,reportedFileCount:report.files.length,processCount:report.processCount??0,sources:report.sources??[],systemProbes:report.systemProbes??[]};
   if(report.mode==='conservative')console.log('依赖回退 '+test.script+'：'+report.reasons.join('；'));
  }
  row.scriptSha256=await readFile(join(plan.root,testFile(test.script))).then(hash,()=>null);row.artifacts=await artifacts(plan,test);records[test.script]={...row};recordResult(test,row);console.log(row.status.toUpperCase()+' '+test.script+' exit='+row.exitCode+' '+row.elapsedMs+'ms');await persist();return row;
 }

/** 生产者状态与分片聚合决定后继就绪，和依赖输入一并归入执行核心。 */
export function createExecutionState(plan,records,summary){
 const byName=new Map(),finishedShards=new Map(),pendingCacheResults=new Set();
 function recordResult(test,row){
  byName.set(test.script,row);
  if(!row.cached&&!test.alwaysRun&&row.cacheable!==false&&['passed','expected-failure'].includes(row.status)&&!row.timedOut&&!row.notRun)pendingCacheResults.add(test.script);
  if(!test.shard){summary.results.push(row);return;}
  summary.shardResults.push(row);if(!finishedShards.has(test.baseScript))finishedShards.set(test.baseScript,[]);const rows=finishedShards.get(test.baseScript);rows.push(row);
  if(rows.length===test.shard.count){const merged=mergeShards(test,rows);summary.results.push(merged);byName.set(test.baseScript,merged);records[test.baseScript]={...merged,...(merged.cached?{elapsedMs:records[test.baseScript]?.elapsedMs??0,workMs:records[test.baseScript]?.workMs??0}:{})};}
 }
 async function dependencyInputs(test){const rows=[];for(const script of test.dependencies){const row=byName.get(script),producer=plan.tests.find(t=>t.script===script);rows.push({script,status:row?.status,fingerprint:row?.fingerprint,artifacts:producer?(await artifacts(plan,producer))?.digest:undefined});}return rows;}
 return {byName,pendingCacheResults,recordResult,dependencyInputs};
}

/** 前置构建、端口和启动放行协议全部进入核心；排序仅由外围提供。 */
export async function executePlanTests({plan,env,records,onEvent,persist,phase,summary,state}){
 const {byName,recordResult,dependencyInputs}=state;
 const runTest=(test,port,options)=>executeTest({plan,env,records,byName,onEvent,recordResult,persist,dependencyInputs,phase},test,port,options);
 if(!plan.args.includes('--skip-build')||plan.requiresDist){
  const inputs={files:sort([...await sourceFiles(plan.root,'src'),...await sourceFiles(plan.root,'scripts'),'package.json','vite.config.ts']),fixtureRoots:[]},base={group:'offline',lane:'serial',timeoutMs:300000,dependencies:[],alwaysRun:true,inputs};
  if(!plan.args.includes('--skip-build'))await runTest({...base,script:'tsc'},plan.port,{argv:['node_modules/typescript/bin/tsc','--noEmit']});
  await runTest({...base,script:'build'},plan.port,{argv:['node_modules/vite/bin/vite.js','build','--configLoader','runner','--config','scripts/qa/p18-integ-build.config.mjs','--outDir',plan.dist]});
 }
 const ports=new Set();
 // 独占只在末尾连续运行一次；并行段不因独占项就绪而停止补位。
 for(const [phaseIndex,tests]of schedulingPhases(plan).entries()){
  const pending=[...tests],running=new Map();let startQueue=Promise.resolve();
  function launch(test){
   pending.splice(pending.indexOf(test),1);let port=plan.port;while(port<=plan.portEnd&&ports.has(port))port++;if(port>plan.portEnd)throw Error('端口范围不足以隔离并行测试');ports.add(port);
   // 准备可并行，启动按 LPT 顺序放行；不等待前一测试执行或落盘结束。
   const startReady=startQueue;let released=false,release;startQueue=new Promise(r=>{release=r;});const releaseStart=()=>{if(!released){released=true;release();}};
   const promise=runTest(test,port,{startReady,releaseStart}).finally(releaseStart).then(row=>({script:test.script,row}));running.set(test.script,{test,port,promise});summary.maxParallel=Math.max(summary.maxParallel,running.size);
  }
  while(pending.length||running.size){
   let next;while((next=nextScheduled(pending,byName,[...running.values()].map(r=>r.test),plan.concurrency,phaseIndex===1)))launch(next);
   if(running.size){const done=await Promise.race([...running.values()].map(r=>r.promise)),slot=running.get(done.script);ports.delete(slot.port);running.delete(done.script);}
   else if(pending.length)throw Error('无法调度前置生产者：'+pending.map(t=>t.script).join('、'));
  }
 }
}
