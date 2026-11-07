/** P13 逐项回归；只在当前工作区写日志，所有浏览器测试复用独占端口。 */
import {spawn} from 'node:child_process';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
const root=resolve('.'),cache=resolve('work/build-cache/p13-text'),out=join(cache,'regression');await mkdir(out,{recursive:true});
const tests=['test-parts-text-only','test-parts-text-color-real','test-parts-font-latin','test-parts-text-refresh-runtime','test-parts-font-files','test-parts-font-match','test-parts-font-match-runtime','test-parts-merge-text','test-parts-ocr-auto-runtime','test-parts-text-sheet-runtime','test-parts-text-vector-runtime','test-parts-text-groups','test-parts-pdf-font-fallback','test-parts-export'];
const env={...process.env,TEMP:cache,TMP:cache,TMPDIR:cache,MOMO_QA_PORT:'1462',MOMO_QA_NODE_MODULES:'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',MOMO_QA_CACHE:cache};
const selected=process.argv.slice(2),all=[...tests,'p12-text-real-e2e-dry-run','tsc','build'];if(selected.some(t=>!all.includes(t)))throw Error('未知测试名');
const results=selected.length?JSON.parse(await readFile(join(root,'docs/qa/p13/p13-text/tests.json'),'utf8')):{startedAt:new Date().toISOString(),cwd:root,port:1462,results:[]};
const save=()=>writeFile(join(root,'docs/qa/p13/p13-text/tests.json'),JSON.stringify(results,null,2));
async function run(name,command,args){
 const attempt=results.results.filter(r=>r.name===name).length+1,suffix=name+(attempt>1?'-attempt-'+attempt:''),dir=join(out,suffix);await mkdir(dir,{recursive:true});const local={...env,MOMO_QA_OUT:dir,MOMO_QA_EVIDENCE:dir,PATH:'C:/Program Files/Git/mingw64/bin;'+env.PATH};let log='';const start=Date.now();
 const sourceHashes={};for(const file of ['src/core/partsText.ts','src/core/partsTextColor.ts','src/core/partsTextSheet.ts','src/core/partsFontMatch.ts','src/core/partsPixelWorker.ts','src/core/partsAssembly.ts','src/core/quickElements.ts','src/core/quickElementRules.ts','src/modules/canvas/parts/ExportStep.tsx'])sourceHashes[file]=createHash('sha256').update(await readFile(file)).digest('hex');
 console.log('开始 '+name);const exitCode=await new Promise(resolve=>{const child=spawn(command,args,{cwd:root,env:local,windowsHide:true,stdio:['ignore','pipe','pipe']});child.stdout.on('data',d=>log+=d);child.stderr.on('data',d=>log+=d);child.on('error',e=>{log+=e.stack;});child.on('close',code=>resolve(code??1));});
 await writeFile(join(dir,'command.log'),log);const r={name,attempt,command:[command,...args],exitCode,seconds:Math.round((Date.now()-start)/100)/10,log:join('work/build-cache/p13-text/regression',suffix,'command.log'),sourceHashes};
 if(args[0]?.startsWith('scripts/'))r.sha256=createHash('sha256').update(await readFile(args[0])).digest('hex');results.results.push(r);await save();console.log(`${name}：退出 ${exitCode}，${r.seconds} 秒`);if(exitCode)console.log(log.slice(-3500));
}
for(const name of tests.filter(n=>!selected.length||selected.includes(n)))await run(name,process.execPath,['scripts/'+name+'.mjs']);
if(!selected.length||selected.includes('p12-text-real-e2e-dry-run'))await run('p12-text-real-e2e-dry-run',process.execPath,['scripts/p12-text-real-e2e.mjs','--dry-run']);
if(!selected.length||selected.includes('tsc'))await run('tsc',process.execPath,['node_modules/typescript/bin/tsc','--noEmit']);
if(!selected.length||selected.includes('build'))await run('build','powershell.exe',['-NoProfile','-Command','& npm.cmd run build -- --configLoader runner --outDir work/build-cache/p13-text/dist']);
results.latest=Object.values(Object.fromEntries(results.results.map(r=>[r.name,r]))).map(({name,exitCode,log})=>({name,exitCode,log}));results.finishedAt=new Date().toISOString();await save();process.exitCode=results.latest.some(r=>r.exitCode!==0)?1:0;
