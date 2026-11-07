/** 原回归断言原样执行，仅把运行副本和输出收进本任务缓存，避免改动旧证据目录。 */
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
const exec=promisify(execFile),cache=resolve('work/build-cache/p13-pdf'),evidence=resolve('docs/qa/p13/p13-pdf');
await mkdir(cache,{recursive:true});await mkdir(evidence,{recursive:true});
const env={...process.env,TEMP:join(cache,'tmp'),TMP:join(cache,'tmp'),TMPDIR:join(cache,'tmp'),MOMO_QA_PORT:'1471'};
await mkdir(env.TEMP,{recursive:true});
const selected=process.argv.slice(2),results=[];
for(const name of ['test-parts-pdf-font-fallback','test-parts-export','test-parts-layer-groups-runtime']){
 if(selected.length&&!selected.includes(name))continue;
 const original=await readFile('scripts/'+name+'.mjs','utf8'),out=join(cache,name);await mkdir(out,{recursive:true});
 let source=original,output=join(out,'results.json');
 if(name==='test-parts-pdf-font-fallback')source=source.replace("resolve('docs/qa/parts-workflow-20261104/p12x-fontpdf/pdf')",'resolve('+JSON.stringify(out)+')');
 if(name==='test-parts-layer-groups-runtime'){
  const helper=join(cache,'regression-harness.mjs');
  const harness=(await readFile('scripts/p12-group-harness.mjs','utf8')).replaceAll('work/build-cache/p12-group','work/build-cache/p13-pdf/browser').replaceAll('0e45d1d:','2f6083e:');
  await writeFile(helper,harness);source=source.replace("'./p12-group-harness.mjs'",JSON.stringify(pathToFileURL(helper).href));output=join(out,'test-layer-groups.json');
 }
 assert.notEqual(source.length,0);const script=join(cache,name+'.mjs');await writeFile(script,source);
 const start=Date.now();let row={name,sourceSha256:createHash('sha256').update(original).digest('hex'),command:['node',script],changes:'仅输出/缓存路径及共用夹具基线；不改断言'};
 try{const r=await exec(process.execPath,[script],{env:{...env,MOMO_QA_EVIDENCE:out},maxBuffer:8*1024*1024});row.exitCode=0;await writeFile(join(cache,name+'.log'),r.stdout+r.stderr);console.log(name+': exit 0\n'+r.stdout);}
 catch(e){row.exitCode=e.code??1;await writeFile(join(cache,name+'.log'),(e.stdout??'')+(e.stderr??''));console.error(name+': exit '+row.exitCode+'\n'+(e.stdout??'')+(e.stderr??''));process.exitCode=1;}
 row.elapsedMs=Date.now()-start;try{row.details=JSON.parse(await readFile(output,'utf8'));if(name==='test-parts-layer-groups-runtime')for(const theme of ['light','dark','black'])await copyFile(join(out,'layers-'+theme+'.png'),join(evidence,'layers-'+theme+'.png'));}catch(e){row.outputError=e.message;process.exitCode=1;}
 results.push(row);
}
assert.ok(results.length,'没有选中回归脚本');await writeFile(join(evidence,selected.length?'regressions-'+selected.join('-')+'.json':'regressions.json'),JSON.stringify(results,null,2));
