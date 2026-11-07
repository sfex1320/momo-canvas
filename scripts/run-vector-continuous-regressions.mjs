/** 按任务白名单顺序回归；共享 G 盘缓存、端口串行复用，全部日志保存在任务目录。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
const cache=path.resolve('work/build-cache/p13-vgrad2'),out=path.resolve('docs/qa/p13/p13-vgrad2');await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});
const all=['test-vector-continuous-gradient','test-vector-continuous-gradient-real','test-vector-auto-hue','test-vector-structured-gradient','test-vector-structured-gradient-real','test-vector-structured-gradient-runtime','test-vector-color-merge','test-vector-color-merge-runtime','test-vector-structure-optimize','test-vector-structure-optimize-real','test-vector-parts'];
const selected=process.argv.slice(2),tests=selected.length?selected:all;
for(const name of tests)if(!all.includes(name))throw Error('未知任务测试：'+name);
const sourceFiles=['src/core/vectorRebuild/structured/gradientRegions.ts','src/core/vectorRebuild/structured/optimize.ts','src/core/vectorRebuild/structured/types.ts','src/core/vectorRebuild/structured/colorMerge.ts','src/core/vectorRebuild/structured/raster.ts'];
async function sourceHash(){const hash=createHash('sha256');for(const file of sourceFiles)hash.update(await fs.readFile(file));return hash.digest('hex');}
const rows=[];
for(const name of tests){
 const dir=path.join(cache,'regressions',name),log=path.join(cache,name+'.log');await fs.mkdir(dir,{recursive:true});
 const env={...process.env,TEMP:dir,TMP:dir,TMPDIR:dir,MOMO_QA_CACHE:dir,MOMO_QA_OUT:path.join(dir,'results'),MOMO_QA_PORT:'1472',MOMO_QA_NODE_MODULES:'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'};
 delete env.P13_CONTINUOUS_FIXTURE;delete env.P13_CONTINUOUS_BASELINE;delete env.P13_CONTINUOUS_COLORS;
 const started=performance.now(),hash=await sourceHash(),handle=await fs.open(log,'w');console.log('开始 '+name);
 const code=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,['scripts/'+name+'.mjs'],{cwd:process.cwd(),env,stdio:['ignore',handle.fd,handle.fd],windowsHide:true});child.on('error',reject);child.on('exit',(code,signal)=>resolve(code??signal));});await handle.close();
 const row={name,command:'node scripts/'+name+'.mjs',exitCode:code,elapsedMs:performance.now()-started,sourceHash:hash,sourceUnchanged:hash===await sourceHash(),log:path.relative(process.cwd(),log).replaceAll('\\','/')};rows.push(row);console.log(JSON.stringify(row));
 await fs.writeFile(path.join(out,'regression-results.json'),JSON.stringify({rows},null,2));
}
process.exitCode=rows.every(r=>r.exitCode===0&&r.sourceUnchanged)?0:1;
