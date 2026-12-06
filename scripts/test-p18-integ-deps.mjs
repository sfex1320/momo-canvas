/** W15：真实采集入口 + 临时假输入验证缓存边界，不修改项目源码，不运行完整回归。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {resolve,join,dirname,relative,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {createHash,randomUUID} from 'node:crypto';
import {createPlan} from './run-p13-integ.mjs';
import {readDependencyReport,dependencySchemaVersion} from './qa/deps-hook.mjs';
import {fixtureRoots} from './qa/p13-integ-policy.mjs';

const root=process.cwd(),args=process.argv.slice(2),captureOnly=args.includes('--capture-only'),probeOnly=args.includes('--probe-only');
assert.ok(args.every(a=>['--capture-only','--probe-only'].includes(a)),'只支持 --capture-only 或 --probe-only');
assert.ok(!(captureOnly&&probeOnly),'采集模式与探针模式不能同时使用');
const cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p18-w15/deps'),evidence=resolve(process.env.MOMO_QA_EVIDENCE??cache);
for(const path of [cache,evidence]){const rel=relative(root,path);assert.ok(/^G:[\\/]/i.test(path)&&!isAbsolute(rel)&&!rel.split(/[\\/]/).includes('..'),'输出必须在当前 G 盘工作区');await fs.mkdir(path,{recursive:true});}
const hook=pathToFileURL(resolve('scripts/qa/deps-hook.mjs')).href,runner=resolve('scripts/run-p13-integ.mjs');
const hash=text=>createHash('sha256').update(text).digest('hex'),slash=s=>s.replaceAll('\\','/');
const cases=[
 {script:'test-vector-hotspots.mjs',source:'src/core/vectorRebuild/structured/raster.ts',kind:'未调用 Vite 的共用 helper'},
 {script:'test-vector-vspeed-timings.mjs',source:'src/core/vectorRebuild/structuredCandidate.ts',kind:'未调用 Vite 的共用 helper'},
 {script:'test-vector-reference-projective-faces.mjs',source:'src/core/vectorRebuild/projectiveFaces.ts',kind:'esbuild 同步桥'},
 {script:'test-vector-reference-projective-projection.mjs',source:'src/core/vectorRebuild/projectiveProjection.ts',kind:'esbuild 同步桥'},
 {script:'test-vector-reference-projective-redraw.mjs',source:'src/core/vectorRebuild/projectiveRedraw.ts',kind:'esbuild 同步桥'},
 {script:'test-vector-reference-projective-visibility.mjs',source:'src/core/vectorRebuild/projectiveVisibility.ts',kind:'esbuild 同步桥'},
 {script:'test-enhance-engines.mjs',source:'src/core/enhanceVector.ts',kind:'自建 Vite（含模型重绘子测试）',argv:['--no-listen']},
 {script:'test-enhance-visibility.mjs',source:'src/modules/canvas/nodes/EnhanceLocalNode.tsx',kind:'自建 Vite',argv:['--no-listen']},
];
const fixtureBoundaries=[];
const json=async(path,value)=>{await fs.mkdir(dirname(path),{recursive:true});await fs.writeFile(path,JSON.stringify(value,null,2));};
function execute(file,argv,{cwd=root,env=process.env}={}){return new Promise((done,reject)=>{
 const started=Date.now(),child=spawn(process.execPath,[file,...argv],{cwd,env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
 child.stdout.on('data',b=>{stdout+=b;});child.stderr.on('data',b=>{stderr+=b;});child.once('error',reject);
 child.once('close',(code,signal)=>done({code,signal,pid:child.pid,stdout,stderr,elapsedMs:Date.now()-started}));
});}
async function collect(script,{cwd=root,dir,port=Number(process.env.MOMO_QA_PORT??1970),argv=[],integration='1',roots=fixtureRoots}={}){
 await fs.mkdir(dir,{recursive:true});const runId=randomUUID(),reportFile=join(dir,'deps.jsonl');await fs.rm(reportFile,{force:true});
 const env={...process.env,TEMP:dir,TMP:dir,TMPDIR:dir,MOMO_P13_INTEG:integration,MOMO_QA_CACHE:dir,MOMO_QA_EVIDENCE:dir,MOMO_QA_OUT:dir,MOMO_QA_VITE_CACHE:join(dir,'vite'),MOMO_QA_PORT:String(port),QA_PORT:String(port),MOMO_QA_DEPS_ROOT:cwd,MOMO_QA_DEPS_RUN:runId,MOMO_QA_DEPS_OUT:reportFile,MOMO_QA_DEPS_FIXTURES:JSON.stringify(roots),NODE_OPTIONS:[process.env.NODE_OPTIONS,'--import='+hook].filter(Boolean).join(' ')};
 for(const key of ['VECTOR_PROJECTION_EVIDENCE_DIR','VECTOR_VISIBILITY_EVIDENCE_DIR','VECTOR_PROJECTIVE_EVIDENCE_DIR'])env[key]=dir;
 const result=await execute(join(cwd,'scripts',script),argv,{cwd,env});await fs.writeFile(join(dir,'test.log'),result.stdout+result.stderr);
 const reportStarted=Date.now(),report=await readDependencyReport(reportFile,{root:cwd,runId,pids:[result.pid],entry:'scripts/'+script,fixtureRoots:roots});
 return {script,exitCode:result.code,signal:result.signal,elapsedMs:result.elapsedMs,reportMs:Date.now()-reportStarted,log:slash(relative(root,join(dir,'test.log'))),...report};
}

/** 采集清单来自真实测试；文件内容用临时假输入替代，CLI 仍走生产 createPlan/explainCache。 */
async function cacheBoundary(row,source,{inputRoot=root,checkFixtures=[]}={}){
 const started=Date.now(),timing={explainMs:[]};
 assert.equal(row.mode,'runtime',row.script+' 未完整采集：'+row.reasons.join('；'));
 assert.ok(row.files.includes(source),row.script+' 未采集实际依赖 '+source);
 const snapshot=await fs.mkdtemp(join(cache,'fingerprint-')),alias='test-vector-deps.mjs';
 const unrelatedCandidates=['src/App.tsx','src/main.tsx','docs/agent/OPEN_SOURCE_MASTER_V2.md','src/a.mjs'];
 let unrelated;for(const path of unrelatedCandidates)if(!row.files.includes(path)&&(await fs.stat(join(inputRoot,path)).catch(()=>undefined))?.isFile()){unrelated=path;break;}
 assert.ok(unrelated,'no existing unrelated file');
 for(const path of [...row.files,...row.directories,...(row.directoryNames??[]),...Object.values(row.fixtureInputs??{}).flat()])assert.ok(typeof path==='string'&&!isAbsolute(path)&&!/^\w:/.test(path)&&!path.includes('\\')&&!path.split('/').includes('..'),'unsafe dependency path');
 assert.ok(!row.files.includes(unrelated));
 const put=async(path,value)=>{await fs.mkdir(dirname(join(snapshot,path)),{recursive:true});await fs.writeFile(join(snapshot,path),value);};
 // 不复制 node_modules、业务夹具或整仓；这里检验的是采集清单与缓存失效的合同。
 for(const file of [...row.files,unrelated]){
  const info=await fs.stat(join(inputRoot,file)).catch(()=>undefined);
  if(info?.isDirectory())await fs.mkdir(join(snapshot,file),{recursive:true});
  else if(info||file===unrelated)await put(file,file.endsWith('.json')?'{}\n':'// fingerprint input: '+file+'\n');
 }
 await put('package.json','{"type":"module"}');await put('scripts/'+alias,'// 只读解释，不执行测试\n');await put('work/seed.log','passed\n');
 for(const path of [...row.directories,...(row.directoryNames??[])])if(!await fs.stat(join(snapshot,path)).catch(()=>undefined))await fs.mkdir(join(snapshot,path),{recursive:true});
 const inputs=row.fixtureInputs??{files:[],directories:[],stats:[],outputs:[]};
 for(const path of [...inputs.files,...inputs.stats])if(!await fs.stat(join(snapshot,path)).catch(()=>undefined)){const info=await fs.stat(join(inputRoot,path)).catch(()=>undefined);if(info?.isDirectory())await fs.mkdir(join(snapshot,path),{recursive:true});else if(info)await put(path,'fixture input\n');}
 for(const path of inputs.directories)if(!await fs.stat(join(snapshot,path)).catch(()=>undefined))await fs.mkdir(join(snapshot,path),{recursive:true});
 const env={...process.env,TEMP:snapshot,TMP:snapshot,TMPDIR:snapshot,NODE_OPTIONS:'',MOMO_QA_CACHE:join(snapshot,'work/cache'),MOMO_QA_EVIDENCE:join(snapshot,'work/evidence'),MOMO_QA_RESULTS_CACHE:join(snapshot,'work/results.json'),MOMO_QA_DIST:join(snapshot,'work/dist'),MOMO_QA_PORT:process.env.MOMO_QA_PORT??'1970',MOMO_QA_PORT_END:process.env.MOMO_QA_PORT_END??String(Number(process.env.MOMO_QA_PORT??'1970')+29),MOMO_QA_JOBS:'8'};
 const record={script:alias,status:'passed',exitCode:0,log:'work/seed.log',runtimeDependencies:{schemaVersion:dependencySchemaVersion,mode:'runtime',reasons:[],files:[...row.files,'scripts/'+alias].map(path=>({path,sha256:hash(path),rawSha256:hash(path),hashKind:'raw',hashReason:'依赖采集夹具：按原始字节核验边界',sources:['fs'],access:'data'})),directories:row.directories,directoryNames:row.directoryNames,fixtureInputs:inputs,fixtureCollection:row.fixtureCollection}};
 await json(env.MOMO_QA_RESULTS_CACHE,{schemaVersion:2,tests:{[alias]:record}});
 const planStarted=Date.now();timing.prepareMs=planStarted-started;
 const plan=await createPlan({root:snapshot,env,args:['--normal'],tests:[alias]});timing.planMs=Date.now()-planStarted;record.fingerprint=plan.tests[0].fingerprint;record.fingerprintParts=plan.tests[0].fingerprintParts;
 await json(env.MOMO_QA_RESULTS_CACHE,{schemaVersion:2,fingerprintEvidence:plan.fingerprintEvidence,tests:{[alias]:record}});
 const explain=async()=>{const r=await execute(runner,['--normal','--explain-cache','--verbose',alias],{cwd:snapshot,env});timing.explainMs.push(r.elapsedMs);assert.equal(r.code,0,r.stderr);const result=JSON.parse(r.stdout);assert.equal(result.executed,false);const decision=result.tests.find(t=>t.script===alias);assert.ok(decision,'missing target alias');return decision;};
 const warm=await explain();assert.equal(warm.hit,true,JSON.stringify(warm));
 const original=await fs.readFile(join(snapshot,source));await put(source,'export const changedDependency=2;\n');const changed=await explain();assert.equal(changed.hit,false);
 assert.ok(changed.changes.some(c=>c.component==='files'&&c.files.some(f=>f.path===source&&f.change==='changed')),JSON.stringify(changed));
 await fs.writeFile(join(snapshot,source),original);await put(unrelated,'// unrelated content changed\n');const unrelatedChange=await explain();assert.equal(unrelatedChange.hit,true,JSON.stringify(unrelatedChange));
 const fixtureChanges=[];for(const path of checkFixtures){const original=await fs.readFile(join(snapshot,path));await put(path,"fixture changed\n");const decision=await explain();assert.equal(decision.hit,false);assert.ok(decision.changes.some(c=>c.component.startsWith("fixtures:")&&c.files?.some(f=>f.path===path&&f.change==="changed")));await fs.writeFile(join(snapshot,path),original);fixtureChanges.push({path,hit:decision.hit,changes:decision.changes});}
 timing.totalMs=Date.now()-started;return {timing,fixtureChanges,script:row.script,source,unrelatedSource:unrelated,warmHit:warm.hit,dependencyHit:changed.hit,unrelatedHit:unrelatedChange.hit,changes:changed.changes,snapshot:slash(relative(root,snapshot)),policyNote:'只验证依赖指纹；临时别名不继承计时/冒烟每次必跑策略'};
}

async function probes(){
 const mini=await fs.mkdtemp(join(cache,'probes-'));for(const dir of ['src','scripts','fixtures'])await fs.mkdir(join(mini,dir),{recursive:true});
 const put=(path,text)=>fs.writeFile(join(mini,path),text),vite=pathToFileURL(resolve('scripts/qa/p13-integ-vite.mjs')).href;
 const require=createRequire(import.meta.url),esbuild=pathToFileURL(createRequire(require.resolve('vite/package.json')).resolve('esbuild')).href;
 await put('package.json','{"type":"module"}');await put('src/a.mjs',"export {value} from './b.mjs';");await put('src/b.mjs','export const value=1;');await put('fixtures/input.txt','fixture');
 const options="{configFile:false,root:process.cwd(),cacheDir:process.env.MOMO_QA_VITE_CACHE,optimizeDeps:{entries:[],noDiscovery:true},server:{middlewareMode:true,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'}";
 const build=`import {build} from ${JSON.stringify(esbuild)};await build({entryPoints:['src/a.mjs'],bundle:true,write:false});`;
 const fixtureFiles=["work/build-cache/p14/upscale-fixtures/w15-input.txt","work/build-cache/p16-fixtures/w15-input.txt"];
 for(const path of fixtureFiles){await fs.mkdir(dirname(join(mini,path)),{recursive:true});await put(path,"fixture");}
 const definitions={
  "default-fixtures.mjs":"import {readFile} from \"node:fs/promises\";"+fixtureFiles.map(path=>"await readFile("+JSON.stringify(path)+");").join(""),
  'lazy.mjs':`import {createServer} from ${JSON.stringify(vite)};${build}`,
  'graph.mjs':`import {createServer} from ${JSON.stringify(vite)};const server=await createServer(${options});try{await server.ssrLoadModule('/src/a.mjs');}finally{await server.close();}`,
  'empty.mjs':`import {createServer} from ${JSON.stringify(vite)};const server=await createServer(${options});await server.close();`,
  'unclosed.mjs':`import {createServer} from ${JSON.stringify(vite)};await createServer(${options});process.exit(0);`,
  'child.mjs':"import '../src/a.mjs';",
  'inherited.mjs':"import {spawnSync} from 'node:child_process';const r=spawnSync(process.execPath,['scripts/child.mjs'],{stdio:'inherit'});process.exitCode=r.status;",
  'missing-hook.mjs':"import {spawnSync} from 'node:child_process';const r=spawnSync(process.execPath,['scripts/child.mjs'],{stdio:'inherit',env:{...process.env,NODE_OPTIONS:''}});process.exitCode=r.status;",
  'fixture.mjs':"import {readFile,writeFile} from 'node:fs/promises';await readFile(new URL('../fixtures/input.txt',import.meta.url));await writeFile('fixtures/output.txt','generated');await readFile('fixtures/output.txt');",
 };
 for(const [script,text]of Object.entries(definitions))await put('scripts/'+script,text);
 const rows=[];for(const script of Object.keys(definitions).filter(n=>n!=='child.mjs'))rows.push(await collect(script,{cwd:mini,dir:join(mini,'work',script),integration:'0',roots:script==='default-fixtures.mjs'?fixtureRoots:['fixtures']}));
 await json(join(evidence,'probe-results.json'),rows);
 const get=name=>rows.find(r=>r.script===name);
 for(const row of rows)assert.equal(row.exitCode,0,row.script+' 探针本身失败，见 '+row.log);
 for(const name of ['lazy.mjs','graph.mjs','inherited.mjs','fixture.mjs','default-fixtures.mjs']){assert.equal(get(name).exitCode,0);assert.equal(get(name).mode,'runtime',name+'：'+get(name).reasons.join('；'));}
 for(const name of ['lazy.mjs','graph.mjs','inherited.mjs'])assert.ok(get(name).files.includes('src/b.mjs'),name+' 丢失间接依赖');
 assert.ok(get('graph.mjs').sources.some(s=>s.kind==='vite'&&s.complete&&s.modules>0));
 for(const name of ['empty.mjs','unclosed.mjs','missing-hook.mjs']){assert.equal(get(name).mode,'conservative',name+' 必须保守回退');assert.ok(get(name).reasons.length);}
 assert.ok(get('empty.mjs').reasons.some(r=>r.includes('模块图为空')));
 assert.ok(get('unclosed.mjs').reasons.some(r=>r.includes('未完成上报')||r.includes('来源未结束')));
 assert.ok(get('missing-hook.mjs').reasons.some(r=>r.includes('未继承依赖钩子')));
 assert.ok(get('empty.mjs').reasons.some(r=>r.includes('模块图为空')));
 assert.ok(get('unclosed.mjs').reasons.some(r=>r.includes('未完成上报')||r.includes('来源未结束')));
 assert.ok(get('missing-hook.mjs').reasons.some(r=>r.includes('未继承依赖钩子')));
 assert.deepEqual(get('fixture.mjs').fixtureInputs.files,['fixtures/input.txt']);assert.ok(get('fixture.mjs').fixtureInputs.outputs.includes('fixtures/output.txt'));
 assert.deepEqual(get('default-fixtures.mjs').fixtureInputs.files,fixtureFiles);
 fixtureBoundaries.push(await cacheBoundary(get('default-fixtures.mjs'),'scripts/default-fixtures.mjs',{inputRoot:mini,checkFixtures:fixtureFiles}));
 return rows;
}

const summary={mode:captureOnly?'capture':probeOnly?'probes':'verify',startedAt:new Date().toISOString(),probes:[],tests:[],boundaries:[],fixtureBoundaries,stages:{}};
try{
 if(!captureOnly){const started=Date.now();summary.probes=await probes();summary.stages.probesMs=Date.now()-started;}
 if(!probeOnly){
  const collectStarted=Date.now();let next=0;await Promise.all(Array.from({length:4},async(_,slot)=>{for(;;){const index=next++;if(index>=cases.length)return;const test=cases[index];console.log('采集 '+test.script);const row=await collect(test.script,{dir:join(cache,'tests',test.script.replace('.mjs','')),port:Number(process.env.MOMO_QA_PORT??1970)+slot,argv:test.argv});summary.tests[index]={...test,...row};console.log(row.exitCode+' '+row.mode+' '+test.script+(row.reasons.length?'：'+row.reasons.join('；'):''));}}));
  summary.stages.collectMs=Date.now()-collectStarted;
  if(captureOnly)assert.ok(summary.tests.every(r=>r.exitCode===0),'采集时出现业务测试失败');
  if(!captureOnly)for(const [index,test]of cases.entries()){const row=summary.tests[index];assert.equal(row.exitCode,0,row.script+' 业务测试失败，见 '+row.log);assert.ok(!(row.fixtureInputs?.outputs??[]).some(p=>p.startsWith('docs/qa/')),row.script+' 不得写回历史证据目录');summary.boundaries.push(await cacheBoundary(row,test.source));}
 }
 summary.exitCode=0;
}catch(error){summary.exitCode=1;summary.error=error.stack;console.error(error.stack);}
finally{summary.finishedAt=new Date().toISOString();summary.stages.boundariesMs=summary.boundaries.reduce((sum,row)=>sum+row.timing.totalMs,0);await json(join(evidence,'deps-summary.json'),summary);console.log(JSON.stringify({exitCode:summary.exitCode,probes:summary.probes.length,tests:summary.tests.length,boundaries:summary.boundaries.length,summary:join(evidence,'deps-summary.json')}));process.exitCode=summary.exitCode;}
