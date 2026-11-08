/** 本轮只跑直接相关矢量单测；每项隔离产物目录，保留真实退出码。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
const root=process.cwd(),cache=path.join(path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p16-v'),'tests'),out=path.join(path.resolve(process.env.MOMO_QA_EVIDENCE??'docs/qa/p16/v'),'tests');
await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});
const jobs=[
  ['test-vector-stacked-source.mjs'],
  ['test-vector-structured-unit.mjs'],
  ['test-vector-structured-gradient.mjs'],
  ['test-vector-structure-optimize.mjs'],
  ['test-vector-structure-optimize-fallback.mjs'],
  ['test-vector-structured-stage-cache.mjs','--unit'],
  ['test-vector-structured-parallel-fit.mjs'],
  ['test-vector-structure-optimize-off-baseline.mjs'],
];
const rows=[];
for(const [file,...args] of jobs){
  const name=file.replace('.mjs',''),dir=path.join(cache,name),evidence=path.join(out,name);await fs.mkdir(dir,{recursive:true});await fs.mkdir(evidence,{recursive:true});
  const log=await fs.open(path.join(dir,'run.log'),'w'),started=Date.now();
  const exitCode=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,[path.join(root,'scripts',file),...args],{cwd:root,env:{...process.env,TEMP:dir,TMP:dir,TMPDIR:dir,MOMO_QA_CACHE:dir,MOMO_QA_OUT:evidence,MOMO_QA_EVIDENCE:evidence,MOMO_QA_PORT:process.env.MOMO_QA_PORT??'1660'},stdio:['ignore',log.fd,log.fd]});child.on('error',reject);child.on('exit',code=>resolve(code??1));});await log.close();
  const text=await fs.readFile(path.join(dir,'run.log'),'utf8');await fs.writeFile(path.join(out,name+'.log'),text);
  const row={command:'node scripts/'+file+(args.length?' '+args.join(' '):''),exitCode,elapsedMs:Date.now()-started,log:'tests/'+name+'.log'};rows.push(row);console.log(JSON.stringify(row));await fs.writeFile(path.join(out,'results.json'),JSON.stringify(rows,null,2));
}
if(rows.some(row=>row.exitCode))process.exitCode=1;
