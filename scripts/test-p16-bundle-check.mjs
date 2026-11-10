/** 打包预检必须检查后续打包和 Vite 导出，同时绝不运行测试本体。 */
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile,access,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {checkBundleProbes} from './qa/bundle-check.mjs';

const out=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p16-q/bundle-selftest');await mkdir(out,{recursive:true});
const root=await mkdtemp(join(out,'case-'));
for(const dir of ['scripts/qa','src','work'])await mkdir(join(root,dir),{recursive:true});
const put=(path,text)=>writeFile(join(root,path),text);
await put('package.json','{"type":"module"}');
await put('src/leaf.ts','export const good=1;');
await put('src/entry.ts',"import {good} from './leaf';export const value=good;");
await put('scripts/test-first.mjs',"import {build} from 'esbuild';import fs from 'node:fs/promises';throw Error('测试本体绝不运行');await build({entryPoints:['src/entry.ts'],bundle:true,write:false});await build({stdin:{contents:\"import {missing} from './src/leaf';console.log(missing);\",resolveDir:process.cwd()},bundle:true,write:false});await fs.writeFile('work/ran','bad');");
await put('scripts/test-second.mjs',"import {build} from 'esbuild';const stubs=new Map();for(const name of ['leaf']){stubs.set(name,'export const good=1;');}await build({stdin:{contents:\"import {missing} from 'leaf';console.log(missing);\",resolveDir:process.cwd()},bundle:true,write:false,plugins:[{name:'stub',setup(b){b.onResolve({filter:/^leaf$/},a=>({path:a.path,namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs.get(a.path),loader:'js'}));}}]});throw Error('不能执行断言');");
await put('scripts/test-vite.mjs',"import fs from 'node:fs/promises';import {createServer} from './qa/p13-integ-vite.mjs';await fs.writeFile(process.cwd()+'/scripts/qa/generated.html',`<script type=\"module\" src=\"./generated.ts\"></script>`);await fs.writeFile(process.cwd()+'/scripts/qa/generated.ts',`import {missing} from '../../src/leaf';console.log(missing);`);const server=await createServer({configFile:false,root:process.cwd()});await server.listen();throw Error('不允许启动服务器');");
await put('scripts/test-optional.mjs',"import {build} from 'esbuild';await build({entryPoints:['src/leaf.ts'],bundle:true,write:false});if(process.argv.includes('--browser')||process.argv.includes('--ui-build-only')){await build({stdin:{contents:\"import {optionalMissing} from './src/leaf';console.log(optionalMissing);\",resolveDir:process.cwd()},bundle:true,write:false});}");
const plan={root,cache:join(root,'work/cache'),evidence:out,speed:'full',concurrency:{jobs:12,browserJobs:6},tests:['test-first.mjs','test-second.mjs','test-vite.mjs','test-optional.mjs'].map(script=>({script}))};
const bad=await checkBundleProbes(plan);
assert.equal(bad.failed,3,'所有受影响测试都应列出，不在首个错误停止');
assert.equal(bad.results.find(r=>r.script==='test-first.mjs').checked,1,'第一次打包成功后仍检查第二次');
for(const row of bad.results.filter(r=>r.errors.length))assert.match(row.errors[0].error,/missing|not exported/);
assert.equal(bad.results.find(r=>r.script==='test-optional.mjs').status,'passed','只检查回归实际传参会进入的分支');
await assert.rejects(access(join(root,'work/ran')));
await assert.rejects(access(join(root,'scripts/qa/generated.ts')),'生成的Vite入口只存在于预检内存');
for(const script of plan.tests){const path='scripts/'+script.script;await put(path,(await readFile(join(root,path),'utf8')).replaceAll('missing','good'));}
const good=await checkBundleProbes(plan);
assert.equal(good.exitCode,0);assert.equal(good.passed,4);assert.equal(good.unsupported,0);assert.equal(good.partial,0);
const injected=await checkBundleProbes(plan,{inject:{path:'src/entry.ts',source:"import {missing} from './leaf';console.log(missing);"}});
assert.equal(injected.failed,1,'内存故障注入必须穿过真实依赖图');
await writeFile(join(out,'results.json'),JSON.stringify({passed:true,root,badMs:bad.elapsedMs,goodMs:good.elapsedMs,checks:['所有受影响测试','第二次打包','动态导入/词法参数','桩初始化循环','Vite生成模块链接','不执行测试本体/不写生成入口','故障注入/恢复']},null,2));
// W17：不完整还原状态型桩不能虚报打包失败，也不能执行补桩或测试本体。
await put('scripts/test-mutated.mjs',"import {build} from 'esbuild';const stubs={leaf:'export const good=1;'};try{stubs.leaf+='export const added=2;';await build({stdin:{contents:\"import {added} from 'leaf';console.log(added);\",resolveDir:process.cwd()},bundle:true,write:false,plugins:[{name:'mutable',setup(b){b.onResolve({filter:/^leaf$/},a=>({path:a.path,namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}));}}]});throw Error('不执行测试本体');}catch(e){throw e;}");
const stateful=await checkBundleProbes({...plan,tests:[{script:'test-mutated.mjs'}]});
assert.equal(stateful.results[0].status,'unsupported','不能用缺少后续补充的旧桩判缺导出');
assert.match(stateful.results[0].limitations[0].reason,/初始化后|静态还原/);
await put('src/direct.test.ts',"import {missing} from './leaf';console.log(missing);throw Error('TS测试本体不能运行');");
const typed=await checkBundleProbes({...plan,tests:[{script:'src/direct.test.ts'}]});assert.equal(typed.failed,1,'TS 入口的缺导出必须被预检捕获');assert.match(typed.results[0].errors[0].error,/missing/);
await put('scripts/test-runtime-entry.mjs',"import {build} from 'esbuild';import {mkdtemp,writeFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';const dir=await mkdtemp(join(tmpdir(),'runtime-entry-'));const entry=join(dir,'entry.ts');await writeFile(entry,'console.log(42);');await build({entryPoints:[entry],bundle:true,write:false});");
const generated=await checkBundleProbes({...plan,tests:[{script:'test-runtime-entry.mjs'}]});assert.equal(generated.results[0].status,'unsupported','运行时独占目录入口尚未生成，不能当作真实缺源码');assert.match(generated.results[0].limitations[0].reason,/运行时资源/);
console.log('P16 打包合成验收通过',bad.elapsedMs,good.elapsedMs);
