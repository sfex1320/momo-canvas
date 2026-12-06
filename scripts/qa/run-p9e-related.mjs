import {installSuiteLifecycle,finishSuite} from './test-lifecycle.mjs';
installSuiteLifecycle();
/** 补充海报/文字/提示相关回归；改前源码快照与主仓使用同一组命令及断言。 */
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {createServer} from "./test-lifecycle.mjs";
const main=process.cwd(),base=resolve('work/build-cache/qa/p9e/run-20261105'),baseline=join(base,'baseline-view');
let anyFailed=false;
const tasks=['scripts/test-parts-cross-origin.mjs','scripts/test-parts-text-vector.mjs','scripts/test-parts-text-vector-runtime.mjs','scripts/test-parts-text-sheet.mjs','scripts/test-parts-text-sheet-runtime.mjs','scripts/test-parts-svg-text-runtime.mjs','scripts/test-parts-text-color.mjs','scripts/test-parts-assemble.mjs','scripts/test-parts-export.mjs','scripts/test-quick-elements.mjs','scripts/test-node-feedback-ui.mjs','scripts/qa/poster-manual-flow.mjs','scripts/qa/ux-audit.mjs','scripts/test-poster-photoshop-pixels.mjs'].filter(file=>!process.env.P9E_RELATED_ONLY||process.env.P9E_RELATED_ONLY.split(',').some(name=>file.endsWith(name+'.mjs')));
// 只同步测试入口；baseline/src 的开工快照保持不变。
for(const file of tasks){await mkdir(dirname(join(baseline,file)),{recursive:true});await copyFile(join(main,file),join(baseline,file));}
for(const phase of ['before-related','after-related']){
 const cwd=phase.startsWith('before')?baseline:main,root=join(base,phase+(process.env.P9E_RELATED_SUFFIX??'')),port=15984;await mkdir(root,{recursive:true});
 const env={...process.env,TEMP:resolve('work/build-cache/tmp'),TMP:resolve('work/build-cache/tmp'),TMPDIR:resolve('work/build-cache/tmp'),NODE_COMPILE_CACHE:resolve('work/build-cache/node-compile-cache'),PYTHONDONTWRITEBYTECODE:'1',MOMO_QA_NODE_MODULES:process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',MOMO_QA_PORT:String(port),MOMO_QA_URL:`http://[::1]:${port}`,AUDIT_ROOT:join(root,'ux-audit'),AUDIT_PHASE:'run',AUDIT_ONLY:'poster,elements,error-dialog'};
 const server=await createServer({root:cwd,configFile:join(cwd,'vite.config.ts'),cacheDir:join(base,'vite-'+phase),server:{port,host:'::1',strictPort:true},logLevel:'error'}),records=[];await server.listen();
 try{for(const file of tasks){
  const name=file.split('/').at(-1).replace('.mjs',''),out=join(root,name);await mkdir(out,{recursive:true});console.log('开始 '+phase+' '+file);const start=Date.now();
  const {code,log}=await new Promise(done=>{let log='';const child=spawn(process.execPath,[file],{cwd,env:{...env,MOMO_QA_EVIDENCE:out},windowsHide:true});child.stdout.on('data',d=>log+=d);child.stderr.on('data',d=>log+=d);child.on('error',e=>log+=e.stack);child.on('close',code=>done({code,log}));});await writeFile(join(root,name+'.log'),log);
  let passed=null,kind='通过检查组';for(const path of [join(out,'results.json'),join(out,'ui-result.json'),join(out,'manual-ui-result.json'),...(name==='ux-audit'?[join(root,'ux-audit/run/results.json')]:[])])try{const data=JSON.parse(await readFile(path,'utf8'));passed=typeof data.passed==='number'?data.passed:typeof data.count==='number'?data.count:data.checks?.length??data.results?.length??null;if(passed!==null){kind='脚本报告';break;}}catch{}
  if(passed===null){const reported=[...log.matchAll(/(?:通过|运行时|共)\s*(\d+)\s*项|"passed"\s*:\s*(\d+)/g)].at(-1);passed=reported?Number(reported[1]??reported[2]):(log.match(/^通过[：:]/gm)??[]).length;}
  const record={command:'node '+file,exitCode:code,passed,countKind:kind,seconds:(Date.now()-start)/1000,log:name+'.log'};records.push(record);console.log(JSON.stringify(record));if(code){anyFailed=true;console.log(log.slice(-2200));}await writeFile(join(root,'commands.json'),JSON.stringify(records,null,2));
 }}finally{await server.close();}
}
process.exitCode=anyFailed?1:0;

await finishSuite(process.exitCode??0);
