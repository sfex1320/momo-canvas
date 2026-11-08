/** 只读指定任务基线 eccc189；保留原 bench 的测量路径和全部 SHA/metrics 断言。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
const root=process.cwd(),cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p14-v1');await fs.mkdir(cache,{recursive:true});
let source=await fs.readFile('scripts/bench-vector-vspeed.mjs','utf8');
source=source.replace("baseline?'2f6083e':undefined","baseline?'eccc189':undefined").replace("baselineCommit:'2f6083e'","baselineCommit:'eccc189'");
for(const name of ['vector-vspeed-utils.mjs','vector-vspeed-profile.mjs'])source=source.replace("'./"+name+"'",JSON.stringify(pathToFileURL(path.join(root,'scripts',name)).href));
const file=path.join(cache,'p14-baseline-bench.mjs');await fs.writeFile(file,source);
const code=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,[file,'--baseline','--tag=p14-baseline'],{cwd:root,env:process.env,stdio:'inherit'});child.on('error',reject);child.on('exit',resolve);});
process.exitCode=code??1;
