import {installSuiteLifecycle,finishSuite} from './qa/test-lifecycle.mjs';
installSuiteLifecycle();
/** P10d3：旧回归只适配输出/缓存路径和 Vite 配置加载方式，保留原断言。 */
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {spawn} from 'node:child_process';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createServer} from './qa/test-lifecycle.mjs';
const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/qa/p10d3'),out=resolve(process.env.MOMO_QA_EVIDENCE??cache);
const phase=process.env.MOMO_QA_PHASE??'after',port=Number(process.env.MOMO_QA_PORT??1435),baseline=process.env.MOMO_QA_BASELINE_DIR;
const env={...process.env,TEMP:cache,TMP:cache,TMPDIR:cache,MOMO_QA_PORT:String(port),MOMO_QA_PHASE:'after',MOMO_QA_PROFILE:'',MOMO_QA_ASSISTANT_ONLY:'',npm_config_cache:join(cache,'npm-cache')};
const require=createRequire(import.meta.url),ts=require('typescript');require(join(env.MOMO_QA_NODE_MODULES,'playwright'));
await mkdir(cache,{recursive:true});await mkdir(out,{recursive:true});
const tests=[
 {id:'edge-drag-runtime',file:'scripts/test-flow-edge-drag-runtime.mjs'},
 {id:'board-selectors',file:'scripts/test-board-selectors.mjs'},
 {id:'edge-cut-placement',file:'scripts/qa/edge-cut-placement.mjs'},
 {id:'edge-cut-multiple',file:'scripts/qa/edge-cut-multiple.mjs',server:true,adapt:code=>code.replace('docs/qa/edge-cut-multiple-20261015.png',join(out,'edge-cut-multiple-'+phase+'.png').replaceAll('\\','/'))},
 {id:'canvas-hotkeys',file:'scripts/qa/canvas-hotkeys.mjs',server:true},
 {id:'group-interactions',file:'scripts/qa/group-interactions.mjs',server:true,args:[phase,'--verify']},
 {id:'node-feedback',file:'scripts/test-node-feedback-ui.mjs'},
 {id:'hotkeys',file:'scripts/test-hotkeys.mjs'},
 {id:'parts-perf',file:'scripts/test-parts-perf-runtime.mjs',adapt:code=>code.replaceAll('work/build-cache/qa/p10a/perf',join(cache,'parts-perf').replaceAll('\\','/')).replaceAll('docs/qa/parts-workflow-20261104/p10a',join(out,'parts-'+phase).replaceAll('\\','/')).replace('createServer({root,cacheDir:',"createServer({root,configLoader:'runner',cacheDir:")},
];
const selected=process.env.MOMO_QA_TESTS?.split(','),results=[];let server;
async function startServer(){server=await createServer({root,configFile:false,cacheDir:join(cache,'regressions','vite-cache'),optimizeDeps:{entries:['index.html']},logLevel:'error',server:{watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']},host:'::1',port,strictPort:true,open:false,hmr:false},plugins:[{name:'p10d3-baseline',enforce:'pre',async load(id){const rel=id.replaceAll('\\','/').slice(root.replaceAll('\\','/').length+1);if(baseline&&['FlowEdge','SmartCanvas','NodeShell'].some(n=>rel==='src/modules/canvas/'+n+'.tsx'))return readFile(join(baseline,rel),'utf8');}}]});await server.listen();}
try{
 for(const test of tests){if(selected&&!selected.includes(test.id))continue;
  if(test.server&&!server)await startServer();if(!test.server&&server){await server.close();server=undefined;}
  const source=await readFile(test.file,'utf8'),adapted=test.adapt?.(source);let file=resolve(test.file);if(adapted!==undefined){file=join(cache,test.id+'-'+phase+'.mjs');const ast=ts.createSourceFile(test.file,adapted,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),imports=ast.statements.filter(n=>ts.isImportDeclaration(n)&&n.moduleSpecifier.text.startsWith('.')).map(n=>({start:n.moduleSpecifier.getStart(ast),end:n.moduleSpecifier.end,path:pathToFileURL(resolve(root,test.file,'..',n.moduleSpecifier.text)).href}));let portable=adapted;for(const item of imports.sort((a,b)=>b.start-a.start))portable=portable.slice(0,item.start)+JSON.stringify(item.path)+portable.slice(item.end);await writeFile(file,portable.replaceAll("from 'vite'",'from '+JSON.stringify(pathToFileURL(resolve('scripts/qa/p13-integ-vite.mjs')).href)).replaceAll("from './qa/test-lifecycle.mjs'",'from '+JSON.stringify(pathToFileURL(resolve('scripts/qa/p13-integ-vite.mjs')).href)));}
  const dir=join(out,test.id+'-'+phase);const testEnv={...env,MOMO_QA_EVIDENCE:dir,STRUCTURED_HOTKEYS_EVIDENCE:dir};
  const logfile=join(out,test.id+'-'+phase+'.log'),log=createWriteStream(logfile),start=Date.now();console.log('开始 '+test.id+' ('+phase+')');
  const exitCode=await new Promise((done,reject)=>{const child=spawn(process.execPath,[file,...test.args??[]],{cwd:root,env:testEnv,windowsHide:true,stdio:['ignore','pipe','pipe']});child.stdout.pipe(log,{end:false});child.stderr.pipe(log,{end:false});child.on('error',reject);child.on('close',(code,signal)=>done(code??signal));});await new Promise(done=>log.end(done));
  results.push({id:test.id,script:test.file,args:test.args??[],exitCode,durationMs:Date.now()-start,sourceHash:createHash('sha256').update(source).digest('hex'),adapter:adapted===undefined?null:'只适配证据/缓存目录与 configLoader: runner',log:logfile});
  await writeFile(join(out,'regressions-'+phase+'.json'),JSON.stringify({phase,port,baseline:baseline??null,results},null,2));console.log('结束 '+test.id+' exit '+exitCode);
 }
}catch(e){results.push({failure:e.stack});console.error(e);}finally{if(server)await server.close();await writeFile(join(out,'regressions-'+phase+'.json'),JSON.stringify({phase,port,baseline:baseline??null,results},null,2));}
if(results.some(r=>r.exitCode!==0))process.exitCode=1;

await finishSuite(process.exitCode??0);
