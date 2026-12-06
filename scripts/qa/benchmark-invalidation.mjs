/** 只在受限源码快照中投影缓存失效；不启动测试、不构建，也不改真实缓存。 */
import {cp,copyFile,mkdir,readFile,writeFile,stat,lstat,readdir,open,unlink} from 'node:fs/promises';
import {spawn,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {dirname,resolve,relative,isAbsolute,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const scriptFile=fileURLToPath(import.meta.url),workspace=resolve(dirname(scriptFile),'../..');
const task=join(workspace,'work/build-cache/stk5-speed'),simulation=join(task,'simulation');
const summaryFile=join(workspace,'docs/qa/stk/stk5-speed/simulation.json');
const sourceRoots=['src','scripts','integrations','skills','public'];
const originals=['run-p13-integ.mjs','p13-integ-policy.mjs','deps-hook.mjs','compiled-fingerprint.mjs','results-cache.mjs','p18-integ-discovery.mjs'];
const scenarios=['sticker-behavior','cache-storage-comment','single-timeout'];
const reusableReason='没有可复用的成功记录或依赖报告不完整';
const slash=value=>value.replaceAll('\\','/');
const hash=value=>createHash('sha256').update(value).digest('hex');
const jsonHash=value=>hash(JSON.stringify(value));
const unique=values=>[...new Set(values)];
const within=(root,path)=>{const rel=relative(root,path);return !isAbsolute(rel)&&!rel.split(/[\\/]/).includes('..');};
function bounded(path,root=simulation){path=resolve(path);if(!/^G:[\\/]/i.test(path)||!within(root,path))throw Error('模拟写入越界：'+path);return path;}
async function put(path,value){bounded(path);await mkdir(dirname(path),{recursive:true});await writeFile(path,value);}
async function json(path,value){await put(path,JSON.stringify(value));}
async function load(path){return JSON.parse(await readFile(path,'utf8'));}
async function describe(path){const bytes=await readFile(path);return {path:slash(path),bytes:bytes.length,sha256:hash(bytes)};}
const detailFile=(config,name)=>join(simulation,'reports',config.version+'-'+name+'.json');
const hasOwn=(value,key)=>Object.hasOwn(value??{},key);

/** 不复制依赖、夹具或链接点；缺失输入会原样进入生产指纹及报告。 */
async function copySources(from,to){
 bounded(to);const omitted=[],missing=[],counts={files:0,bytes:0};
 const filter=async path=>{
  const rel=slash(relative(from,path)),info=await lstat(path);
  if(rel.split('/').some(name=>name==='node_modules'||/^(?:fixtures?|.*-fixtures)$/i.test(name))){omitted.push({path:rel,reason:'依赖或夹具目录不复制'});return false;}
  if(info.isSymbolicLink()){omitted.push({path:rel,reason:'不复制或跟随链接点'});return false;}
  if(info.isFile()){counts.files++;counts.bytes+=info.size;}return true;
 };
 await mkdir(to,{recursive:true});
 for(const name of sourceRoots){
  const path=join(from,name);if(!await stat(path).catch(()=>undefined)){missing.push(name);continue;}
  await cp(path,join(to,name),{recursive:true,dereference:false,errorOnExist:true,force:false,preserveTimestamps:true,filter});
 }
 const configs=(await readdir(from,{withFileTypes:true})).filter(entry=>entry.isFile()&&/^(?:package\.json|(?:package-lock|npm-shrinkwrap)\.json|pnpm-lock\.yaml|pnpm-workspace\.ya?ml|yarn\.lock|bun\.lockb?|tsconfig.*\.json|.*\.config\.[cm]?[jt]s|Cargo\.(?:toml|lock)|index\.html|\.npmrc|\.nvmrc|\.browserslistrc)$/.test(entry.name)).map(entry=>entry.name).sort();
 for(const name of configs){await copyFile(join(from,name),join(to,name));const info=await stat(join(from,name));counts.files++;counts.bytes+=info.size;}
 return {roots:sourceRoots,configs,counts,omitted,missing};
}

function workerEnvironment(root){
 const env={...process.env};
 for(const key of Object.keys(env))if(/^MOMO_QA_DEPS_/i.test(key))delete env[key];
 Object.assign(env,{TEMP:join(root,'work/tmp'),TMP:join(root,'work/tmp'),TMPDIR:join(root,'work/tmp'),NODE_OPTIONS:'',MOMO_QA_PORT:'3660',MOMO_QA_PORT_END:'3699',MOMO_QA_SPEED:'normal',MOMO_QA_JOBS:'6',MOMO_QA_BROWSER_JOBS:'4',MOMO_QA_NO_CACHE:'0',MOMO_QA_CACHE:join(root,'work/benchmark/cache'),MOMO_QA_EVIDENCE:join(root,'work/benchmark/evidence'),MOMO_QA_DIST:join(root,'work/benchmark/dist'),MOMO_QA_RESULTS_CACHE:join(root,'work/benchmark/results.json'),MOMO_QA_DURATIONS_FILE:join(root,'work/seq-durations.json'),MOMO_QA_RUN_LABEL:'only-simulation'});
 return env;
}

async function child(config,stage){
 const logPath=join(simulation,'logs',config.version+'-'+stage+'.log');bounded(logPath);await mkdir(dirname(logPath),{recursive:true});
 console.log('仅模拟 '+config.version+' / '+stage+'：生产计划与缓存判定，不执行测试');
 const log=await open(logPath,'w');
 try{
  await new Promise((done,reject)=>{
   const processChild=spawn(process.execPath,['--max-old-space-size=8192',scriptFile,'--worker='+config.configFile,'--stage='+stage],{cwd:config.root,env:workerEnvironment(config.root),stdio:['ignore',log.fd,log.fd],windowsHide:true});
   processChild.once('error',reject);processChild.once('exit',(code,signal)=>code===0?done():reject(Error(config.version+' / '+stage+' 子进程退出 '+code+(signal?'，'+signal:'')+'；日志：'+slash(logPath))));
  });
 }finally{await log.close();}
 return load(detailFile(config,stage));
}

function protectedState(saved){
 const digest=createHash('sha256');
 for(const [name,row]of Object.entries(saved.tests??{}))digest.update(JSON.stringify([name,Object.fromEntries(['status','code','exitCode','timedOut','notRun','cacheable','runtimeDependencies'].filter(key=>hasOwn(row,key)).map(key=>[key,row[key]]))]));
 return digest.digest('hex');
}
const successful=row=>row&&['passed','expected-failure'].includes(row.status)&&!row.timedOut&&!row.notRun&&row.cacheable!==false;
const selectedRecord=(name,row,names)=>['tsc','build'].includes(name)||names.has(name)||names.has(row.baseScript)||names.has(name.split('#shard-')[0]);

async function saveCache(api,path,saved){
 // 使用快照自己的存储编解码，既不升级 schema，也不改变成功/失败及依赖报告。
 await json(path,api.compactResultsCache(saved));
}

/** 分片只复现生产聚合的身份元组；状态仍由真实记录及既有连续渐变协议决定。 */
function mergedIdentity(test,rows,mergeContinuousShards){
 rows.sort((a,b)=>a.shard.index-b.shard.index);
 const cases=rows.flatMap(row=>row.caseResults??[]),duplicates=cases.filter((row,index)=>cases.findIndex(other=>other.case===row.case)!==index);
 let status=duplicates.length||rows.some(row=>!['passed','expected-failure'].includes(row.status))?'failed':rows.some(row=>row.status==='expected-failure')?'expected-failure':'passed';
 if(test.baseScript==='test-vector-continuous-gradient-real.mjs'){status=mergeContinuousShards(rows).status;if(duplicates.length)status='failed';}
 return {status,fingerprint:jsonHash(rows.map(row=>[row.script,row.fingerprint,row.status,row.caseResultsSha256,...(row.continuousResultSha256?[row.continuousResultSha256]:[])]))};
}

/** 顺序、生产者选择及依赖字段与 explainCache 相同；文件判定完全调用生产 fingerprint。 */
async function project(api,plan,saved,{normalize=new Set(),mergeContinuousShards}={}){
 const completed=new Map(),shards=new Map(),fingerprints={},missingFiles=new Map();
 for(const test of plan.tests){
  const dependencyResults=[];
  for(const name of test.dependencies){const row=completed.get(name),producer=plan.tests.find(candidate=>candidate.script===name);dependencyResults.push({script:name,status:row?.status,fingerprint:row?.fingerprint,artifacts:producer?(await api.artifacts(plan,producer))?.digest:undefined});}
  const inputs=await api.fingerprint(plan,test,{dependencyResults}),previous=saved?.tests?.[test.script];fingerprints[test.script]=inputs.fingerprint;
  missingFiles.set(test.script,inputs.files.filter(file=>file.sha256===null).map(file=>file.path));
  if(normalize.has(test.script)){previous.fingerprint=inputs.fingerprint;previous.fingerprintParts=inputs.fingerprintParts;}
  const row={...previous,script:test.script,shard:test.shard,status:previous?.status??'not-run',exitCode:previous?.exitCode??null,fingerprint:inputs.fingerprint};completed.set(test.script,row);
  if(test.shard){
   if(!shards.has(test.baseScript))shards.set(test.baseScript,[]);const group=shards.get(test.baseScript);group.push(row);
   if(group.length===test.shard.count)completed.set(test.baseScript,mergedIdentity(test,group,mergeContinuousShards));
  }
 }
 return {fingerprints,missingFiles};
}

function planInputStats(plan){
 const workload=rows=>({count:rows.length,estimatedMs:rows.reduce((n,row)=>n+row.estimatedMs,0),knownMs:rows.filter(row=>row.durationSource!=='fallback-30s').reduce((n,row)=>n+row.estimatedMs,0),unknownCount:rows.filter(row=>row.durationSource==='fallback-30s').length});
 const work={all:workload(plan.tests),conservative:workload(plan.tests.filter(row=>row.inputs.mode==='conservative')),serial:workload(plan.tests.filter(row=>row.lane==='serial')),alwaysRun:workload(plan.tests.filter(row=>row.alwaysRun)),smoke:workload(plan.tests.filter(row=>row.smoke))};
 const modes={},reasons=new Map(),logical=new Set();let executionCount=0;
 for(const test of plan.tests){
  modes[test.inputs.mode]=(modes[test.inputs.mode]??0)+1;if(test.inputs.mode!=='conservative')continue;executionCount++;logical.add(test.baseScript);
  for(const reason of unique(test.inputs.reasons??[])){if(!reasons.has(reason))reasons.set(reason,{executions:0,names:new Set()});const row=reasons.get(reason);row.executions++;row.names.add(test.baseScript);}
 }
 return {workload:work,workloadNote:'knownMs 来自缓存或历史表，分片可能由汇总工作量均摊；不是本次墙钟实测。estimatedMs 另含无历史项每项30秒。',basis:'执行项按 plan.tests 计数；逻辑测试按 baseScript 去重；仅 inputs.mode=conservative 的项统计保守原因，每个原因每项最多计一次；原因可重叠。',modes,conservative:{executionCount,logicalCount:logical.size,reasons:[...reasons].map(([reason,row])=>({reason,executionCount:row.executions,logicalCount:row.names.size})).sort((a,b)=>b.executionCount-a.executionCount||a.reason.localeCompare(b.reason))}};
}

async function missingInputs(plan,projection){
 const checks=new Map(),missing={roots:new Set(),files:new Set(),directories:new Set(),stats:new Set(),sourceFiles:new Set()},affected=new Set(),logical=new Set();
 const absent=path=>{const absolute=resolve(plan.root,path);if(!within(plan.root,absolute))throw Error('生产输入越过快照：'+path);if(!checks.has(path))checks.set(path,stat(absolute).then(()=>false,()=>true));return checks.get(path);};
 for(const test of plan.tests){
  let failed=false;
  for(const path of projection.missingFiles.get(test.script)??[]){missing.sourceFiles.add(path);failed=true;}
  for(const path of test.inputs.fixtureRoots??[])if(await absent(path)){missing.roots.add(path);failed=true;}
  for(const kind of ['files','directories','stats'])for(const path of test.inputs.fixtureInputs?.[kind]??[])if(await absent(path)){missing[kind].add(path);failed=true;}
  if(failed){affected.add(test.script);logical.add(test.baseScript);}
 }
 return {note:'未复制业务夹具、原生产构建或 src-tauri；缺失内容只按快照里的真实缺失状态计算。归一化缺失状态不能证明业务测试通过。',affectedExecutionCount:affected.size,affectedLogicalCount:logical.size,kinds:Object.fromEntries(Object.entries(missing).map(([kind,paths])=>[kind,{count:paths.size,paths:[...paths].sort()}]))};
}

function changesSummary(rows){
 const reasons=new Map(),components=new Map();
 for(const row of rows){for(const reason of unique(row.reasons??[]))reasons.set(reason,(reasons.get(reason)??0)+1);for(const change of row.changes??[])components.set(change.component,(components.get(change.component)??0)+1);}
 return {basis:'每个生产 explainCache 执行项对每个原因/分项最多计一次；同一项可有多个原因。',reasons:[...reasons].map(([reason,executionCount])=>({reason,executionCount})).sort((a,b)=>b.executionCount-a.executionCount||a.reason.localeCompare(b.reason)),components:[...components].map(([component,executionCount])=>({component,executionCount})).sort((a,b)=>b.executionCount-a.executionCount||a.component.localeCompare(b.component))};
}

async function inspect(api,plan,saved,config,stage,mergeContinuousShards){
 // 前后共用原清单的历史权重，只比较需要重跑的集合，避免本轮单跑负载差异混进收益。
 const historical=new Map((await load(join(task,'list-before.json'))).tests.map(row=>[row.script,row]));
 for(const test of plan.tests){const row=historical.get(test.script);if(row){test.estimatedMs=row.estimatedMs;test.durationSource=row.durationSource;}}
 const explanation=await api.explainCache(plan,{env:process.env}),projection=await project(api,plan,saved,{mergeContinuousShards});
 const byName=new Map(plan.tests.map(test=>[test.script,test])),misses=explanation.tests.filter(row=>!row.hit),hits=new Set(explanation.tests.filter(row=>row.hit).map(row=>row.script));
 const estimate=api.estimatePlan({...plan,tests:plan.tests.map(test=>({...test,estimatedMs:hits.has(test.script)?0:test.estimatedMs}))});
 const estimateFields=['estimatedWallMs','totalWorkMs','buildWallMs','parallelWallMs','exclusiveWallMs','maxParallel','averageParallelism','durationSources','unknownDurations'];
 const inputs=await missingInputs(plan,projection),inputStats=planInputStats(plan);
 const rows=explanation.tests.map(row=>({...api.summarizeCacheDecision(row),baseScript:byName.get(row.script).baseScript,estimatedMs:byName.get(row.script).estimatedMs,durationSource:byName.get(row.script).durationSource,lane:byName.get(row.script).lane,alwaysRun:byName.get(row.script).alwaysRun,smoke:byName.get(row.script).smoke,input:{mode:byName.get(row.script).inputs.mode,reasons:byName.get(row.script).inputs.reasons,fileCount:byName.get(row.script).inputs.files.length},fingerprint:projection.fingerprints[row.script]}));
 const result={version:config.version,stage,executed:false,cacheSchemaVersion:saved?.schemaVersion,logicalTests:unique(plan.tests.map(test=>test.baseScript)).length,executionItems:plan.tests.length,hits:explanation.hits,misses:explanation.misses,rerunLogicalCount:unique(misses.map(row=>byName.get(row.script).baseScript)).length,rerunExecutionCount:misses.length,conditionalHits:explanation.tests.filter(row=>row.hit&&row.condition).length,estimate:{...Object.fromEntries(estimateFields.map(key=>[key,estimate[key]])),assumption:'完整 plan 保留依赖、队列与并发；仅 explainCache.hit 项的 estimatedMs 置零。未传 --skip-build，tsc/build 仍计时；条件命中假定生产者成功且产物不变。',buildEstimates:plan.buildEstimates},changes:changesSummary(explanation.tests),inputStats,missingInputs:inputs,compilation:explanation.compilation,hashCounts:explanation.hashCounts,tests:rows};
 if(scenarios.includes(stage)){
  const baseline=await load(detailFile(config,'baseline')),baselineByName=new Map(baseline.tests.map(row=>[row.script,row]));
  const changed=rows.filter(row=>baselineByName.get(row.script)?.fingerprint!==row.fingerprint),newMisses=rows.filter(row=>baselineByName.get(row.script)?.hit&&!row.hit);
  result.delta={basis:'输入变化比较生产 fingerprint 相对同侧暖态基线；新增失效只计基线 hit 而当前 miss 的执行项；失败/每轮必跑/缺产物等既有冷项仍保留在总重跑数。',inputChangedExecutionCount:changed.length,inputChangedLogicalCount:unique(changed.map(row=>row.baseScript)).length,newInvalidatedWarmExecutionCount:newMisses.length,newInvalidatedWarmLogicalCount:unique(newMisses.map(row=>row.baseScript)).length,inputChanged:changed.map(row=>row.script),newInvalidatedWarm:newMisses.map(row=>row.script),estimatedWallMs:result.estimate.estimatedWallMs-baseline.estimate.estimatedWallMs,totalWorkMs:result.estimate.totalWorkMs-baseline.estimate.totalWorkMs};
 }
 return result;
}

/** 只重定位已有日志引用；case 的内容与原校验和均保留，无法还原就继续冷读。 */
async function materialize(config,saved,eligible){
 const rows=[];
 for(const name of eligible){
  const row=saved.tests[name],dir=join(config.root,'work/benchmark/only-simulation',encodeURIComponent(name));
  const record={script:name,originalLog:row.log,originalOutputDir:row.outputDir,logRelocated:false,caseResults:'未复制'};
  if(typeof row.log==='string'&&row.log){const path=join(dir,'仅模拟.log');await put(path,'仅模拟：此文件只满足输入失效投影的日志存在性检查，不是测试日志，也不证明测试执行。\n');row.log=slash(relative(config.root,path));record.logRelocated=true;}
  if(Array.isArray(row.caseResults)&&row.caseResultsSha256){
   const texts=unique([JSON.stringify(row.caseResults),JSON.stringify(row.caseResults,null,2)].flatMap(text=>[text,text+'\n',text.replaceAll('\n','\r\n'),text.replaceAll('\n','\r\n')+'\r\n']));
   const text=texts.find(candidate=>hash(candidate)===row.caseResultsSha256);
   if(text!==undefined){await put(join(dir,'case-results.json'),text);record.caseResults='仅模拟：按真实缓存内容还原，原 SHA256 匹配';}
   else record.caseResults='保留冷读：无法从缓存内容还原原始字节，不改原校验和';
  }
  await put(join(dir,'ONLY_SIMULATION.txt'),'仅模拟输入投影载体；未执行测试。case-results.json 如存在，只来自真实缓存，并核对原内容哈希。\n');
  row.outputDir=slash(relative(config.root,dir));rows.push(record);
 }
 return rows;
}

async function worker(config,stage){
 const expected=join(simulation,config.version);if(!['before','after'].includes(config.version)||resolve(config.root)!==expected||resolve(process.cwd())!==expected)throw Error('模拟子进程目录或版本无效');
 if(resolve(config.results)!==join(expected,'work/benchmark/results.json'))throw Error('模拟缓存路径无效');
 bounded(config.results);const api=await import(pathToFileURL(join(config.root,'scripts/run-p13-integ.mjs')).href);
 const cacheApi=await import(pathToFileURL(join(config.root,'scripts/qa/results-cache.mjs')).href);
 const production={...api,...cacheApi};
 const {mergeContinuousShards}=await import(pathToFileURL(join(config.root,'scripts/qa/continuous-gradient-shards.mjs')).href);
 const names=await load(join(simulation,'selection.json'));
 const planFile=join(config.root,'work/benchmark/plan.json');let refreshed=false;
 const fullPlan=()=>production.createPlan({root:config.root,env:process.env,args:['--normal'],tests:names,isolateEvidence:true});
 const plan=async()=>{
  let value=await load(planFile).catch(()=>undefined);
  if(!value){value=await fullPlan();await json(planFile,value);return value;}
  // 三种固定模拟不改变测试发现、导入结构或资源类型；仍由生产 fingerprint 重新读取全部声明输入。
  for(const test of value.tests)test.inputs.files=value.inputSets[test.inputs.fileSet];
  value.fingerprintEvidence={...value.fingerprintEvidence,...(await production.readResultsCache(config.results))?.fingerprintEvidence};
  if(stage==='prepare'&&config.refreshTests?.length&&!refreshed){
   const changed=await production.createPlan({root:config.root,env:process.env,args:['--normal'],tests:config.refreshTests,isolateEvidence:true});
   const byName=new Map(changed.tests.map(test=>[test.script,test]));value.tests=value.tests.map(test=>byName.get(test.script)??test);
   Object.assign(value.inputSets,changed.inputSets);Object.assign(value.fixtureSets,changed.fixtureSets);Object.assign(value.fingerprintEvidence,changed.fingerprintEvidence);
   const encoded={...value,tests:value.tests.map(test=>{const {files,...inputs}=test.inputs;return {...test,inputs};})};
   await json(planFile,encoded);refreshed=true;
  }
  if(stage==='single-timeout'){
   // 唯一变化的策略由生产 createPlan 再解析，避免复制策略求值规则。
   const own=await production.createPlan({root:config.root,env:process.env,args:['--normal'],tests:['test-parts-pixel-worker.mjs'],isolateEvidence:true});
   value.tests=value.tests.map(test=>test.baseScript==='test-parts-pixel-worker.mjs'?own.tests[0]:test);
   Object.assign(value.inputSets,own.inputSets);Object.assign(value.fingerprintEvidence,own.fingerprintEvidence);
  }
  return value;
 };
 let saved=await production.readResultsCache(config.results);
 if(stage==='prepare'){
  let overlay={provided:false};
  if(config.version==='after'&&config.afterResults){
   const extra=await production.readResultsCache(config.afterResults);if(saved?.schemaVersion!==2||extra?.schemaVersion!==2)throw Error('叠加缓存必须均为原有 schemaVersion=2；不升级旧记录');
   const allowed=new Set(names),entries=Object.entries(extra.tests??{}).filter(([name,row])=>selectedRecord(name,row,allowed));
   saved={...saved,tests:{...saved.tests,...Object.fromEntries(entries)},fingerprintEvidence:{...saved.fingerprintEvidence,...extra.fingerprintEvidence}};
   await saveCache(production,config.results,saved);overlay={provided:true,path:config.afterResults,included:entries.length,ignored:Object.keys(extra.tests??{}).length-entries.length,statuses:entries.reduce((all,[,row])=>{all[row.status]=(all[row.status]??0)+1;return all;},{})};
  }
  const cold=await inspect(production,await plan(),saved,config,'cold',mergeContinuousShards);cold.overlay=overlay;cold.normalized=false;cold.note='真实旧缓存副本的直接冷读；尚未重定位日志或归一化指纹。';await json(detailFile(config,'cold'),cold);
  const eligible=new Set(saved?.schemaVersion===2?cold.tests.filter(row=>successful(saved.tests?.[row.script])&&!row.reasons.includes(reusableReason)).map(row=>row.script):[]);
  let relocated=[];
  if(saved?.schemaVersion===2){
   const protection=protectedState(saved);relocated=await materialize(config,saved,eligible);await saveCache(production,config.results,saved);
   const warmPlan=await plan();await project(production,warmPlan,saved,{normalize:eligible,mergeContinuousShards});saved.fingerprintEvidence=warmPlan.fingerprintEvidence;
   if(protection!==protectedState(saved))throw Error('归一化改变了状态或运行时依赖报告，已拒绝继续');
   await saveCache(production,config.results,saved);
  }
  const normalization={executed:false,note:'normalized input projection：只刷新生产算法的 fingerprint/fingerprintParts 和对应证据；日志及输出引用的“仅模拟”重定位另列。不是执行测试，不把缺失夹具视为业务通过；未知 schema 不归一化、不升级。',eligibleCount:eligible.size,eligible:[...eligible],statusAndDependenciesUnchanged:true,dependencySchemasUnchanged:true,topLevelSchemaVersion:saved?.schemaVersion,overlay,relocated,cache:slash(config.results)};
  await json(detailFile(config,'normalization'),normalization);await json(detailFile(config,'prepare'),{cold:detailFile(config,'cold'),normalization:detailFile(config,'normalization'),eligibleCount:eligible.size});return;
 }
 const currentPlan=await plan(),result=await inspect(production,currentPlan,saved,config,stage,mergeContinuousShards);
 if(stage==='baseline'){
  const normalization=await load(detailFile(config,'normalization')),eligible=new Set(normalization.eligible);
  const unmatched=result.tests.filter(row=>eligible.has(row.script)&&row.reasons.includes('输入指纹变化'));
  if(unmatched.length)throw Error('暖态基线未对齐生产指纹：'+unmatched.map(row=>row.script).join('、'));
  await json(detailFile(config,'timeouts'),Object.fromEntries(currentPlan.tests.map(test=>[test.baseScript,test.timeoutMs])));
 }
 await json(detailFile(config,stage),result);
}
function compactState(value){
 return {...Object.fromEntries(['version','stage','executed','cacheSchemaVersion','logicalTests','executionItems','hits','misses','rerunLogicalCount','rerunExecutionCount','conditionalHits','estimate','changes','inputStats','normalized','note','overlay'].filter(key=>hasOwn(value,key)).map(key=>[key,value[key]])),missingInputs:{...value.missingInputs,kinds:Object.fromEntries(Object.entries(value.missingInputs.kinds).map(([kind,row])=>[kind,{count:row.count,sample:row.paths.slice(0,10)}]))},...(value.delta?{delta:{...value.delta,inputChanged:value.delta.inputChanged.slice(0,20),newInvalidatedWarm:value.delta.newInvalidatedWarm.slice(0,20),sampleLimit:20}}:{})};
}

async function mutate(config,scenario){
 const file=scenario==='sticker-behavior'?'src/core/stickerWorkflow.ts':scenario==='cache-storage-comment'?'scripts/qa/results-cache.mjs':'scripts/qa/p13-integ-policy.mjs';
 const path=bounded(join(config.root,file)),original=await readFile(path),text=original.toString('utf8');let changed;
 if(scenario==='sticker-behavior'){
  const token='gap = 16, foot = 32';if(text.split(token).length!==2)throw Error('表情包真实行为 token 不唯一或已变化：'+file);
  changed=text.replace(token,'gap = 17, foot = 32');
 }else if(scenario==='cache-storage-comment')changed=text+'\r\n// 仅模拟：缓存存储外围注释变化，不改变读取、压缩或测试断言。\r\n';
 else{
  const baseline=await load(detailFile(config,'baseline')),test=baseline.tests.find(row=>row.baseScript==='test-parts-pixel-worker.mjs');
  if(!test)throw Error('固定原测试清单缺少单项 timeout 目标');
  const timeout=(await load(detailFile(config,'timeouts')))['test-parts-pixel-worker.mjs'];
  if(!Number.isSafeInteger(timeout)||timeout<1)throw Error('无法读取生产计划中的原 timeout');
  changed=text+'\r\n// 仅模拟：只改变该测试的生效时限。\r\ntestOverrides[\'test-parts-pixel-worker.mjs\']={...testOverrides[\'test-parts-pixel-worker.mjs\'],timeoutMs:'+String(timeout+1)+'};\r\n';
 }
 await put(path,changed);return {file,kind:scenario,beforeSha256:hash(original),afterSha256:hash(changed),restore:()=>put(path,original)};
}

async function main(args){
 if(!/^G:[\\/]/i.test(workspace))throw Error('模拟与临时文件必须在 G 盘工作区');
 const allowed=['--after-results='];if(args.some(arg=>!allowed.some(prefix=>arg.startsWith(prefix))))throw Error('用法：node scripts/qa/benchmark-invalidation.mjs [--after-results=<已真实验证的缓存路径>]');
 if(args.filter(arg=>arg.startsWith('--after-results=')).length>1)throw Error('--after-results 只能提供一次');
 const afterResults=args.find(arg=>arg.startsWith('--after-results='))?.slice('--after-results='.length);
 const inputPaths={real:join(task,'results-real.json'),list:join(task,'list-before.json'),durations:join(task,'seq-durations.json')};
 const provenance=Object.fromEntries(await Promise.all(Object.entries(inputPaths).map(async([key,path])=>[key,await describe(path)])));
 if(afterResults)provenance.afterResults=await describe(resolve(workspace,afterResults));
 const before=bounded(join(simulation,'before')),after=bounded(join(simulation,'after'));
 if(await lstat(before).catch(()=>undefined)||await lstat(after).catch(()=>undefined))throw Error('模拟源码快照已存在；为避免混入旧状态，请先审阅并清理 simulation/{before,after} 后重跑');
 const list=await load(inputPaths.list),names=unique(list.tests.map(test=>test.baseScript));if(names.some(name=>typeof name!=='string'||!name))throw Error('原清单缺少 baseScript');
 await json(join(simulation,'selection.json'),names);
 const sourceCopy=await copySources(workspace,after),beforeCopy=await copySources(after,before),restored=[];
 for(const name of originals){const file=name==='run-p13-integ.mjs'?'scripts/'+name:'scripts/qa/'+name;const bytes=await readFile(join(task,'original',name));await put(join(before,file),bytes);restored.push({file,sha256:hash(bytes)});}
 // 还原本轮修改的既有自测；移除新模块，使改前源码确实对应任务基线。
 const baselineRef='e16618fee0f045144b4dcfa5ff3c2dd0f0a0baac',removedNewFiles=[];
 for(const file of ['scripts/test-p13-integ-driver.mjs','scripts/test-p14-integ-runner.mjs','scripts/test-integ-cache-persist.mjs','scripts/test-p18-integ-deps.mjs']){
  let bytes=execFileSync('git',['show',baselineRef+':'+file],{cwd:workspace,stdio:['ignore','pipe','pipe']});
  const current=await readFile(join(workspace,file),'utf8');if(current.includes('\r\n'))bytes=Buffer.from(bytes.toString('utf8').replace(/\r?\n/g,'\r\n'));
  await put(join(before,file),bytes);restored.push({file,sha256:hash(bytes),source:'git '+baselineRef});
 }
 for(const file of ['scripts/qa/integ-cache-io.mjs','scripts/qa/integ-execution.mjs','scripts/qa/integ-execution-policy.mjs','scripts/qa/integ-inputs.mjs','scripts/qa/integ-report.mjs','scripts/qa/integ-schedule.mjs','scripts/qa/benchmark-invalidation.mjs','scripts/test-integ-driver-fingerprint.mjs','scripts/test-integ-deps-coverage.mjs']){
  const target=bounded(join(before,file),before);await unlink(target).catch(error=>{if(error.code!=='ENOENT')throw error;});removedNewFiles.push(file);
 }
 const configs=[];
 for(const [version,root]of [['before',before],['after',after]]){
  const runner=join(root,'scripts/run-p13-integ.mjs'),bytes=await readFile(runner);await put(runner,Buffer.concat([bytes,Buffer.from('\r\nexport {fingerprint,artifacts};\r\n')]));
  await mkdir(join(root,'work/tmp'),{recursive:true});const results=join(root,'work/benchmark/results.json');await put(results,await readFile(inputPaths.real));await put(join(root,'work/seq-durations.json'),await readFile(inputPaths.durations));
  const config={version,root,results,configFile:join(root,'work/benchmark/config.json'),...(version==='after'&&afterResults?{afterResults:resolve(workspace,afterResults)}:{})};await json(config.configFile,config);configs.push(config);
 }
 const versions={};
 for(const config of configs){
  await child(config,'prepare');const baseline=await child(config,'baseline');
  const changes={};
  for(const scenario of scenarios){
   const mutation=await mutate(config,scenario);
   try{const result=await child(config,scenario);changes[scenario]={mutation:{file:mutation.file,beforeSha256:mutation.beforeSha256,afterSha256:mutation.afterSha256},...compactState(result),detail:slash(detailFile(config,scenario))};}
   finally{await mutation.restore();}
  }
  const cold=await load(detailFile(config,'cold')),normalization=await load(detailFile(config,'normalization'));
  versions[config.version]={actualOldCacheColdRead:{...compactState(cold),detail:slash(detailFile(config,'cold'))},normalizedInputProjection:{normalization:{...Object.fromEntries(['executed','note','eligibleCount','statusAndDependenciesUnchanged','dependencySchemasUnchanged','topLevelSchemaVersion','overlay','cache'].map(key=>[key,normalization[key]])),relocatedLogs:normalization.relocated.filter(row=>row.logRelocated).length,restoredCaseReports:normalization.relocated.filter(row=>row.caseResults.includes('原 SHA256 匹配')).length,detail:slash(detailFile(config,'normalization'))},baseline:{...compactState(baseline),detail:slash(detailFile(config,'baseline'))},changes}};
 }
 for(const [key,entry]of Object.entries(provenance))if((await describe(entry.path)).sha256!==entry.sha256)throw Error('只读输入运行期间发生变化：'+key);
 const report={schemaVersion:1,createdAt:new Date().toISOString(),executedTests:false,note:'缓存输入失效模拟，绝非测试通过证据。冷读使用真实缓存副本；暖态仅归一化已有成功且生产判定可复用的记录。未执行 runPlan、任何测试、类型检查或构建。',selection:{source:provenance.list.path,fixedLogicalNames:names.length,basis:'list-before.json.tests.map(baseScript) 去重；不发现或加入本轮新增测试；生产 createPlan 仍按原策略处理依赖。'},method:{productionFunctions:['createPlan','explainCache','estimatePlan','fingerprint','artifacts'],sourceSnapshots:[slash(before),slash(after)],beforeOverrides:restored,baselineRef,removedNewFiles,sourceCopy,beforeCopy,nodeModulesCopied:false,fixturesCopied:false,planReuse:'固定三种改动复用完整生产计划描述，每次仍重新计算生产 fingerprint/explainCache；单项超时由生产 createPlan 重新求值。没有变更测试发现或导入结构。',runnerOnlyAppend:'export {fingerprint,artifacts};',freshProcessAfterEveryMutation:true,environment:{args:['--normal'],isolateEvidence:true,portRange:[3660,3699],jobs:6,browserJobs:4,temp:'各快照 work/tmp',durations:'任务 seq-durations.json 的快照内副本',nodeOptions:'清空 preload，独立导入快照；其余行为环境沿用父进程'},estimate:'前后均采用原 list-before 的历史 estimatedMs/durationSource 权重；完整计划、命中项 estimatedMs=0；保留依赖、队列、并发和 tsc/build 估算。'},provenance,readOnlyInputsUnchanged:true,versions};
 const serialized=JSON.stringify(report);if(Buffer.byteLength(serialized)>2*1024*1024)throw Error('紧凑模拟报告超过 2MiB，拒绝写入');
 await mkdir(dirname(summaryFile),{recursive:true});await writeFile(summaryFile,serialized);console.log('仅模拟完成：'+slash(summaryFile)+'；'+Buffer.byteLength(serialized)+' 字节；没有执行测试。');
}

export {child,compactState,mutate};
const args=process.argv.slice(2),workerArg=args.find(arg=>arg.startsWith('--worker='));
if(process.argv[1]&&resolve(process.argv[1])===scriptFile)try{
 if(workerArg){const path=bounded(workerArg.slice('--worker='.length)),config=await load(path),stage=args.find(arg=>arg.startsWith('--stage='))?.slice('--stage='.length);if(!['prepare','baseline',...scenarios].includes(stage))throw Error('未知模拟阶段');await worker(config,stage);}
 else await main(args);
}catch(error){console.error(error?.stack??String(error));process.exitCode=1;}
