import {installSuiteLifecycle,finishSuite} from './test-lifecycle.mjs';
installSuiteLifecycle();
// esbuild 解析仓库中的无扩展名 TS 导入，避免 Node strip-types 的解析差异。
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
const require=createRequire(import.meta.url),viteRequire=createRequire(require.resolve('vite'));
const {build}=viteRequire('esbuild');
// 保持 Vite ?raw 的原文导入语义，实际读取仓库文件，不替换 Skill 内容。
const rawImports={name:'vite-raw',setup(builder){
 builder.onResolve({filter:/\?raw$/},args=>({path:path.resolve(args.resolveDir,args.path.slice(0,-4)),namespace:'vite-raw'}));
 builder.onLoad({filter:/.*/,namespace:'vite-raw'},async args=>({contents:await readFile(args.path,'utf8'),loader:'text'}));
}};
if(process.argv.some(x=>x.startsWith('--manifest='))){await runManifest();viteRequire('esbuild').stop();process.exit(process.exitCode??0);}else{
const tests=execFileSync('rg',['--files','src'],{encoding:'utf8',windowsHide:true}).split(/\r?\n/).filter(f=>f.endsWith('.test.ts'));
tests.push('scripts/qa/h3Authoring.test.ts','scripts/qa/skill-delete.test.ts','scripts/qa/codexBridge.test.ts','scripts/qa/eagle-sync.test.ts');
await mkdir((process.env.MOMO_QA_CACHE??'work/build-cache/qa/core-tests'),{recursive:true});let failed=0;
for(const file of tests){
 const name=path.basename(file),outfile=path.resolve((process.env.MOMO_QA_CACHE??'work/build-cache/qa/core-tests'),name+'.mjs');
 try{
  await build({entryPoints:[file],outfile,bundle:true,platform:'node',format:'esm',packages:'external',define:{'import.meta.env':'{}'},plugins:[rawImports],logLevel:'silent'});
  const output=execFileSync(process.execPath,[outfile],{encoding:'utf8',windowsHide:true,timeout:60000});
  await writeFile(outfile+'.log',output);console.log('通过 '+file);
 }catch(e){failed++;const details=String(e.stdout??'')+'\n'+String(e.stderr??e.message);await writeFile(outfile+'.log',details);console.log('失败 '+file+'\n'+details.slice(-2200));}
}
console.log(`${tests.length-failed}/${tests.length} 测试文件通过`);process.exitCode=failed?1:0;

}

/** 指定清单的非 Agent 测试：独立输出、隔离来源与端口，不触发用户应用。 */
async function runManifest(){
const fs=await import('node:fs/promises'),{createWriteStream}=await import('node:fs'),{spawn}=await import('node:child_process'),path=await import('node:path');
const root=process.cwd(),base=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/qa/non-agent');
const manifest=process.argv.find(x=>x.startsWith('--manifest='))?.slice(11);
if(!manifest)throw Error('缺少测试清单');
const require=createRequire(path.join(root,'package.json'));
const {createServer}=await import("./test-lifecycle.mjs");
const baseline=JSON.parse(await fs.readFile(manifest,'utf8')).filter(x=>!x.name.startsWith('test-agent-'));
const match=process.argv.find(x=>x.startsWith('--match='))?.slice(8);
const names=baseline.filter(x=>(!process.argv.includes('--failed')||x.code!==0)&&(!match||new RegExp(match).test(x.name)));
const label=process.argv.find(x=>x.startsWith('--label='))?.slice(8)??'rerun';
const runtime='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
// 未执行项必须由调用方显式声明，结果保留原因，不折算为成功。
const blocked=new Map(process.argv.filter(x=>x.startsWith('--defer=')).map(x=>[x.slice(8),'调用方按任务环境约束保留未执行；详见证据说明']));
const runDir=path.join(base,label+'-'+Date.now()+'-'+process.pid);
let results=[],index=0;
async function run(row,slot){
 const name=row.name,file=name.startsWith('src/')?name:'scripts/'+name,dir=path.join(runDir,name.replaceAll('/','_').replace(/\.(mjs|ts)$/,''));
 await fs.mkdir(dir,{recursive:true});
 if(blocked.has(name)){const result={name,code:null,status:'not-run',reason:blocked.get(name)};results.push(result);console.log(JSON.stringify(result));return;}
 const source=await fs.readFile(file,'utf8'),port=1960+slot*5;
 const env={...process.env,TEMP:dir,TMP:dir,TMPDIR:dir,MOMO_QA_CACHE:dir,MOMO_QA_OUT:dir,MOMO_QA_EVIDENCE:dir,VECTOR_REBUILD_EVIDENCE_DIR:dir,MOMO_QA_NODE_MODULES:runtime,MOMO_QA_PORT:String(port),MOMO_QA_PORT_END:String(port+4),MOMO_QA_JOBS:'4',MOMO_QA_BROWSER_JOBS:'2',MOMO_QA_DIST:path.join(base,'dist'),MOMO_QA_PHASE:'after',MOMO_P13_INTEG:'1'};
 if(/test-p(?:14|16)-integ-(?:runner|output)/.test(name))env.MOMO_QA_PORT_END='1999';
 let server;
 const needsServer=/page\.goto|page\.navigate|\.goto\(`/.test(source)&&!/createServer|httpServer|browserQA/.test(source);
 if(needsServer){server=await createServer({root,configFile:false,cacheDir:path.join(dir,'vite'),esbuild:{jsx:'automatic'},optimizeDeps:{entries:[],noDiscovery:true,include:['react','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','react-dom','zustand','zustand/shallow','zustand/react/shallow','nanoid','@xyflow/react']},server:{host:'::1',port,strictPort:true,hmr:false,open:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});await server.listen();}
 const args=name.startsWith('src/')?['--import','./scripts/ts-resolve.mjs','--experimental-strip-types',file]:[file];
 if(name==='test-canvas-subscription-regressions.mjs')args.push('--match=^scripts/(?!test-agent-)');
 if(/test-thumb-main-/.test(name))args.push('src/ui/Thumb.tsx',dir);
 if(name==='test-canvas-selected-text-context.mjs')args.push(dir);
 const log=path.join(dir,'output.log'),stream=createWriteStream(log),start=Date.now();
 const child=spawn(process.execPath,args,{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});child.stdout.pipe(stream,{end:false});child.stderr.pipe(stream,{end:false});
 let timedOut=false;const timer=setTimeout(()=>{timedOut=true;stream.write('\n外部运行时限已到；本项按超时失败记录。\n');if(process.platform==='win32')spawn('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});else child.kill('SIGKILL');},Number(process.env.MOMO_QA_TEST_TIMEOUT??300000));
 const code=await new Promise(done=>{child.once('error',e=>{stream.write(String(e));done(-1)});child.once('close',done)});clearTimeout(timer);
 await new Promise(done=>stream.end(done));await server?.close();
 const output=await fs.readFile(log,'utf8'),result={name,code:timedOut?124:code,ms:Date.now()-start,command:[process.execPath,...args],port,log:path.relative(root,log).replaceAll('\\','/'),tail:output.slice(-6000)};
 results.push(result);await fs.writeFile(path.join(base,label+'-results.json'),JSON.stringify(results,null,2));console.log(JSON.stringify({name,code:result.code,ms:result.ms,tail:result.code?result.tail.slice(-1600):undefined}));
}
const exclusive=/save-perf|drag-perf|flow-edge-drag|poster-repair-seam|group-toolbar-regressions|p14-integ-runner|p16-integ-(?:runner|output)|enhance-vector-colors|p13-perf-suite|p10d3-regressions|canvas-subscription-regressions/;
const serial=names.filter(x=>exclusive.test(x.name)),parallel=names.filter(x=>!exclusive.test(x.name));names.splice(0,names.length,...parallel);
await Promise.all(Array.from({length:Number(process.env.W16B_JOBS??4)},(_,slot)=>(async()=>{while(index<names.length){const row=names[index++];try{await run(row,slot)}catch(e){results.push({name:row.name,code:-1,error:e.stack});console.log(row.name+' '+e.stack)}}})()));
for(const row of serial)await run(row,0);
await fs.writeFile(path.join(base,label+'-results.json'),JSON.stringify(results,null,2));process.exitCode=results.some(x=>x.code!==null&&x.code!==0)?1:0;console.log(JSON.stringify({total:results.length,passed:results.filter(x=>x.code===0).length,failed:results.filter(x=>x.code!==null&&x.code!==0).length,notRun:results.filter(x=>x.code===null).length}));

}

await finishSuite(process.exitCode??0);
