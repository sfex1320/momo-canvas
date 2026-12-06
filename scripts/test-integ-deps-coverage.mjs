/** 采集完整性反例：真实子进程、Vite/esbuild 与生产指纹；不修改项目源码。 */
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile,unlink} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {resolve,join,dirname,relative,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {readDependencyReport,dependencySchemaVersion} from './qa/deps-hook.mjs';

const workspace=resolve(dirname(fileURLToPath(import.meta.url)),'..'),slash=s=>s.replaceAll('\\','/');
if(process.argv.includes('--watcher-probe')){
 // workspace 必须真实被监视；work 下的迷你项目会被约定的 ignored 规则整体跳过。
 assert.deepEqual(process.argv.slice(2),['--watcher-probe']);
 const dir=resolve(workspace,process.env.MOMO_QA_CACHE),inside=relative(workspace,dir);
 assert.ok(/^G:[\\/]/i.test(dir)&&!isAbsolute(inside)&&!inside.split(/[\\/]/).includes('..'),'监视器缓存必须在当前 G 盘工作区');
 const {createServer}=await import('vite');
 const server=await createServer({configFile:false,root:workspace,cacheDir:join(dir,'vite'),logLevel:'error',optimizeDeps:{noDiscovery:true,entries:[],include:[]},server:{middlewareMode:true,hmr:false,port:Number(process.env.MOMO_QA_PORT),watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}});
 try{
  await server.ssrLoadModule('/scripts/qa/shard.mjs');
  const wanted=[['scripts/qa','benchmark-invalidation.mjs'],['integrations/eagle/momo-link-inspector','manifest.json']],deadline=Date.now()+60000;
  const contains=([directory,file])=>Object.entries(server.watcher.getWatched()).some(([path,names])=>slash(resolve(path)).toLowerCase()===slash(join(workspace,directory)).toLowerCase()&&names.includes(file));
  while(!wanted.every(contains)&&Date.now()<deadline)await new Promise(done=>setTimeout(done,25));
  assert.ok(wanted.every(contains),'真实监视器必须实际扫描到未加载脚本和夹具哨兵');
  await writeFile(join(dir,'watcher-probe.json'),JSON.stringify({observed:true,wanted,watchedDirectories:Object.keys(server.watcher.getWatched()).length},null,2));
 }finally{await server.close();}
}else{
const {createPlan}=await import('./run-p13-integ.mjs');
const cache=resolve(workspace,process.env.MOMO_QA_CACHE??'work/build-cache/stk5-speed/deps-coverage');
const evidence=resolve(workspace,process.env.MOMO_QA_EVIDENCE??cache);
const port=Number(process.env.MOMO_QA_PORT??'3660');
assert.ok(Number.isInteger(port)&&port>=1024&&port<=65535,'MOMO_QA_PORT 必须是合法 QA 端口');
for(const path of [cache,evidence]){const rel=relative(workspace,path);assert.ok(/^G:[\\/]/i.test(path)&&!isAbsolute(rel)&&!rel.split(/[\\/]/).includes('..'),'输出必须在当前 G 盘工作区');await mkdir(path,{recursive:true});}
const project=await mkdtemp(join(cache,'collector-')),put=async(path,text)=>{await mkdir(dirname(join(project,path)),{recursive:true});await writeFile(join(project,path),text);};
await put('package.json','{"type":"module"}');
await put('scripts/qa/deps-hook.mjs',await readFile(join(workspace,'scripts/qa/deps-hook.mjs')));
const hook=pathToFileURL(join(project,'scripts/qa/deps-hook.mjs')).href,require=createRequire(import.meta.url);
const vite=pathToFileURL(require.resolve('vite')).href;
let esbuildFile;try{esbuildFile=require.resolve('esbuild');}catch(error){if(error.code!=='MODULE_NOT_FOUND')throw error;esbuildFile=createRequire(require.resolve('vite/package.json')).resolve('esbuild');}
const esbuild=pathToFileURL(esbuildFile).href,summary={schemaVersion:1,dependencySchemaVersion,project:slash(relative(workspace,project)),cases:[]};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

async function collect(name,source,{preloads=[],env:extra={},fixtureRoots=['fixtures']}={}){
 const entry='scripts/test-'+name+'.mjs',dir=join(project,'work',name),runId=randomUUID(),reportFile=join(dir,'dependencies.jsonl');await mkdir(dir,{recursive:true});await put(entry,source);
 const env={...process.env,TEMP:dir,TMP:dir,TMPDIR:dir,MOMO_QA_PORT:String(port),QA_PORT:String(port),MOMO_P13_INTEG:'0',MOMO_QA_CACHE:dir,MOMO_QA_EVIDENCE:dir,MOMO_QA_OUT:dir,MOMO_QA_DEPS_ROOT:project,MOMO_QA_DEPS_RUN:runId,MOMO_QA_DEPS_OUT:reportFile,MOMO_QA_DEPS_FIXTURES:JSON.stringify(fixtureRoots),NODE_OPTIONS:'--import='+hook,...extra};
 // 产物覆盖是每次运行的显式合同，不继承外层测试的目录。
 if(!Object.hasOwn(extra,'MOMO_QA_DEPS_DIST'))delete env.MOMO_QA_DEPS_DIST;
 const result=await new Promise((done,reject)=>{
  const child=spawn(process.execPath,[...preloads.flatMap(file=>['--import',pathToFileURL(join(project,file)).href]),'--experimental-strip-types',entry],{cwd:project,env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
  child.stdout.on('data',b=>{stdout+=b;});child.stderr.on('data',b=>{stderr+=b;});
  const timer=setTimeout(()=>{child.kill();reject(Error(name+' 超时'));},120000);
  child.once('error',e=>{clearTimeout(timer);reject(e);});child.once('close',(exitCode,signal)=>{clearTimeout(timer);done({pid:child.pid,exitCode,signal,stdout,stderr});});
 });
 await writeFile(join(dir,'child.log'),result.stdout+result.stderr);assert.equal(result.exitCode,0,name+' 子进程失败：'+result.stderr);
 const report=await readDependencyReport(reportFile,{root:project,runId,pids:[result.pid],entry,fixtureRoots});
 await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2));const record={name,mode:report.mode,reasons:report.reasons,fixtureCollection:report.fixtureCollection,checks:[]};summary.cases.push(record);
 return {entry,dir,runId,reportFile,report,record,pid:result.pid,fixtureRoots};
}
function runtime(row){assert.equal(row.report.mode,'runtime',row.record.name+'：'+row.report.reasons.join('；'));assert.equal(row.report.fixtureCollection?.complete,true,'完整报告必须证明夹具采集完整');}
function conservative(row,pattern){assert.equal(row.report.mode,'conservative',row.record.name+' 不得放行');assert.ok(row.report.reasons.some(r=>pattern.test(r)),JSON.stringify(row.report.reasons));}

/** 使用生产 createPlan，而非重复实现依赖摘要；每次建立新的快照读取当前文件。 */
async function boundary(row,{expectedMode='runtime',inputRoot=project}={}){
 const dir=inputRoot===project?row.dir:join(inputRoot,'work','boundary');await mkdir(dir,{recursive:true});
 const results=join(dir,'results.json'),env={...process.env,TEMP:dir,TMP:dir,TMPDIR:dir,NODE_OPTIONS:'',MOMO_QA_CACHE:join(dir,'plan-cache'),MOMO_QA_EVIDENCE:join(dir,'plan-evidence'),MOMO_QA_DIST:join(dir,'dist'),MOMO_QA_RESULTS_CACHE:results};
 for(const key of Object.keys(env))if(key.startsWith('MOMO_QA_DEPS_'))delete env[key];
 delete env.MOMO_QA_DURATIONS_FILE;
 const files=await Promise.all(row.report.files.map(async path=>{const sha256=await readFile(join(inputRoot,path)).then(hash,()=>null);return {path,sha256,rawSha256:sha256,hashKind:'raw',hashReason:'真实采集清单的初始摘要',...row.report.fileAccess[path]};}));
 await writeFile(results,JSON.stringify({schemaVersion:2,tests:{[row.entry.slice(8)]:{script:row.entry.slice(8),status:'passed',exitCode:0,runtimeDependencies:{schemaVersion:dependencySchemaVersion,mode:expectedMode,reasons:row.report.reasons,files,directories:row.report.directories,directoryNames:row.report.directoryNames,fixtureInputs:row.report.fixtureInputs,fixtureCollection:row.report.fixtureCollection}}}}));
 let lastEvidence;
 const fingerprint=async()=>{const plan=await createPlan({root:inputRoot,env,args:['--normal','--skip-build'],tests:[row.entry.slice(8)],fixtureRoots:row.fixtureRoots});assert.equal(plan.tests[0].inputs.mode,expectedMode);lastEvidence={fingerprint:plan.tests[0].fingerprint,parts:plan.tests[0].fingerprintParts,evidence:plan.fingerprintEvidence};return plan.tests[0].fingerprint;};
 const original=await fingerprint(),originalEvidence=lastEvidence;
 return async(path,text,{miss=true,create=false,remove=false}={})=>{const file=join(inputRoot,path),before=await readFile(file).catch(e=>{if(e.code!=='ENOENT')throw e;});if(remove)await unlink(file);else{await mkdir(dirname(file),{recursive:true});await writeFile(file,text);}try{const next=await fingerprint();if((next===original)!==!miss)await writeFile(join(row.dir,'boundary-failure-'+hash(path).slice(0,12)+'.json'),JSON.stringify({path,expectedMiss:miss,before:originalEvidence,after:lastEvidence},null,2));assert.equal(next===original,!miss,path+(miss?' 的真实变化必须 miss':' 的无关变化应命中'));row.record.checks.push({path,miss,remove});}finally{if(create||before===undefined)await unlink(file);else await writeFile(file,before);}};
}

async function watcherBoundary(){
 const dir=join(project,'work','real-watcher'),runId=randomUUID(),reportFile=join(dir,'dependencies.jsonl'),entry='scripts/test-integ-deps-coverage.mjs',fixtureRoots=['integrations'];await mkdir(dir,{recursive:true});
 const actualHook=pathToFileURL(join(workspace,'scripts/qa/deps-hook.mjs')).href;
 const env={...process.env,TEMP:dir,TMP:dir,TMPDIR:dir,MOMO_QA_CACHE:dir,MOMO_QA_EVIDENCE:dir,MOMO_QA_OUT:dir,MOMO_QA_PORT:String(port),MOMO_QA_DEPS_ROOT:workspace,MOMO_QA_DEPS_RUN:runId,MOMO_QA_DEPS_OUT:reportFile,MOMO_QA_DEPS_FIXTURES:JSON.stringify(fixtureRoots),NODE_OPTIONS:'--import='+actualHook};delete env.MOMO_QA_DEPS_DIST;
 const result=await new Promise((done,reject)=>{
  const child=spawn(process.execPath,[entry,'--watcher-probe'],{cwd:workspace,env,windowsHide:true,stdio:['ignore','pipe','pipe']});let output='';child.stdout.on('data',b=>{output+=b;});child.stderr.on('data',b=>{output+=b;});const timer=setTimeout(()=>{child.kill();reject(Error('真实 Vite 监视器超时'));},120000);
  child.once('error',error=>{clearTimeout(timer);reject(error);});child.once('close',exitCode=>{clearTimeout(timer);done({pid:child.pid,exitCode,output});});
 });
 await writeFile(join(dir,'child.log'),result.output);assert.equal(result.exitCode,0,result.output);
 const report=await readDependencyReport(reportFile,{root:workspace,runId,pids:[result.pid],entry,fixtureRoots}),record={name:'vite-real-watcher',mode:report.mode,reasons:report.reasons,checks:[]},row={report,record,entry,fixtureRoots,dir};summary.cases.push(record);await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2));runtime(row);
 const loaded='scripts/qa/shard.mjs',unloaded='scripts/qa/benchmark-invalidation.mjs',fixture='integrations/eagle/momo-link-inspector/manifest.json';
 assert.ok(report.files.includes(loaded),'SSR 真正加载的脚本必须保留');assert.ok(!report.files.includes(unloaded),'监视器只扫描到的脚本不得变成内容依赖');assert.ok(report.directoryNames.includes('scripts/qa'),'监视器目录成员必须保留');assert.ok(!report.directories.includes('scripts/qa'),'监视器内部 realpath 不得恢复成原文目录依赖');
 assert.deepEqual(report.fixtureInputs.stats,[],'监视器查询夹具不能引入 mtime 依赖');assert.ok(report.fixtureInputs.directories.includes(dirname(fixture).replaceAll('\\','/')),'夹具目录名必须保留');
 // 仅投影采集清单到 task 下的假输入；真实 workspace 源码完全不修改。
 const snapshot=await mkdtemp(join(cache,'watcher-fingerprint-')),fake=async(path,text)=>{await mkdir(dirname(join(snapshot,path)),{recursive:true});await writeFile(join(snapshot,path),text);};
 const directories=new Set([...report.directories,...report.directoryNames,...report.fixtureInputs.directories]);
 for(const path of directories)await mkdir(join(snapshot,path),{recursive:true});
 for(const path of new Set([...report.files,...report.fixtureInputs.files]))if(!directories.has(path))await fake(path,path.endsWith('.json')?'{}':'export const value=1;\n');
 await fake('package.json','{"type":"module"}');await fake(unloaded,'export const value=1;\n');await fake(fixture,'{"value":1}');
 const verify=await boundary(row,{inputRoot:snapshot});await verify(loaded,'export const value=2;\n');await verify(unloaded,'export const value=2;\n',{miss:false});await verify(unloaded,undefined,{remove:true});await verify('scripts/qa/watcher-new-sibling.mjs','export const value=1;\n',{create:true});await verify(fixture,'{"value":2}',{miss:false});await verify('integrations/eagle/momo-link-inspector/new-asset.json','{}',{create:true});
}

try{
 await put('src/unrelated.mjs','export const unrelated=1;');
 await put('scripts/register-fallback.mjs',"import {register} from 'node:module';register(new URL('./fallback-loader.mjs',import.meta.url));");
 await put('scripts/fallback-loader.mjs',`export async function resolve(specifier,context,next){if(specifier.startsWith('.')){try{return await next(specifier,context);}catch(error){for(const suffix of ['.ts','/index.ts','.tsx','.json'])try{return await next(specifier+suffix,context);}catch{}throw error;}}return next(specifier,context);}`);
 await put('src/priority.ts','export const value=1;');
 const probes=await collect('extension-probes',"import assert from 'node:assert/strict';import {value} from '../src/priority';assert.equal(value,1);",{preloads:['scripts/register-fallback.mjs']});runtime(probes);
 assert.ok(probes.report.files.includes('src/priority'),'失败候选仍须进入原始缺失依赖');assert.equal(probes.report.fileAccess['src/priority'].access,'data');
 const probeBoundary=await boundary(probes);await probeBoundary('src/priority.ts','export const value=2;');await probeBoundary('src/priority','export const value=3;',{create:true});await probeBoundary('src/unrelated.mjs','export const unrelated=2;',{miss:false});
 const missing=await collect('unresolved-probe',"try{await import('../src/missing-optional');}catch{}");conservative(missing,/解析失败/);assert.equal(missing.report.fixtureCollection?.complete,true,'精确定位的代码解析失败不应丢掉已完整采集的夹具');

 await put('src/dynamic.mjs','export const value=1;');
 await put('scripts/grandchild.mjs',"import assert from 'node:assert/strict';assert.equal((await import('../src/'+process.env.COVERAGE_MODULE)).value,1);");
 await put('scripts/child.mjs',"import {spawnSync} from 'node:child_process';const r=spawnSync(process.execPath,['scripts/grandchild.mjs'],{stdio:'inherit'});process.exitCode=r.status;");
 const descendants=await collect('descendants',"import {spawnSync} from 'node:child_process';const r=spawnSync(process.execPath,['scripts/child.mjs'],{stdio:'inherit'});process.exitCode=r.status;",{env:{COVERAGE_MODULE:'dynamic.mjs'}});runtime(descendants);assert.equal(descendants.report.processCount,3);assert.ok(descendants.report.files.includes('src/dynamic.mjs'));await(await boundary(descendants))('src/dynamic.mjs','export const value=2;');
 const noHook=await collect('missing-child-hook',"import {spawnSync} from 'node:child_process';const r=spawnSync(process.execPath,['scripts/child.mjs'],{stdio:'inherit',env:{...process.env,NODE_OPTIONS:''}});process.exitCode=r.status;",{env:{COVERAGE_MODULE:'dynamic.mjs'}});conservative(noHook,/未继承依赖钩子/);assert.equal(noHook.report.fixtureCollection?.complete,false);
 const redirected=await collect('redirected-child',"import {spawnSync} from 'node:child_process';const r=spawnSync(process.execPath,['scripts/child.mjs'],{stdio:'inherit',env:{...process.env,MOMO_QA_DEPS_RUN:'another-run',MOMO_QA_DEPS_OUT:process.env.MOMO_QA_OUT+'/another-report.jsonl'}});process.exitCode=r.status;",{env:{COVERAGE_MODULE:'dynamic.mjs'}});conservative(redirected,/未继承依赖钩子|缺少上报/);assert.equal(redirected.report.fixtureCollection?.complete,false);

 await put('src/vite-entry.ts',"export const next=()=>import('./vite-leaf.ts');");await put('src/vite-leaf.ts','export const value=1;');
 const viteOptions=`{configFile:false,root:process.cwd(),cacheDir:process.env.MOMO_QA_OUT+'/vite',optimizeDeps:{entries:[],noDiscovery:true},server:{middlewareMode:true,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'}`;
 const publicVite=await collect('vite-public',`import assert from 'node:assert/strict';import {createServer} from ${JSON.stringify(vite)};const s=await createServer(${viteOptions});try{const api=await s.ssrLoadModule('/src/vite-entry.ts');assert.equal((await api.next()).value,1);}finally{await s.close();}`);runtime(publicVite);assert.ok(publicVite.report.files.includes('src/vite-leaf.ts'));await(await boundary(publicVite))('src/vite-leaf.ts','export const value=2;');
 const unused=await collect('vite-unused',`import {createServer} from ${JSON.stringify(vite)};if(typeof createServer!=='function')throw Error('missing export');`);runtime(unused);
 const empty=await collect('vite-empty',`import {observeViteServer} from ${JSON.stringify(hook)};await observeViteServer({moduleGraph:{idToModuleMap:new Map()},close:async()=>{}}).close();`);conservative(empty,/模块图为空/);assert.equal(empty.report.fixtureCollection?.complete,false);
 const unclosed=await collect('vite-unclosed',`import {observeViteServer} from ${JSON.stringify(hook)};observeViteServer({moduleGraph:{idToModuleMap:new Map([['src/vite-leaf.ts',{file:process.cwd()+'/src/vite-leaf.ts'}]])},close:async()=>{}});`);conservative(unclosed,/未完成上报|来源未结束/);assert.equal(unclosed.report.fixtureCollection?.complete,false);
 const viteBuild=await collect('vite-build',`import {build} from ${JSON.stringify(vite)};await build({configFile:false,root:process.cwd(),logLevel:'error',build:{write:false,lib:{entry:'src/vite-entry.ts',formats:['es']}}});`);runtime(viteBuild);assert.ok(viteBuild.report.sources.some(s=>s.kind==='vite'&&s.complete&&s.modules>0));await(await boundary(viteBuild))('src/vite-leaf.ts','export const value=2;');
 const builder=await collect('vite-unobserved-builder',`import {createBuilder} from ${JSON.stringify(vite)};const builder=await createBuilder({configFile:false,root:process.cwd(),logLevel:'error',build:{write:false,lib:{entry:'src/vite-entry.ts',formats:['es']}}});await builder.buildApp();`);conservative(builder,/公共入口.*createBuilder/);assert.equal(builder.report.fixtureCollection?.complete,false);
 await put('work/preview/index.html','<!doctype html><title>collector preview</title>');
 const previewCode=`import {preview} from ${JSON.stringify(vite)};const s=await preview({configFile:false,root:process.cwd(),logLevel:'error',build:{outDir:'work/preview'},preview:{host:'127.0.0.1',port:Number(process.env.MOMO_QA_PORT),strictPort:true}});await new Promise(resolve=>s.httpServer.close(resolve));`;
 const preview=await collect('vite-preview-covered',previewCode,{env:{MOMO_QA_DEPS_DIST:join(project,'work/preview')}});runtime(preview);
 const uncovered=await collect('vite-preview-uncovered',previewCode);conservative(uncovered,/预览.*产物/);assert.equal(uncovered.report.fixtureCollection?.complete,false);
 const wrongPreview=await collect('vite-preview-wrong-dist',previewCode,{env:{MOMO_QA_DEPS_DIST:join(project,'work/another-dist')}});conservative(wrongPreview,/预览.*产物/);

 await put('fixtures/input.txt','one');await put('fixtures/listed/a.txt','a');await put('src/raw-source.ts','// 字节依赖\ninterface Raw {value:number}\n');
 await put('src/build-entry.mjs',"import value from 'mock-file';import text from './raw-source.ts';export default [value,text];");
 const virtual=await collect('virtual-namespace',`import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {build} from ${JSON.stringify(esbuild)};const result=await build({entryPoints:['src/build-entry.mjs'],absWorkingDir:process.cwd(),bundle:true,write:false,format:'esm',plugins:[{name:'真实虚拟替身',setup(b){b.onResolve({filter:/^mock-file$/},()=>({path:'dims',namespace:'file-port'}));b.onLoad({filter:/.*/,namespace:'file-port'},()=>({contents:'export default 7;',loader:'js',watchFiles:['fixtures/input.txt'],watchDirs:['fixtures/listed']}));b.onLoad({filter:/raw-source\\.ts$/},async a=>({contents:await readFile(a.path,'utf8'),loader:'text'}));}}]});const api=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));assert.equal(api.default[0],7);assert.match(api.default[1],/字节依赖/);`);runtime(virtual);assert.equal(virtual.report.fileAccess['src/raw-source.ts'].access,'data');assert.ok(virtual.report.fixtureInputs.files.includes('fixtures/input.txt'));assert.ok(virtual.report.fixtureInputs.directories.includes('fixtures/listed'));
 const virtualBoundary=await boundary(virtual);await virtualBoundary('src/raw-source.ts','// 仅注释也必须失效\ninterface Raw {value:number}\n');await virtualBoundary('fixtures/input.txt','two');await virtualBoundary('fixtures/listed/new.txt','new',{create:true});

 await put('src/listed/a.mjs','export const value=1;');
 const directory=await collect('directory',"import {readdir} from 'node:fs/promises';await readdir('src/listed');");runtime(directory);const directoryBoundary=await boundary(directory);await directoryBoundary('src/listed/a.mjs','// 枚举内容按原文\nexport const value=1;');await directoryBoundary('src/listed/new.mjs','export const value=2;',{create:true});
 const userRealpath=await collect('user-realpath',"import {realpath} from 'node:fs';import {promisify} from 'node:util';await promisify(realpath)('src/listed/a.mjs');");runtime(userRealpath);assert.equal(userRealpath.report.fileAccess['src/listed/a.mjs'].access,'data','普通 realpath 的内部元数据查询仍须保守原文');await(await boundary(userRealpath))('src/listed/a.mjs','export const value=2;');
 const names=await collect('directory-names',`import assert from 'node:assert/strict';import {readDirectoryNames} from ${JSON.stringify(hook)};const entries=await readDirectoryNames('src/listed',{withFileTypes:true});assert.ok(entries.some(entry=>entry.name==='a.mjs'&&entry.isFile()));`);runtime(names);assert.deepEqual(names.report.directoryNames,['src/listed']);assert.ok(!names.report.directories.includes('src/listed'));assert.ok(!names.report.files.includes('src/listed/a.mjs'));
 const namesBoundary=await boundary(names);await namesBoundary('src/listed/a.mjs','export const value=2;',{miss:false});await namesBoundary('src/listed/new.mjs','export const value=2;',{create:true});
 const namesAndRead=await collect('directory-names-and-read',`import {readFile} from 'node:fs/promises';import {readDirectoryNames} from ${JSON.stringify(hook)};await readDirectoryNames('src/listed',{withFileTypes:true});await readFile('src/listed/a.mjs');`);runtime(namesAndRead);await(await boundary(namesAndRead))('src/listed/a.mjs','export const value=2;');
 const recursive=await collect('recursive-directory',"import {readdir} from 'node:fs/promises';await readdir('src/listed',{recursive:true});");conservative(recursive,/递归目录/);assert.equal(recursive.report.fixtureCollection?.complete,false);
 await put('docs/qa/actual/input.txt','依赖');await put('docs/qa/unrelated/input.txt','无关');
 const fixtureProbe=await collect('conservative-docs',"import {readFile} from 'node:fs/promises';await import('../src/optional-docs-probe').catch(()=>undefined);await readFile('docs/qa/actual/input.txt');",{fixtureRoots:['docs/qa']});conservative(fixtureProbe,/解析失败/);assert.equal(fixtureProbe.report.fixtureCollection.complete,true);
 assert.deepEqual(fixtureProbe.report.fixtureInputs.files,['docs/qa/actual/input.txt']);
 const fixtureBoundary=await boundary(fixtureProbe,{expectedMode:'conservative'});await fixtureBoundary('docs/qa/actual/input.txt','已改变的依赖');await fixtureBoundary('docs/qa/unrelated/input.txt','无关改动',{miss:false});
 await watcherBoundary();
 const corruptFile=join(descendants.dir,'corrupt.jsonl');await writeFile(corruptFile,(await readFile(descendants.reportFile,'utf8'))+'broken\n');const corrupt=await readDependencyReport(corruptFile,{root:project,runId:descendants.runId,pids:[descendants.pid],entry:descendants.entry,fixtureRoots:['fixtures']});assert.equal(corrupt.mode,'conservative');assert.equal(corrupt.fixtureCollection?.complete,false);summary.cases.push({name:'corrupt-report',mode:corrupt.mode,reasons:corrupt.reasons});
 summary.exitCode=0;
}catch(error){summary.exitCode=1;summary.error=error.stack;console.error(error.stack);}
finally{await writeFile(join(evidence,'deps-coverage-summary.json'),JSON.stringify(summary,null,2));console.log(JSON.stringify({exitCode:summary.exitCode,cases:summary.cases.length,summary:slash(relative(workspace,join(evidence,'deps-coverage-summary.json')))}));process.exitCode=summary.exitCode;}
}
