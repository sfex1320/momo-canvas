import {installSuiteLifecycle,finishSuite} from './qa/test-lifecycle.mjs';
installSuiteLifecycle();
import {createServer} from './qa/test-lifecycle.mjs';
import {productionBuildCommand} from './qa/p18-integ-shared-build.mjs';
// P5b 独立验收；所有证据留在本期目录，不启动桌面宿主。
import {spawn} from 'node:child_process';
import {mkdir,writeFile,copyFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
const phase=process.argv[2]??'after',base=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/parts-p5b-suite',phase);
await mkdir(base,{recursive:true});
const env={...process.env,TEMP:process.env.TEMP??resolve(base,'tmp'),TMP:process.env.TMP??resolve(base,'tmp'),TMPDIR:process.env.TMPDIR??resolve(base,'tmp'),MOMO_QA_NODE_MODULES:'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',MOMO_QA_PORT:process.env.MOMO_QA_PORT??'1489',P5B_PHASE:phase};
if(phase==='before')for(const file of ['AGENTS.md','src/core/types.ts','src/core/partsAssemble.ts','src/core/partsAssembly.ts','src/core/partsText.ts','src/modules/canvas/QuickElementsPanel.tsx','src/modules/canvas/PosterRebuildPanel.tsx','src/modules/canvas/quickElements.css','src/modules/canvas/posterRebuild.css','src/modules/canvas/parts/AssembleStep.tsx','src/modules/canvas/parts/AssemblyPreview.tsx','src/modules/canvas/parts/PartTextControls.tsx']){const dest=resolve(base,'source',file);await mkdir(dirname(dest),{recursive:true});await copyFile(file,dest);}
const commands=['scripts/test-parts-text-color.mjs','scripts/test-parts-assemble.mjs','scripts/test-parts-text-vector.mjs','scripts/test-parts-export.mjs','scripts/test-quick-elements.mjs','scripts/test-quick-elements-runtime.mjs','scripts/test-parts-text-vector-runtime.mjs','scripts/qa/planar-ui.mjs','node_modules/typescript/bin/tsc --noEmit -p tsconfig.json','BUILD'];
let server;let vite='';
const records=[];
try{for(const command of commands){const name=command==='BUILD'?'build':command.split('/').at(-1).split(' ')[0],out=resolve(base,name);await mkdir(out,{recursive:true});const started=Date.now();console.log('运行 '+phase+' '+command);
 if(command==='scripts/qa/planar-ui.mjs'){server=await createServer({configFile:false,root:process.cwd(),cacheDir:resolve(process.env.MOMO_QA_VITE_CACHE??resolve(process.env.MOMO_QA_CACHE??base,'vite')),esbuild:{jsx:'automatic'},optimizeDeps:{entries:['scripts/qa/ux-audit.html']},server:{host:'::1',port:Number(env.MOMO_QA_PORT),strictPort:true,hmr:false},logLevel:'error'});await server.listen();}
 const {command:exe,args}=command==='BUILD'?productionBuildCommand():{command:process.execPath,args:command.split(' ')};
 const result=await new Promise(done=>{const p=spawn(exe,args,{env:{...env,MOMO_QA_EVIDENCE:out},windowsHide:true,stdio:['ignore','pipe','pipe']});let log='';p.stdout.on('data',d=>log+=d);p.stderr.on('data',d=>log+=d);p.on('close',code=>done({code,log}));p.on('error',e=>done({code:-1,log:e.stack}));});
 await server?.close();server=undefined;await writeFile(resolve(base,name+'.log'),result.log);const passed=(result.log.match(/(?:通过：|"pass":true)/g)??[]).length;records.push({command:command==='BUILD'?'npm run build':'node '+command,exitCode:result.code,seconds:(Date.now()-started)/1000,passed:passed||null,log:name+'.log'});await writeFile(resolve(base,'commands.json'),JSON.stringify(records,null,2));console.log(JSON.stringify(records.at(-1)));
}}finally{await server?.close();await writeFile(resolve(base,'vite.log'),vite);}
process.exitCode=records.some(r=>r.exitCode!==0)?1:0;

await finishSuite(process.exitCode??0);
