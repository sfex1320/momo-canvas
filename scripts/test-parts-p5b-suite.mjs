// P5b 独立验收；所有证据留在本期目录，不启动桌面宿主。
import {spawn} from 'node:child_process';
import {mkdir,writeFile,copyFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
const phase=process.argv[2]??'after',base=resolve('docs/qa/parts-workflow-20261104/p5b',phase);
await mkdir(base,{recursive:true});
const env={...process.env,TEMP:resolve('work/build-cache/tmp'),TMP:resolve('work/build-cache/tmp'),TMPDIR:resolve('work/build-cache/tmp'),MOMO_QA_NODE_MODULES:'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',MOMO_QA_PORT:process.env.MOMO_QA_PORT??'1489',P5B_PHASE:phase};
if(phase==='before')for(const file of ['AGENTS.md','src/core/types.ts','src/core/partsAssemble.ts','src/core/partsAssembly.ts','src/core/partsText.ts','src/modules/canvas/QuickElementsPanel.tsx','src/modules/canvas/PosterRebuildPanel.tsx','src/modules/canvas/quickElements.css','src/modules/canvas/posterRebuild.css','src/modules/canvas/parts/AssembleStep.tsx','src/modules/canvas/parts/AssemblyPreview.tsx','src/modules/canvas/parts/PartTextControls.tsx']){const dest=resolve(base,'source',file);await mkdir(dirname(dest),{recursive:true});await copyFile(file,dest);}
const commands=['scripts/test-parts-text-color.mjs','scripts/test-parts-assemble.mjs','scripts/test-parts-text-vector.mjs','scripts/test-parts-export.mjs','scripts/test-quick-elements.mjs','scripts/test-quick-elements-runtime.mjs','scripts/test-parts-text-vector-runtime.mjs','scripts/qa/planar-ui.mjs','node_modules/typescript/bin/tsc --noEmit -p tsconfig.json','BUILD'];
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','::1','--port',env.MOMO_QA_PORT,'--strictPort'],{env,stdio:['ignore','pipe','pipe'],windowsHide:true});let vite='';server.stdout.on('data',d=>vite+=d);server.stderr.on('data',d=>vite+=d);
const records=[];
try{for(let n=0;n<100;n++){try{if((await fetch(`http://[::1]:${env.MOMO_QA_PORT}/scripts/qa/quick-elements.html`)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
for(const command of commands){const name=command==='BUILD'?'build':command.split('/').at(-1).split(' ')[0],out=resolve(base,name);await mkdir(out,{recursive:true});console.log('运行 '+phase+' '+command);
 const args=command==='BUILD'?['/d','/s','/c','npm run build']:command.split(' '),exe=command==='BUILD'?'cmd.exe':process.execPath;
 const result=await new Promise(done=>{const p=spawn(exe,args,{env:{...env,MOMO_QA_EVIDENCE:out},windowsHide:true,stdio:['ignore','pipe','pipe']});let log='';p.stdout.on('data',d=>log+=d);p.stderr.on('data',d=>log+=d);p.on('close',code=>done({code,log}));p.on('error',e=>done({code:-1,log:e.stack}));});
 await writeFile(resolve(base,name+'.log'),result.log);const passed=(result.log.match(/(?:通过：|"pass":true)/g)??[]).length;records.push({command:command==='BUILD'?'npm run build':'node '+command,exitCode:result.code,passed:passed||null,log:name+'.log'});await writeFile(resolve(base,'commands.json'),JSON.stringify(records,null,2));console.log(JSON.stringify(records.at(-1)));
}}finally{server.kill();await writeFile(resolve(base,'vite.log'),vite);}
process.exitCode=records.some(r=>r.exitCode!==0)?1:0;
