/** 只跑伪测试：真实依赖解析、缓存落盘、子进程和队列，不执行产品回归。 */
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,unlink,rename} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {createPlan,runPlan} from './run-p13-integ.mjs';
import * as runner from './run-p13-integ.mjs';
import * as policy from './qa/p13-integ-policy.mjs';

const cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p14-r3a/runner-selftest');
await mkdir(cache,{recursive:true});
await schedulingCases();
await runtimeDependencyCases();
const root=await mkdtemp(join(cache,'case-')),events=[];
for(const dir of ['src','scripts/qa','fixtures'])await mkdir(join(root,dir),{recursive:true});
const put=(file,value)=>writeFile(join(root,file),value);
await put('package.json','{"type":"module"}');
await put('src/a.ts','export const a=1;');
await put('src/b.ts',"export {a} from './a.ts';");
await put('src/unrelated.ts','export const c=2;');
await put('scripts/helper2.mjs','export const value=1;');
await put('scripts/helper.mjs',"import {value} from './helper2.mjs';export const helper=value;");
await put('scripts/required.cjs','module.exports=1;');
await put('fixtures/input.txt','fixture-v1');
await put('scripts/qa/p13-integ-vite.mjs',`import http from 'node:http';export function createServer(){const s=http.createServer((q,r)=>r.end(process.env.MOMO_QA_PORT));return {moduleGraph:{idToModuleMap:new Map([['src/b.ts',{file:process.cwd()+'/src/b.ts'}]])},listen:()=>new Promise((done,reject)=>{s.once('error',reject);s.listen(Number(process.env.MOMO_QA_PORT),'::1',done);}),close:()=>new Promise(done=>s.close(done))};}`);
function script(entry,{fail=false,expected=false,dynamic=false,browser=false,producer=false}={}){
 return `import {helper} from './helper.mjs';${browser?"import {createServer as httpServer} from 'node:http';":''}
await import('../'+${JSON.stringify(entry)});
${dynamic?"const moduleName='./helper.mjs';await import(moduleName);":''}
${browser?"const server=httpServer((q,r)=>r.end('ok'));await new Promise((done,reject)=>{server.once('error',reject);server.listen(Number(process.env.MOMO_QA_PORT),'127.0.0.1',done);});console.log('BOUND '+server.address().port);":''}
${producer?"const fs=await import('node:fs/promises');await fs.writeFile(process.env.MOMO_QA_CACHE+'/color-real.json','{\"color\":1}');":''}
await new Promise(r=>setTimeout(r,55));
${browser?'await new Promise(done=>server.close(done));':''}
console.log(helper,${JSON.stringify(expected?'AssertionError 伪已知失败':'伪测试')});process.exitCode=${fail||expected?1:0};\n`;
}
const definitions={
 'test-consumer.mjs':{dependencies:['test-producer.mjs']},
 'test-producer.mjs':{},'test-unaffected.mjs':{},'test-fail.mjs':{},
 'test-blocked.mjs':{dependencies:['test-fail.mjs']},
 'test-smoke.mjs':{smoke:'跨模块伪链路'},
 'test-browser-1.mjs':{lane:'browser'},'test-browser-2.mjs':{lane:'browser'},'test-browser-3.mjs':{lane:'browser'},
 'test-exclusive.mjs':{lane:'serial'},'test-dynamic.mjs':{},'test-run-task-coverage.mjs':{},
 'test-parts-text-color-real.mjs':{},'test-artifact-consumer.mjs':{dependencies:['test-parts-text-color-real.mjs']},
 'test-require.mjs':{},
 'test-parts-popover-runtime.mjs':{},'test-parts-p9a-runtime.mjs':{},
};
for(const name of Object.keys(definitions))await put('scripts/'+name,script(name==='test-unaffected.mjs'?'src/unrelated.ts':'src/b.ts',{fail:name==='test-fail.mjs',expected:name==='test-run-task-coverage.mjs',dynamic:name==='test-dynamic.mjs',browser:name.startsWith('test-browser'),producer:name==='test-parts-text-color-real.mjs'}));
// 真实策略已无历史预期失败；样例改在隔离快照的登记表里声明，仍走同一条预期失败分类路径。
await put('scripts/qa/p18-integ-outside.json',JSON.stringify({expectedFailures:{'test-run-task-coverage.mjs':{reason:'驱动自测样例',signature:'AssertionError 伪已知失败'}}}));
await put('scripts/test-require.mjs',"import {createRequire} from 'node:module';const req=createRequire(import.meta.url);req('./required.cjs');"+script('src/b.ts'));
for(const name of ['test-parts-popover-runtime.mjs','test-parts-p9a-runtime.mjs'])await put('scripts/'+name,"const r=await fetch('http://[::1]:'+process.env.MOMO_QA_PORT);if(await r.text()!==process.env.MOMO_QA_PORT)throw Error('共享服务环境串线');console.log('共享服务端口独立');");
const env={...process.env,TEMP:root,TMP:root,TMPDIR:root,MOMO_QA_CACHE:join(root,'work/cache'),MOMO_QA_DIST:join(root,'work/dist'),MOMO_QA_EVIDENCE:join(root,'work/evidence'),MOMO_QA_RESULTS_CACHE:join(root,'work/build-cache/integ-cache/results.json'),MOMO_QA_PORT:process.env.MOMO_QA_PORT??'1560',MOMO_QA_PORT_END:process.env.MOMO_QA_PORT_END??String(Number(process.env.MOMO_QA_PORT??1560)+9),MOMO_QA_JOBS:'3',MOMO_QA_BROWSER_JOBS:'2'};
delete env.MOMO_QA_RUN_RUST;delete env.MOMO_QA_RUN_GPU;
const overrides=Object.fromEntries(Object.entries(definitions).map(([name,value])=>[name,{fixtures:['fixtures'],...value}]));
const planFor=(args=[])=>createPlan({root,env,args:['--skip-build',...args],tests:Object.keys(definitions),overrides,fixtureRoots:['fixtures']});
async function run(args=[]){events.length=0;return runPlan(await planFor(args),{env,onEvent:e=>events.push({...e})});}
const firstPlan=await planFor();
assert.equal(firstPlan.concurrency.jobs,3);
assert.deepEqual((await planFor(['test-unaffected.mjs'])).tests.map(t=>t.script),['test-unaffected.mjs','test-smoke.mjs'],'定向运行也必须补上冒烟');
const consumer=firstPlan.tests.find(t=>t.script==='test-consumer.mjs');
assert.equal(consumer.inputs.mode,'conservative','首次运行前不能声称拥有完整运行时闭包');
const first=await run();
const consumerFiles=first.results.find(r=>r.script==='test-consumer.mjs').runtimeDependencies.files.map(f=>f.path);
for(const path of ['src/a.ts','src/b.ts','scripts/helper.mjs','scripts/helper2.mjs'])assert.ok(consumerFiles.includes(path),'闭包缺少 '+path);
assert.ok(first.results.find(r=>r.script==='test-require.mjs').runtimeDependencies.files.some(f=>f.path==='scripts/required.cjs'),'require 也必须纳入');
assert.ok(!consumerFiles.includes('src/unrelated.ts'),'精确闭包不能包含无关源码');
assert.equal(first.results.find(r=>r.script==='test-dynamic.mjs').runtimeDependencies.mode,'runtime','实际动态导入也可以完整上报');
assert.equal(first.failed,1);assert.equal(first.notRun,1);assert.equal(first.expectedFailed,1);
assert.equal(first.schemaVersion,2);for(const key of ['scripts','fixtures','environment','node'])assert.equal(typeof first.verificationInputs[key],'string');assert.ok(first.verificationInputs.config['package.json']);
assert.match(first.results.find(r=>r.script==='test-blocked.mjs').notRun,/前置生产者失败/);
assert.equal(first.results.find(r=>r.script==='test-run-task-coverage.mjs').exitCode,1);
const active=new Map();let peak=0,browserPeak=0;
for(const e of events){
 if(e.type==='start'){
  if(e.lane==='serial')assert.equal(active.size,0,'独占串行必须等其他队列退出');
  assert.ok(![...active.values()].some(v=>v.lane==='serial'),'其他队列不得挤入串行测试');
  assert.ok(![...active.values()].some(v=>v.port===e.port),'同时运行的测试端口冲突');
  active.set(e.script,e);peak=Math.max(peak,active.size);browserPeak=Math.max(browserPeak,[...active.values()].filter(v=>v.lane==='browser').length);
  assert.ok(active.size<=3,'总并发不得超过 MOMO_QA_JOBS');
 }else if(e.type==='end')active.delete(e.script);
}
assert.equal(active.size,0);assert.ok(peak>1);assert.ok(browserPeak<=2&&browserPeak>0);
for(const row of first.results.filter(r=>r.script.startsWith('test-browser')))assert.match(await readFile(join(root,row.log),'utf8'),new RegExp('BOUND '+row.port),'浏览器伪脚本必须实际绑定分配的端口');
const endProducer=events.findIndex(e=>e.type==='end'&&e.script==='test-producer.mjs'),startConsumer=events.findIndex(e=>e.type==='start'&&e.script==='test-consumer.mjs');
assert.ok(startConsumer>endProducer,'前置必须实际通过后才启动后继');
const second=await run();
for(const name of ['test-consumer.mjs','test-producer.mjs','test-unaffected.mjs'])assert.equal(second.results.find(r=>r.script===name).cached,true,name);
// 登记表里的预期失败按设计每轮复核（转为通过时才能提示清除登记），不得走缓存。
for(const name of ['test-fail.mjs','test-blocked.mjs','test-smoke.mjs','test-run-task-coverage.mjs'])assert.equal(second.results.find(r=>r.script===name).cached,false,name);
assert.equal(second.results.find(r=>r.script==='test-run-task-coverage.mjs').status,'expected-failure');
assert.equal(second.results.find(r=>r.script==='test-parts-text-color-real.mjs').cached,true);
await unlink(join(env.MOMO_QA_CACHE,'test-parts-text-color-real/color-real.json'));
const artifactMissing=await run();assert.equal(artifactMissing.results.find(r=>r.script==='test-parts-text-color-real.mjs').cached,false,'生产者产物缺失不能复用成功记录');
assert.equal(artifactMissing.results.find(r=>r.script==='test-artifact-consumer.mjs').cached,false,'生产者实际产物变化应使消费者失效');
await put('src/a.ts','export const a=99;');
const third=await run();
assert.equal(third.results.find(r=>r.script==='test-consumer.mjs').cached,false,'改间接依赖 A 必须重跑使用者 B');
assert.equal(third.results.find(r=>r.script==='test-unaffected.mjs').cached,true,'无关测试继续缓存');
await put('scripts/helper2.mjs','export const value=3;');const indirectHelper=await run();assert.equal(indirectHelper.results.find(r=>r.script==='test-unaffected.mjs').cached,false,'间接 scripts 辅助必须失效');
await put('scripts/required.cjs','module.exports=2;');const requiredChanged=await run();assert.equal(requiredChanged.results.find(r=>r.script==='test-require.mjs').cached,false);
await put('scripts/helper.mjs','export const helper=2;');
const helperChanged=await run();assert.equal(helperChanged.results.find(r=>r.script==='test-unaffected.mjs').cached,false,'递归 scripts 辅助必须失效');
const afterHelper=await run();assert.equal(afterHelper.results.find(r=>r.script==='test-unaffected.mjs').cached,true);
const resumed=await run(['--resume']);assert.equal(resumed.results.find(r=>r.script==='test-unaffected.mjs').cached,true,'resume 使用新指纹缓存');
await put('fixtures/input.txt','fixture-v2-longer');
const fixtureChanged=await run();assert.equal(fixtureChanged.results.find(r=>r.script==='test-unaffected.mjs').cached,false,'夹具元数据改变必须失效');
const noCache=await run(['--no-cache']);assert.ok(noCache.results.every(r=>!r.cached));
env.MOMO_QA_NO_CACHE='1';const envNoCache=await run();assert.ok(envNoCache.results.every(r=>!r.cached));delete env.MOMO_QA_NO_CACHE;
const smoke=await run(['--smoke']);assert.deepEqual(smoke.results.map(r=>r.script),['test-smoke.mjs']);assert.equal(smoke.cached,0);
await put('package.json','{"type":"module","version":"2"}');const configChanged=await run();assert.equal(configChanged.results.find(r=>r.script==='test-unaffected.mjs').cached,false);
env.MOMO_QA_RUN_RUST='1';const envChanged=await run();assert.equal(envChanged.results.find(r=>r.script==='test-unaffected.mjs').cached,false);
const saved=JSON.parse(await readFile(env.MOMO_QA_RESULTS_CACHE,'utf8'));
assert.equal(saved.tests['test-fail.mjs'].status,'failed');assert.equal(saved.tests['test-fail.mjs'].exitCode,1);
assert.equal(saved.tests['test-consumer.mjs'].fingerprint.length,64);
assert.ok(saved.tests['test-consumer.mjs'].log);
await put('scripts/test-timeout.mjs',"await new Promise(r=>setTimeout(r,2000));");await put('scripts/test-disabled.mjs',"throw Error('不应执行');");
const specialPlan=()=>createPlan({root,env,args:['--skip-build'],tests:['test-timeout.mjs','test-disabled.mjs'],overrides:{'test-timeout.mjs':{timeoutMs:250,fixtures:[]},'test-disabled.mjs':{group:'python',fixtures:[]}},fixtureRoots:[]});
for(let i=0;i<2;i++){const special=await runPlan(await specialPlan(),{env});assert.equal(special.results[0].exitCode,124);assert.equal(special.results[0].timedOut,true);assert.equal(special.results[0].cached,false);assert.equal(special.results[1].status,'not-run');assert.equal(special.results[1].cached,false);}
const result={passed:true,root,checks:['esbuild 递归闭包','A→B 间接失效','无关缓存','递归辅助与 require','辅助/夹具/配置/环境失效','失败/超时/未执行重跑','预期失败保留非零码','前置生产者与缺失产物','冒烟每轮必跑','并发上限','独占串行','浏览器两路','真实 HTTP 端口独立','共享服务子进程环境与 IPC 关闭','CLI/环境 no-cache'],peak,browserPeak,firstElapsedMs:first.elapsedMs,warmElapsedMs:second.elapsedMs};
await writeFile(join(cache,'selftest-results.json'),JSON.stringify(result,null,2));
console.log(JSON.stringify(result,null,2));

/** 缺掉任一采集来源，都必须失去精确缓存资格；使用真实 Node/esbuild，不模拟依赖闭包。 */
async function runtimeDependencyCases(){
 const root=await mkdtemp(join(cache,'runtime-'));
 for(const dir of ['src','scripts','fixtures'])await mkdir(join(root,dir),{recursive:true});
 const put=(file,text)=>writeFile(join(root,file),text),hook=pathToFileURL(resolve('scripts/qa/deps-hook.mjs')).href;
 await put('package.json','{"type":"module"}');await put('fixtures/input.txt','fixture');
 for(const [file,text]of Object.entries({
  'src/a.ts':"export {value} from './b.ts';",'src/b.ts':"export {value} from './c.ts';",'src/c.ts':'export const value:number=1;',
  'src/unrelated.ts':'export const unrelated=1;','src/child-only.ts':'export const child=1;',
  'src/es-entry.ts':"export {leaf} from './es-leaf';",'src/es-leaf.ts':'export const leaf:number=1;',
  'src/common.cjs':'module.exports=1;','src/read-only.ts':'export const readOnly=1;',
  'src/vite.ts':'export const vite=1;','src/lazy.ts':'export const lazy=1;','src/fake-worker.ts':'postMessage(1);',
  'scripts/child.mjs':"import '../src/child-only.ts';",
 }))await put(file,text);
 const req=createRequire(import.meta.url),esbuild=createRequire(req.resolve('vite/package.json')).resolve('esbuild'),esURL=pathToFileURL(esbuild).href;
 const options="{entryPoints:['src/es-entry.ts'],bundle:true,write:false,platform:'node',format:'esm'}";
 const child=(extra='')=>`import {spawnSync} from 'node:child_process';const r=spawnSync(process.execPath,['--experimental-strip-types','scripts/child.mjs'],{stdio:'inherit'${extra}});if(r.status!==0)process.exitCode=1;`;
 const graph=`{moduleGraph:{idToModuleMap:new Map(['src/vite.ts','src/lazy.ts','src/fake-worker.ts?worker_file&type=module'].map(file=>[file,{file:process.cwd()+'/'+file}]))},close:async()=>{}}`;
 const scripts={
  'test-node.mjs':"import '../src/a.ts';",
  'test-unrelated.mjs':"import '../src/unrelated.ts';",
  'test-child.mjs':child(),
  'test-cjs.mjs':"import {createRequire} from 'node:module';createRequire(import.meta.url)('../src/common.cjs');",
  'test-read.mjs':"import {readFile} from 'node:fs/promises';await readFile('src/read-only.ts','utf8');",
  'test-relative-read.mjs':"import {readFile} from 'node:fs/promises';process.chdir('scripts');await readFile('../src/read-only.ts','utf8');",
  'test-enumeration.mjs':"import {readdir} from 'node:fs/promises';console.log(await readdir('src'));",
  'test-optional.mjs':"await import('../src/optional.ts').catch(()=>undefined);",
  'test-shell.mjs':"import {execSync} from 'node:child_process';execSync('echo p14',{stdio:'ignore'});",
  'test-esbuild.mjs':`import assert from 'node:assert/strict';import {build} from ${JSON.stringify(esURL)};const opts=${options};const r=await build(opts);assert.equal(r.metafile,undefined);assert.equal(opts.metafile,undefined);`,
  'test-esbuild-sync.mjs':`import {createRequire} from 'node:module';const {buildSync}=createRequire(import.meta.url)(${JSON.stringify(esbuild)});buildSync(${options});`,
  'test-esbuild-context.mjs':`import {context} from ${JSON.stringify(esURL)};const c=await context(${options});await c.rebuild();await c.dispose();`,
  'test-vite.mjs':`import {observeViteServer} from ${JSON.stringify(hook)};const server=observeViteServer(${graph});await server.close();`,
  'test-vite-missing.mjs':`import {observeViteServer} from ${JSON.stringify(hook)};observeViteServer(${graph});`,
  'test-vite-empty.mjs':`import {observeViteServer} from ${JSON.stringify(hook)};await observeViteServer({moduleGraph:{idToModuleMap:new Map()},close:async()=>{}}).close();`,
  'test-no-hook-child.mjs':child(",env:{...process.env,NODE_OPTIONS:''}"),
  'test-missing.mjs':"import {unlinkSync} from 'node:fs';process.on('exit',()=>unlinkSync(process.env.MOMO_QA_DEPS_OUT));",
  'test-corrupt.mjs':"import {appendFileSync} from 'node:fs';appendFileSync(process.env.MOMO_QA_DEPS_OUT,'broken\\n');",
  'test-shaped-report.mjs':"import {appendFileSync} from 'node:fs';appendFileSync(process.env.MOMO_QA_DEPS_OUT,'null\\n');",
  'test-failed.mjs':"import '../src/a.ts';process.exitCode=1;",
 };
 // 旧驱动不注入钩子时，Vite 桩仍可成功执行，以便断言缓存行为本身失败。
 for(const [name,text]of Object.entries(scripts))await put('scripts/'+name,name.startsWith('test-vite')?`if(process.env.MOMO_QA_DEPS_RUN){${text.replace(/^import \{observeViteServer\} from ([^;]+);/, 'const {observeViteServer}=await import($1);')}}`:name==='test-missing.mjs'||name==='test-corrupt.mjs'?`if(process.env.MOMO_QA_DEPS_RUN){${text.replace(/^import \{([^}]+)\} from ([^;]+);/,'const {$1}=await import($2);')}}`:text);
 const env={...process.env,TEMP:root,TMP:root,TMPDIR:root,MOMO_QA_CACHE:join(root,'work/cache'),MOMO_QA_DIST:join(root,'work/dist'),MOMO_QA_EVIDENCE:join(root,'work/evidence'),MOMO_QA_RESULTS_CACHE:join(root,'work/results.json'),MOMO_QA_PORT:process.env.MOMO_QA_PORT??'1560',MOMO_QA_PORT_END:process.env.MOMO_QA_PORT_END??String(Number(process.env.MOMO_QA_PORT??1560)+9),MOMO_QA_JOBS:'3'};
 const overrides=Object.fromEntries(Object.keys(scripts).map(name=>[name,{fixtures:['fixtures']}]));
 const run=async()=>runPlan(await createPlan({root,env,args:['--skip-build'],tests:Object.keys(scripts),overrides,fixtureRoots:['fixtures']}),{env});
 const row=(result,name)=>result.results.find(r=>r.script===name),files=r=>r.runtimeDependencies.files.map(f=>f.path);
 const cold=await run();assert.equal(cold.failed,1,'只有明确失败桩应失败');
 for(const name of ['test-node.mjs','test-unrelated.mjs','test-child.mjs','test-cjs.mjs','test-read.mjs','test-relative-read.mjs','test-enumeration.mjs','test-esbuild.mjs','test-esbuild-context.mjs','test-vite.mjs'])assert.equal(row(cold,name).runtimeDependencies?.mode,'runtime',name+' 必须使用完整的运行时依赖');
 assert.ok(files(row(cold,'test-relative-read.mjs')).includes('src/read-only.ts'),'切换 cwd 后仍按真实路径上报');
 assert.deepEqual(row(cold,'test-enumeration.mjs').runtimeDependencies.directories,['src'],'源码目录枚举也需要失效依据');
 assert.equal(row(cold,'test-optional.mjs').runtimeDependencies.mode,'conservative','捕获的解析失败不能遗漏未来新增的可选模块');
 assert.equal(row(cold,'test-shell.mjs').runtimeDependencies.mode,'conservative','未覆盖的解释器仍须保守，不能因系统探测例外全部放行');
 const syncDeps=row(cold,'test-esbuild-sync.mjs').runtimeDependencies;
 assert.ok(syncDeps.sources.some(s=>s.kind==='esbuild'&&s.complete&&s.inputs===2),'同步打包同样上报 metafile');
 assert.equal(syncDeps.mode,'conservative','esbuild 同步桥的 unref Worker 无退出报告时必须保守');assert.ok(syncDeps.reasons.some(r=>r.includes('未完整上报')));
 for(const file of ['src/a.ts','src/b.ts','src/c.ts'])assert.ok(files(row(cold,'test-node.mjs')).includes(file),'Node 导入链缺少 '+file);
 for(const [name,file]of [['test-child.mjs','src/child-only.ts'],['test-cjs.mjs','src/common.cjs'],['test-read.mjs','src/read-only.ts'],['test-esbuild.mjs','src/es-leaf.ts'],['test-esbuild-sync.mjs','src/es-entry.ts'],['test-esbuild-context.mjs','src/es-leaf.ts'],['test-vite.mjs','src/fake-worker.ts'],['test-vite.mjs','src/lazy.ts']])assert.ok(files(row(cold,name)).includes(file),name+' 缺少 '+file);
 assert.ok(!files(row(cold,'test-node.mjs')).includes('src/unrelated.ts'),'运行时闭包不能膨胀为整个 src');
 for(const r of cold.results.filter(r=>r.runtimeDependencies))for(const file of r.runtimeDependencies.files)assert.match(file.sha256,/^[a-f0-9]{64}$/,'必须保存每个依赖的内容哈希');
 for(const name of ['test-missing.mjs','test-corrupt.mjs','test-shaped-report.mjs','test-vite-missing.mjs','test-vite-empty.mjs','test-no-hook-child.mjs']){assert.equal(row(cold,name).runtimeDependencies.mode,'conservative');assert.ok(row(cold,name).runtimeDependencies.reasons.length,'回退必须说明原因');assert.ok(files(row(cold,name)).includes('src/unrelated.ts'));}
 const saved=JSON.parse(await readFile(env.MOMO_QA_RESULTS_CACHE,'utf8'));assert.equal(saved.tests['test-failed.mjs'].runtimeDependencies,undefined,'失败结果不得保存依赖');
 const warm=await run();for(const name of Object.keys(scripts))assert.equal(row(warm,name).cached,name!=='test-failed.mjs',name+' 无改动复跑');
 await put('src/c.ts','export const value:number=2;');const cChanged=await run();
 assert.equal(row(cChanged,'test-node.mjs').cached,false,'A→B→C 的 C 变化必须重跑 A');assert.equal(row(cChanged,'test-unrelated.mjs').cached,true);assert.equal(row(cChanged,'test-child.mjs').cached,true);assert.equal(row(cChanged,'test-corrupt.mjs').cached,false,'保守集合必须包含全部源码');
 assert.equal(row(cChanged,'test-enumeration.mjs').cached,false,'枚举到的文件按原始字节计算，内容变化必须重跑');
 await put('src/child-only.ts','export const child=2;');const childChanged=await run();assert.equal(row(childChanged,'test-child.mjs').cached,false);assert.equal(row(childChanged,'test-node.mjs').cached,true);
 await put('src/es-leaf.ts','export const leaf:number=2;');const esChanged=await run();for(const name of ['test-esbuild.mjs','test-esbuild-sync.mjs','test-esbuild-context.mjs'])assert.equal(row(esChanged,name).cached,false);assert.equal(row(esChanged,'test-unrelated.mjs').cached,true);
 await put('src/fake-worker.ts','postMessage(2);');const workerChanged=await run();assert.equal(row(workerChanged,'test-vite.mjs').cached,false);assert.equal(row(workerChanged,'test-esbuild.mjs').cached,true);
 await put('src/new.ts','export const value=3;');await put('src/b.ts',"export {value} from './new.ts';");const imported=await run();assert.equal(row(imported,'test-node.mjs').cached,false);assert.ok(files(row(imported,'test-node.mjs')).includes('src/new.ts'),'已加载文件改为新导入时应更新闭包');assert.equal(row(imported,'test-enumeration.mjs').cached,false,'新增文件使目录枚举失效');
 const result={passed:true,root,checks:['Node/strip-types A→B→C','子进程继承钩子','CommonJS require','源码 readFile','esbuild ESM/buildSync/context','Vite 模块图/动态导入/Worker','报告缺失/损坏/未关闭/空图/子进程缺钩子回退','失败不留依赖','新增导入更新闭包','无关测试命中缓存'],coldElapsedMs:cold.elapsedMs,warmElapsedMs:warm.elapsedMs,files:Object.fromEntries(cold.results.filter(r=>r.runtimeDependencies?.mode==='runtime').map(r=>[r.script,files(r)]))};
 await writeFile(join(cache,'runtime-selftest-results.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
}

/** 实际调度与原子落盘；只用短小子进程，耗时模拟不等待真实长测试。 */
async function schedulingCases(){
 assert.equal(typeof runner.estimatePlan,'function','R3a 必须提供与实际队列共用规则的估算器');
 assert.equal(typeof runner.createJsonWriter,'function','R3a JSON 写入必须使用可验证的串行写队列');
 const root=await mkdtemp(join(cache,'r3a-'));
 for(const dir of ['src','scripts/qa','work'])await mkdir(join(root,dir),{recursive:true});
 const put=(file,text)=>writeFile(join(root,file),text),wait=ms=>new Promise(r=>setTimeout(r,ms));
 await put('package.json','{"type":"module"}');await put('src/a.ts','export const value=1;');
 await put('scripts/qa/shard.mjs',await readFile(resolve('scripts/qa/shard.mjs'),'utf8'));
 const env={...process.env,TEMP:root,TMP:root,TMPDIR:root,MOMO_QA_CACHE:join(root,'work/cache'),MOMO_QA_DIST:join(root,'work/dist'),MOMO_QA_EVIDENCE:join(root,'work/evidence'),MOMO_QA_RESULTS_CACHE:join(root,'work/results.json'),MOMO_QA_PORT:process.env.MOMO_QA_PORT??'1560',MOMO_QA_PORT_END:String(Math.max(Number(process.env.MOMO_QA_PORT_END??1599),Number(process.env.MOMO_QA_PORT??1560)+11))};
 for(const key of ['MOMO_QA_JOBS','MOMO_QA_BROWSER_JOBS','MOMO_QA_SPEED','MOMO_QA_SHARD_INDEX','MOMO_QA_SHARD_COUNT'])delete env[key];
 const definitions={'test-short.mjs':{},'test-serial-a.mjs':{lane:'serial'},'test-medium.mjs':{lane:'browser'},'test-serial-b.mjs':{lane:'serial'},'test-long.mjs':{},'test-after-serial.mjs':{dependencies:['test-serial-a.mjs']}};
 for(const name of Object.keys(definitions))await put('scripts/'+name,"import '../src/a.ts';await new Promise(r=>setTimeout(r,20));");
 await put('work/seq-durations.json',JSON.stringify({'test-short.mjs':5,'test-medium.mjs':50,'test-long.mjs':100,'test-serial-a.mjs':30,'test-serial-b.mjs':40,'test-after-serial.mjs':10}));
 await writeFile(env.MOMO_QA_RESULTS_CACHE,JSON.stringify({schemaVersion:2,tests:{'test-short.mjs':{elapsedMs:200,status:'failed'}}}));
 const planFor=(args=[],extra={})=>createPlan({root,env,args:['--skip-build',...args],tests:Object.keys(definitions),overrides:definitions,fixtureRoots:[],...extra});
 const normal=await planFor(['--normal']),full=await planFor(['--full']);
 assert.equal(normal.speed,'normal');assert.equal(normal.concurrency.jobs,Math.min(6,normal.logicalCores));assert.equal(normal.concurrency.browserJobs,Math.min(4,normal.concurrency.jobs));
 assert.equal(full.speed,'full');assert.equal(full.concurrency.jobs,Math.min(12,full.logicalCores));assert.equal(full.concurrency.browserJobs,Math.min(6,full.concurrency.jobs));
 assert.equal((await planFor([],{env:{...env,MOMO_QA_SPEED:'full'}})).speed,'full');
 const limited=await planFor(['--full'],{logicalCores:2,env:{...env,MOMO_QA_JOBS:'20',MOMO_QA_BROWSER_JOBS:'20'}});assert.deepEqual(limited.concurrency,{jobs:2,browserJobs:2});
 assert.deepEqual((await planFor(['--normal'],{env:{...env,MOMO_QA_JOBS:'20',MOMO_QA_BROWSER_JOBS:'20'}})).concurrency,normal.concurrency,'旧环境变量不能突破档位上限');
 const defaultPorts={...env};delete defaultPorts.MOMO_QA_PORT;delete defaultPorts.MOMO_QA_PORT_END;
 const autoPorts=await planFor(['--full'],{env:defaultPorts});assert.equal(autoPorts.port,1510);assert.equal(autoPorts.portEnd,1569);
 await assert.rejects(planFor(['--full'],{env:{...env,MOMO_QA_PORT_END:env.MOMO_QA_PORT}}),/端口范围不足/);
 assert.equal(normal.tests.find(t=>t.script==='test-short.mjs').estimatedMs,200,'上次实际耗时优先于串行样本');
 assert.equal(normal.tests.find(t=>t.script==='test-long.mjs').estimatedMs,100,'无缓存时使用 seq-durations');
 const events=[],scheduled=await runPlan(await planFor([],{env:{...env,MOMO_QA_JOBS:'2',MOMO_QA_BROWSER_JOBS:'1'}}),{env,onEvent:e=>events.push(e),verifyWorkspace:false});
 assert.equal(scheduled.failed,0);assert.equal(events.find(e=>e.type==='start').script,'test-short.mjs','最长就绪项先启动');
 const serial=events.filter(e=>e.type==='start'&&e.lane==='serial');assert.equal(serial[0].script,'test-serial-b.mjs');
 const firstSerial=events.findIndex(e=>e.type==='start'&&e.lane==='serial');
 for(const name of ['test-short.mjs','test-medium.mjs','test-long.mjs'])assert.ok(events.findIndex(e=>e.type==='end'&&e.script===name)<firstSerial,'并行段必须全部结束后才进入单个末尾独占段');
 assert.ok(events.findIndex(e=>e.type==='start'&&e.script==='test-after-serial.mjs')>events.findIndex(e=>e.type==='end'&&e.script==='test-serial-a.mjs'),'独占生产者的后继不能阻塞并行段');
 assert.equal(Object.keys(JSON.parse(await readFile(env.MOMO_QA_RESULTS_CACHE,'utf8')).tests).length,6,'多个任务同时完成不能丢记录');
 assert.equal(JSON.parse(await readFile(join(env.MOMO_QA_EVIDENCE,'summary.json'),'utf8')).results.length,6);
 const simulated=runner.estimatePlan({...normal,concurrency:{jobs:2,browserJobs:1},tests:[['long',10,'cpu'],['web-a',9,'browser'],['web-b',8,'browser'],['short',2,'cpu'],['exclusive',4,'serial']].map(([script,estimatedMs,lane])=>({script,estimatedMs,lane,dependencies:[]}))});
 assert.equal(simulated.estimatedWallMs,21);assert.equal(simulated.totalWorkMs,33);assert.equal(simulated.averageParallelism,33/21);
 let active=0,peak=0,retries=0;
 const writer=runner.createJsonWriter({renameFile:async(from,to)=>{active++;peak=Math.max(peak,active);try{await wait(1);if(retries++<2)throw Object.assign(Error('模拟 Windows 文件占用'),{code:retries===1?'EPERM':'EBUSY'});await rename(from,to);}finally{active--; }},sleep:async()=>{}});
 const paths=['results.json','summary.json'].map(n=>join(root,'work',n));
 await Promise.all(Array.from({length:32},(_,i)=>writer(paths[i%2],{generation:i,rows:Array.from({length:i+1},(_,n)=>n)})));
 assert.equal(peak,1,'results 与 summary 的重命名必须共享同一队列');
 assert.equal(JSON.parse(await readFile(paths[0],'utf8')).generation,30);assert.equal(JSON.parse(await readFile(paths[1],'utf8')).generation,31);
 let attempts=0,locked=true;const bounded=runner.createJsonWriter({renameFile:async(...args)=>{attempts++;if(locked)throw Object.assign(Error('仍被占用'),{code:'EBUSY'});return rename(...args);},sleep:async()=>{}});
 await assert.rejects(bounded(paths[0],{failed:true}),/仍被占用/);assert.equal(attempts,10,'文件占用最多尝试十次');locked=false;await bounded(paths[0],{recovered:true});assert.equal(JSON.parse(await readFile(paths[0],'utf8')).recovered,true,'失败不能毒化后续写队列');
 const {shardCases}=await import('./qa/shard.mjs');
 const previous=[process.env.MOMO_QA_SHARD_INDEX,process.env.MOMO_QA_SHARD_COUNT];
 try{process.env.MOMO_QA_SHARD_COUNT='3';for(let i=0;i<3;i++){process.env.MOMO_QA_SHARD_INDEX=String(i);assert.deepEqual(shardCases(['a','b','c','d','e']),[['a','d'],['b','e'],['c']][i]);}process.env.MOMO_QA_SHARD_INDEX='3';assert.throws(()=>shardCases([1]),/SHARD/);}finally{for(const [i,key]of ['MOMO_QA_SHARD_INDEX','MOMO_QA_SHARD_COUNT'].entries())if(previous[i]===undefined)delete process.env[key];else process.env[key]=previous[i];}
 const body=(extra='')=>`import fs from 'node:fs/promises';import {shardCases} from './qa/shard.mjs';import '../src/a.ts';await fs.writeFile(process.env.MOMO_QA_OUT+'/shard-env.json',JSON.stringify(Object.fromEntries(['MOMO_QA_SHARD_INDEX','MOMO_QA_SHARD_COUNT','MOMO_QA_PORT','TEMP','TMP','TMPDIR','MOMO_QA_OUT'].map(k=>[k,process.env[k]]))));const rows=shardCases([{case:'a',status:'passed'},{case:'known',status:'failed',error:'已有拒绝'},{case:'c',status:'passed'}]);${extra||"await fs.writeFile(process.env.MOMO_QA_OUT+'/case-results.json',JSON.stringify(rows));process.exitCode=rows.some(r=>r.status==='failed')?1:0;"}`;
 for(const [name,extra]of [['test-shard.mjs',''],['test-not-declared.mjs',''],['test-missing-shard.mjs',"if(process.env.MOMO_QA_SHARD_INDEX==='1')await fs.writeFile(process.env.MOMO_QA_OUT+'/case-results.json',JSON.stringify(rows));process.exitCode=rows.some(r=>r.status==='failed')?1:0;"],['test-crashed-shard.mjs',"await fs.writeFile(process.env.MOMO_QA_OUT+'/case-results.json',JSON.stringify(rows));throw Error('结果写出后仍然崩溃');"]])await put('scripts/'+name,body(extra));
 const shardPlan=(name,option={},args=['--normal'])=>createPlan({root,env,args:['--skip-build',...args],tests:[name],overrides:{[name]:{shards:{normal:2,full:3},expectedCases:['known'],...option}},fixtureRoots:[]});
 const expanded=await shardPlan('test-shard.mjs');assert.deepEqual(expanded.tests.map(t=>t.script),['test-shard.mjs#shard-1-of-2','test-shard.mjs#shard-2-of-2']);assert.equal((await shardPlan('test-shard.mjs',{},['--full'])).tests.length,3);
 const merged=await runPlan(expanded,{env,verifyWorkspace:false});assert.equal(merged.results.length,1);assert.equal(merged.results[0].status,'expected-failure');assert.equal(merged.results[0].exitCode,1);assert.equal(merged.shardResults.length,2);assert.deepEqual(merged.results[0].caseResults.map(r=>r.case).sort(),['a','c','known']);
 assert.equal(new Set(merged.shardResults.map(r=>r.outputDir)).size,2,'分片输出和 TEMP 必须隔离');
 for(const row of merged.shardResults){const actual=JSON.parse(await readFile(join(root,row.outputDir,'shard-env.json'),'utf8'));for(const key of ['TEMP','TMP','TMPDIR','MOMO_QA_OUT'])assert.equal(actual[key],join(root,row.outputDir));assert.equal(actual.MOMO_QA_PORT,String(row.port));assert.equal(actual.MOMO_QA_SHARD_INDEX,String(row.shard.index));assert.equal(actual.MOMO_QA_SHARD_COUNT,'2');}
 const warmShards=await runPlan(await shardPlan('test-shard.mjs'),{env,verifyWorkspace:false});assert.equal(warmShards.results[0].cached,true);assert.equal(warmShards.results[0].status,'expected-failure');
 assert.equal(warmShards.results[0].fingerprint,merged.results[0].fingerprint,'分片复用仍须保留整个生产者指纹');
 await unlink(join(root,merged.shardResults[0].outputDir,'case-results.json'));
 const lostReport=await runPlan(await shardPlan('test-shard.mjs'),{env,verifyWorkspace:false});assert.equal(lostReport.shardResults.find(r=>r.script===merged.shardResults[0].script).cached,false,'分片结果文件缺失不能复用成功缓存');
 const unexpected=await runPlan(await shardPlan('test-shard.mjs',{expectedCases:[]}),{env,verifyWorkspace:false});assert.equal(unexpected.results[0].status,'failed');assert.equal(unexpected.exitCode,1);
 const missing=await runPlan(await shardPlan('test-missing-shard.mjs'),{env,verifyWorkspace:false});assert.equal(missing.results[0].status,'failed');assert.ok(missing.shardResults.some(r=>r.caseResultsError?.includes('缺少')));
 assert.equal(missing.shardResults.find(r=>r.exitCode===0).status,'failed','退出0的分片缺报告也必须失败');
 const crashed=await runPlan(await shardPlan('test-crashed-shard.mjs'),{env,verifyWorkspace:false});assert.equal(crashed.results[0].status,'failed','写结果后的崩溃不能冒充预期失败');
 assert.equal(crashed.shardResults.find(r=>r.caseResults.some(c=>c.case==='known')).status,'failed','已登记用例失败不能掩盖写结果后的异常退出');
 await put('scripts/test-timeout-shard.mjs',body("await fs.writeFile(process.env.MOMO_QA_OUT+'/case-results.json',JSON.stringify(rows));await new Promise(r=>setTimeout(r,500));process.exitCode=1;"));
 const timed=await runPlan(await shardPlan('test-timeout-shard.mjs',{shards:1,timeoutMs:250}),{env,verifyWorkspace:false});assert.equal(timed.results[0].status,'failed');assert.equal(timed.shardResults[0].exitCode,124,'有合法用例报告的分片超时仍须失败');
 await put('scripts/test-duplicate-shard.mjs',body("await fs.writeFile(process.env.MOMO_QA_OUT+'/case-results.json',JSON.stringify([{case:'same',status:'passed'}]));"));
 const duplicate=await runPlan(await shardPlan('test-duplicate-shard.mjs'),{env,verifyWorkspace:false});assert.equal(duplicate.results[0].status,'failed');assert.match(duplicate.results[0].caseResultsError,/重复/);
 await put('scripts/test-malformed.mjs',"import fs from 'node:fs/promises';await fs.writeFile(process.env.MOMO_QA_OUT+'/case-results.json','null');");
 const malformed=await runPlan(await shardPlan('test-malformed.mjs',{shards:undefined}),{env,verifyWorkspace:false});assert.equal(malformed.results[0].status,'failed','已写出的坏报告不能退回退出码0');
 const single=await shardPlan('test-not-declared.mjs',{shards:undefined});assert.equal(single.tests.length,1);assert.equal(single.tests[0].script,'test-not-declared.mjs');
 const singleResult=await runPlan(single,{env,verifyWorkspace:false});assert.equal(singleResult.results[0].status,'expected-failure','非分片也支持用例级预期失败');
 await put('scripts/test-no-report.mjs',"import fs from 'node:fs/promises';if(!process.env.MOMO_QA_SKIP_REPORT)await fs.writeFile(process.env.MOMO_QA_OUT+'/case-results.json',JSON.stringify([{case:'old',status:'failed'}]));");
 const noReportPlan=skip=>createPlan({root,env:{...env,...(skip?{MOMO_QA_SKIP_REPORT:'1'}:{})},args:['--skip-build'],tests:['test-no-report.mjs'],fixtureRoots:[]});
 assert.equal((await runPlan(await noReportPlan(false),{env,verifyWorkspace:false})).results[0].status,'failed');
 const withoutReport=await runPlan(await noReportPlan(true),{env:{...env,MOMO_QA_SKIP_REPORT:'1'},verifyWorkspace:false});assert.equal(withoutReport.results[0].status,'passed','新执行不写报告时须按原退出码分类，不能读旧文件');assert.equal(withoutReport.results[0].caseResults,undefined);
 await put('scripts/test-shard-producer.mjs',body("await fs.writeFile(process.env.MOMO_QA_OUT+'/case-results.json',JSON.stringify(rows.map(r=>({...r,status:'passed'}))));"));
 const dependentPlan=()=>createPlan({root,env,args:['--skip-build'],tests:['test-long.mjs'],overrides:{'test-long.mjs':{dependencies:['test-shard-producer.mjs']},'test-shard-producer.mjs':{shards:2}},fixtureRoots:[]});
 const dependentEvents=[],dependent=await runPlan(await dependentPlan(),{env,onEvent:e=>dependentEvents.push(e),verifyWorkspace:false});assert.equal(dependent.failed,0);
 assert.ok(dependentEvents.findIndex(e=>e.type==='start'&&e.script==='test-long.mjs')>Math.max(...dependentEvents.map((e,i)=>e.type==='end'&&e.script.includes('#shard-')?i:-1)),'消费者必须等全部分片合并成功');
 assert.equal((await runPlan(await dependentPlan(),{env,verifyWorkspace:false})).results.find(r=>r.script==='test-long.mjs').cached,true);
 await put('scripts/test-shard-producer.mjs',(await readFile(join(root,'scripts/test-shard-producer.mjs'),'utf8'))+'\nconsole.log("生产者变更");');
 const producerChanged=await runPlan(await dependentPlan(),{env,verifyWorkspace:false});assert.equal(producerChanged.results.find(r=>r.script==='test-long.mjs').cached,false,'任一分片的指纹变化须使消费者失效');
 await assert.rejects(shardPlan('test-long.mjs'),/分片.*支持|支持.*分片/,'声明但代码不支持分片时须拒绝，不能重复跑完整测试');
 const registered=policy.expectedCaseFailures['test-vector-structured-stage-cache.mjs'];assert.deepEqual(registered.map(r=>r.case),['画板 1 · 六色','画板 2 · 六色']);
 const realShards={
  'test-vector-optimize-visual-scan.mjs':{normal:4,full:8},
  'test-vector-structured-stage-cache.mjs':{normal:8,full:34},
  'test-vector-continuous-gradient-real.mjs':{normal:10,full:20},
 };
 assert.deepEqual(Object.fromEntries(Object.entries(policy.testOverrides).filter(([,value])=>value.shards).map(([name,value])=>[name,value.shards])),realShards,'真实测试分片的名单和两档数量必须与约定一致');
 for(const speed of ['normal','full']){
  const actual=await createPlan({env,args:speed==='full'?['--full']:['--normal'],tests:Object.keys(realShards),fixtureRoots:[],hashInputs:false});
  assert.equal(actual.speed,speed);
  assert.equal(actual.tests.length,Object.values(realShards).reduce((sum,counts)=>sum+counts[speed],0),speed+' 档不得出现额外或缺失的队列项');
  for(const [name,counts]of Object.entries(realShards)){
   const count=counts[speed],rows=actual.tests.filter(t=>t.baseScript===name||t.script===name||t.script.startsWith(name+'#shard-'));
   assert.deepEqual(rows.map(t=>t.script),Array.from({length:count},(_,i)=>name+'#shard-'+(i+1)+'-of-'+count),name+' 的 '+speed+' 档分片必须连续且唯一');
   for(const [index,row]of rows.entries()){assert.equal(row.baseScript,name);assert.deepEqual(row.shard,{index,count});}
  }
 }
 const result={passed:true,root,checks:['普通6/4、全速12/6和核数上限','显式端口池与容量拒绝','缓存/串行样本耗时优先','单个末尾独占段与依赖','模拟墙钟与平均并行度','同时完成不丢记录','跨JSON串行写与EPERM/EBUSY重试上限','稳定取模与分片展开','严格合并/缺结果/崩溃/未知失败','非分片用例预期失败','未声明或未支持不展开','真实测试两档分片配置与展开'],normal:normal.concurrency,full:full.concurrency,estimate:simulated};
 await writeFile(join(cache,'r3a-selftest-results.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
}
