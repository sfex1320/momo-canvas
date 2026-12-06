import {installSuiteLifecycle,finishSuite,protectViteServer} from './qa/test-lifecycle.mjs';
installSuiteLifecycle();
/** 保持旧断言不变，仅把证据和缓存收进本工作区；浏览器冷启动先预热。 */
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {join,relative} from 'node:path';
import {createQaServer,chromium,temp,evidence} from './test-group-toolbar-runtime.mjs';

await mkdir(evidence,{recursive:true});await mkdir(temp,{recursive:true});
const env={...process.env,TEMP:temp,TMP:temp,TMPDIR:temp,MOMO_QA_PORT:process.env.MOMO_QA_PORT??'1960',MOMO_QA_NODE_MODULES:process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'};
delete env.MOMO_QA_URL;
const results=JSON.parse(await readFile(join(evidence,'regression-results.json'),'utf8').catch(()=>'[]'));
async function run(name,args,extra={}){
 console.log('开始 '+name);const start=Date.now(),chunks=[];
 const child=spawn(process.execPath,args,{cwd:process.cwd(),env:{...env,...extra},windowsHide:true});
 child.stdout.on('data',c=>chunks.push(c));child.stderr.on('data',c=>chunks.push(c));
 const code=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',resolve);});
 const log=join(evidence,name+'.log');await writeFile(log,Buffer.concat(chunks));
 const previous=results.findIndex(r=>r.name===name);if(previous>=0)results.splice(previous,1);
 results.push({name,args,code,elapsedMs:Date.now()-start,log:relative(process.cwd(),log)});
 await writeFile(join(evidence,'regression-results.json'),JSON.stringify(results,null,2));console.log(name+' exit '+code);
}
const selection=process.argv[2]??'all';
if(selection==='all'||selection==='browser'){
 const server=protectViteServer(await createQaServer({cache:'regression-vite'})),browser=await chromium.launch({headless:true});
 try{
  const warm=await browser.newPage();await warm.goto(`http://[::1]:${process.env.MOMO_QA_PORT??1960}/scripts/qa/group-interactions.html`,{waitUntil:'networkidle',timeout:120000});await warm.waitForFunction(()=>window.__groupQA);await warm.close();
  await run('group-interactions',['scripts/qa/group-interactions.mjs','after','--verify'],{MOMO_QA_EVIDENCE:join(temp,'group-interactions')});
  await run('canvas-hotkeys',['scripts/qa/canvas-hotkeys.mjs'],{STRUCTURED_HOTKEYS_EVIDENCE:join(temp,'canvas-hotkeys')});
 }finally{await browser.close();await server.close();}
 for(const [src,dest] of [['group-interactions/after/checks.json','group-interactions-checks.json'],['group-interactions/after/failure.json','group-interactions-failure.json'],['canvas-hotkeys/results.json','canvas-hotkeys-results.json']])await copyFile(join(temp,src),join(evidence,dest)).catch(()=>{});
}
if(selection==='all'||selection==='feedback'){
 await run('node-feedback',['scripts/test-node-feedback-ui.mjs'],{MOMO_QA_EVIDENCE:join(temp,'node-feedback')});
 for(const file of ['ui-result.json','failure.json'])await copyFile(join(temp,'node-feedback',file),join(evidence,'node-feedback-'+file)).catch(()=>{});
}
if(selection==='all'||selection==='drag'){
 // 原脚本没有证据目录参数；只重定向输出，原脚本与所有断言保持不变。
 await run('canvas-drag',['scripts/test-canvas-drag-perf-runtime.mjs'],{MOMO_QA_EVIDENCE:join(temp,'canvas-drag-evidence')});
 await copyFile(join(temp,'canvas-drag-evidence/drag-after.json'),join(evidence,'canvas-drag-results.json')).catch(()=>{});
}
if(selection==='all'||selection==='selectors')await run('board-selectors',['scripts/test-board-selectors.mjs']);
if(results.some(r=>r.code!==0))process.exitCode=1;

await finishSuite(process.exitCode??0);
