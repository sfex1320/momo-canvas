import {installSuiteLifecycle,finishSuite} from './qa/test-lifecycle.mjs';
installSuiteLifecycle();
/** P13-W10：原断言原样运行，只将旧脚本的缓存/证据落点改到本任务目录。 */
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join,relative} from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createServer} from "./qa/test-lifecycle.mjs";

const root=process.cwd(),cache=resolve('work/build-cache/p13-edit'),evidence=resolve('docs/qa/p13/p13-edit/regressions');
const temp=join(cache,'regression-runner'),port=Number(process.env.MOMO_QA_PORT??1470);
for(const key of ['TEMP','TMP','TMPDIR'])assert.equal(resolve(process.env[key]??''),cache,key+' 必须使用本任务缓存');
await mkdir(temp,{recursive:true});await mkdir(evidence,{recursive:true});
const slash=p=>p.replaceAll('\\','/'),rel=p=>slash(relative(root,p)),hash=s=>createHash('sha256').update(s).digest('hex');
const paths=[
 ['work/build-cache/p11-w4',rel(join(cache,'regressions/assembly-cache'))],
 ['work/build-cache/p12-group',rel(join(cache,'regressions/layer-groups'))],
 ['work/build-cache/p12x-textstate',rel(join(cache,'regressions/merge-text'))],
 ['work/build-cache/p10c2/panel-perf',rel(join(cache,'regressions/panel-perf'))],
 ['docs/qa/parts-workflow-20261104/p10c2',rel(join(evidence,'panel-perf'))],
];
const names=['popover','merge-text','layer-groups','assembly-cache','panel-perf'];
const requested=process.argv.slice(2);assert.ok(requested.every(n=>names.includes(n)),'未知回归脚本');
const manifest=[];
for(const file of ['p11-runtime-harness.mjs','p12-group-harness.mjs',...names.map(n=>'test-parts-'+n+(n==='merge-text'?'': '-runtime')+'.mjs')]){
 const source=await readFile(join(root,'scripts',file),'utf8');let prepared=source;
 for(const [from,to] of paths)prepared=prepared.replaceAll(from,to);
 let original=prepared;for(const [from,to] of [...paths].reverse())original=original.replaceAll(to,from);
 assert.equal(original,source,'只允许替换缓存和证据路径：'+file);
 await writeFile(join(temp,file),prepared);
 manifest.push({file,sourceHash:hash(source),preparedHash:hash(prepared),assertionsUnchanged:true});
}
const checks=[];
for(const name of names.filter(n=>!requested.length||requested.includes(n))){
 let server;const startedAt=new Date().toISOString();
 if(name==='popover'){
  server=await createServer({configFile:false,root,cacheDir:join(cache,'regressions/popover/vite-cache'),esbuild:{jsx:'automatic'},optimizeDeps:{entries:['scripts/qa/quick-elements.html']},server:{host:'::1',port,strictPort:true,open:false,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});
  await server.listen();
 }
 const file='test-parts-'+name+(name==='merge-text'?'':'-runtime')+'.mjs';
 const env={...process.env,MOMO_QA_PORT:String(port),MOMO_QA_EVIDENCE:join(evidence,name),MOMO_QA_PHASE:'after'};
 let output='';let exitCode;
 try{exitCode=await new Promise((accept,reject)=>{const child=spawn(process.execPath,[join(temp,file)],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{const text=b.toString();output+=text;process.stdout.write(text);});child.on('error',reject);child.on('close',code=>accept(code??1));});}
 finally{await server?.close();await writeFile(join(cache,'regression-'+name+'.log'),output);}
 checks.push({script:'scripts/'+file,exitCode,startedAt,finishedAt:new Date().toISOString()});
 await writeFile(join(evidence,'summary.json'),JSON.stringify({port,paths,manifest,checks},null,2));
 if(exitCode!==0)process.exitCode=1;
}
console.log(JSON.stringify({checks},null,2));

await finishSuite(process.exitCode??0);
