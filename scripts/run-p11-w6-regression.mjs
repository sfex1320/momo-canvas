import {installSuiteLifecycle,finishSuite} from './qa/test-lifecycle.mjs';
installSuiteLifecycle();
/** W6：受限源码快照与串行对照；只在测试副本调整环境，保留全部断言。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {createServer} from "./qa/test-lifecycle.mjs";
const root=process.cwd(),cache=path.resolve('work/build-cache/p11-w6'),out=path.resolve('docs/qa/parts-workflow-20261104/p11-w6');
const arg=k=>process.argv.find(s=>s.startsWith('--'+k+'='))?.split('=').slice(1).join('=');
const phase=arg('phase')??'current',target=process.argv.includes('--workspace')?root:path.join(cache,phase==='pre-w4'?'pre-w4-tree':phase+'-tree');
await fs.mkdir(out,{recursive:true});await fs.mkdir(cache,{recursive:true});
if(process.argv.includes('--prepare')){
 if(target===root)throw Error('源码快照不能覆盖工作区');
 await fs.mkdir(target,{recursive:true});
 for(const d of ['src','scripts','skills','integrations'])await fs.cp(path.join(root,d),path.join(target,d),{recursive:true});
 for(const d of ['public','docs/vector'])await fs.cp(path.join(root,d),path.join(target,d),{recursive:true});
 for(const f of ['package.json','tsconfig.json','tsconfig.node.json','index.html','vite.config.ts'])await fs.copyFile(path.join(root,f),path.join(target,f));
 try{await fs.symlink(path.join(root,'node_modules'),path.join(target,'node_modules'),'junction');}catch(e){if(e.code!=='EEXIST')throw e;}
 if(phase==='pre-w4'){
  execFileSync('git',['apply','-R','--unsafe-paths','--directory='+target.replaceAll('\\','/'),'--include=*/src/*','--include=*/scripts/*',path.join(cache,'w4-reference/w4-diff.patch')],{cwd:root,stdio:'pipe'});
  for(const to of ['src/modules/canvas/parts/AssemblyLayers.tsx','scripts/p11-runtime-harness.mjs','scripts/test-parts-assembly-cache-runtime.mjs'])await fs.copyFile(path.join(cache,'w4-reference/pre-w4',to),path.join(target,to));
 }
 // 旧测试只替换项目地址、端口、缓存、loader 与 watcher；不改产品源码或断言。
 async function environment(dir){for(const d of await fs.readdir(dir,{withFileTypes:true})){const p=path.join(dir,d.name);if(d.isDirectory())await environment(p);else if(/\.(mjs|tsx?|html)$/.test(d.name)){
  let s=await fs.readFile(p,'utf8');
  s=s.replaceAll('G:/Project/momo智能画布',target.replaceAll('\\','/')).replaceAll('G:\\Project\\momo智能画布',target)
   .replaceAll('node_modules/.vite','work/build-cache/p11-w6/vite-isolated').replaceAll('node_modules/.cache','work/build-cache/p11-w6/legacy-cache').replaceAll('work/build-cache/p11-w4','work/build-cache/p11-w6');
  s=s.replace(/http:\/\/\[::1\]:\d+/g,'http://[::1]:1432').replace(/http:\/\/127\.0\.0\.1:\d+/g,'http://127.0.0.1:1432')
   .replace(/(['"]--port['"],\s*)['"]\d+['"]/g,'$1String(process.env.MOMO_QA_PORT??1432)').replace(/const PORT = \d+;/g,'const PORT = Number(process.env.MOMO_QA_PORT??1432);').replace(/port:1431\b/g,'port:Number(process.env.MOMO_QA_PORT??1432)');
  if(s.includes('node_modules/vite/bin/vite'))s=s.replaceAll("'--host'","'--configLoader','runner','--host'");
  s=s.replace(/import\s*\{\s*createServer\s*\}\s*from\s*(['"])vite\1\s*;?/,`import {createServer as isolatedCreateServer} from 'vite';const createServer=(options={})=>isolatedCreateServer({...options,configLoader:'runner',cacheDir:'work/build-cache/p11-w6/vite-isolated',server:{...options.server,port:Number(process.env.MOMO_QA_PORT??1432),watch:{...options.server?.watch,ignored:[...(options.server?.watch?.ignored??[]),'**/work/**','**/docs/**','**/src-tauri/**']}}});`);
  // esbuild 无 Vite 的 raw 文本插件：只补 markdown loader。
  s=s.replace(/(bundle:true,platform:)/g,"loader:{'.md':'text'},$1");
  s=s.replaceAll("path.resolve('work/build-cache/tmp')","process.env.TEMP");
  await fs.writeFile(p,s);
 }}}
 await environment(path.join(target,'scripts'));
 const v=path.join(target,'vite.config.ts');await fs.writeFile(v,(await fs.readFile(v,'utf8')).replace('plugins: [react()],',"plugins: [react()], cacheDir: 'work/build-cache/p11-w6/vite-cli',").replace('"**/src-tauri/**", "**/work/**"','"**/src-tauri/**", "**/work/**", "**/docs/**"'));
 for(const d of ['work/agent-runs/20261027-vector-closeout/reference-redraw/budget-fix','work/agent-runs/20261027-vector-closeout/reference-redraw/media-fix'])await fs.mkdir(path.join(target,d),{recursive:true});
 console.log('已准备 '+target);
}
const related=process.argv.includes('--related')?execFileSync('rg',['-l','vectorRebuild|VectorRebuildPanel|readVectorDraft','scripts'],{cwd:root,encoding:'utf8'}).trim().split(/\r?\n/).filter(p=>/^scripts[\\/]test-[^\\/]+\.mjs$/.test(p)&&!p.includes('p11-w6')) .map(p=>path.basename(p)):undefined;
const names=related??(arg('only')??'test-vector-parts-ui,test-vector-reference-redraw-lifecycle,test-vector-reference-projective-integration').split(',').map(s=>s.endsWith('.mjs')?s:s+'.mjs');
const tmp=path.join(target,'work/build-cache/p11-w6');await fs.mkdir(tmp,{recursive:true});
const env={...process.env,TEMP:tmp,TMP:tmp,TMPDIR:tmp,MOMO_QA_PORT:'1432',QA_PORT:'1432',MOMO_QA_NODE_MODULES:'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',MOMO_QA_PYTHON:'C:/Users/96311/AppData/Roaming/site.jinpengi.momo/poster/runtime/Scripts/python.exe',VECTOR_REFERENCE_PROJECT:target,VECTOR_STRUCTURE_PROJECT:target,PYTHONDONTWRITEBYTECODE:'1',npm_config_cache:path.join(cache,'npm')};
const results=JSON.parse(await fs.readFile(path.join(out,phase+'-results.json'),'utf8').catch(()=>'{}')).results?.filter(r=>!names.includes(r.name))??[];
const deadline=path.join(cache,'deadline.mjs');await fs.writeFile(deadline,"const timer=setTimeout(()=>{console.error('W6_DEADLINE 未通过');process.exit(124);},Number(process.env.W6_TIMEOUT??180000));timer.unref();\n");
env.NODE_OPTIONS=[process.env.NODE_OPTIONS??'','--import='+pathToFileURL(deadline).href].join(' ').trim();
if(process.argv.includes('--diagnose')){const diagnostic=path.join(cache,'diagnostic-errors.mjs');await fs.writeFile(diagnostic,"process.on('unhandledRejection',e=>{console.error('W6_DIAGNOSTIC_UNHANDLED',e);process.exitCode=1;});\n");env.NODE_OPTIONS+=' --import='+pathToFileURL(diagnostic).href;}
for(const name of names){
 const evidence=path.join(out,phase,name.replace('.mjs',''));await fs.mkdir(evidence,{recursive:true});let log='';const start=Date.now();
 console.log('开始 '+phase+' '+name);
 let shared;if(['test-quick-elements-runtime.mjs','test-vector-rebuild-ui.mjs'].includes(name)){
  const include=['react','react/jsx-dev-runtime','react-dom','react-dom/client','zustand','nanoid','ag-psd','jszip','@xyflow/react','@tauri-apps/api/core','@tauri-apps/api/path','@tauri-apps/api/event','@tauri-apps/plugin-dialog','@tauri-apps/plugin-fs','@tauri-apps/plugin-store','@tauri-apps/plugin-http'];
  shared=await createServer({configFile:false,root:target,cacheDir:path.join(tmp,'shared-vite-fixed'),esbuild:{jsx:'automatic'},optimizeDeps:{entries:[],noDiscovery:true,include},server:{host:'::1',port:1432,strictPort:true,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});await shared.listen();
 }
 const code=await new Promise(done=>{const c=spawn(process.execPath,['scripts/'+name],{cwd:target,env:{...env,MOMO_QA_EVIDENCE:evidence,VECTOR_REBUILD_EVIDENCE_DIR:evidence,VECTOR_PROJECTIVE_INTEGRATION_OUT:evidence},windowsHide:true,stdio:['ignore','pipe','pipe']});c.stdout.on('data',b=>log+=b);c.stderr.on('data',b=>log+=b);c.on('error',e=>{log+=e.stack;done(-1);});c.on('close',done);});
 await shared?.close();
 await fs.writeFile(path.join(evidence,'run.log'),log);
 const row={name,exitCode:code,seconds:(Date.now()-start)/1000,evidence:path.relative(out,evidence),tail:log.slice(-2400)};results.push(row);await fs.writeFile(path.join(out,phase+'-results.json'),JSON.stringify({phase,target,port:1432,results},null,2));console.log(JSON.stringify(row));
}
process.exitCode=results.some(r=>names.includes(r.name)&&r.exitCode!==0)?1:0;

await finishSuite(process.exitCode??0);
