/** P9d 前后同命令验收，所有日志、截图与进程临时文件都在本轮目录。 */
import {spawn} from 'node:child_process';
import {mkdir, writeFile, readFile} from 'node:fs/promises';
import {resolve, join} from 'node:path';
const phase=process.argv[2]??'after', root=resolve('docs/qa/p9d',phase);
const tmp=resolve('docs/qa/p9d/work/tmp');await mkdir(tmp,{recursive:true});await mkdir(root,{recursive:true});
const env={...process.env,TEMP:tmp,TMP:tmp,TMPDIR:tmp,MOMO_QA_NODE_MODULES:process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',MOMO_QA_PORT:'1430',MOMO_QA_URL:'http://[::1]:1430',MOMO_QA_EVIDENCE:join(root,'planar'),AUDIT_ROOT:join(root,'ux-audit'),AUDIT_PHASE:'run',MOMO_QA_EVIDENCE_DIR:join(root,'asset-comfy'),STRUCTURED_HOTKEYS_EVIDENCE:join(root,'canvas-hotkeys'),P9D_EVIDENCE:join(root,'conversation')};
const tasks=[
 ['planar-ui',['scripts/qa/planar-ui.mjs'],'planar/results.json'],
 ['ux-audit',['scripts/qa/ux-audit.mjs'],'ux-audit/run/results.json'],
 ['asset-comfy-layout',['scripts/qa/asset-comfy-layout.mjs'],'asset-comfy/ui.json'],
 ['asset-clipboard-review',['scripts/qa/asset-clipboard-review.mjs'],'asset-clipboard/result.json'],
 ['canvas-hotkeys',['scripts/qa/canvas-hotkeys.mjs'],'canvas-hotkeys/results.json'],
 ['comfy-node-display',['scripts/test-comfy-node-display.mjs']],
 ['hotkeys',['scripts/test-hotkeys.mjs']],
 ['agent-conversation-ui',['scripts/test-agent-conversation-ui.mjs'],'conversation/result.json'],
 ['tsc',['node_modules/typescript/bin/tsc','--noEmit','-p','tsconfig.json']],
 ['build',[]],
];
const records=[];
for(const [name,args,resultFile] of tasks){
 const start=Date.now();const childEnv={...env,...(name==='asset-clipboard-review'?{MOMO_QA_EVIDENCE_DIR:join(root,'asset-clipboard')}:{})};
 console.log('开始：'+name);
 const {code,log}=await new Promise(resolveDone=>{
  const child=name==='build'?spawn('npm.cmd',['run','build'],{env:childEnv,shell:true,windowsHide:true}):spawn(process.execPath,args,{env:childEnv,windowsHide:true});
  let log='';child.stdout.on('data',d=>log+=d);child.stderr.on('data',d=>log+=d);child.on('error',e=>log+=e.stack);child.on('close',code=>resolveDone({code,log}));
 });
 await writeFile(join(root,name+'.log'),log);
 let cases=null,passed=null,failed=null;
 if(resultFile)try{
  const result=JSON.parse(await readFile(join(root,resultFile),'utf8')),checks=result.checks??result.results;
  if(checks){cases=checks.length;failed=checks.filter(c=>c.pass===false||c.passed===false||c.ok===false||c.errors?.length).length;passed=cases-failed;}
 }catch{}
 const record={name,command:name==='build'?'npm run build':'node '+args.join(' '),exitCode:code,passed,failed,cases,seconds:(Date.now()-start)/1000};records.push(record);
 console.log(JSON.stringify(record));if(code)console.log(log.slice(-1800));
 await writeFile(join(root,'commands.json'),JSON.stringify(records,null,2));
}
process.exitCode=records.some(r=>r.exitCode!==0)?1:0;
