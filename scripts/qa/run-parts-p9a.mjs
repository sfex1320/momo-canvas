/** P9a 回归入口：所有产物在 G 盘，串行运行以免争用浏览器端口。 */
import {spawn} from 'node:child_process';
import {mkdir,writeFile,readFile,copyFile} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
const phase=process.argv[2]??'after',root=resolve('docs/qa/parts-workflow-20261104/p9a'),out=join(root,phase);
await mkdir(out,{recursive:true});
const env={...process.env,TEMP:resolve('work/build-cache/tmp'),TMP:resolve('work/build-cache/tmp'),TMPDIR:resolve('work/build-cache/tmp'),MOMO_QA_NODE_MODULES:'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',MOMO_QA_PORT:'1430'};
await mkdir(env.TEMP,{recursive:true});
const scripts=['scripts/test-quick-elements.mjs','scripts/test-image-size.mjs','scripts/test-quick-elements-runtime.mjs','scripts/test-parts-popover-runtime.mjs','scripts/test-planar-step-runtime.mjs','scripts/test-parts-export.mjs','scripts/test-parts-text-vector-runtime.mjs','scripts/test-parts-cross-origin.mjs','scripts/test-poster-overlay-runtime.mjs','scripts/test-codex-generation-confirm.mjs','scripts/qa/planar-ui.mjs'];
const commands=scripts.map(s=>({command:`node ${s}`,bin:process.execPath,args:[s]}));
commands.push({command:'node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json',bin:process.execPath,args:['node_modules/typescript/bin/tsc','--noEmit','-p','tsconfig.json']},{command:'npm run build',bin:process.env.ComSpec??'cmd.exe',args:['/d','/s','/c','npm run build']});
if(phase==='before'){
 const files=['AGENTS.md','src/modules/canvas/QuickElementsPanel.tsx','src/modules/canvas/PosterRebuildPanel.tsx','src/modules/canvas/quickElements.css','src/ui/ErrorNotice.tsx','src/ui/errorNotice.css','src/core/quickElementRules.ts','src/core/quickElements.ts','src/core/partsAssembly.ts','src/core/modelMeta.ts','src/core/planarSheet.ts','src/core/stores/uiStore.ts'];
 const {readdir}=await import('node:fs/promises');for(const f of await readdir('src/modules/canvas/parts'))files.push(`src/modules/canvas/parts/${f}`);
 for(const f of [...files,...scripts]){const target=join(out,'source',f);await mkdir(dirname(target),{recursive:true});await copyFile(f,target);}
}
let server;
try{await fetch('http://[::1]:1430/scripts/qa/quick-elements.html',{signal:AbortSignal.timeout(2000)});}catch{
 const log=createWriteStream(join(out,'vite.log'));server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','::1','--port','1430','--strictPort'],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});server.stdout.pipe(log);server.stderr.pipe(log);
 for(let i=0;i<120;i++){try{if((await fetch('http://[::1]:1430/scripts/qa/quick-elements.html')).ok)break;}catch{}await new Promise(r=>setTimeout(r,500));}
}
const results=[];
const only=process.argv[3]?.split(',').map(Number);
try{for(const [index,c]of commands.entries()){
 if(only&&!only.includes(index+1))continue;
 const evidence=join(out,String(index+1).padStart(2,'0'));await mkdir(evidence,{recursive:true});
 const logPath=join(evidence,'command.log'),log=createWriteStream(logPath);let content='';const start=Date.now();
 console.log(`运行 ${c.command}`);
 const child=spawn(c.bin,c.args,{env:{...env,MOMO_QA_EVIDENCE:evidence},windowsHide:true,stdio:['ignore','pipe','pipe']});
 for(const s of [child.stdout,child.stderr])s.on('data',b=>{content+=b;log.write(b);});
 const exitCode=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',resolve);});log.end();
 const result={command:c.command,exitCode,passed:(content.match(/(?:^|\n)通过[：:]/g)??[]).length,elapsedMs:Date.now()-start,log:logPath};
 try{const r=JSON.parse(await readFile(join(evidence,'results.json'),'utf8'));result.reportedPassed=r.passed??r.checks?.filter(x=>typeof x==='string'||x.pass).length;}catch{}
 results.push(result);await writeFile(join(out,'commands.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(result));
}}finally{if(server)server.kill();}
process.exitCode=results.every(r=>r.exitCode===0)?0:1;
