/** P13 单命令回归：离线叶子、生产依赖、真实环境分组与不可冒充通过的预期失败。 */
import {readdir,mkdir,readFile,writeFile} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {spawn,execFileSync} from 'node:child_process';
import {resolve,join,relative,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {createServer} from './qa/p13-integ-vite.mjs';
import {suiteOnly,dependencies,historicalFailures,continuousKnownFailures,nativeGroups,orderTests,classifyExit,classifyContinuous,testExecutionPolicy,runWithTimingRetry} from './qa/p13-integ-policy.mjs';
const root=process.cwd(),defaultCache=resolve('work/build-cache/p13-integ');
const local=(value,name)=>{const path=resolve(value),rel=relative(root,path);if(!/^G:[\\/]/i.test(path)||rel.startsWith('..')||isAbsolute(rel))throw Error(name+' 必须位于当前 G 盘工作区');return path;};
const cache=local(process.env.MOMO_QA_CACHE??defaultCache,'MOMO_QA_CACHE'),evidence=local(process.env.MOMO_QA_EVIDENCE??defaultCache,'MOMO_QA_EVIDENCE'),dist=local(process.env.MOMO_QA_DIST??join(cache,'dist'),'MOMO_QA_DIST');
const baseline=process.env.MOMO_QA_BASELINE_REF??'38cbc0a6de3cd379e12c9cc4d1cf4e0502fcbe4c',port=Number(process.env.MOMO_QA_PORT??1473),args=process.argv.slice(2),only=args.filter(a=>!a.startsWith('--'));
const matches=n=>/^test-(parts-|vector-|quick-elements|planar-step|photoshop-tiff|run-chips|run-window|run-task-coverage|run-log-submissions|run-flow-outcome|p13-integration|p13-integ-driver)/.test(n)&&n.endsWith('.mjs');
const names=(await readdir('scripts')).filter(matches).sort();
let selected=names.filter(n=>!suiteOnly[n]&&(!only.length||only.some(a=>n===a||n==='test-'+a+'.mjs')));
if(!selected.length)throw Error('没有匹配的叶子测试：'+only.join('、'));
// 历史 suite 内的真实 OCR 与原生缺字回退单独列出，不允许静默跳过。
if(!only.length)selected.push('p12-text-real-e2e.mjs','test-parts-pdf-font-fallback.mjs#native');
selected=orderTests(selected);
const plan={cache,evidence,dist,baseline,port,tests:selected.map(script=>({script,group:nativeGroups[script]??'offline',...testExecutionPolicy(script),dependencies:dependencies[script]??[]})),excluded:suiteOnly,expectedFailures:{historical:historicalFailures,continuous:continuousKnownFailures}};
if(args.includes('--list')){console.log(JSON.stringify(plan,null,2));process.exit(0);}
await mkdir(cache,{recursive:true});await mkdir(evidence,{recursive:true});
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
execFileSync('git',['cat-file','-e',baseline+'^{tree}'],{stdio:['ignore','ignore','pipe']});
const phase=process.env.MOMO_QA_RUN_LABEL??'run-'+new Date().toISOString().replaceAll(/[:.]/g,'-');
const previous=args.includes('--resume')?await readFile(join(evidence,'summary.json'),'utf8').then(JSON.parse):undefined;
const summary={schemaVersion:2,...plan,node:process.version,phase,startedAt:new Date().toISOString(),results:[],expectedFailureTable:[]};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function sourceDigest(dir,skip=new Set()){const h=createHash('sha256');for(const e of(await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){const f=join(dir,e.name);if(skip.has(relative(root,f).replaceAll('\\','/')))continue;h.update(relative(root,f));h.update(e.isDirectory()?await sourceDigest(f,skip):await readFile(f));}return h.digest('hex');}
async function oldEvidence(){const files=execFileSync('git',['ls-files','-z','--','docs/qa'],{encoding:'utf8'}).split('\0').filter(f=>f&&!f.startsWith('docs/qa/p13/')),rows={};for(const file of files)rows[file]=await readFile(file).then(hash,()=>null);return rows;}
const initialEvidence=await oldEvidence();summary.oldEvidenceFiles=Object.keys(initialEvidence).length;summary.productSha256=await sourceDigest(join(root,'src'));
// 调度器与分类策略只改变执行/汇总；驱动自测每次续跑都会重验。
const metadataOnly=new Set(['scripts/run-p13-integ.mjs','scripts/qa/p13-integ-policy.mjs','scripts/test-p13-integ-driver.mjs']);
const configFiles=['package.json','pnpm-lock.yaml','package-lock.json','tsconfig.json','tsconfig.app.json','tsconfig.node.json','vite.config.ts'];
const config={};for(const file of configFiles)config[file]=await readFile(file).then(hash,()=>null);
summary.verificationInputs={scripts:await sourceDigest(join(root,'scripts'),metadataOnly),fixtures:await sourceDigest(join(root,'work/build-cache/parts-fixtures')),config,environment:hash(JSON.stringify(Object.entries(process.env).filter(([key])=>/^(?:MOMO_QA_|P13_|VECTOR_|NODE_OPTIONS$)/.test(key)&&key!=='MOMO_QA_RUN_LABEL').sort(([a],[b])=>a.localeCompare(b)))),node:process.version};
if(args.includes('--inputs')){console.log(JSON.stringify(summary.verificationInputs,null,2));process.exit(0);}
if(previous){
 if(JSON.stringify(previous.verificationInputs)!==JSON.stringify(summary.verificationInputs))throw Error('代码宿主、夹具、配置或环境已变化；请省略 --resume 完整运行');
 for(const key of ['cache','evidence','dist','baseline','port','productSha256'])if(previous[key]!==summary[key])throw Error('不能复用不同 '+key+' 的回归记录');
 if(previous.node&&previous.node!==process.version)throw Error('不能复用不同 Node 环境');
 summary.resumedFrom=previous.phase;summary.results=previous.results.filter(r=>selected.includes(r.script)||['tsc','build'].includes(r.script));
}
const testDir=name=>join(cache,name.replace('#','-').replace(/\.mjs$/,''));
const commonEnv={...process.env,TEMP:cache,TMP:cache,TMPDIR:cache,MOMO_P13_INTEG:'1',MOMO_QA_PHASE:'after',MOMO_QA_BASELINE_REF:baseline,MOMO_QA_PORT:String(port),QA_PORT:String(port),MOMO_QA_DIST:dist,MOMO_QA_NATIVE_PDF_CACHE:join(cache,'native-pdf'),MOMO_QA_NODE_MODULES:process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',npm_config_cache:join(cache,'npm-cache'),PATH:'C:/Program Files/Git/mingw64/bin;'+process.env.PATH};
for(const key of ['MOMO_QA_URL','QA_URL','P13_CONTINUOUS_FIXTURE','P13_CONTINUOUS_CHILD','P13_CONTINUOUS_CASE','P13_CONTINUOUS_COLORS','P13_CONTINUOUS_BASELINE','P13_CONTINUOUS_PREFIX'])delete commonEnv[key];
function execute(command,argv,env,stream,timeoutMs){return new Promise(done=>{
 const child=spawn(command,argv,{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});let timedOut=false,error;
 child.stdout.pipe(stream,{end:false});child.stderr.pipe(stream,{end:false});
 const timer=setTimeout(()=>{timedOut=true;stream.write('\n回归超时，记录为失败，不计作通过。\n');if(process.platform==='win32')spawn('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});else child.kill('SIGKILL');},timeoutMs);
 child.once('error',e=>{error=e.stack;stream.write(error+'\n');});child.once('close',(code,signal)=>{clearTimeout(timer);done({code:timedOut?124:code,signal,timedOut,...(error?{error}:{})});});
 });}
function totals(){summary.timingSensitiveTests=summary.results.filter(r=>r.timingSensitive).map(({script,exitCode,status,timingAttempts,passedAfterRetry,log})=>({script,exitCode,status,timingAttempts,passedAfterRetry,log}));for(const [key,status]of Object.entries({passed:'passed',expectedFailed:'expected-failure',failed:'failed',notRun:'not-run'}))summary[key]=summary.results.filter(r=>r.status===status).length;
 summary.expectedFailureTable=[...Object.entries(historicalFailures).map(([script,known])=>({script,...known,actual:summary.results.find(r=>r.script===script)?.status??'未选择'})),...continuousKnownFailures.map(row=>({script:'test-vector-continuous-gradient-real.mjs',...row,actual:summary.results.find(r=>r.script==='test-vector-continuous-gradient-real.mjs')?.matrix?.find(r=>r.group===row.group)?.status??'未执行'}))];}
async function persist(){totals();summary.updatedAt=new Date().toISOString();await writeFile(join(evidence,'summary.json'),JSON.stringify(summary,null,2));await writeFile(join(evidence,phase+'.json'),JSON.stringify(summary,null,2));}
async function record(name,command,argv,env,{group='offline',notRun,timeoutMs=Number(process.env.MOMO_QA_TEST_TIMEOUT_MS??300000)}={}){
 const dir=testDir(name);await mkdir(dir,{recursive:true});const logPath=join(dir,phase+'.log'),stream=createWriteStream(logPath),started=Date.now();let result,server;
 try{if(notRun){stream.write('未执行：'+notRun+'\n');result={code:null,notRun};}
 else{
  if(shared.has(name)){
   const prior={...process.env};Object.assign(process.env,env);
   try{server=await createServer({configFile:false,root,esbuild:{jsx:'automatic'},optimizeDeps:{entries:['scripts/qa/quick-elements.html','scripts/qa/parts-p9a.html','scripts/qa/vector-rebuild.html']},server:{host:'::1',hmr:false,open:false},logLevel:'error'});await server.listen();}
   finally{for(const key of Object.keys(process.env))if(!(key in prior))delete process.env[key];Object.assign(process.env,prior);}
  }
  if(name==='test-parts-core-perf-runtime.mjs'){
   const before=await execute(command,argv,{...env,MOMO_QA_PHASE:'before'},stream,timeoutMs);
   result=before.code===0?{...await execute(command,argv,env,stream,timeoutMs),baseline:before}:{code:before.code,baseline:before};
   }else result=await runWithTimingRetry(name,async attempt=>{const started=Date.now();if(testExecutionPolicy(name).timingSensitive)stream.write('\n计时敏感：第 '+attempt+' 次实际执行\n');return {...await execute(command,argv,env,stream,timeoutMs),elapsedMs:Date.now()-started};},()=>{const message='计时敏感用例首次失败，明确重试一次：'+name;stream.write('\n'+message+'\n');console.log('RETRY '+message);});
 }}catch(error){result={code:1,error:error.stack};stream.write(error.stack+'\n');}
 finally{await server?.close();await new Promise(r=>stream.end(r));}
 const log=await readFile(logPath,'utf8'),row={script:name,command:[command,...argv],group,...result,exitCode:result.code,elapsedMs:Date.now()-started,log:relative(root,logPath).replaceAll('\\','/'),status:classifyExit(name,result,log)};
 if(name==='test-vector-continuous-gradient-real.mjs'&&!result.notRun){
  try{Object.assign(row,classifyContinuous(JSON.parse(await readFile(join(dir,'after-real-results.json'),'utf8')),log,result));}
  catch(error){row.status='failed';row.matrixError=error.message;}
 }
 const file=name.split('#')[0];if(file.endsWith('.mjs'))row.scriptSha256=await readFile(join('scripts',file)).then(hash,()=>null);
 const previousIndex=summary.results.findIndex(r=>r.script===name);if(previousIndex>=0){const old=summary.results[previousIndex];row.attempts=[...(old.attempts??[]),{...old,attempts:undefined}];summary.results[previousIndex]=row;}else summary.results.push(row);console.log(row.status.toUpperCase()+' '+name+' exit='+row.exitCode+' '+row.elapsedMs+'ms');await persist();return row;
}
async function reuse(name){
 if(!previous||name==='test-p13-integ-driver.mjs'||name==='build')return false;
 const row=summary.results.find(r=>r.script===name);if(!row||row.notRun)return false;
 const file=name.split('#')[0],sha=await readFile(join('scripts',file)).then(hash,()=>null);
 if(name!=='tsc'&&sha!==row.scriptSha256)return false;
 const log=await readFile(resolve(root,row.log),'utf8').catch(()=>null);if(log===null)return false;
 let status=classifyExit(name,row,log);
 if(name==='test-vector-continuous-gradient-real.mjs'){try{Object.assign(row,classifyContinuous(JSON.parse(await readFile(join(testDir(name),'after-real-results.json'),'utf8')),log,row));status=row.status;}catch{return false;}}
 if(!['passed','expected-failure'].includes(status))return false;
 row.status=status;row.reusedFrom=previous.phase;console.log('REUSED '+status+' '+name+' exit='+row.exitCode);await persist();return true;
}
const shared=new Set(['test-parts-popover-runtime.mjs','test-parts-p9a-runtime.mjs','test-planar-step-runtime.mjs','test-vector-rebuild-ui.mjs']);
if(!args.includes('--skip-build')){
 if(!await reuse('tsc'))await record('tsc',process.execPath,['node_modules/typescript/bin/tsc','--noEmit'],commonEnv);
 await record('build','powershell.exe',['-NoProfile','-NonInteractive','-Command',"& npm.cmd run build -- --configLoader runner --outDir '"+relative(root,dist).replaceAll('\\','/').replaceAll("'","''")+"'"],commonEnv);
}
for(const name of selected){
 if(await reuse(name))continue;
 const dir=testDir(name),group=nativeGroups[name]??'offline';await mkdir(dir,{recursive:true});
 const env={...commonEnv,TEMP:dir,TMP:dir,TMPDIR:dir,MOMO_QA_CACHE:dir,MOMO_QA_EVIDENCE:dir,MOMO_QA_OUT:dir,MOMO_QA_VITE_CACHE:join(dir,'vite'),VECTOR_REFERENCE_PROJECT:root,VECTOR_STRUCTURE_PROJECT:root,VECTOR_REBUILD_EVIDENCE_DIR:dir,
  MOMO_QA_COLOR_RESULTS:join(testDir('test-parts-text-color-real.mjs'),'color-real.json'),MOMO_QA_REAL_CACHE:testDir('test-vector-structure-optimize-real.mjs'),
  VECTOR_PROJECTIVE_INTEGRATION_OUT:join(cache,'projective-fixture'),VECTOR_PROJECTIVE_FILE_EVIDENCE:join(cache,'projective-fixture'),VECTOR_PROJECTIVE_UI_OUT:dir};
 for(const key of ['VECTOR_GLYPH_EVIDENCE_DIR','VECTOR_PROJECTION_EVIDENCE_DIR','VECTOR_PROJECTIVE_EVIDENCE_DIR','VECTOR_VISIBILITY_EVIDENCE_DIR','VECTOR_REFERENCE_EDITOR_EVIDENCE_DIR','VECTOR_SOURCE_REFERENCE_OUT'])env[key]=dir;
 if(name==='test-vector-vguard-snapshot-real.mjs'){env.MOMO_QA_CACHE=testDir('p13-vguard-snapshot-fixtures.mjs');env.MOMO_QA_OUT=env.MOMO_QA_CACHE;}
 let notRun;
 if(group!=='offline'&&process.env['MOMO_QA_RUN_'+group.toUpperCase()]!=='1')notRun='未启用真实 '+group+' 环境（MOMO_QA_RUN_'+group.toUpperCase()+'=1）；隔离桩不能代替真实验收';
 if(group==='python'&&!notRun){if(!env.MOMO_QA_PYTHON||!env.MOMO_POSTER_MODELS)notRun='缺少显式 Python / OCR / LaMa 模型路径';else{local(env.MOMO_QA_PYTHON,'MOMO_QA_PYTHON');local(env.MOMO_POSTER_MODELS,'MOMO_POSTER_MODELS');}}
 const blocked=(dependencies[name]??[]).find(dep=>summary.results.find(r=>r.script===dep)?.status!=='passed');if(blocked)notRun='前置生产者失败：'+blocked;
 const script=name.split('#')[0],extra=name.includes('#native')?['--native']:[];
 await record(name,process.execPath,[join('scripts',script),...extra],env,{group,notRun,timeoutMs:Number(process.env.MOMO_QA_TEST_TIMEOUT_MS??testExecutionPolicy(name).timeoutMs)});
}
summary.finishedAt=new Date().toISOString();summary.productUnchanged=summary.productSha256===await sourceDigest(join(root,'src'));
const afterEvidence=await oldEvidence();summary.oldEvidenceChanges=Object.keys(initialEvidence).filter(f=>initialEvidence[f]!==afterEvidence[f]);
await persist();summary.exitCode=summary.failed||!summary.productUnchanged||summary.oldEvidenceChanges.length?1:0;await persist();
console.log(JSON.stringify({passed:summary.passed,expectedFailed:summary.expectedFailed,failed:summary.failed,notRun:summary.notRun,oldEvidenceChanges:summary.oldEvidenceChanges,summary:join(evidence,'summary.json'),exitCode:summary.exitCode}));process.exitCode=summary.exitCode;
