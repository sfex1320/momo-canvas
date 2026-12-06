/** 回归编排与报告；测试执行和输入判定分别由 QA 核心模块负责。 */
import {readdir,mkdir,readFile,stat} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolve,join,relative} from 'node:path';
import {cpus} from 'node:os';
import ts from 'typescript';
import {dependencies,historicalFailures,continuousKnownFailures,expectedCaseFailures,nativeGroups,testExecutionPolicy,policyVersion,fixtureRoots as knownFixtureRoots,smokeTests,parallelModules,testOverrides} from './qa/p13-integ-policy.mjs';
import {dependencySchemaVersion} from './qa/deps-hook.mjs';
import {readResultsCache,resultsCacheMaxCharacters} from './qa/results-cache.mjs';
export {readResultsCache,compactResultsCache} from './qa/results-cache.mjs';
export {writeResultsCache,createJsonWriter} from './qa/integ-cache-io.mjs';
export {estimatePlan} from './qa/integ-schedule.mjs';
export {restoreInputSet,planOutput} from './qa/integ-report.mjs';
import {writeResultsCache,writeJson} from './qa/integ-cache-io.mjs';
import {estimatePlan} from './qa/integ-schedule.mjs';
import {planOutput,cacheOutput} from './qa/integ-report.mjs';
import {createExecutionState,executePlanTests,mergeShards} from './qa/integ-execution.mjs';
import {slash,hash,within,local,sort,walk,sourceFiles,scriptClosure,auditResources,behaviorEnvironment,conservativeFiles,updateInputs,reusableDependencies,rawSourceReason,hashCounts,inputSnapshots,compilationTotals,productionSnapshots,refreshCompilation,flushCompiled,fingerprint,artifacts,cacheDecision,runnerFile,typeLoaderFile,typeHookFile,driverCoreFiles,jsonFile} from './qa/integ-inputs.mjs';
import {checkBundleProbes} from './qa/bundle-check.mjs';
import {discoverTests,readOutsideRegistry,legacyTest,testFile,testFamily,productionTests} from './qa/p18-integ-discovery.mjs';

/** 清单与合成验收共用；不执行测试，也不执行测试模块的顶层代码。 */
export async function createPlan({root=process.cwd(),env=process.env,args=[],tests,overrides={},fixtureRoots=knownFixtureRoots,logicalCores=cpus().length,isolateEvidence=tests===undefined,hashInputs=true}={}){
 root=resolve(root);local(process.cwd(),root,'root');
 const defaultCache=resolve(root,'work/build-cache/p13-integ'),cache=local(root,env.MOMO_QA_CACHE??defaultCache,'MOMO_QA_CACHE'),evidence=local(root,env.MOMO_QA_EVIDENCE??cache,'MOMO_QA_EVIDENCE'),dist=local(root,env.MOMO_QA_DIST??join(cache,'dist'),'MOMO_QA_DIST');
 const registry=await readOutsideRegistry(root),names=tests??await discoverTests(root),only=args.filter(a=>!a.startsWith('--'));
 const families=sort(names.map(testFamily)),familyArgs=args.filter(a=>a.startsWith('--family=')),family=familyArgs[0]?.slice(9),outsideOnly=args.includes('--outside-only');
 if(familyArgs.length>1||familyArgs.length&&(!family||!families.includes(family)))throw Error('未知或重复家族：'+(family??'')+'；可用：'+families.join('、'));
 const excluded=Object.fromEntries(Object.entries(registry.exclusions).map(([name,row])=>[name,row.reason]));
 const inScope=name=>(!family||testFamily(name)===family)&&(!outsideOnly||!legacyTest(name));
 const available=names.filter(n=>!excluded[n]);
 let selected=available.filter(n=>inScope(n)&&(!only.length||only.some(a=>n===a||n==='test-'+a+'.mjs'||testFile(n)===a)));
 if(!tests&&!only.length&&!family&&!outsideOnly){
  if(!excluded['p12-text-real-e2e.mjs']&&await stat(join(root,'scripts/p12-text-real-e2e.mjs')).catch(()=>undefined))selected.push('p12-text-real-e2e.mjs');
  if(available.includes('test-parts-pdf-font-fallback.mjs'))selected.push('test-parts-pdf-font-fallback.mjs#native');
 }
 const options=name=>({...testOverrides[name],...overrides[name]}),deps=name=>options(name).dependencies??dependencies[name]??[];
 const smokeNames=available.filter(n=>inScope(n)&&(options(n).smoke??smokeTests[n]));
 if(args.includes('--smoke'))selected=smokeNames;else if(!family&&!outsideOnly)selected.push(...smokeNames);
 if(!selected.length)throw Error('没有匹配的叶子测试：'+[...only,family??'',outsideOnly?'outside-only':''].filter(Boolean).join('、'));
 const seen=new Set(),active=new Set(),ordered=[];
 function visit(name){if(excluded[name])throw Error('前置测试已排除：'+name+'：'+excluded[name]);if(seen.has(name))return;if(active.has(name))throw Error('循环依赖：'+name);active.add(name);deps(name).forEach(visit);active.delete(name);seen.add(name);ordered.push(name);}selected.forEach(visit);
 const speed=args.includes('--normal')?'normal':args.includes('--full')?'full':env.MOMO_QA_SPEED==='normal'?'normal':'full',requestedJobs=Number(env.MOMO_QA_JOBS??(speed==='full'?12:6)),requestedBrowser=Number(env.MOMO_QA_BROWSER_JOBS??(speed==='full'?6:4));
 if(!Number.isSafeInteger(requestedJobs)||requestedJobs<1||!Number.isSafeInteger(requestedBrowser)||requestedBrowser<1||!Number.isSafeInteger(logicalCores)||logicalCores<1)throw Error('并发数与逻辑核数必须是正整数');
 const jobs=Math.min(requestedJobs,logicalCores,speed==='full'?12:6),browserJobs=Math.min(jobs,requestedBrowser,speed==='full'?6:4),port=Number(env.MOMO_QA_PORT??1510),portEnd=Number(env.MOMO_QA_PORT_END??port+(speed==='full'?59:39));
 if(port<=1860&&portEnd>=1761)throw Error('QA 端口不得包含 Windows 保留段 1761–1860');
 if(!Number.isInteger(port)||!Number.isInteger(portEnd)||port<1024||portEnd>65535||portEnd<port||portEnd-port+1<jobs)throw Error('端口范围不足以隔离并行测试');
 const config=(await readdir(root)).filter(n=>/^(?:package\.json|(?:package-lock|npm-shrinkwrap)\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|tsconfig.*\.json|vite\.config\.ts|Cargo\.(?:toml|lock))$/.test(n));
 const plan={root,cache,evidence,dist,resultsFile:local(root,env.MOMO_QA_RESULTS_CACHE??'work/build-cache/integ-cache/results.json','MOMO_QA_RESULTS_CACHE'),baseline:env.MOMO_QA_BASELINE_REF??'38cbc0a6de3cd379e12c9cc4d1cf4e0502fcbe4c',port,portEnd,speed,logicalCores,concurrency:{jobs,browserJobs},environment:behaviorEnvironment(env),args,noCache:args.includes('--no-cache')||env.MOMO_QA_NO_CACHE==='1',tests:[],excluded,exclusionDetails:registry.exclusions,discovery:{total:names.length,included:available.length,outside:available.filter(n=>!legacyTest(n)).length,legacy:available.filter(legacyTest).length,excluded:names.filter(n=>excluded[n]).length,families:Object.fromEntries(families.map(f=>[f,available.filter(n=>testFamily(n)===f).length]))},selection:{family,outsideOnly},expectedFailures:{historical:historicalFailures,continuous:continuousKnownFailures,cases:expectedCaseFailures,outside:registry.expectedFailures},fixtureSets:{},inputSets:{}};
 plan.node=process.version;plan.configFiles=config;plan.driverInputs={policyVersion,dependencySchemaVersion,core:Object.fromEntries(await Promise.all(driverCoreFiles.map(async file=>[file.split(/[\\/]/).pop(),await readFile(file).then(hash)]))),policyScope:'每个测试自己的生效条目'};
 const saved=hashInputs?await readResultsCache(plan.resultsFile):undefined,records=saved?.schemaVersion===2?saved.tests??{}:{},durations=await jsonFile(env.MOMO_QA_DURATIONS_FILE?local(root,env.MOMO_QA_DURATIONS_FILE,'MOMO_QA_DURATIONS_FILE'):join(root,'work/seq-durations.json'))??{};let rust;
 plan.fingerprintEvidence={...saved?.fingerprintEvidence};
 plan.buildEstimates=Object.fromEntries(['tsc','build'].map(name=>[name,records[name]?.elapsedMs>0?records[name].elapsedMs:durations[name]>0?durations[name]:30000]));
 const expanded=[];
 for(const baseScript of ordered){
  const option=options(baseScript),closure=await scriptClosure(root,baseScript,{resolveSources:hashInputs});let count;
  if(option.shards){
   count=typeof option.shards==='number'?option.shards:option.shards[speed];
   if(!Number.isSafeInteger(count)||count<1||count>256)throw Error(baseScript+' 的分片数必须是 1–256 的整数');
   const reads=new Set();for(const [file,text]of closure.modules){const ast=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);const visit=node=>{if(ts.isPropertyAccessExpression(node)&&node.expression.getText(ast)==='process.env')reads.add(node.name.text);if(ts.isElementAccessExpression(node)&&node.expression.getText(ast)==='process.env'&&ts.isStringLiteralLike(node.argumentExpression))reads.add(node.argumentExpression.text);ts.forEachChild(node,visit);};visit(ast);}
   if(!['MOMO_QA_SHARD_INDEX','MOMO_QA_SHARD_COUNT'].every(key=>reads.has(key)))throw Error(baseScript+' 声明分片，但测试及其本地辅助模块未支持分片环境变量');
  }
  for(let index=0;index<(count??1);index++)expanded.push({script:count?baseScript+'#shard-'+(index+1)+'-of-'+count:baseScript,baseScript,option,closure,...(count?{shard:{index,count}}:{})});
 }
 for(const {script,baseScript,option,closure,shard}of expanded){
  const group=option.group??nativeGroups[baseScript]??'offline',execution=testExecutionPolicy(baseScript),audit=auditResources(baseScript,closure,group,option);
  const previous=reusableDependencies(records[script]),mode=previous?.mode??'conservative',reason=previous?.reasons??['尚无完整的成功运行时依赖报告'];
  const fixedFiles=[testFile(script),...config];
  if(script.endsWith('.test.ts'))for(const file of [typeLoaderFile,typeHookFile])if(within(root,file))fixedFiles.push(slash(relative(root,file)));
  if(group!=='offline'||audit.audit.some(r=>r.includes('原生编译'))){rust??=[...(await walk(root,'src-tauri',{skip:[join(root,'src-tauri/target')]})).map(f=>f.path),'.cargo/config.toml',...await sourceFiles(root,'.cargo')];fixedFiles.push(...rust);}
  const smoke=option.smoke??smokeTests[baseScript],cachedMs=records[script]?.elapsedMs,baseMs=records[baseScript]?.workMs??records[baseScript]?.elapsedMs,measured=Number.isFinite(cachedMs)&&cachedMs>0?cachedMs:Number.isFinite(baseMs)&&baseMs>0?baseMs/(shard?.count??1):undefined,seqMs=durations[baseScript],estimatedMs=measured??(Number.isFinite(seqMs)&&seqMs>0?seqMs/(shard?.count??1):30000);
  const redirects=Object.fromEntries([...closure.modules.keys()].filter(f=>parallelModules[f]).map(f=>[f,parallelModules[f]]));
  const expectedCases=(option.expectedCases??expectedCaseFailures[baseScript]??[]).map(row=>typeof row==='string'?{case:row}:row);
  if(expectedCases.some(row=>!row||typeof row.case!=='string'||!row.case.trim())||new Set(expectedCases.map(row=>row.case)).size!==expectedCases.length)throw Error(baseScript+' 的预期失败 case id 无效或重复');
  // 8 万个真实文件的输出压力自测包含创建和回收，只给这一项独立的 15 分钟预算。
  const timeoutMs=option.timeoutMs??(baseScript==='test-p16-integ-output.mjs'?900000:execution.timeoutMs);
  const test={script,baseScript,family:testFamily(baseScript),outside:!legacyTest(baseScript),isolateEvidence:isolateEvidence&&!legacyTest(baseScript),expectedFailure:registry.expectedFailures[baseScript],requiresDist:productionTests.has(baseScript),...(shard?{shard}:{}),group,...execution,timeoutMs,dependencies:deps(baseScript),lane:option.lane??(execution.exclusive?'serial':audit.lane),audit:[...audit.audit,...(option.lane==='serial'&&audit.lane!=='serial'?['策略指定独占（聚合子测试共享资源）']:[]),...(execution.exclusive?['计时敏感取消检查独占']:[])],redirects,expectedCases,estimatedMs,durationSource:measured!==undefined?'cache':Number.isFinite(seqMs)&&seqMs>0?'seq-durations':'fallback-30s',smoke:smoke??false,alwaysRun:!!(option.alwaysRun||smoke||execution.timingSensitive||audit.timing||registry.expectedFailures[baseScript]),inputs:{fixedFiles:sort(fixedFiles),staticScripts:closure.files,srcEntries:closure.roots,files:[],fixtureRoots:option.fixtures??fixtureRoots}};
  test.inputs.fixturesDeclared=option.fixtures!==undefined;test.inputs.forceRawReason=rawSourceReason(closure);
  await updateInputs(plan,test,hashInputs?(mode==='runtime'?previous.files.map(f=>f.path):await conservativeFiles(plan)):[...closure.files,...closure.roots],mode,reason,mode==='runtime'?previous.directories:[],previous?.fixtureInputs,Object.fromEntries((previous?.files??[]).map(f=>[f.path,{sources:f.sources,access:f.access}])),previous?.directoryNames,previous?.fixtureCollection);
  test.hashCounts={compiled:0,raw:0};
  if(hashInputs){
  const value=await fingerprint(plan,test);test.fingerprint=value.fingerprint;test.fingerprintParts=value.fingerprintParts;const fixtureSet=value.fixtureSet;plan.fixtureSets[fixtureSet]=value.fixtures;test.inputs.fixtureSet=fixtureSet;
  }
  const fileSet=hash(JSON.stringify(test.inputs.files));plan.inputSets[fileSet]=test.inputs.files;test.inputs.fileSet=fileSet;Object.defineProperty(test.inputs,'files',{enumerable:false});plan.tests.push(test);
 }
 // W17 全量静态预检 657 入口实测 534 秒；缺历史时按 850ms/入口估算，快档不能沿用旧固定 180 秒。
 const bundleEntries=sort(ordered.map(name=>name.split('#')[0])).length,bundleHistory=await jsonFile(join(plan.evidence,'bundle-check/summary.json'));
 const measuredBundle=Number.isFinite(bundleHistory?.elapsedMs)&&bundleHistory.elapsedMs>0&&Array.isArray(bundleHistory.results)&&bundleHistory.results.length>0;
 plan.bundleEstimate={uniqueEntries:bundleEntries,estimatedMs:Math.ceil(bundleEntries*(measuredBundle?bundleHistory.elapsedMs/bundleHistory.results.length:850)),source:measuredBundle?'prior-bundle-check':'fallback-850ms-per-entry'};
 if(args.includes('--quick')){
  const quickSeconds=Number(args.find(a=>a.startsWith('--quick-seconds='))?.split('=')[1]??env.MOMO_QA_QUICK_SECONDS??60);
  if(!Number.isFinite(quickSeconds)||quickSeconds<=0)throw Error('快档阈值必须是正秒数');
  const byBase=new Map();for(const test of plan.tests){if(!byBase.has(test.baseScript))byBase.set(test.baseScript,[]);byBase.get(test.baseScript).push(test);}
  const safe=name=>byBase.get(name)?.every(t=>t.smoke||t.group==='offline'&&!t.timingSensitive&&!t.audit.some(r=>/原生|计时|性能/.test(r))&&!/perf|benchmark|bench|vspeed|timing|gpu|native|cargo|(?:^|-)real(?:-|\.)/i.test(t.baseScript)&&!t.shard&&t.durationSource!=='fallback-30s'&&t.estimatedMs<=quickSeconds*1000);
  const eligible=new Map();const choose=(name,stack=new Set())=>{if(eligible.has(name))return eligible.get(name);if(stack.has(name)||!safe(name))return false;stack.add(name);const pass=byBase.get(name).every(t=>t.dependencies.every(d=>choose(d,new Set(stack))));eligible.set(name,pass);return pass;};
  const all=plan.tests;plan.tests=all.filter(t=>choose(t.baseScript));
  plan.quick={thresholdSeconds:quickSeconds,bundleCheck:true,selected:sort(plan.tests.map(t=>t.baseScript)),excluded:sort(all.filter(t=>!plan.tests.includes(t)).map(t=>t.baseScript)),note:'仅用于中间迭代；提交前必须整套回归。无历史耗时或真实夹具重测试不入选，链路冒烟每次必跑。'};
 }
 plan.fingerprintsComputed=hashInputs;plan.discovery.selected=sort(plan.tests.map(t=>t.baseScript)).length;plan.requiresDist=plan.tests.some(t=>t.requiresDist);plan.hashCounts=plan.tests.reduce((all,t)=>({compiled:all.compiled+t.hashCounts.compiled,raw:all.raw+t.hashCounts.raw}),{compiled:0,raw:0});
 await flushCompiled(plan);
 return plan;
}
async function oldEvidence(root){
 const files=execFileSync('git',['ls-files','-z','--','docs/qa'],{cwd:root,encoding:'utf8'}).split('\0').filter(f=>f&&!f.startsWith('docs/qa/p13/')),rows={};
 for(const file of files)rows[file]=await readFile(resolve(root,file)).then(hash,()=>null);return rows;
}
async function sourceDigest(root,dir='src'){const rows=[];for(const file of await sourceFiles(root,dir))rows.push([file,await readFile(resolve(root,file)).then(hash,()=>null)]);return hash(JSON.stringify(rows));}
/** 不执行测试、不改结果缓存；与执行器共用判断，按需更新独立编译摘要缓存。 */
export async function explainCache(plan,{env=process.env}={}){
 const saved=await readResultsCache(plan.resultsFile),records=saved?.schemaVersion===2?saved.tests??{}:{},completed=new Map(),shards=new Map(),rows=[];
 for(const test of plan.tests){
  const dependencyResults=[];
  for(const script of test.dependencies){const row=completed.get(script),producer=plan.tests.find(t=>t.script===script);dependencyResults.push({script,status:row?.status,fingerprint:row?.fingerprint,artifacts:producer?(await artifacts(plan,producer))?.digest:undefined});}
  const inputs=await fingerprint(plan,test,{dependencyResults}),previous=records[test.script];
  let notRun=test.group!=='offline'&&env['MOMO_QA_RUN_'+test.group.toUpperCase()]!=='1'?'未启用 '+test.group:undefined;
  if(test.group==='python'&&!notRun&&(!env.MOMO_QA_PYTHON||!env.MOMO_POSTER_MODELS))notRun='缺少显式 Python / OCR / LaMa 模型路径';
  const decision=await cacheDecision(plan,test,previous,inputs,{notRun});
  const dependencyMiss=test.dependencies.filter(name=>!completed.get(name)?.wouldReuse);if(dependencyMiss.length)decision.condition='前置生产者 '+dependencyMiss.join('、')+' 将执行；命中判断以其仍成功且实际产物不变为条件';
  rows.push({script:test.script,...decision,dependencyCollection:{mode:test.inputs.mode,reasons:test.inputs.reasons,fileCount:test.inputs.files.length}});
  const row={...previous,script:test.script,shard:test.shard,status:previous?.status??'not-run',exitCode:previous?.exitCode??null,fingerprint:inputs.fingerprint,wouldReuse:decision.hit};completed.set(test.script,row);
  if(test.shard){if(!shards.has(test.baseScript))shards.set(test.baseScript,[]);const group=shards.get(test.baseScript);group.push(row);if(group.length===test.shard.count)completed.set(test.baseScript,{...mergeShards(test,group.map(r=>({...r,cached:true}))),wouldReuse:group.every(r=>r.wouldReuse)});}
 }
 await flushCompiled(plan);
 return {speed:plan.speed,executed:false,hits:rows.filter(r=>r.hit).length,misses:rows.filter(r=>!r.hit).length,hashCounts:plan.hashCounts,compilation:plan.compilation,tests:rows};
}
/** 临时伪项目也使用同一调度器；生产 CLI 使用当前工作区和完整发现清单。 */
export async function runPlan(plan,{env=process.env,onEvent=()=>{},verifyWorkspace=true,resultsCacheMaxCharacters:cacheLimit=resultsCacheMaxCharacters,cacheWriter=writeResultsCache}={}){
 await flushCompiled(plan);compilationTotals.set(plan,{...plan.compilation});inputSnapshots.delete(plan);productionSnapshots.delete(plan);
 const start=Date.now(),phase=env.MOMO_QA_RUN_LABEL??'run-'+new Date().toISOString().replaceAll(/[:.]/g,'-');
 await mkdir(plan.cache,{recursive:true});await mkdir(plan.evidence,{recursive:true});
 const git=verifyWorkspace&&await stat(join(plan.root,'.git')).catch(()=>undefined);
 if(git)execFileSync('git',['cat-file','-e',plan.baseline+'^{tree}'],{cwd:plan.root,stdio:['ignore','ignore','pipe']});
 const initialEvidence=git?await oldEvidence(plan.root):{},productSha256=await sourceDigest(plan.root),saved=await readResultsCache(plan.resultsFile),records=saved?.schemaVersion===2?saved.tests??{}:{};
 const config={};for(const file of plan.configFiles)config[file]=await readFile(join(plan.root,file)).then(hash,()=>null);
 const summary={schemaVersion:2,...plan,node:process.version,phase,startedAt:new Date().toISOString(),productSha256,oldEvidenceFiles:Object.keys(initialEvidence).length,verificationInputs:{scripts:await sourceDigest(plan.root,'scripts'),fixtures:hash(JSON.stringify(plan.fixtureSets)),config,node:process.version,environment:hash(JSON.stringify(plan.environment)),tests:plan.tests.map(t=>({script:t.script,fingerprint:t.fingerprint}))},results:[],shardResults:[],expectedFailureTable:[],maxParallel:0,exclusivePosition:'last'};
 let persistQueue=Promise.resolve();const state=createExecutionState(plan,records,summary),{pendingCacheResults}=state;
 function totals(){
  for(const [key,status]of Object.entries({passed:'passed',expectedFailed:'expected-failure',failed:'failed',notRun:'not-run'}))summary[key]=summary.results.filter(r=>r.status===status).length;
  summary.cached=summary.results.filter(r=>r.cached).length;summary.elapsedMs=Date.now()-start;summary.compilation=refreshCompilation(plan);
  summary.hashCounts=[...summary.results.filter(r=>!r.shards),...summary.shardResults].reduce((all,r)=>{const counts=r.runtimeDependencies?hashCounts(r.runtimeDependencies.files):r.hashCounts??{compiled:0,raw:0};return {compiled:all.compiled+counts.compiled,raw:all.raw+counts.raw};},{compiled:0,raw:0});
  summary.verificationInputs.tests=plan.tests.map(t=>({script:t.script,fingerprint:t.fingerprint}));
  const executions=[...summary.results.filter(r=>!r.shards),...summary.shardResults];
  summary.dependencyCollection={runtime:executions.filter(r=>r.runtimeDependencies?.mode==='runtime').length,conservative:executions.filter(r=>r.runtimeDependencies?.mode==='conservative').length,fallbacks:executions.filter(r=>r.runtimeDependencies?.mode==='conservative').map(r=>({script:r.script,reasons:r.runtimeDependencies.reasons}))};
  summary.timingSensitiveTests=summary.results.filter(r=>r.timingSensitive).map(({script,exitCode,status,timingAttempts,passedAfterRetry,log})=>({script,exitCode,status,timingAttempts,passedAfterRetry,log}));
  summary.unexpectedPasses=Object.entries({...historicalFailures,...plan.expectedFailures.outside}).filter(([script])=>summary.results.some(r=>r.script===script&&r.status==='passed')).map(([script,known])=>({script,reason:known.reason,message:'预期失败已通过，请清除登记'}));
  summary.expectedFailureTable=[...Object.entries(plan.expectedFailures.outside).map(([script,known])=>({script,...known,actual:summary.results.find(r=>r.script===script)?.status??'未选择'})),...Object.entries(historicalFailures).map(([script,known])=>({script,...known,actual:summary.results.find(r=>r.script===script)?.status??'未选择'})),...continuousKnownFailures.map(row=>({script:'test-vector-continuous-gradient-real.mjs',...row,actual:summary.results.find(r=>r.script==='test-vector-continuous-gradient-real.mjs')?.matrix?.find(r=>r.group===row.group)?.status??'未执行'})),...Object.entries(expectedCaseFailures).flatMap(([script,rows])=>rows.map(row=>({script,...row,actual:summary.results.find(r=>r.script===script)?.caseResults?.find(r=>r.case===row.case)?.status??'未上报'})))];
 }
 function persist(){persistQueue=persistQueue.then(async()=>{
  totals();summary.updatedAt=new Date().toISOString();
  const pending=[...pendingCacheResults];
  const saved=await cacheWriter(plan.resultsFile,{schemaVersion:2,node:process.version,updatedAt:summary.updatedAt,fingerprintEvidence:plan.fingerprintEvidence,tests:records},{maxCharacters:cacheLimit,root:plan.root,currentTests:plan.tests.map(test=>test.script),rerunTests:pending,onError:message=>{if(summary.cacheWriteError!==message)console.error(message);summary.cacheWriteError=message;}});
  summary.cacheWrite=saved;
  if(saved.written){delete summary.cacheWriteError;for(const name of pending)pendingCacheResults.delete(name);}
  await writeJson(join(plan.evidence,'summary.json'),summary);await writeJson(join(plan.evidence,phase+'.json'),summary);
 });return persistQueue;}
 await executePlanTests({plan,env,records,onEvent,persist,phase,summary,state});
 summary.finishedAt=new Date().toISOString();summary.productUnchanged=productSha256===await sourceDigest(plan.root);const afterEvidence=git?await oldEvidence(plan.root):{};summary.oldEvidenceChanges=Object.keys(initialEvidence).filter(f=>initialEvidence[f]!==afterEvidence[f]);
 if(!summary.productUnchanged||summary.oldEvidenceChanges.length)for(const row of [...summary.results,...summary.shardResults]){row.cacheable=false;records[row.script]={...row};}
 const index=n=>n==='tsc'?-2:n==='build'?-1:plan.tests.findIndex(t=>t.script===n||t.baseScript===n);summary.results.sort((a,b)=>index(a.script)-index(b.script));summary.shardResults.sort((a,b)=>index(a.script)-index(b.script));await flushCompiled(plan);await persist();summary.exitCode=summary.failed||!summary.productUnchanged||summary.oldEvidenceChanges.length?1:0;await persist();return summary;
}
const outputError=error=>String(error).replace(/\s+/g,' ').slice(0,800);
async function main(){
 const args=process.argv.slice(2),plan=await createPlan({args,hashInputs:!args.includes('--list-structure')});if(args.some(a=>['--list','--list-structure','--dry-run','--inputs'].includes(a))){console.log(JSON.stringify(planOutput(plan,args.includes('--verbose')),null,2));return;}
 if(args.includes('--explain-cache')){console.log(JSON.stringify(cacheOutput(await explainCache(plan),args.includes('--verbose')),null,2));return;}
 if(args.includes('--estimate')){console.log(JSON.stringify(estimatePlan(plan),null,2));return;}
 if(args.includes('--bundle-check')||args.includes('--quick')){
  const bundlePlan=args.includes('--quick')?await createPlan({args:args.filter(a=>a!=='--quick'&&!a.startsWith('--quick-seconds='))}):plan;
  const precheck=await checkBundleProbes(bundlePlan,{onResult:row=>{console.log('BUNDLE '+row.status.toUpperCase()+' '+row.script+' '+row.elapsedMs+'ms'+(row.errors.length?'：'+outputError(row.errors[0].error):''));}});
  console.log(JSON.stringify({mode:'bundle-check',speed:precheck.speed,passed:precheck.passed,failed:precheck.failed,unsupported:precheck.unsupported,partial:precheck.partial,elapsedMs:precheck.elapsedMs,report:join(bundlePlan.evidence,'bundle-check/summary.json'),exitCode:precheck.exitCode}));
  if(args.includes('--bundle-check')||precheck.exitCode){process.exitCode=precheck.exitCode;return;}
 }
 const summary=await runPlan(plan);console.log(JSON.stringify({speed:summary.speed,passed:summary.passed,expectedFailed:summary.expectedFailed,failed:summary.failed,notRun:summary.notRun,unexpectedPasses:summary.unexpectedPasses,cached:summary.cached,cacheWrite:summary.cacheWrite,cacheWriteError:summary.cacheWriteError,hashCounts:summary.hashCounts,compilation:summary.compilation,elapsedMs:summary.elapsedMs,maxParallel:summary.maxParallel,oldEvidenceChanges:args.includes('--verbose')?summary.oldEvidenceChanges:summary.oldEvidenceChanges.slice(0,10),oldEvidenceChangeCount:summary.oldEvidenceChanges.length,summary:join(plan.evidence,'summary.json'),exitCode:summary.exitCode}));process.exitCode=summary.exitCode;
}
if(process.argv[1]&&resolve(process.argv[1])===runnerFile)await main();
