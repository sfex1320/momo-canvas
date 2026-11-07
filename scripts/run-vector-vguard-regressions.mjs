/** W18 必需回归；独立输出目录，记录实际命令、源码指纹和退出码。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=process.cwd(),cache=path.resolve('work/build-cache/p13-vguard'),out=path.resolve('docs/qa/p13/p13-vguard');await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});
const required=['test-vector-gradient-cache','test-vector-gradient-narrow-band','test-vector-vguard-rollback','test-vector-continuous-gradient','test-vector-structure-optimize','test-vector-structure-optimize-fallback','test-vector-structure-optimize-real','test-vector-color-merge','test-vector-auto-hue','test-vector-structured-gradient','test-vector-parts','test-vector-structure-optimize-off-baseline'];
async function hash(){const h=createHash('sha256');for(const f of ['optimize','gradientRegions','gradientPaint','raster'])h.update(await fs.readFile('src/core/vectorRebuild/structured/'+f+'.ts'));return h.digest('hex');}
const repair=process.argv.includes('--repair-current'),previous=repair?JSON.parse(await fs.readFile(path.join(out,'regression-results.json'),'utf8')):{rows:[]},currentHash=await hash();
const tests=repair?required.filter(name=>!previous.rows.some(r=>r.name===name&&r.sourceHash===currentHash&&r.sourceUnchanged&&r.exitCode===0)):process.argv.length>2?process.argv.slice(2):required;
for(const name of tests)if(!required.includes(name))throw Error('未知回归 '+name);
if(repair)await fs.writeFile(path.join(cache,'regressions-before-repair-'+Date.now()+'.json'),JSON.stringify(previous,null,2));
const rows=previous.rows;
for(const name of tests){const dir=path.join(cache,'regressions',name),log=path.join(cache,name+'.log');await fs.mkdir(dir,{recursive:true});const evidence=path.join(dir,'results');await fs.mkdir(evidence,{recursive:true});
 const env={...process.env,TEMP:dir,TMP:dir,TMPDIR:dir,MOMO_QA_CACHE:dir,MOMO_QA_OUT:evidence,MOMO_QA_EVIDENCE:evidence,MOMO_QA_PORT:'1482',MOMO_QA_NODE_MODULES:'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'};
 for(const key of Object.keys(env))if(key.startsWith('P13_CONTINUOUS_')||key.startsWith('P13_BENCH_'))delete env[key];
 const start=performance.now(),sourceHash=await hash(),file=await fs.open(log,'w');console.log('开始 '+name);
 const exitCode=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,['scripts/'+name+'.mjs'],{cwd:root,env,stdio:['ignore',file.fd,file.fd],windowsHide:true});child.on('error',reject);child.on('exit',(code,signal)=>resolve(code??signal));});await file.close();
 const row={name,command:'node scripts/'+name+'.mjs',exitCode,elapsedMs:performance.now()-start,sourceHash,sourceUnchanged:sourceHash===await hash(),log:path.relative(root,log).replaceAll('\\','/')};const index=rows.findIndex(r=>r.name===name);if(index<0)rows.push(row);else rows[index]=row;console.log(JSON.stringify(row));await fs.writeFile(path.join(out,'regression-results.json'),JSON.stringify({rows},null,2));
}
process.exitCode=rows.every(r=>r.exitCode===0&&r.sourceUnchanged)?0:1;
