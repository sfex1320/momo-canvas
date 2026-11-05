/** U2 回归记录：独立子进程顺序执行，各命令与退出码落盘。 */
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
const out='docs/qa/planar-ui-20261103',env={...process.env,TEMP:'G:/Project/momo智能画布/work/build-cache/tmp',TMP:'G:/Project/momo智能画布/work/build-cache/tmp',TMPDIR:'G:/Project/momo智能画布/work/build-cache/tmp',MOMO_QA_PORT:'1430',AUDIT_ROOT:out,AUDIT_PHASE:'u2-after',STRUCTURED_HOTKEYS_EVIDENCE:out+'/canvas-hotkeys',STRUCTURED_ADJUST_EVIDENCE:out+'/structured-adjust',VECTOR_REBUILD_EVIDENCE_DIR:out+'/vector-regression'};
await fs.mkdir(out,{recursive:true});
const related=(await fs.readdir('scripts')).filter(f=>/^test-scene-.*\.mjs$/.test(f)).map(f=>'scripts/'+f);
const nodeTests=['scripts/test-codex-generation-confirm.mjs','scripts/test-agent-routing.mjs','scripts/test-background-run.mjs','scripts/test-hotkeys.mjs','scripts/test-vector-rebuild-ui.mjs','scripts/test-vector-rebuild-ui-actions.mjs','scripts/test-vector-rebuild-core.mjs','scripts/test-quick-elements.mjs','scripts/test-quick-elements-runtime.mjs',...related];
env.MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
const browserTests=['scripts/qa/ux-audit.mjs','scripts/qa/ux-audit-interactions.mjs','scripts/qa/background-run.mjs','scripts/qa/canvas-hotkeys.mjs','scripts/qa/ui-fixes.mjs','scripts/qa/structured-adjust.mjs','scripts/qa/angle-light.mjs','scripts/qa/planar-ui.mjs','scripts/qa/codex-confirm.mjs'];
const group=process.argv[2]??'node',files=group==='browser'?browserTests:nodeTests,results=[];
for(const file of files){
 const name=file.replaceAll('/','_').replace('.mjs',''),log=`${out}/${name}.log`,stream=createWriteStream(log),start=Date.now();
 console.log('RUN node '+file);
 const code=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,[file],{env:{...env,MOMO_QA_EVIDENCE:`${out}/${name}`},stdio:['ignore','pipe','pipe'],windowsHide:true});child.stdout.pipe(stream,{end:false});child.stderr.pipe(stream,{end:false});child.on('error',reject);child.on('close',resolve);});
 await new Promise(r=>stream.end(r));results.push({command:'node '+file,exitCode:code,durationMs:Date.now()-start,log});
 await fs.writeFile(`${out}/${group}-commands.json`,JSON.stringify(results,null,2));console.log('EXIT '+code+' '+file);
}
if(results.some(r=>r.exitCode!==0))process.exitCode=1;
