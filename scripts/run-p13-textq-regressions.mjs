import {spawn} from 'node:child_process';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const cache=resolve('work/build-cache/p13-textq'),evidence=resolve('docs/qa/p13/p13-textq');await mkdir(cache,{recursive:true});
const tests=process.argv.slice(2).length?process.argv.slice(2):['test-parts-ocr-auto-runtime','test-parts-text-groups','test-parts-text-only','test-parts-font-match','test-parts-font-latin','test-parts-export','test-parts-pdf-font-fallback','test-parts-text-sheet','test-parts-text-color'];
let results=[];try{results=JSON.parse(await readFile(join(evidence,'regressions.json'),'utf8')).filter(r=>!tests.includes(r.name));}catch(e){if(e.code!=='ENOENT')throw e;}
for(const name of tests){
 const out=join(cache,'regressions',name);await mkdir(out,{recursive:true});const start=Date.now(),chunks=[];
 const code=await new Promise((done,reject)=>{const child=spawn(process.execPath,['scripts/'+name+'.mjs'],{cwd:process.cwd(),windowsHide:true,env:{...process.env,TEMP:cache,TMP:cache,TMPDIR:cache,MOMO_QA_PORT:'1475',MOMO_QA_CACHE:join(out,'cache'),MOMO_QA_EVIDENCE:out,MOMO_QA_NATIVE_PDF_CACHE:join(cache,'native-pdf'),MOMO_QA_NODE_MODULES:process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}});child.stdout.on('data',b=>chunks.push(b));child.stderr.on('data',b=>chunks.push(b));child.once('error',reject);child.once('exit',done);});
 const log=Buffer.concat(chunks).toString('utf8');await writeFile(join(out,'run.log'),log);results.push({name,exitCode:code,ms:Date.now()-start,log:join(out,'run.log')});await writeFile(join(evidence,'regressions.json'),JSON.stringify(results,null,2));console.log(name+': exit '+code+' ('+((Date.now()-start)/1000).toFixed(1)+'s)');if(code)console.log(log.slice(-1100));
}
if(results.some(r=>r.exitCode!==0))process.exitCode=1;
