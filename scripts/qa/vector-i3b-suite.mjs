/** 逐个运行现有向量回归，保存真实退出码和日志；不并发争用构建目录。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
const root=process.cwd(),out=path.resolve('work/build-cache/vr-i3b-tests'),tmp=path.resolve('work/build-cache/tmp');await fs.mkdir(out,{recursive:true});
const requested=process.argv.slice(2),files=(await fs.readdir('scripts')).filter(f=>/^test-vector-.*\.mjs$/.test(f)&&(!requested.length||requested.includes(f))).sort();
const rows=requested.length?JSON.parse(await fs.readFile(path.join(out,'results.json'),'utf8')):[];
for(const file of files){
 const log=path.join(out,file+'.log'),stream=(await import('node:fs')).createWriteStream(log),start=Date.now();
 const child=spawn(process.execPath,[path.join('scripts',file)],{cwd:root,windowsHide:true,env:{...process.env,TEMP:tmp,TMP:tmp,TMPDIR:tmp,VECTOR_REBUILD_EVIDENCE_DIR:path.join(out,file.replace('.mjs',''))},stdio:['ignore','pipe','pipe']});
 child.stdout.pipe(stream);child.stderr.pipe(stream);const code=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',resolve);});await new Promise(resolve=>stream.end(resolve));
 const row={file,code,elapsedMs:Date.now()-start,log},i=rows.findIndex(r=>r.file===file);if(i<0)rows.push(row);else rows[i]=row;
 await fs.writeFile(path.join(out,'results.json'),JSON.stringify(rows,null,2));console.log(file,code,Date.now()-start);
}
if(rows.some(r=>r.code!==0))process.exitCode=1;
