import {installSuiteLifecycle,finishSuite} from './qa/test-lifecycle.mjs';
installSuiteLifecycle();
/** P10c1 验收清单；只启隔离 QA 服务，不接触原生应用。 */
import {spawn} from 'node:child_process';
import {readdir,mkdir,writeFile,readFile} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {resolve,join} from 'node:path';
import {createServer} from "./qa/test-lifecycle.mjs";
const dir=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/parts-p10c1'),port=Number(process.env.MOMO_QA_PORT??1433);
await mkdir(join(dir,'regressions'),{recursive:true});
const external=new Set(['test-quick-elements-runtime.mjs','test-parts-popover-runtime.mjs','test-parts-p9a-runtime.mjs','test-planar-step-runtime.mjs']);
const extra=['test-photoshop-tiff-runtime.mjs','test-planar-step-runtime.mjs','test-scene-runner.mjs','test-scene-runtime.mjs','test-poster-p9e-runtime.mjs','test-node-feedback-ui.mjs'];
const scripts=[...new Set([...(await readdir('scripts')).filter(f=>/^test-(parts-.*|quick-elements.*)\.mjs$/.test(f)),...extra])].filter(f=>f!=='test-parts-core-perf-runtime.mjs');
scripts.sort((a,b)=>Number(external.has(a))-Number(external.has(b))||a.localeCompare(b));
const only=process.argv.slice(2),records=only.length?JSON.parse(await readFile(join(dir,'regressions.json'),'utf8').catch(()=>'[]')):[];let server;
try {
 for(const name of scripts){
  if(only.length&&!only.includes(name))continue;
  if(external.has(name)&&!server){server=await createServer({configLoader:'runner',cacheDir:resolve(process.env.TEMP,'regression-vite'),server:{host:'::1',port,strictPort:true,hmr:false},logLevel:'error'});await server.listen();}
  if(!external.has(name)&&server){await server.close();server=undefined;}
  const evidence=join(dir,'regressions',name.replace(/\.mjs$/,''));await mkdir(evidence,{recursive:true});const log=join(dir,'regressions',name+'.log'),stream=createWriteStream(log),started=Date.now();console.log('开始 '+name);
  const code=await new Promise((resolve,reject)=>{const p=spawn(process.execPath,['scripts/'+name],{env:{...process.env,MOMO_QA_PORT:String(port),MOMO_QA_EVIDENCE:evidence},stdio:['ignore','pipe','pipe'],windowsHide:true});p.stdout.pipe(stream,{end:false});p.stderr.pipe(stream,{end:false});p.on('error',reject);p.on('close',resolve);});
  await new Promise(r=>stream.end(r));const record={name,command:'node scripts/'+name,exitCode:code,seconds:(Date.now()-started)/1000,log};const at=records.findIndex(r=>r.name===name);if(at>=0)records[at]=record;else records.push(record);await writeFile(join(dir,'regressions.json'),JSON.stringify(records,null,2));console.log('结束 '+name+' exit='+code);
 }
}finally{await server?.close();}
process.exitCode=records.some(r=>r.exitCode!==0)?1:0;

await finishSuite(process.exitCode??0);
