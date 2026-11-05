/** 串行运行完整浏览器验收五次，逐次保存退出码、日志和证据。 */
import fs from 'node:fs/promises';
import {spawn} from 'node:child_process';
const out='docs/qa/vector-slim-20261103/structured-adjust',results=[];
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=process.cwd()+'/work/build-cache/tmp';
for(let run=1;run<=5;run++){
  const id=String(run).padStart(2,'0'),dir=`${out}/runs/${id}`;await fs.mkdir(dir,{recursive:true});
  const log=await fs.open(`${dir}/run.log`,'w'),start=Date.now();
  const child=spawn(process.execPath,['scripts/qa/structured-adjust.mjs'],{env:{...process.env,STRUCTURED_ADJUST_RUN:id},windowsHide:true,stdio:['ignore',log.fd,log.fd]});
  const exit=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});await log.close();
  results.push({run,command:'node scripts/qa/structured-adjust.mjs',exit,ms:Date.now()-start,log:`runs/${id}/run.log`});
  await fs.writeFile(`${out}/five-runs.json`,JSON.stringify(results,null,2));console.log(`RUN ${run}/5 EXIT ${exit}`);
  if(exit!==0){process.exitCode=1;break;}
}
