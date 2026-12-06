import {installSuiteLifecycle,finishSuite} from './qa/test-lifecycle.mjs';
installSuiteLifecycle();
// 历史回归批跑：仅在内存中适配旧绝对路径和产物位置，不改原测试或生产模块。
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {spawn,execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const root=resolve('.').replaceAll('\\','/'),temp=root+'/work/build-cache/p10d1',out=root+'/docs/qa/perf-20261104/p10d1';
const baseline=process.argv.includes('--baseline'),suffix=baseline?'-before':'';
const artifacts='artifacts-'+Date.now()+(baseline?'-before':'');
const inputSources=Object.fromEntries(await Promise.all(['blobStore','boardStore'].map(async name=>[name,createHash('sha256').update(await readFile(baseline?temp+'/before/'+name+'.ts':root+'/src/core/'+(name==='boardStore'?'stores/':'')+name+'.ts')).digest('hex')])));
const previous=baseline?JSON.parse(await readFile(out+'/regressions.json','utf8')).results:[];
await mkdir(temp+'/regression',{recursive:true});await mkdir(out+'/logs'+suffix,{recursive:true});
const loader=temp+'/regression/paths'+suffix+'.mjs';
await writeFile(loader,`import fs from 'node:fs';import fsp from 'node:fs/promises';import Module,{registerHooks,syncBuiltinESMExports,createRequire} from 'node:module';import {fileURLToPath} from 'node:url';import {dirname} from 'node:path';
const root=${JSON.stringify(root)},temp=${JSON.stringify(temp)};
const adapt=s=>s.replaceAll('G:/Project/momo智能画布',root).replaceAll('G:\\\\Project\\\\momo智能画布',root).replaceAll('work/agent-runs/','work/build-cache/p10d1/regression/artifacts/agent-runs/').replaceAll('work/evidence/','work/build-cache/p10d1/regression/artifacts/evidence/').replaceAll('docs/qa/','work/build-cache/p10d1/regression/artifacts/qa/').replaceAll('work/build-cache/qa/','work/build-cache/p10d1/regression/artifacts/cache/').replaceAll("work/build-cache/tmp",'work/build-cache/p10d1').replaceAll('createServer({root,cacheDir:','createServer({configLoader:"runner",root,cacheDir:').replaceAll('server.listen(0,','server.listen(Number(process.env.MOMO_QA_PORT??0),');
const original=p=>String(p).replaceAll('\\\\','/').replace('work/build-cache/p10d1/regression/artifacts/agent-runs/','work/agent-runs/').replace('work/build-cache/p10d1/regression/artifacts/evidence/','work/evidence/').replace('work/build-cache/p10d1/regression/artifacts/qa/','docs/qa/');
const fallback=p=>{if(typeof p==='string'&&!fs.existsSync(p)){const q=original(p);if(q!==p&&fs.existsSync(q))return q;}return p;};
const before=p=>{const s=String(p).replaceAll('\\\\','/');return ${baseline}&&s.endsWith('src/core/stores/boardStore.ts')?temp+'/before/boardStore.ts':${baseline}&&s.endsWith('src/core/blobStore.ts')?temp+'/before/blobStore.ts':p;};
const read=fsp.readFile.bind(fsp);fsp.readFile=async(p,...a)=>{p=before(fallback(p));const v=await read(p,...a);return typeof v==='string'&&String(p).endsWith('.mjs')&&String(p).replaceAll('\\\\','/').includes('/scripts/')?adapt(v):v;};
const readSync=fs.readFileSync.bind(fs);fs.readFileSync=(p,...a)=>{p=before(fallback(p));const v=readSync(p,...a);return typeof v==='string'&&String(p).endsWith('.mjs')&&String(p).replaceAll('\\\\','/').includes('/scripts/')?adapt(v):v;};syncBuiltinESMExports();
if(${baseline}){const load=Module._load,wrappers=new WeakMap();Module._load=function(id,...rest){const result=load.call(this,id,...rest);if(id!=='esbuild')return result;if(!wrappers.has(result))wrappers.set(result,{...result,build:options=>result.build({...options,plugins:[{name:'p10d1-before',setup(build){build.onLoad({filter:/[\\\\/]src[\\\\/]core[\\\\/](?:stores[\\\\/])?(?:boardStore|blobStore)\\.ts$/},async a=>({contents:await read(before(a.path),'utf8'),loader:'ts',resolveDir:dirname(a.path)}));}},...options.plugins??[]]})});return wrappers.get(result);};}
registerHooks({load(url,c,next){const result=next(url,c);if(url.startsWith('file:')&&url.endsWith('.mjs')&&(fileURLToPath(url).replaceAll('\\\\','/').startsWith(root+'/scripts/')||fileURLToPath(url).replaceAll('\\\\','/').startsWith(temp+'/regression/artifacts/'))&&result.source){return {...result,source:adapt(String(result.source))};}return result;}});
`.replaceAll('/regression/artifacts/','/regression/'+artifacts+'/'));
const found=execFileSync('rg',['-l','saveBoardSnapshot|flushBoards|externalizeBoards|hydrateBoards|externalizeToMap|momoflow|boards.json','scripts'],{encoding:'utf8'}).trim().split(/\r?\n/).map(v=>v.replaceAll('\\','/'));
const boards=execFileSync('rg',['--files','scripts','-g','test-board-*.mjs'],{encoding:'utf8'}).trim().split(/\r?\n/).map(v=>v.replaceAll('\\','/'));
const own=new Set(['scripts/run-p10d1-regressions.mjs','scripts/p10d1-save-harness.mjs','scripts/p10d1-save-legacy.mjs','scripts/test-board-save-snapshot.mjs','scripts/test-board-save-perf.mjs','scripts/test-blob-lru.mjs']);
const filter=process.argv.find(v=>v.startsWith('--filter='))?.slice(9);
const files=[...new Set([...found,...boards,'scripts/test-parts-fingerprint.mjs','scripts/test-parts-perf-runtime.mjs','scripts/qa/canvas-hotkeys.mjs','scripts/test-node-feedback-ui.mjs'])].filter(v=>v.endsWith('.mjs')&&!own.has(v)&&(!baseline||previous.some(r=>r.file===v&&r.status==='FAIL'))&&(!filter||new RegExp(filter).test(v))).sort();
const results=[],env={...process.env,TEMP:temp,TMP:temp,TMPDIR:temp,MOMO_QA_PORT:'1431',MOMO_QA_PHASE:'after',MOMO_QA_URL:'http://[::1]:1431',MOMO_QA_NODE_MODULES:process.env.MOMO_QA_NODE_MODULES};
// 快捷键页由一个隔离 Vite 提供，只在运行该脚本期间启动，既有应用保持原状。
let vite;
async function run(file){
 const source=await readFile(file,'utf8'),sha256=createHash('sha256').update(source).digest('hex');
 if(/connectOverCDP|process.env.APPDATA/.test(source)){results.push({file,sha256,status:'BLOCKED',reason:'需要连接/变更真实原生应用或读取旧实机环境，和本轮禁止操作原生应用的约束冲突。'});return;}
 if(file==='scripts/qa/canvas-hotkeys.mjs'){
  const {createServer}=await import("./qa/test-lifecycle.mjs");vite=await createServer({configLoader:'runner',root,cacheDir:temp+'/regression/vite-cache',server:{host:'::1',port:1431,strictPort:true,open:false,hmr:false},logLevel:'error'});await vite.listen();
 }
 const started=Date.now(),log=join(out,'logs'+suffix,file.replaceAll('/','_')+'.log');
 const result=await new Promise(resolveRun=>{
  const child=spawn(process.execPath,['--import',pathToFileURL(loader).href,file],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});let output='';
  const collect=buf=>{output+=buf.toString();};child.stdout.on('data',collect);child.stderr.on('data',collect);
  const timer=setTimeout(()=>{child.kill();},180000);
  child.once('error',e=>{clearTimeout(timer);resolveRun({exitCode:null,output:String(e)});});child.once('close',(exitCode,signal)=>{clearTimeout(timer);resolveRun({exitCode,signal,output});});
 });
 if(vite){await vite.close();vite=undefined;}
 await writeFile(log,result.output);const row={file,sha256,status:result.exitCode===0?'PASS':'FAIL',exitCode:result.exitCode,signal:result.signal,elapsedMs:Date.now()-started,log:log.slice(root.length+1)};
 if(row.status==='FAIL')row.tail=result.output.slice(-1800);results.push(row);console.log(row.status+' '+file+' '+row.elapsedMs+'ms');
}
for(const file of files){try{await run(file);}catch(e){await vite?.close();vite=undefined;results.push({file,status:'FAIL',error:e.stack});console.log('FAIL '+file+' '+e.message);}await writeFile(out+'/regressions'+suffix+(filter?'-filtered':'')+'.json',JSON.stringify({baseline,inputSources,artifacts,adaptation:'内存中把历史主仓绝对路径指向本worktree，输出重定位至本轮G盘缓存，临时HTTP服务读取MOMO_QA_PORT；before仅以任务开始时的blobStore/boardStore替换输入，测试逻辑不改。',discovered:found,support:found.filter(v=>!v.endsWith('.mjs')),results},null,2)+'\n');}
console.log(JSON.stringify({pass:results.filter(v=>v.status==='PASS').length,fail:results.filter(v=>v.status==='FAIL').length,blocked:results.filter(v=>v.status==='BLOCKED').length}));if(results.some(v=>v.status!=='PASS'))process.exitCode=1;

await finishSuite(process.exitCode??0);
