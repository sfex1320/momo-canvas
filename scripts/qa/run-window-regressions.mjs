/** R2 顺序回归；日志/缓存均在G盘，不启动或停止用户的桌面/Vite进程。 */
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {createHash} from 'node:crypto';
const out='docs/qa/run-window-20261103',cache='work/build-cache/run-window/final',phase=process.argv[2]??'all';
await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});
const unit=[
 'scripts/test-run-window.mjs','scripts/test-run-task-coverage.mjs','scripts/test-background-run.mjs','scripts/test-background-stage.mjs','scripts/test-hotkeys.mjs',
 'scripts/test-quick-elements.mjs','scripts/test-poster-pipeline.mjs','scripts/test-scene-runtime.mjs','scripts/test-scene-runner.mjs','scripts/test-director-visual-review.mjs','scripts/test-director-budget-freeze.mjs','scripts/test-comfy-execution.mjs',
 'scripts/test-codex-generation-confirm.mjs','scripts/test-agent-routing.mjs','scripts/test-quick-elements-runtime.mjs',
 'scripts/test-vector-parts-status.mjs','scripts/test-local-asr.mjs','scripts/test-canvas-task-execution.mjs','scripts/test-agent-content-persistence.mjs','scripts/test-agent-content-scheduler.mjs','scripts/test-agent-goal-supervisor.mjs','scripts/test-agent-goal-integration.mjs','scripts/test-agent-film-post-audio-confirmation.mjs',
 'scripts/test-director-persistence.mjs','scripts/test-director-prompt-persistence.mjs',
];
// U2 的 run-planar-regressions 只是调度器；直接执行其有断言的所有相关组成项，不重复启动调度器。
const scene=(await fs.readdir('scripts')).filter(f=>/^test-scene-.*\.mjs$/.test(f)).map(f=>'scripts/'+f);
for(const file of scene)if(!unit.includes(file))unit.push(file);
const browser=[
 'scripts/qa/run-window.mjs','scripts/qa/run-window-precision.mjs','scripts/qa/run-window-visual.mjs','scripts/qa/background-run.mjs','scripts/qa/canvas-hotkeys.mjs','scripts/qa/ux-audit-interactions.mjs','scripts/qa/ui-fixes.mjs','scripts/qa/structured-adjust.mjs','scripts/test-vector-rebuild-ui.mjs','scripts/test-vector-rebuild-ui-actions.mjs','scripts/qa/structured-device-ui.mjs','scripts/qa/angle-light.mjs',
 'scripts/qa/planar-ui.mjs','scripts/qa/codex-confirm.mjs','scripts/qa/ux-audit.mjs',
];
const commands=phase==='browser'?browser.map(file=>({label:'node '+file,file})):phase==='unit'?unit.map(file=>({label:'node '+file,file})):[{label:'npx tsc --noEmit',shell:true},{label:'npm run build',shell:true},...unit.map(file=>({label:'node '+file,file})),...browser.map(file=>({label:'node '+file,file}))];
async function fingerprint(dir='src',result={}){for(const e of await fs.readdir(dir,{withFileTypes:true})){const p=dir+'/'+e.name;if(e.isDirectory())await fingerprint(p,result);else result[p]=createHash('sha256').update(await fs.readFile(p)).digest('hex');}return result;}
const sources=await fingerprint(),results=[];
for(const [index,command] of commands.entries()){
 const name=(command.file??command.label).replaceAll('/','_').replace(/[^\w\-]/g,'_'),log=`${cache}/${phase}-${String(index+1).padStart(2,'0')}-${name}.log`,evidence=`${out}/regression/${name}`;
 await fs.mkdir(evidence,{recursive:true});const stream=createWriteStream(log),started=Date.now();
 const env={...process.env,TEMP:'G:/Project/momo智能画布/work/build-cache/tmp',TMP:'G:/Project/momo智能画布/work/build-cache/tmp',TMPDIR:'G:/Project/momo智能画布/work/build-cache/tmp',MOMO_QA_PORT:'1430',MOMO_QA_URL:'http://[::1]:1430',MOMO_QA_EVIDENCE:command.file==='scripts/qa/run-window.mjs'?out:evidence,AUDIT_ROOT:evidence,AUDIT_PHASE:'after',STRUCTURED_HOTKEYS_EVIDENCE:evidence,STRUCTURED_ADJUST_EVIDENCE:evidence,STRUCTURED_DEVICE_EVIDENCE:evidence,VECTOR_REBUILD_EVIDENCE_DIR:evidence,MOMO_QA_NODE_MODULES:'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'};
 if(command.file==='scripts/test-quick-elements-runtime.mjs')env.MOMO_QA_URL='http://[::1]:1430/scripts/qa/quick-elements.html';
 console.log('RUN '+command.label);
 const exitCode=await new Promise(resolve=>{const child=spawn(command.shell?'cmd.exe':process.execPath,command.shell?['/d','/s','/c',command.label]:[command.file],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});child.stdout.pipe(stream,{end:false});child.stderr.pipe(stream,{end:false});child.on('error',e=>{stream.write(String(e));resolve(-1);});child.on('close',code=>resolve(code??-1));});
 await new Promise(resolve=>stream.end(resolve));results.push({command:command.label,exitCode,durationMs:Date.now()-started,log,evidence});
 await fs.writeFile(`${out}/${phase}-test-results.json`,JSON.stringify({startedSources:sources,results},null,2));console.log(`EXIT ${exitCode} (${Math.round((Date.now()-started)/1000)}s) ${command.label}`);
}
const finalSources=await fingerprint();await fs.writeFile(`${out}/${phase}-test-results.json`,JSON.stringify({sourcesUnchanged:JSON.stringify(sources)===JSON.stringify(finalSources),startedSources:sources,finalSources,results},null,2));
if(results.some(r=>r.exitCode!==0))process.exitCode=1;
