import {installSuiteLifecycle,finishSuite} from './qa/test-lifecycle.mjs';
installSuiteLifecycle();
/** P12x 回归驱动：仅生成隔离测试副本，不替换任何业务源码。 */
import {createServer} from './qa/test-lifecycle.mjs';
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p12x-select/regressions'),evidence=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/parts-selection-regressions'),port=Number(process.env.MOMO_QA_PORT??1441);
await mkdir(cache,{recursive:true});await mkdir(evidence,{recursive:true});
const env={...process.env,TEMP:cache,TMP:cache,TMPDIR:cache,MOMO_QA_PORT:String(port),MOMO_QA_NODE_MODULES:process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',MOMO_QA_PYTHON:process.env.MOMO_QA_PYTHON??'C:/Users/96311/AppData/Roaming/site.jinpengi.momo/poster/runtime/Scripts/python.exe'};
delete env.MOMO_QA_URL;
const requested=process.argv.slice(2),names=requested.length?requested:['parts-popover','parts-p9a','parts-box-lock','parts-panel-perf','poster-overlay','quick-elements'];
const results=requested.length?await readFile(join(evidence,'regressions.json'),'utf8').then(JSON.parse).catch(e=>{if(e.code==='ENOENT')return [];throw e;}):[];
for(const name of names){
 const out=join(cache,name);await mkdir(out,{recursive:true});const file='test-'+name+'-runtime.mjs';let source=await readFile(join(root,'scripts',file),'utf8');
 // 端口、输出和首次冷编译等待只在临时执行副本调整，业务断言保持严格。
 if(name==='parts-box-lock')source=source.replaceAll('work/build-cache/p11-w2/box-lock','work/build-cache/p12x-select/regressions/parts-box-lock/harness').replace("resolve('docs/qa/parts-workflow-20261104/p11-w2')",`resolve(${JSON.stringify(out)})`).replace("const origin='http://[::1]:1432'",'const origin=`http://[::1]:${process.env.MOMO_QA_PORT??1432}`').replace('port:1432','port:Number(process.env.MOMO_QA_PORT??1432)').replace("configLoader:'runner'","configFile:false,esbuild:{jsx:'automatic'},optimizeDeps:{entries:[join(cache,'harness.tsx')]}");
 if(name==='parts-panel-perf')source=source.replaceAll('work/build-cache/p10c2/panel-perf','work/build-cache/p12x-select/regressions/parts-panel-perf/harness').replace("resolve('docs/qa/parts-workflow-20261104/p10c2')",`resolve(${JSON.stringify(out)})`);
 if(name==='poster-overlay')source=source.replace("server.listen(0,'127.0.0.1'", "server.listen(Number(process.env.MOMO_QA_PORT??0),'127.0.0.1'");
 // 只扩大首次加载等待，不改交互时限。
 const firstWait=source.indexOf('await page.waitForFunction(',source.indexOf('await page.goto('));
 if(firstWait>=0){const end=source.indexOf(');',firstWait);source=source.slice(0,end)+',null,{timeout:180000}'+source.slice(end);}
 source=source.replace('}finally{await writeFile','}catch(error){console.error(error);throw error;}finally{await writeFile');
 if(name==='parts-panel-perf')source=source.replace("page.on('pageerror',e=>errors.push(e.message))","page.on('pageerror',e=>{errors.push(e.message);console.error('页面错误：'+e.message);})").replace("await server.listen();browser=","await server.listen();console.log('性能服务已启动');browser=").replace("await page.goto(origin+","console.log('加载性能夹具');await page.goto(origin+").replace(" const settle="," console.log('性能夹具就绪');const settle=").replace('}catch(e){result.failure=e.stack;',"}catch(e){console.error(e);result.failure=e.stack;");
 if(name==='quick-elements')source=source.replace("const errors=[];page.on('pageerror',error=>errors.push(error.message));","const errors=[];page.on('pageerror',error=>{errors.push(error.message);console.error('页面错误：'+error.message);});page.on('console',m=>{if(m.type()==='error')console.error('浏览器：'+m.text());});page.on('response',r=>{if(r.status()>=400)console.error('HTTP '+r.status()+' '+r.url());});page.on('requestfailed',r=>console.error('请求失败 '+r.url()+' '+r.failure()?.errorText));");
 // 副本落在缓存目录，相对引入回归共用模块要改成绝对地址。
 source=source.replace(/(['"])\.\/qa\/p13-integ-vite\.mjs\1/g,JSON.stringify(pathToFileURL(resolve('scripts/qa/p13-integ-vite.mjs')).href));
 const script=join(cache,file);await writeFile(script,source);let server;
 if(['parts-popover','parts-p9a','quick-elements'].includes(name)){
  server=await createServer({configFile:false,root,cacheDir:join(out,'vite-cache'),esbuild:{jsx:'automatic'},optimizeDeps:{entries:[resolve('scripts/qa/quick-elements.tsx'),resolve('scripts/qa/parts-p9a.tsx')],noDiscovery:true,include:["react/jsx-dev-runtime","react-dom/client","react","zustand","@tauri-apps/plugin-fs","@tauri-apps/api/path","@tauri-apps/api/core","jszip","@tauri-apps/plugin-dialog","@xyflow/react","@tauri-apps/plugin-store","nanoid","@tauri-apps/plugin-opener","ag-psd","@tauri-apps/plugin-http","react-dom","zustand/react/shallow","@tauri-apps/api/event","@tauri-apps/api/app","@tauri-apps/plugin-updater","@tauri-apps/plugin-process","@tauri-apps/api/window","@crabnebula/tauri-plugin-drag","pdfjs-dist","opencc-js/t2cn","pdf-lib"]},server:{host:'::1',port,strictPort:true,open:false,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});await server.listen();await server.environments.client.depsOptimizer?.scanProcessing;
 }
 let log='';const start=Date.now();let exit;
 try {exit=await new Promise((accept,reject)=>{const child=spawn(process.execPath,[script],{cwd:root,env:{...env,MOMO_QA_EVIDENCE:out,...(name==='quick-elements'?{MOMO_QA_URL:`http://[::1]:${port}/scripts/qa/quick-elements.html`}:{})},windowsHide:true,stdio:['ignore','pipe','pipe']});child.stdout.on('data',s=>{log+=s;process.stdout.write(s);});child.stderr.on('data',s=>{log+=s;process.stderr.write(s);});child.on('error',reject);child.on('close',(code,signal)=>accept({code,signal}));});}
 finally {await server?.close();await writeFile(join(evidence,name+'.log'),log);}
 for(const result of ['results.json','runtime-results.json','box-lock-runtime.json','panel-perf-after.json','p9a-runtime.json','popover-runtime.json']){try{await copyFile(join(out,result),join(evidence,name+'-'+result));}catch(e){if(e.code!=='ENOENT')throw e;}}
 const result={name,...exit,elapsedMs:Date.now()-start,artifacts:out},index=results.findIndex(r=>r.name===name);if(index<0)results.push(result);else results[index]=result;console.log(JSON.stringify(result));
 await writeFile(join(evidence,'regressions.json'),JSON.stringify(results,null,2));
}
process.exitCode=results.some(r=>r.code!==0)?1:0;

await finishSuite(process.exitCode??0);
