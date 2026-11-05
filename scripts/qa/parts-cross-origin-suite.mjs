/** P6a 前后回归：独立 QA 服务，证据和临时文件只写 G 盘。 */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const phase=process.argv[2];assert.ok(['before','after'].includes(phase));
const root=resolve('docs/qa/parts-workflow-20261104/p6a',phase),tmp=resolve('work/build-cache/tmp');
assert.match(tmp,/^G:[\\/]/i);await mkdir(root,{recursive:true});await mkdir(tmp,{recursive:true});
const env={...process.env,TEMP:tmp,TMP:tmp,TMPDIR:tmp,MOMO_QA_NODE_MODULES:process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',MOMO_QA_PORT:'14779'};
const records=[];let viteLog='';
const vite=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','::1','--port',env.MOMO_QA_PORT,'--strictPort'],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
vite.stdout.on('data',b=>viteLog+=b);vite.stderr.on('data',b=>viteLog+=b);
try {
 let ready=false;for(let n=0;n<100;n++){if(vite.exitCode!==null)throw Error(viteLog);try{ready=(await fetch(`http://[::1]:${env.MOMO_QA_PORT}/scripts/qa/quick-elements.html`)).ok;}catch{}if(ready)break;await new Promise(r=>setTimeout(r,100));}assert.ok(ready,'独立 Vite QA 服务未就绪');
 const commands=[
  ['quick-elements',['scripts/test-quick-elements.mjs']],
  ['quick-elements-runtime',['scripts/test-quick-elements-runtime.mjs']],
  ['parts-text-vector-runtime',['scripts/test-parts-text-vector-runtime.mjs']],
  ['parts-export',['scripts/test-parts-export.mjs']],
  ['parts-assemble',['scripts/test-parts-assemble.mjs']],
  ['parts-detect',['scripts/test-parts-detect.mjs']],
  ['planar-ui',['scripts/qa/planar-ui.mjs']],
  ['tsc',['node_modules/typescript/bin/tsc','--noEmit','-p','tsconfig.json']],
  ['build',['node_modules/typescript/bin/tsc']],
  ['poster-psd',['scripts/test-poster-psd.mjs']],
 ];
 for(const [name,args] of commands){
  const evidence=join(root,name);await mkdir(evidence,{recursive:true});let log='';const started=new Date().toISOString();
  // npm.cmd 由 Windows 命令解释器启动；只运行固定的 npm run build，无文件操作。
  const build=name==='build',program=build?'cmd.exe':process.execPath,params=build?['/d','/s','/c','npm run build']:args;
  console.log(`开始 ${phase} ${name}`);
  const child=spawn(program,params,{env:{...env,MOMO_QA_EVIDENCE:evidence},windowsHide:true,stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
  const exitCode=await new Promise((res,rej)=>{child.once('error',rej);child.once('exit',res);});
  await writeFile(join(root,name+'.log'),log);
  const summaries=log.replace(/\u001b\[[0-9;]*m/g,'').split(/\r?\n/).filter(s=>/通过|passed|FAIL|Error|error TS|built in/.test(s));
  records.push({name,command:build?'npm run build':'node '+args.join(' '),started,exitCode,evidence,passLines:summaries});
  await writeFile(join(root,'commands.json'),JSON.stringify(records,null,2));
  console.log(JSON.stringify({name,exitCode,summary:summaries.slice(-3)}));
 }
} finally {
 vite.kill();await new Promise(r=>vite.exitCode!==null?r():vite.once('exit',r));await writeFile(join(root,'vite.log'),viteLog);
}
process.exitCode=records.some(r=>r.exitCode!==0)?1:0;
