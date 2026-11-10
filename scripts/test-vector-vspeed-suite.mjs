import {productionBuildCommand} from './qa/p18-integ-shared-build.mjs';
/** P13-W9 必需门禁顺序执行，避免争用端口、构建输出和夹具。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
const root=process.cwd(),cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p13-vspeed'),out=path.resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/vector-vspeed-suite');
await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});
const env={...process.env,TEMP:cache,TMP:cache,TMPDIR:cache,npm_config_cache:path.join(cache,'npm-cache'),MOMO_QA_PORT:process.env.MOMO_QA_PORT??'1469',MOMO_QA_NODE_MODULES:process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'};
const names=['test-vector-hotspots.mjs','test-vector-compute-gpu.mjs','test-vector-parallel-vspeed.mjs','test-vector-vspeed-timings.mjs','test-vector-vspeed-ui.mjs','test-vector-structured-gradient.mjs','test-vector-structured-gradient-real.mjs','test-vector-structured-gradient-runtime.mjs','test-vector-color-merge.mjs','test-vector-parts.mjs','test-vector-parts-ui.mjs'];
const jobs=[...names.map(name=>({name,command:process.execPath,args:['scripts/'+name]})),{name:'tsc',command:process.execPath,args:['node_modules/typescript/bin/tsc','--noEmit']},{name:'build',...productionBuildCommand(cache)}];
const results=[];
for(const job of jobs){
 const dir=path.join(cache,'checks',job.name.replace('.mjs',''));await fs.mkdir(dir,{recursive:true});
 const log=path.join(dir,'output.log'),file=await fs.open(log,'w'),start=Date.now();
 const code=await new Promise((resolve,reject)=>{const child=spawn(job.command,job.args,{cwd:root,env:{...env,MOMO_QA_CACHE:dir,MOMO_QA_OUT:path.join(dir,'out'),MOMO_QA_EVIDENCE:path.join(dir,'shots')},windowsHide:true,stdio:['ignore',file.fd,file.fd]});child.once('error',reject);child.once('exit',(code,signal)=>resolve(code??signal));}).finally(()=>file.close());
 const row={name:job.name,exitCode:code,elapsedMs:Date.now()-start,command:job.name==='build'?job.args.at(-1):'node '+job.args.join(' '),log:path.relative(root,log).replaceAll('\\','/')};results.push(row);console.log(JSON.stringify(row));
 await fs.writeFile(path.join(out,'tests.json'),JSON.stringify({measuredAt:new Date().toISOString(),results},null,2));
 if(code!==0)console.log((await fs.readFile(log,'utf8')).slice(-7000));
}
process.exitCode=results.every(row=>row.exitCode===0)?0:1;
