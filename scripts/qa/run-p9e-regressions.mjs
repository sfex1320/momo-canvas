import {installSuiteLifecycle,finishSuite} from './test-lifecycle.mjs';
installSuiteLifecycle();
/** P9e 改前/改后同命令验收；临时产物只写入 G 盘构建目录。 */
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile,readdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createServer} from "./test-lifecycle.mjs";

const phase=process.argv[2]??'after',run=process.env.P9E_RUN??'run-20261105',root=resolve('work/build-cache/qa/p9e',run,phase);
const tmp=resolve('work/build-cache/tmp');await mkdir(tmp,{recursive:true});await mkdir(root,{recursive:true});
const port=15983,env={...process.env,TEMP:tmp,TMP:tmp,TMPDIR:tmp,NODE_COMPILE_CACHE:resolve('work/build-cache/node-compile-cache'),npm_config_cache:resolve('work/build-cache/npm'),PYTHONDONTWRITEBYTECODE:'1',MOMO_QA_PYTHON:process.env.MOMO_QA_PYTHON??'G:/ComfyUI-aki-v2/python/python.exe',MOMO_QA_NODE_MODULES:process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',MOMO_QA_PORT:String(port),MOMO_QA_URL:`http://[::1]:${port}/scripts/qa/quick-elements.html`};
const poster=(await readdir('scripts')).filter(f=>/^test-poster-.*\.mjs$/.test(f)&&!f.includes('p9e')).sort();
const tasks=[...poster.map(f=>['node',['scripts/'+f]]),...['test-quick-elements-runtime.mjs','test-parts-popover-runtime.mjs','test-parts-p9a-runtime.mjs','test-planar-step-runtime.mjs'].map(f=>['node',['scripts/'+f]]),['node',['node_modules/typescript/bin/tsc','--noEmit','-p','tsconfig.json']],['npm',['run','build']]];
const records=[],server=await createServer({server:{port,strictPort:true,host:'::1'},cacheDir:resolve('work/build-cache/vite-p9e')});
await server.listen();
try{
 for(const [command,args]of tasks){
  const name=args[0]?.replace(/^.*[\\/]/,'').replace(/\.mjs$/,'')??'build',dir=join(root,name);await mkdir(dir,{recursive:true});
  const started=Date.now();console.log('开始：'+command+' '+args.join(' '));
  const {code,log}=await new Promise(done=>{const child=spawn(command==='npm'?'npm.cmd':process.execPath,args,{env:{...env,MOMO_QA_EVIDENCE:dir},shell:command==='npm',windowsHide:true});let log='';child.stdout.on('data',d=>log+=d);child.stderr.on('data',d=>log+=d);child.on('error',e=>log+=e.stack);child.on('close',code=>done({code,log}));});
  await writeFile(join(root,name+'.log'),log);
  let passed=null,countKind='未提供计数';
  for(const f of ['results.json','result.json','report.json'])try{const result=JSON.parse(await readFile(join(dir,f),'utf8'));if(typeof result.passed==='number'){passed=result.passed;countKind='脚本报告';break;}if(Array.isArray(result.checks)){passed=result.checks.filter(c=>c.pass!==false&&c.ok!==false).length;countKind='脚本报告';break;}}catch{}
  if(passed===null){const values=[...log.matchAll(/"passed"\s*:\s*(\d+)|通过\s*(\d+)\s*项/g)];if(values.length){passed=Number(values.at(-1)[1]??values.at(-1)[2]);countKind='脚本报告';}else if(code===0&&log.includes('通过')){passed=log.split(/\r?\n/).filter(l=>/^通过[：:]/.test(l)).length;countKind='通过检查组';}}
  if(name==='test-quick-elements-runtime'){const main=JSON.parse(await readFile(join(dir,'runtime-results.json'),'utf8'));passed=main.checks;for(const file of ['text-vector/results.json','photoshop-tiff/results.json','recognition/results.json']){const data=JSON.parse(await readFile(join(dir,file),'utf8'));passed+=data.count??data.passed??data.checks.length;}countKind='脚本报告（主流程与三个子脚本）';}
  const record={command:command+' '+args.join(' '),exitCode:code,passed,countKind,seconds:(Date.now()-started)/1000,log:name+'.log'};records.push(record);console.log(JSON.stringify(record));if(code)console.log(log.slice(-2000));
  await writeFile(join(root,'commands.json'),JSON.stringify(records,null,2));
 }
 await writeFile(join(root,'commands.json'),JSON.stringify(records,null,2));
}finally{await server.close();}
process.exitCode=records.some(r=>r.exitCode!==0&&r.exitCode!==null)?1:0;

await finishSuite(process.exitCode??0);
