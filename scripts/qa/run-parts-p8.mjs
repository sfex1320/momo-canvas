/** P8 前后回归；只启动隔离 QA 服务，日志、缓存与临时文件均在 G 盘。 */
import {spawn} from 'node:child_process';
import {mkdir, readFile, writeFile, copyFile} from 'node:fs/promises';
import {createWriteStream, existsSync} from 'node:fs';
import {resolve, dirname} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const phase=process.argv[2]??'after',root=resolve('docs/qa/parts-workflow-20261104/p8'),out=resolve(root,phase);
if(existsSync(out))throw Error('证据目录已存在，请使用新目录名');
const temporary=resolve('work/build-cache/tmp'),env={...process.env,TEMP:temporary,TMP:temporary,TMPDIR:temporary,
 npm_config_cache:resolve('work/build-cache/npm'),MOMO_QA_NODE_MODULES:process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',MOMO_QA_PORT:'1498'};
await mkdir(out,{recursive:true});await mkdir(temporary,{recursive:true});
if(phase==='before'){
 const files=['AGENTS.md','src/core/partsDetect.ts','src/core/quickElementRules.ts','src/core/quickElements.ts','src/core/imageAutoSize.ts','src/core/modelMeta.ts','src/core/partsAssemble.ts',
  'scripts/test-parts-detect.mjs','scripts/qa/parts-detect.mjs','scripts/qa/parts-detect-fixtures.mjs','scripts/test-quick-elements.mjs','scripts/test-quick-elements-runtime.mjs'];
 for(const file of files){const dest=resolve(out,'source',file);await mkdir(dirname(dest),{recursive:true});await copyFile(file,dest);}
}
const serverLog=createWriteStream(resolve(out,'vite.log'));
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','::1','--port',env.MOMO_QA_PORT,'--strictPort'],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
server.stdout.pipe(serverLog,{end:false});server.stderr.pipe(serverLog,{end:false});
const commands=[['scripts/test-parts-detect.mjs'],['scripts/qa/parts-detect.mjs'],['scripts/test-quick-elements.mjs'],
 ['scripts/test-quick-elements-runtime.mjs'],['scripts/test-parts-popover-runtime.mjs'],['scripts/test-parts-cross-origin.mjs'],
 ['scripts/test-parts-assemble.mjs'],['scripts/test-image-size.mjs'],['node_modules/typescript/bin/tsc','--noEmit','-p','tsconfig.json'],['npm','run','build']];
const results=[];
try{
 let ready=false;
 for(let i=0;i<120;i++){try{if((await fetch(`http://[::1]:${env.MOMO_QA_PORT}/scripts/qa/quick-elements.html`)).ok){ready=true;break;}}catch{}await delay(500);}
 if(!ready)throw Error('隔离 Vite 未就绪');
 for(const args of commands){
  if(process.env.MOMO_QA_P8_ONLY&&!process.env.MOMO_QA_P8_ONLY.split(',').some(name=>args[0].endsWith(name)))continue;
  const npm=args[0]==='npm',name=npm?'build':args[0].split('/').at(-1).replace(/\.mjs$/,''),path=resolve(out,`${name}.log`),stream=createWriteStream(path),started=Date.now();
  const child=npm?spawn(process.env.ComSpec??'cmd.exe',['/d','/s','/c','npm run build'],{env,windowsHide:true,stdio:['ignore','pipe','pipe']}):spawn(process.execPath,args,{env:{...env,MOMO_QA_EVIDENCE:resolve(out,name)},windowsHide:true,stdio:['ignore','pipe','pipe']});
  child.stdout.pipe(stream,{end:false});child.stderr.pipe(stream,{end:false});
  const code=await new Promise((res,rej)=>{child.on('error',rej);child.on('close',res);});await new Promise(res=>stream.end(res));
  const log=await readFile(path,'utf8'),named=(log.match(/通过[：:]/g)??[]).length,english=(log.match(/^PASS /gm)??[]).length;
  const runtime=[...log.matchAll(/^(?:快速拆件真实执行器与协议|文字与矢量运行时|原生 SVG 文字|P3面板运行时|P6b 识图核心)\s*(\d+)\s*项通过/gm)];
  const legacy=log.match(/真实夹具\s*(\d+)\s*项通过/);
  const passed=name==='test-quick-elements-runtime'&&runtime.length===5?runtime.reduce((n,m)=>n+ +m[1],0):legacy?+legacy[1]:named||english||null;
  const result={command:npm?args.join(' '):`node ${args.join(' ')}`,code,passed,durationMs:Date.now()-started,log:`${phase}/${name}.log`};
  results.push(result);await writeFile(resolve(out,'commands.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(result));
 }
}finally{server.kill();serverLog.end();}
process.exitCode=results.some(r=>r.code!==0)?1:0;
