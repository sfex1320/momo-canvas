import {spawn} from 'node:child_process';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const out=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/p12-group'),cache=resolve('work/build-cache/p12-group');await mkdir(out,{recursive:true});
const scripts=['test-parts-assembly-cache-runtime','test-parts-export-nocanvas','test-parts-export','test-parts-assemble','test-parts-svg-text-runtime','test-parts-text-vector-runtime','test-parts-text-sheet-runtime','test-photoshop-tiff-runtime','test-poster-psd','test-poster-product-psd'];
const only=process.argv.slice(2),results=only.length?JSON.parse(await readFile(join(out,'regression.json'),'utf8')):[];
for(const name of scripts.filter(n=>!only.length||only.includes(n))){
 const evidence=join(cache,'regression',name);await mkdir(evidence,{recursive:true});const logPath=join(out,name+'.log'),log=createWriteStream(logPath),start=Date.now();
 const args=['--import',pathToFileURL(resolve('scripts/p12-cache-hook.mjs')).href,'scripts/'+name+'.mjs'];
 const child=spawn(process.execPath,args,{cwd:process.cwd(),env:{...process.env,TEMP:cache,TMP:cache,TMPDIR:cache,MOMO_QA_PORT:'1433',MOMO_QA_EVIDENCE:evidence,MOMO_QA_NODE_MODULES:'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',MOMO_QA_PYTHON:'C:/Users/96311/AppData/Roaming/site.jinpengi.momo/poster/runtime/Scripts/python.exe'},stdio:['ignore','pipe','pipe']});
 child.stdout.pipe(log);child.stderr.pipe(log);const exit=await new Promise(r=>child.on('exit',r));await new Promise(r=>log.end(r));
 const row={name,command:[process.execPath,...args].join(' '),exit,elapsedMs:Date.now()-start,evidence,log:logPath},index=results.findIndex(r=>r.name===name);if(index<0)results.push(row);else results[index]=row;await writeFile(join(out,'regression.json'),JSON.stringify(results,null,2));console.log(`${name}: ${exit} (${row.elapsedMs} ms)`);
}
if(results.some(r=>r.exit!==0))process.exitCode=1;
