import {installSuiteLifecycle,finishSuite} from './qa/test-lifecycle.mjs';
installSuiteLifecycle();
/** 在本 worktree 的 G 盘受限副本跑历史脚本，避免写共享 node_modules 或覆盖旧 QA 证据。 */
import {cp,mkdir,readdir,readFile,writeFile,symlink,access} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {resolve,join} from 'node:path';
import {createServer} from "./qa/test-lifecycle.mjs";
import {createServer as probeServer} from 'node:net';

const root=process.cwd(),base=resolve('work/build-cache/p10c2'),sandbox=join(base,'regression-root'),out=resolve('docs/qa/parts-workflow-20261104/p10c2');
const only=process.argv[2],extraArgs=process.argv.slice(3),port=Number(process.env.MOMO_QA_PORT??1434),records=[];
const exists=async p=>{try{await access(p);return true;}catch{return false;}};
await mkdir(sandbox,{recursive:true});await mkdir(out,{recursive:true});
for(const dir of ['src','scripts','skills'])await cp(join(root,dir),join(sandbox,dir),{recursive:true,force:true});
for(const file of ['index.html','package.json','tsconfig.json','tsconfig.node.json'])await cp(join(root,file),join(sandbox,file));
// 只链接依赖本体，缓存目录留在副本；不安装、不升级、不写回共享依赖。
await mkdir(join(sandbox,'node_modules'),{recursive:true});
for(const e of await readdir(join(root,'node_modules'),{withFileTypes:true}))if(!e.name.startsWith('.')){
 const target=join(sandbox,'node_modules',e.name);if(!await exists(target))await symlink(join(root,'node_modules',e.name),target,'junction');
}
for(const dir of ['public','integrations'])if(await exists(join(root,dir))&&!await exists(join(sandbox,dir)))await symlink(join(root,dir),join(sandbox,dir),'junction');
for(const path of ['docs/qa/parts-workflow-20261104/p9b/before/source/src/core/maskCanvas.ts','docs/qa/parts-workflow-20261104/p9b/candidate/partsClean.ts','docs/qa/parts-workflow-20261104/p9b/r2/before/source/src/core/partsClean.ts'])if(await exists(join(root,path))){await mkdir(resolve(sandbox,path,'..'),{recursive:true});await cp(join(root,path),join(sandbox,path));}
for(const dir of ['parts-fixtures','real-run'])if(await exists(join(root,'work/build-cache',dir)))await cp(join(root,'work/build-cache',dir),join(sandbox,'work/build-cache',dir),{recursive:true});
await writeFile(join(sandbox,'vite.config.ts'),`import react from '@vitejs/plugin-react';export default {plugins:[react()],optimizeDeps:{entries:['scripts/qa/quick-elements.html','scripts/qa/canvas-hotkeys.html']},server:{host:'::1',port:${port},strictPort:true,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},cacheDir:${JSON.stringify(join(base,'regression-vite'))}};`);
const digest=async path=>createHash('sha256').update(await readFile(path)).digest('hex');
const hashes={};for(const file of ['src/modules/canvas/QuickElementsPanel.tsx',...(await readdir('src/modules/canvas/parts')).filter(f=>f.endsWith('.tsx')).map(f=>'src/modules/canvas/parts/'+f)]){const actual=await digest(join(root,file)),copy=await digest(join(sandbox,file));if(actual!==copy)throw Error('副本不一致：'+file);hashes[file]=actual;}
await writeFile(join(out,'tested-source-hashes.json'),JSON.stringify(hashes,null,2));
const env={...process.env,TEMP:join(base,'tmp'),TMP:join(base,'tmp'),TMPDIR:join(base,'tmp'),MOMO_QA_PORT:String(port),npm_config_cache:join(base,'npm-cache'),PYTHONDONTWRITEBYTECODE:'1'};
await mkdir(env.TEMP,{recursive:true});
let server;
const stop=async()=>{if(server){await server.close();server=undefined;}};
const free=async()=>new Promise((accept,reject)=>{const s=probeServer();s.once('error',reject);s.listen(port,'::1',()=>s.close(accept));});
const start=async()=>{if(server)return;await free();server=await createServer({root:sandbox,configFile:join(sandbox,'vite.config.ts'),cacheDir:join(base,'regression-vite'),server:{host:'::1',port,strictPort:true,open:false,hmr:false},logLevel:'error'});await server.listen();};
const external=new Set(['test-parts-popover-runtime.mjs','test-parts-p9a-runtime.mjs','test-quick-elements-runtime.mjs','test-planar-step-runtime.mjs','canvas-hotkeys.mjs']);
const scripts=(await readdir('scripts')).filter(f=>/^test-(parts-.*|quick-elements.*)\.mjs$/.test(f)&&f!=='test-parts-panel-perf-runtime.mjs').sort();
const commands=[['tsc',['node_modules/typescript/bin/tsc','--noEmit','-p','tsconfig.json']],...scripts.map(f=>[f,['scripts/'+f]]),...['test-photoshop-tiff-runtime.mjs','test-planar-step-runtime.mjs','test-node-feedback-ui.mjs','test-poster-p9e-runtime.mjs'].map(f=>[f,['scripts/'+f]]),['canvas-hotkeys.mjs',['scripts/qa/canvas-hotkeys.mjs']]];
async function run(name,args){
 if(external.has(name))await start();else{await stop();await free();}
 const evidence=join(base,'regression-results',name),log=join(out,name+'.log');await mkdir(evidence,{recursive:true});
 const stream=createWriteStream(log),started=Date.now();console.log('开始 '+name);
 const code=await new Promise((accept,reject)=>{const p=spawn(process.execPath,args,{cwd:sandbox,env:{...env,MOMO_QA_EVIDENCE:evidence,STRUCTURED_HOTKEYS_EVIDENCE:evidence,...name==='canvas-hotkeys.mjs'?{MOMO_QA_URL:`http://[::1]:${port}`}:{}} ,windowsHide:true,stdio:['ignore','pipe','pipe']});for(const pipe of [p.stdout,p.stderr])pipe.on('data',d=>stream.write(d));p.on('error',reject);p.on('close',accept);});
 await new Promise(r=>stream.end(r));const content=await readFile(log,'utf8');
 const record={name,command:'node '+args.join(' '),exitCode:code,seconds:(Date.now()-started)/1000,log:name+'.log',evidence,passedLines:(content.match(/^通过[：:]/gm)??[]).length,lastLines:content.trim().split(/\r?\n/).slice(-5)};records.push(record);
 await writeFile(join(out,only?'commands-'+only.replace(/\W/g,'-')+'.json':'commands.json'),JSON.stringify(records,null,2));console.log('结束 '+name+' exit='+code+' '+record.seconds+'秒');
}
const recordFile=join(out,only?'commands-'+only.replace(/\W/g,'-')+'.json':'commands.json');
try{for(const [name,args]of commands){
 if(only&&!name.includes(only))continue;
 const unsafe=['test-parts-p5b-suite.mjs','test-parts-p6c-suite.mjs'].includes(name);
 if(unsafe||process.env.MOMO_QA_SKIP_LEGACY_SUITES==='1'&&/^test-parts-p[56][bc]-suite/.test(name)){
  const reason=unsafe?'包装器调用 planar-ui.mjs，该脚本将 TEMP/TMP/TMPDIR 写死为工作区以外主仓路径；禁止越界，停止该包装入口。':'历史整套入口依赖本 worktree 缺失的实图和对比资料；各独立检查另行执行。';
  const record={name,command:'node '+args.join(' '),exitCode:null,status:'blocked',reason};records.push(record);await writeFile(recordFile,JSON.stringify(records,null,2));console.log('阻塞 '+name+' '+reason);continue;
 }
 await run(name,[...args,...only?extraArgs:[]]);
}}finally{await stop();}
process.exitCode=records.some(r=>r.exitCode!==0)?1:0;

await finishSuite(process.exitCode??0);
