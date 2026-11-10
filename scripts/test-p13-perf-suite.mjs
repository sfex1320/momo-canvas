/** P13-W5：串行复用隔离端口，完整命令/退出码/日志留在 G 盘。 */
import {spawn} from 'node:child_process';
import {createWriteStream} from 'node:fs';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/qa/p13-perf'),out=resolve(process.env.MOMO_QA_EVIDENCE??cache);
await mkdir(cache,{recursive:true});await mkdir(out,{recursive:true});
const tests=process.argv.slice(2).length?process.argv.slice(2):[
 'test-parts-panel-perf-runtime.mjs','test-parts-assembly-cache-runtime.mjs',
 'test-parts-text-vector-runtime.mjs','test-parts-text-sheet-runtime.mjs',
 'test-vector-parts-ui.mjs','test-vector-parts-status.mjs',
 'test-vector-structured-gradient.mjs','test-parts-export.mjs',
 'test-vector-terminal-state-runtime.mjs','test-vector-draft-perf.mjs',
 'test-vector-completion-runtime.mjs','test-parts-rendered-cache-runtime.mjs',
 'test-vector-rebuild-core.mjs','test-board-save-snapshot.mjs','test-blob-lru.mjs',
];
let results=[];try{results=JSON.parse(await readFile(join(out,'test-results.json'),'utf8'));}catch{}
const current=[];
for(const test of tests){
 const log=join(cache,test+'.log'),stream=createWriteStream(log),start=Date.now();
 const env={...process.env,TEMP:cache,TMP:cache,TMPDIR:cache,MOMO_QA_CACHE:cache,MOMO_QA_PORT:process.env.MOMO_QA_PORT??'1960',MOMO_QA_PHASE:'after',MOMO_QA_EVIDENCE:join(cache,test.replace('.mjs','')),MOMO_QA_OUT:join(cache,test.replace('.mjs','')),VECTOR_REBUILD_EVIDENCE_DIR:join(cache,test.replace('.mjs','')),PATH:'C:/Program Files/Git/mingw64/bin;'+process.env.PATH};
 const child=spawn(process.execPath,[join('scripts',test)],{cwd:process.cwd(),env,windowsHide:true,stdio:['ignore','pipe','pipe']});child.stdout.pipe(stream,{end:false});child.stderr.pipe(stream,{end:false});
 const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});await new Promise(r=>stream.end(r));
 const row={test,command:'node scripts/'+test,exitCode:code,durationMs:Date.now()-start,log:log.replaceAll('\\','/'),finishedAt:new Date().toISOString()};results.push(row);current.push(row);
 await writeFile(join(out,'test-results.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(row));
}
if(current.some(r=>r.exitCode!==0))process.exitCode=1;
