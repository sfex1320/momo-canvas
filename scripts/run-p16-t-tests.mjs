/** 仅本任务相关离线项；不调用原生 OCR/LaMa、Rust、GPU 或真实模型。 */
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
const cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p16-t'),evidence=resolve(process.env.MOMO_QA_EVIDENCE??'docs/qa/p16/t');
await mkdir(evidence,{recursive:true});
const names=process.argv.slice(2),tests=names.length?names:[
 'test-parts-text-repair-runtime','test-parts-text-repair-quality','test-parts-text-repair-integration',
 'test-parts-text-sheet','test-parts-text-vector','test-parts-text-sheet-runtime','test-parts-text-vector-runtime',
 'test-parts-text-color','test-parts-text-dedup','test-parts-text-only','test-parts-text-quality','test-parts-merge-text','test-parts-text-refresh-runtime',
 'test-parts-text-quality-runtime','test-parts-ocr-auto-runtime','p13-redraw-bench',
];
if(tests.includes('test-parts-text-quality-runtime')&&!existsSync(join(cache,'test-parts-text-color-real','color-real.json'))&&!tests.includes('test-parts-text-color-real'))tests.splice(tests.indexOf('test-parts-text-quality-runtime'),0,'test-parts-text-color-real');
const results=[];
for(const name of tests){
 const dir=join(cache,name);await mkdir(dir,{recursive:true});const started=Date.now(),isNew=name.startsWith('test-parts-text-repair-');
 const env={...process.env,TEMP:cache,TMP:cache,TMPDIR:cache,MOMO_QA_PORT:process.env.MOMO_QA_PORT??'1670',MOMO_QA_CACHE:dir,MOMO_QA_EVIDENCE:isNew?evidence:dir,MOMO_QA_NODE_MODULES:process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',MOMO_QA_COLOR_RESULTS:join(cache,'test-parts-text-color-real','color-real.json')};
 const args=['scripts/'+name+'.mjs',...(name==='p13-redraw-bench'?['--dry-run','--out',join(dir,'bench.json')]:[])];
 const child=spawn(process.execPath,args,{cwd:process.cwd(),env,windowsHide:true});let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 const code=await new Promise((res,rej)=>{child.on('error',rej);child.on('exit',res);});await writeFile(join(evidence,name+'.log'),log);
 const result={name,exitCode:code,durationMs:Date.now()-started};results.push(result);console.log(JSON.stringify(result));if(code)console.log(log.slice(-4500));
 await writeFile(join(evidence,'test-results-latest.json'),JSON.stringify(results,null,2));
}
process.exitCode=results.some(r=>r.exitCode!==0)?1:0;
