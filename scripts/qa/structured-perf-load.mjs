/** 独立进程采样，避免几何同步计算阻塞基准进程的定时器。 */
import os from 'node:os';
import fs from 'node:fs/promises';
const output='docs/qa/structured-perf-20261102/system-load.jsonl';
let previous=os.cpus();
async function sample(){
 const current=os.cpus();let total=0,idle=0;
 for(let i=0;i<current.length;i++){for(const k of Object.keys(current[i].times))total+=current[i].times[k]-previous[i].times[k];idle+=current[i].times.idle-previous[i].times.idle;}
 previous=current;
 await fs.appendFile(output,JSON.stringify({at:new Date().toISOString(),busyPercent:100*(1-idle/(total||1)),freeMB:Math.round(os.freemem()/1048576)})+'\n');
 try{if(/^EXIT /m.test(await fs.readFile('docs/qa/structured-perf-20261102/after-benchmark.log','utf8')))clearInterval(timer);}catch{}
}
const timer=setInterval(()=>sample().catch(e=>{console.error(e);clearInterval(timer);process.exitCode=1;}),5000);
