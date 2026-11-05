/** P7 前后回归；只启动隔离 Vite 页，所有日志和浏览器临时文件留在 G 盘。 */
import {spawn} from 'node:child_process';
import {mkdir, readFile, writeFile, copyFile} from 'node:fs/promises';
import {createWriteStream,existsSync} from 'node:fs';
import {resolve, dirname} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const phase=process.argv[2]??'after',root=resolve('docs/qa/parts-workflow-20261104/p7'),out=resolve(root,phase);
if(existsSync(out))throw Error('证据目录已存在，请使用新的目录名，保留原始证据');
const env={...process.env,TEMP:resolve(root,'tmp'),TMP:resolve(root,'tmp'),TMPDIR:resolve(root,'tmp'),
  MOMO_QA_NODE_MODULES:process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',MOMO_QA_PORT:'1497'};
await mkdir(out,{recursive:true});await mkdir(env.TEMP,{recursive:true});
if(phase==='before'){
  const files=['AGENTS.md','src/core/modelMeta.ts','src/core/services/imageGen.ts','src/core/planarSheet.ts','src/core/imageAutoSize.ts','src/core/quickElements.ts','src/modules/canvas/parts/PlanarStep.tsx','src/modules/canvas/QuickElementsPanel.tsx','src/modules/canvas/quickElements.css','scripts/qa/planar-ui.mjs'];
  for(const file of files){const dest=resolve(out,'source',file);await mkdir(dirname(dest),{recursive:true});await copyFile(file,dest);}
}
const serverLog=createWriteStream(resolve(out,'vite.log'));
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','::1','--port',env.MOMO_QA_PORT,'--strictPort'],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
server.stdout.pipe(serverLog,{end:false});server.stderr.pipe(serverLog,{end:false});
const commands=[
  ['node',['scripts/test-image-size.mjs']],['node',['scripts/test-quick-elements.mjs']],
  ['node',['scripts/test-quick-elements-runtime.mjs']],['node',['scripts/test-parts-popover-runtime.mjs']],
  ['node',['scripts/test-parts-cross-origin.mjs']],['node',['scripts/test-codex-generation-confirm.mjs']],
  ['node',['scripts/qa/planar-ui.mjs']],['node',['node_modules/typescript/bin/tsc','--noEmit','-p','tsconfig.json']],
  ['npm',['run','build']],
  ...(phase==='before'?[]:[['node',['scripts/test-image-request-compat.mjs']],['node',['scripts/test-planar-step-runtime.mjs']]]),
];
const results=[];
try{
  let ready=false;
  for(let i=0;i<120;i++){try{const r=await fetch(`http://[::1]:${env.MOMO_QA_PORT}/scripts/qa/quick-elements.html`);if(r.ok){ready=true;break;}}catch{}await delay(500);}
  if(!ready)throw Error('隔离 Vite 未就绪');
  const only=process.env.MOMO_QA_P7_ONLY?.split(',');
  for(const [bin,args] of commands){
    if(only&&!only.some(name=>args[0].endsWith(name)||bin===name))continue;
    const name=args[0].split('/').at(-1).replace(/\.(mjs|json)$/,''),path=resolve(out,`${name}.log`),stream=createWriteStream(path),started=Date.now();
    const child=bin==='npm'?spawn(process.env.ComSpec??'cmd.exe',['/d','/s','/c','npm run build'],{env,windowsHide:true,stdio:['ignore','pipe','pipe']}):spawn(process.execPath,args,{env:{...env,MOMO_QA_EVIDENCE:resolve(out,name)},windowsHide:true,stdio:['ignore','pipe','pipe']});
    child.stdout.pipe(stream,{end:false});child.stderr.pipe(stream,{end:false});
    const code=await new Promise((res,rej)=>{child.on('error',rej);child.on('close',res);});await new Promise(res=>stream.end(res));
    const log=await readFile(path,'utf8'),named=(log.match(/通过[：:]/g)??[]).length,jsonPass=(log.match(/"pass":true/g)??[]).length,englishPass=(log.match(/^PASS /gm)??[]).length;
    const result={command:`${bin} ${args.join(' ')}`,code,passed:named||jsonPass||englishPass||null,durationMs:Date.now()-started,log:path};results.push(result);
    await writeFile(resolve(out,'commands.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(result));
  }
}finally{server.kill();serverLog.end();}
process.exitCode=results.some(r=>r.code!==0)?1:0;
