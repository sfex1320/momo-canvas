/** 只运行临时小项目，验证双指纹在实际驱动中的缓存边界。 */
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {createPlan,runPlan,explainCache} from './run-p13-integ.mjs';

const out=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/stk3-r/driver-unit');
await mkdir(out,{recursive:true});
const runs=[];
async function verifyRoot(label){
const base=join(out,label==='english'?'english-path':'中文路径-验收 with spaces (括号)');await mkdir(base,{recursive:true});
const root=await mkdtemp(join(base,'case-'));
const vite=pathToFileURL(resolve('scripts/qa/p13-integ-vite.mjs')).href;
const require=createRequire(import.meta.url);let esbuildFile;try{esbuildFile=require.resolve('esbuild');}catch(error){if(error.code!=='MODULE_NOT_FOUND')throw error;esbuildFile=createRequire(require.resolve('vite/package.json')).resolve('esbuild');}
const esbuild=pathToFileURL(esbuildFile).href;
for(const dir of ['src','scripts','work'])await mkdir(join(root,dir),{recursive:true});
const put=(file,text)=>writeFile(join(root,file),text);
await put('package.json','{"type":"module"}');
const commonjs='module.exports={answer:41};\n';await put('src/native.cjs',commonjs);
const source='export interface Input { value: number }\nexport const answer = 41;\n';
await put('src/runtime.ts',source);
const definitions={
 'test-module.mjs':"import {answer} from '../src/runtime.ts';if(answer<40)throw Error('value');",
 'test-commonjs.mjs':"import {createRequire} from 'node:module';if(createRequire(import.meta.url)('../src/native.cjs').answer<40)throw Error('value');",
 'test-esbuild.mjs':`import {build} from ${JSON.stringify(esbuild)};await build({entryPoints:['src/runtime.ts'],bundle:true,write:false});`,
 'test-vite.mjs':`import {createServer} from ${JSON.stringify(vite)};const server=await createServer({configFile:false,root:process.cwd(),cacheDir:process.env.MOMO_QA_VITE_CACHE,optimizeDeps:{entries:[],noDiscovery:true},server:{middlewareMode:true,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});try{if((await server.ssrLoadModule('/src/runtime.ts')).answer<40)throw Error('value');}finally{await server.close();}`,
 'test-data.mjs':"import '../src/runtime.ts';import {readFile} from 'node:fs/promises';await readFile('src/runtime.ts','utf8');",
 'test-stat.mjs':"import '../src/runtime.ts';import {stat} from 'node:fs/promises';await stat('src/runtime.ts');",
 'test-enumerate.mjs':"import '../src/runtime.ts';import {readdir} from 'node:fs/promises';await readdir('src');",
 'test-types.mjs':"import '../src/runtime.ts';const ts={createProgram(){}};ts.createProgram();",
 'test-conservative.mjs':"import '../src/runtime.ts';import fs from 'node:fs/promises';await fs.appendFile(process.env.MOMO_QA_DEPS_OUT,'bad\\n');",
};
for(const [file,text]of Object.entries(definitions))await put('scripts/'+file,text);
if(process.env.MOMO_QA_PORT!==undefined){const port=Number(process.env.MOMO_QA_PORT);assert.ok(Number.isInteger(port)&&port>=1&&port<=65535,'接受驱动分配的合法端口');}
const env={...process.env,TEMP:out,TMP:out,TMPDIR:out,MOMO_QA_CACHE:join(root,'work/cache'),MOMO_QA_EVIDENCE:join(root,'work/evidence'),MOMO_QA_DIST:join(root,'work/dist'),MOMO_QA_RESULTS_CACHE:join(root,'work/results.json'),MOMO_QA_JOBS:'2',MOMO_QA_BROWSER_JOBS:'1'};
const plan=()=>createPlan({root,env,args:['--normal','--skip-build'],tests:Object.keys(definitions),fixtureRoots:[]});
const run=async()=>runPlan(await plan(),{env,verifyWorkspace:false});
const row=(report,name)=>report.results.find(r=>r.script===name);
const moduleTests=['test-module.mjs','test-commonjs.mjs','test-esbuild.mjs','test-vite.mjs'];
const modulePath=name=>name==='test-commonjs.mjs'?'src/native.cjs':'src/runtime.ts';
const first=await run();assert.equal(first.failed,0);
const dependency=row(first,'test-module.mjs').runtimeDependencies.files.find(f=>f.path==='src/runtime.ts');
assert.equal(dependency.hashKind,'compiled','纯模块依赖应使用编译指纹');
assert.equal(dependency.access,'module');assert.ok(dependency.sources.includes('node-load'));
for(const name of Object.keys(definitions).filter(n=>!moduleTests.includes(n)))assert.equal(row(first,name).runtimeDependencies.files.find(f=>f.path==='src/runtime.ts').hashKind,'raw',name);
for(const name of moduleTests){const item=row(first,name).runtimeDependencies.files.find(f=>f.path===modulePath(name));assert.equal(item.hashKind,'compiled',name);assert.equal(item.access,'module',name);}
await put('src/native.cjs','// 只改注释\n'+commonjs);
await put('src/runtime.ts','// 只改注释和类型\n'+source.replace('value: number','value: number; optional?: string'));
const explanation=await explainCache(await plan(),{env});
assert.equal(explanation.tests.find(t=>t.script==='test-module.mjs').hit,true);
assert.ok(explanation.tests.find(t=>t.script==='test-module.mjs').unchangedCompiled?.some(f=>f.path==='src/runtime.ts'),'解释应指出原始内容变化但编译不变');
const types=await run();assert.equal(types.failed,0);
for(const name of moduleTests)assert.equal(row(types,name).cached,true,name+' 注释/类型变化应复用');
for(const name of Object.keys(definitions).filter(n=>!moduleTests.includes(n)))assert.equal(row(types,name).cached,false,name+' 应保留原始哈希');
await put('src/native.cjs',commonjs.replace('41','42'));
await put('src/runtime.ts',source.replace('41','42'));
const changed=await explainCache(await plan(),{env});
const moduleChange=changed.tests.find(t=>t.script==='test-module.mjs');
for(const name of moduleTests)assert.equal(changed.tests.find(t=>t.script===name).hit,false,name+' 运行时变化应失效');
assert.equal(moduleChange.hit,false);
assert.ok(moduleChange.changes.some(c=>c.files?.some(f=>f.path==='src/runtime.ts'&&f.hashKind==='compiled'&&/编译后/.test(f.reason))));
await put('src/native.cjs',commonjs);await put('src/runtime.ts',source);
assert.equal((await explainCache(await plan(),{env})).tests.find(t=>t.script==='test-module.mjs').hit,true,'恢复到已缓存的编译产物应命中');
// 测试脚本自身不允许归一化；注释也须使该项重跑。
await put('scripts/test-module.mjs',definitions['test-module.mjs']+'\n// 测试脚本变化\n');
assert.equal((await explainCache(await plan(),{env})).tests.find(t=>t.script==='test-module.mjs').hit,false);
const summary={label,exitCode:0,project:root,cold:first.elapsedMs,typeChange:types.elapsedMs,hashCounts:first.hashCounts,moduleHits:moduleTests.map(name=>({name,hit:row(types,name).cached,files:row(first,name).runtimeDependencies.files.filter(file=>file.path.startsWith('src/'))})),commentHits:types.cached,commentMisses:types.results.filter(row=>!row.cached).length,checks:['模块注释和类型命中','fs/元数据/目录/类型检查/保守模式原始哈希','原始与编译变化解释','恢复与测试脚本原始哈希']};
runs.push(summary);console.log(JSON.stringify({label,exitCode:0,hashCounts:summary.hashCounts,commentHits:summary.commentHits,commentMisses:summary.commentMisses}));
}
for(const label of ['english','chinese-space'])await verifyRoot(label);
assert.deepEqual(runs[0].hashCounts,runs[1].hashCounts,'中英文路径的编译/原始哈希比例必须一致');
assert.equal(runs[0].commentHits,runs[1].commentHits);assert.equal(runs[0].commentMisses,runs[1].commentMisses);
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??out);await mkdir(evidence,{recursive:true});await writeFile(join(evidence,'compiled-driver-results.json'),JSON.stringify({exitCode:0,runs},null,2));
