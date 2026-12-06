/** 真实加载钩子的离线边界：模块、原文资源、文件读取及未知访问方式。 */
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {resolve,join,dirname,relative,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {readDependencyReport,dependencySchemaVersion} from './qa/deps-hook.mjs';
import {createDependencyHasher} from './qa/compiled-fingerprint.mjs';

const workspace=resolve(dirname(fileURLToPath(import.meta.url)),'..'),slash=value=>value.replaceAll('\\','/');
const cache=resolve(workspace,process.env.MOMO_QA_CACHE??'work/build-cache/stk3-r/compiled-access');
const evidence=resolve(workspace,process.env.MOMO_QA_EVIDENCE??cache);
function inside(path){const rel=relative(workspace,path);assert.ok(/^G:[\\/]/i.test(path)&&!isAbsolute(rel)&&!rel.split(/[\\/]/).includes('..'),'测试输出必须在当前 G 盘工作区：'+path);return path;}
for(const path of [cache,evidence])await mkdir(inside(path),{recursive:true});
const port=process.env.MOMO_QA_PORT===undefined?undefined:Number(process.env.MOMO_QA_PORT);
if(port!==undefined)assert.ok(Number.isSafeInteger(port)&&port>=1&&port<=65535,'MOMO_QA_PORT 必须为合法 TCP 端口');
const runs=[];
async function verifyRoot(label){
const base=join(cache,label==='english'?'english-path':'中文路径-验收 with spaces (括号)');await mkdir(base,{recursive:true});
const project=await mkdtemp(join(base,'access-project-'));
// 钩子也必须位于该根目录，覆盖主仓路径在 Node 栈中被 URL 编码的实际情况。
const hookFile=join(project,'scripts/qa/deps-hook.mjs');await mkdir(dirname(hookFile),{recursive:true});await writeFile(hookFile,await readFile(join(workspace,'scripts/qa/deps-hook.mjs')));
const hook=pathToFileURL(hookFile).href;
const viteFile=join(project,'scripts/qa/p13-integ-vite.mjs');await writeFile(viteFile,await readFile(join(workspace,'scripts/qa/p13-integ-vite.mjs')));
const viteWrapper=pathToFileURL(viteFile).href;
const require=createRequire(import.meta.url);
let esbuildFile;try{esbuildFile=require.resolve('esbuild');}catch(error){if(error.code!=='MODULE_NOT_FOUND')throw error;esbuildFile=createRequire(require.resolve('vite/package.json')).resolve('esbuild');}
const esbuildURL=pathToFileURL(esbuildFile).href;
async function put(path,text){const file=join(project,path);await mkdir(dirname(file),{recursive:true});await writeFile(file,text);}
const summary={schemaVersion:1,dependencySchemaVersion,startedAt:new Date().toISOString(),label,project:slash(relative(workspace,project)),cases:[],windowsCaseCheck:process.platform==='win32'};
async function collect(name,source,{roots=[]}={}){
 const entry='scripts/'+name,dir=join(project,'work',name.replace('.mjs','')),runId=randomUUID();await mkdir(dir,{recursive:true});await put(entry,source);
 const reportFile=join(dir,'dependencies.jsonl');
 const env={...process.env,TEMP:dir,TMP:dir,TMPDIR:dir,MOMO_P13_INTEG:'0',MOMO_QA_CACHE:dir,MOMO_QA_EVIDENCE:dir,MOMO_QA_OUT:dir,MOMO_QA_VITE_CACHE:join(dir,'vite'),MOMO_QA_DEPS_ROOT:project,MOMO_QA_DEPS_RUN:runId,MOMO_QA_DEPS_OUT:reportFile,MOMO_QA_DEPS_FIXTURES:JSON.stringify(roots),NODE_OPTIONS:'--import='+hook};
 const result=await new Promise((done,reject)=>{
  const child=spawn(process.execPath,[join(project,entry)],{cwd:project,env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',timedOut=false;
  child.stdout.on('data',bytes=>{stdout+=bytes;});child.stderr.on('data',bytes=>{stderr+=bytes;});
  const timer=setTimeout(()=>{timedOut=true;child.kill();},120000);
  child.once('error',error=>{clearTimeout(timer);reject(error);});child.once('close',(exitCode,signal)=>{clearTimeout(timer);done({exitCode,signal,pid:child.pid,stdout,stderr,timedOut});});
 });
 await writeFile(join(dir,'child.log'),result.stdout+result.stderr);
 assert.equal(result.timedOut,false,name+' 超时');assert.equal(result.exitCode,0,name+' 子进程失败：'+result.stderr);
 const report=await readDependencyReport(reportFile,{root:project,runId,pids:[result.pid],entry,fixtureRoots:roots});
 await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2));
 assert.equal(report.mode,'runtime',name+' 未完整采集：'+report.reasons.join('；'));
 const record={name,exitCode:result.exitCode,mode:report.mode,report:slash(relative(workspace,join(dir,'report.json'))),checks:[]};summary.cases.push(record);
 return {report,record,reportFile,runId,pid:result.pid,entry};
}
const hasher=createDependencyHasher({root:project,cacheFile:'work/compiled-access-hashes.json'});
async function check(row,path,access,hashKind,{source,enumerated=false}={}){
 assert.ok(row.report.files.includes(path),row.record.name+' 丢失依赖 '+path);
 const details=row.report.fileAccess[path];assert.ok(details,path+' 缺访问方式');assert.equal(details.access,access,path+' 访问方式');
 if(source)assert.ok(details.sources.includes(source),path+' 缺来源 '+source+'：'+JSON.stringify(details.sources));
 const digest=await hasher.digest(path,{mode:row.report.mode,access:details,enumerated});
 assert.equal(digest.hashKind,hashKind,path+' 摘要方式：'+digest.hashReason);
 row.record.checks.push({path,access,hashKind,sources:details.sources,hashReason:digest.hashReason});return digest;
}
try{
 await put('package.json','{"type":"module"}\n');
 for(const [path,text]of Object.entries({
  'src/dynamic.mjs':'// 只有动态模块加载\nexport const value=1;\n',
  'src/native.cjs':'// CommonJS 的内部读取仍属模块加载\nmodule.exports={value:2};\n',
  'src/编码 空格%20(版本).cjs':'module.exports={value:12};\n',
  'src/编码 空格%20(版本).mjs':'export const value=13;\n',
  'src/custom-stack.cjs':'module.exports={value:14};\n',
  'src/mixed.cjs':'module.exports={value:3};\n',
  'src/from-url.mjs':'export const value=4;\n',
  'src/stat-only.ts':'interface Shape {value:number}\nexport const value=5;\n',
  'src/listed/item.mjs':'export const value=6;\n',
  'src/CaseModule.mjs':'export const value=7;\n',
  'public/data.txt':'仅作文件数据读取\n',
 }))await put(path,text);
 const node=await collect('test-node-access.mjs',`
 import assert from 'node:assert/strict';
 import {createRequire} from 'node:module';
 import {readFile,stat,readdir} from 'node:fs/promises';
 import {readFileSync} from 'node:fs';
 import {fileURLToPath} from 'node:url';
 const require=createRequire(import.meta.url);
 assert.equal((await import('../src/dynamic.mjs')).value,1);
 assert.equal(require('../src/native.cjs').value,2);
 assert.equal(require('../src/编码 空格%20(版本).cjs').value,12);
 assert.equal((await import(new URL('../src/'+encodeURIComponent('编码 空格%20(版本).mjs'),import.meta.url))).value,13);
 if(process.platform==='win32')assert.equal(require(fileURLToPath(new URL('../src/native.cjs',import.meta.url)).replace(/^([A-Z]):/,(_,drive)=>drive.toLowerCase()+':')).value,2);
 assert.equal(require('../src/mixed.cjs').value,3);
 assert.match(readFileSync(new URL('../src/mixed.cjs',import.meta.url),'utf8'),/module.exports/);
 assert.equal((await import('../src/from-url.mjs')).value,4);
 await readFile(new URL('../src/from-url.mjs',import.meta.url),'utf8');
 assert.ok((await stat('src/stat-only.ts')).isFile());
 assert.equal((await import('../src/listed/item.mjs')).value,6);await readdir('src/listed');
 assert.equal((await import('../src/CaseModule.mjs')).value,7);
 await readFile(process.platform==='win32'?'SRC/casemodule.mjs':'src/CaseModule.mjs');
 await readFile(new URL('../public/data.txt',import.meta.url),'utf8');
 `);
 await check(node,'src/dynamic.mjs','module','compiled',{source:'node-load'});
 await check(node,'src/native.cjs','module','compiled',{source:'commonjs'});
 await check(node,'src/编码 空格%20(版本).cjs','module','compiled',{source:'commonjs'});
 await check(node,'src/编码 空格%20(版本).mjs','module','compiled',{source:'node-load'});
 await check(node,'src/mixed.cjs','data','raw',{source:'fs'});
 await check(node,'src/from-url.mjs','data','raw',{source:'fs'});
 await check(node,'src/stat-only.ts','data','raw',{source:'fs'});
 assert.ok(node.report.directories.includes('src/listed'),'目录枚举必须保留清单依赖');
 await check(node,'src/listed/item.mjs','module','raw',{enumerated:true});
 await check(node,'src/CaseModule.mjs','data','raw',{source:'fs'});
 assert.equal(node.report.files.filter(path=>path.toLowerCase()==='src/casemodule.mjs').length,1,'相同 Windows 文件不得拆成两个身份');
 await check(node,'public/data.txt','data','raw',{source:'fs'});

 for(const [path,text]of Object.entries({
  'src/模块 中文.ts':'export const chinese:number=15;\n',
  'src/vite-module.ts':'interface Shape {value:number}\nexport const value:number=8;\n',
  'src/vite-raw.ts':'// 原文查询必须保留这行\nexport interface TextOnly { label:string }\n',
  'src/vite-url.ts':'export const value=9;\n',
  'integrations/raw-source.jsx':'// 原文脚本资源\nfunction exportDrawing() { return "drawing"; }\n',
  'skills/sample/SKILL.md':'# 原文说明\n不可按 JavaScript 编译。\n',
  'src/vite-entry.ts':`import {chinese} from './模块 中文.ts';export {chinese};import {value} from './vite-module.ts';import raw from './vite-raw.ts?raw';import url from './vite-url.ts?url';import drawing from '../integrations/raw-source.jsx?raw';import skill from '../skills/sample/SKILL.md?raw';export {value,raw,url,drawing,skill};`,
 }))await put(path,text);
 const vite=await collect('test-vite-access.mjs',`
 import assert from 'node:assert/strict';
 import {createServer} from ${JSON.stringify(viteWrapper)};
 const port=process.env.MOMO_QA_PORT===undefined?undefined:Number(process.env.MOMO_QA_PORT);
 const server=await createServer({configFile:false,root:process.cwd(),cacheDir:process.env.MOMO_QA_VITE_CACHE,optimizeDeps:{entries:[],noDiscovery:true},server:{middlewareMode:true,hmr:false,...(port===undefined?{}:{port}),watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});
 try{const result=await server.ssrLoadModule('/src/vite-entry.ts');assert.equal(result.value,8);assert.equal(result.chinese,15);assert.match(result.raw,/保留这行/);assert.match(result.url,/vite-url.ts/);assert.match(result.drawing,/exportDrawing/);assert.match(result.skill,/原文说明/);}finally{await server.close();}
 `);
 await check(vite,'src/模块 中文.ts','module','compiled',{source:'vite'});
 await check(vite,'src/vite-module.ts','module','compiled',{source:'vite'});
 await check(vite,'src/vite-raw.ts','data','raw',{source:'vite'});
 await check(vite,'src/vite-url.ts','data','raw',{source:'vite'});
 await check(vite,'integrations/raw-source.jsx','data','raw',{source:'vite'});
 await check(vite,'skills/sample/SKILL.md','data','raw',{source:'vite'});

 for(const [path,text]of Object.entries({
  'src/build-中文 空格.ts':'export const chinese:number=16;\n',
  'src/build-native.ts':'interface Native {value:number}\nexport const value:number=10;\n',
  'src/build-entry.ts':`export {chinese} from './build-中文 空格.ts';export {value} from './build-native.ts';`,
  'src/build-text.ts':'// 文本 loader 不得擦掉注释和类型\ninterface TextResource {value:number}\n',
  'src/build-text-entry.mjs':`import text from './build-text.ts';export default text;`,
  'src/build-namespace.ts':'// 插件命名空间中的原文\ninterface NamespaceText {value:number}\n',
  'src/build-query.ts':'// query 原文\ninterface QueryText {value:number}\n',
 }))await put(path,text);
 const esbuild=await collect('test-esbuild-access.mjs',`
 import assert from 'node:assert/strict';
 import {resolve} from 'node:path';
 import {build} from ${JSON.stringify(esbuildURL)};
 const native=await build({entryPoints:['src/build-entry.ts'],absWorkingDir:process.cwd(),bundle:true,write:false,metafile:true,platform:'node',format:'esm'});
 assert.ok(native.metafile.inputs['src/build-native.ts'],'原生 metafile 缺依赖');
 const text=await build({entryPoints:['src/build-text-entry.mjs'],absWorkingDir:process.cwd(),bundle:true,write:false,loader:{'.ts':'text'},format:'esm'});assert.match(text.outputFiles[0].text,/TextResource/);
 const namespacePath=resolve('src/build-namespace.ts'),queryPath=resolve('src/build-query.ts')+'?raw';
 const custom=await build({stdin:{contents:"import text from 'raw-resource';import query from 'query-resource';export default [text,query];",resolveDir:process.cwd(),sourcefile:'namespace-entry.mjs'},absWorkingDir:process.cwd(),bundle:true,write:false,format:'esm',plugins:[{name:'访问方式合成插件',setup(builder){
  builder.onResolve({filter:/^raw-resource$/},()=>({path:namespacePath,namespace:'qa-raw'}));
  builder.onResolve({filter:/^query-resource$/},()=>({path:queryPath,namespace:'momo-vite'}));
  builder.onLoad({filter:/.*/,namespace:'qa-raw'},()=>({contents:'// 插件命名空间中的原文\\ninterface NamespaceText {value:number}\\n',loader:'text'}));
  builder.onLoad({filter:/.*/,namespace:'momo-vite'},()=>({contents:'// query 原文\\ninterface QueryText {value:number}\\n',loader:'text'}));
 }}]});assert.match(custom.outputFiles[0].text,/NamespaceText/);assert.match(custom.outputFiles[0].text,/QueryText/);
 `);
 await check(esbuild,'src/build-中文 空格.ts','module','compiled',{source:'esbuild'});
 await check(esbuild,'src/build-native.ts','module','compiled',{source:'esbuild'});
 await check(esbuild,'src/build-text.ts','data','raw',{source:'esbuild'});
 await check(esbuild,'src/build-namespace.ts','data','raw',{source:'esbuild'});
 await check(esbuild,'src/build-query.ts','data','raw',{source:'esbuild'});

 await put('src/read-by-percent.ts','// 用户主动读取的源码\nexport const value:number=1;\n');
 await put('src/%6eode_modules/vite/dist/node/reader.cjs',"exports.read=()=>require('node:fs').readFileSync('src/read-by-percent.ts','utf8');");
 const percent=await collect('test-percent-reader.mjs',"import {createRequire} from 'node:module';createRequire(import.meta.url)('../src/%6eode_modules/vite/dist/node/reader.cjs').read();");
 await check(percent,'src/read-by-percent.ts','data','raw',{source:'fs'});
 await put('fixtures/素材 中文 %20.txt','原文夹具');
 const fixtures=await collect('test-fixture-alias.mjs',`import {readFile} from 'node:fs/promises';await readFile(new URL('../fixtures/'+encodeURIComponent('素材 中文 %20.txt'),import.meta.url));if(process.platform==='win32')await readFile('FIXTURES/素材 中文 %20.txt');`,{roots:['fixtures']});
 assert.deepEqual(fixtures.report.fixtureInputs.files,['fixtures/素材 中文 %20.txt'],'URL/大小写别名应归于同一夹具');
 const custom=await collect('test-custom-stack.mjs',`import {createRequire} from 'node:module';Error.prepareStackTrace=()=> 'Error\\n    at readFileSync (node:internal/modules/cjs/loader:1:1)';createRequire(import.meta.url)('../src/custom-stack.cjs');`);
 await check(custom,'src/custom-stack.cjs','data','raw',{source:'fs'});

 // 在真实报告上只替换来源字段，仍保持行序、会话及完整性标记，证明未知方式不会获编译资格。
 const originalRows=(await readFile(node.reportFile,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
 for(const unknown of [undefined,'custom-unknown-reader']){
  const rows=originalRows.map(event=>{if(event.type!=='file'||event.path!=='src/dynamic.mjs')return event;const next={...event,access:'module'};if(unknown===undefined)delete next.source;else next.source=unknown;return next;});
  const file=join(project,'work',unknown===undefined?'missing-source.jsonl':'unknown-source.jsonl');await writeFile(file,rows.map(row=>JSON.stringify(row)).join('\n')+'\n');
  const report=await readDependencyReport(file,{root:project,runId:node.runId,pids:[node.pid],entry:node.entry});assert.equal(report.mode,'runtime',report.reasons.join('；'));
  const row={report,record:{name:unknown??'missing-source',checks:[]}};await check(row,'src/dynamic.mjs','data','raw');summary.cases.push(row.record);
 }
 if(process.platform==='win32'){
  const rows=originalRows.map(event=>event.type==='file'&&event.path==='src/dynamic.mjs'?{...event,path:'SRC/DYNAMIC.MJS'}:event),file=join(project,'work','case-aliases.jsonl');await writeFile(file,rows.map(row=>JSON.stringify(row)).join('\n')+'\n');
  const report=await readDependencyReport(file,{root:project,runId:node.runId,pids:[node.pid],entry:node.entry});assert.equal(report.mode,'runtime',report.reasons.join('；'));
  assert.equal(report.files.filter(path=>path.toLowerCase()==='src/dynamic.mjs').length,1);assert.equal(report.fileAccess['src/dynamic.mjs'].access,'module');
  const digest=await hasher.digest('SRC/DYNAMIC.MJS',{mode:'runtime',access:report.fileAccess['src/dynamic.mjs']});assert.equal(digest.path,'src/dynamic.mjs');assert.equal(digest.hashKind,'compiled');
  summary.cases.push({name:'windows-case-alias',checks:[{path:digest.path,access:'module',hashKind:digest.hashKind}]});
 }
 for(const record of summary.cases){record.hashCounts=record.checks.reduce((counts,row)=>{counts[row.hashKind]++;return counts;},{compiled:0,raw:0});}
 summary.hashCounts=summary.cases.reduce((counts,row)=>({compiled:counts.compiled+row.hashCounts.compiled,raw:counts.raw+row.hashCounts.raw}),{compiled:0,raw:0});
 await hasher.flush();summary.exitCode=0;
}catch(error){summary.exitCode=1;summary.error=error.stack;console.error(error.stack);}
finally{
 summary.finishedAt=new Date().toISOString();summary.compilation={...hasher.stats};await writeFile(join(evidence,'compiled-access-'+label+'.json'),JSON.stringify(summary,null,2));runs.push(summary);
 console.log(JSON.stringify({label,exitCode:summary.exitCode,cases:summary.cases.length,checks:summary.cases.reduce((count,row)=>count+row.checks.length,0)}));
}

}
for(const label of ['english','chinese-space'])await verifyRoot(label);
if(runs.every(row=>row.exitCode===0))assert.deepEqual(runs[0].hashCounts,runs[1].hashCounts,'中英文访问分类必须一致');
const summary={exitCode:runs.some(row=>row.exitCode!==0)?1:0,runs};
await writeFile(join(evidence,'compiled-access-summary.json'),JSON.stringify(summary,null,2));process.exitCode=summary.exitCode;
