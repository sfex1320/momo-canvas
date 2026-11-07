/** 顺序复用既有断言；旧脚本仅在工作区缓存副本中重定向临时目录和证据路径。 */
import {spawn,execFileSync} from 'node:child_process';
import {createWriteStream} from 'node:fs';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join,basename} from 'node:path';
const cache=resolve('work/build-cache/p13-runchips'),out=resolve('docs/qa/p13/p13-runchips');
await mkdir(join(cache,'legacy'),{recursive:true});await mkdir(out,{recursive:true});
const env={...process.env,TEMP:cache,TMP:cache,TMPDIR:cache,MOMO_QA_PORT:process.env.MOMO_QA_PORT??'1467',MOMO_QA_NODE_MODULES:process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'};
const port=env.MOMO_QA_PORT,results=[];
const files=['scripts/test-run-window.mjs','scripts/test-run-task-coverage.mjs','scripts/test-background-run.mjs','scripts/test-background-stage.mjs','scripts/test-quick-elements.mjs','scripts/qa/background-run.mjs','scripts/qa/run-window.mjs','scripts/qa/run-window-precision.mjs','scripts/qa/run-window-visual.mjs','scripts/test-quick-elements-runtime.mjs'];
const baseline=process.argv.includes('--baseline'),only=process.argv.slice(2).filter(s=>s!=='--baseline'),selected=only.length?files.filter(f=>only.some(s=>f.includes(s))):files;
const summary=join(out,baseline?'baseline-regression-results.json':'regression-results.json');
const runOut=join(cache,'legacy-evidence',baseline?'run-window-baseline':'run-window').replaceAll('\\','/');await mkdir(runOut,{recursive:true});
const server=spawn(process.execPath,['scripts/test-run-chips-runtime.mjs','--serve',...(baseline?['--baseline']:[])],{env,windowsHide:true,stdio:['pipe','pipe','pipe']});
const serverLog=createWriteStream(join(cache,'regression-server.log'));server.stdout.pipe(serverLog,{end:false});server.stderr.pipe(serverLog,{end:false});
try{
 await new Promise((accept,reject)=>{let output='';server.stdout.on('data',chunk=>{output+=chunk;if(output.includes('QA_SERVER'))accept();});server.once('exit',code=>reject(Error(`验收服务器退出 ${code}`)));server.once('error',reject);});
 for(const file of selected){
  const legacyOut=join(cache,'legacy-evidence',basename(file,'.mjs')+(baseline?'-baseline':'')).replaceAll('\\','/');await mkdir(legacyOut,{recursive:true});
  let source=await readFile(file,'utf8');
  source=source.replaceAll('G:/Project/momo智能画布/work/build-cache/tmp',cache.replaceAll('\\','/')).replaceAll('docs/qa/run-window-20261103',runOut);
  source=source.replace("'http://[::1]:1430/scripts/qa/background-run.html'",'`http://[::1]:${process.env.MOMO_QA_PORT??1430}/scripts/qa/background-run.html`');
  if(baseline&&file.endsWith('test-run-task-coverage.mjs')){
   const contents=Object.fromEntries(['src/core/runControl.ts','src/core/stores/uiStore.ts','src/core/quickElements.ts','src/modules/shell/Titlebar.tsx','src/modules/canvas/SysMonitor.tsx'].map(path=>[path,execFileSync('git',['show',`2f6083e:${path}`],{encoding:'utf8'})]));
   const fixture=join(cache,'baseline-sources.json');await writeFile(fixture,JSON.stringify(contents));
   source=source.replace("scan('src');",`const baseline=JSON.parse(fs.readFileSync(${JSON.stringify(fixture)},'utf8')),originalRead=fs.readFileSync,originalList=fs.readdirSync;
fs.readFileSync=function(path,...args){const key=String(path).replaceAll('\\\\','/');if(key in baseline)return args[0]==='utf8'?baseline[key]:Buffer.from(baseline[key]);return originalRead.call(this,path,...args);};
fs.readdirSync=function(path,...args){const entries=originalList.call(this,path,...args);return String(path).replaceAll('\\\\','/')==='src/modules/canvas'?entries.filter(e=>e.name!=='RunChips.tsx'):entries;};
scan('src');`);
  }
  const copy=join(cache,'legacy',basename(file));await writeFile(copy,source);
  if(file==='scripts/qa/run-window.mjs'){
   // 该回归依赖覆盖脚本生成的表达式样本；生成模式仅供给夹具，不代表覆盖清单验收通过。
   const inventory=join(cache,'legacy','test-run-task-coverage.mjs');
   if(!baseline){let code=await readFile('scripts/test-run-task-coverage.mjs','utf8');await writeFile(inventory,code.replaceAll('docs/qa/run-window-20261103',runOut));}
   execFileSync(process.execPath,[inventory,'--write-inventory'],{env,stdio:['ignore','ignore','pipe']});
  }
  const log=join(cache,basename(file,'.mjs')+(baseline?'-baseline':'')+'.log'),stream=createWriteStream(log),started=Date.now();
  const testEnv={...env,MOMO_QA_EVIDENCE:legacyOut,MOMO_QA_URL:`http://[::1]:${port}${file.endsWith('test-quick-elements-runtime.mjs')?'/scripts/qa/quick-elements.html':''}`};
  console.log('RUN '+file);
  const exitCode=await new Promise((done,reject)=>{const child=spawn(process.execPath,[copy],{env:testEnv,windowsHide:true,stdio:['ignore','pipe','pipe']});child.stdout.pipe(stream,{end:false});child.stderr.pipe(stream,{end:false});child.once('error',reject);child.once('close',done);});
  await new Promise(done=>stream.end(done));const result={file,exitCode,durationMs:Date.now()-started,log:log.replaceAll('\\','/'),adaptations:'仅缓存副本：TEMP/TMP/TMPDIR 与旧证据路径转到本任务 G 盘目录；QA 端口使用 MOMO_QA_PORT；断言不变',baseline};
  const previous=results.findIndex(r=>r.file===file);if(previous>=0)results[previous]=result;else results.push(result);
  await writeFile(summary,JSON.stringify({measuredAt:new Date().toISOString(),baseline,selected,results},null,2));console.log(`EXIT ${exitCode} ${file}`);
 }
}finally{server.kill();await new Promise(done=>serverLog.end(done));}
if(results.some(r=>r.exitCode!==0))process.exitCode=1;
