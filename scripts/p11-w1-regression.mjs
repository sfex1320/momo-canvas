/** P11-W1：旧回归原样运行，仅隔离证据、缓存和临时目录。 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import {syncBuiltinESMExports,registerHooks,createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import childProcess from 'node:child_process';
import {resolve,join,relative,basename,dirname,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=resolve(process.env.MOMO_P11_ROOT??process.cwd());
const cache=join(root,'work/build-cache/p11-w1');
const evidence=join(root,'docs/qa/parts-workflow-20261104/p11-w1');
const self=fileURLToPath(import.meta.url);
const slash=p=>p.replaceAll('\\','/');

if(process.env.MOMO_P11_REGRESSION_CHILD==='1'){
 const name=process.env.MOMO_P11_REGRESSION_NAME??'child';
 const output=join(evidence,'regression-results',name);
 const suiteConfig=join(cache,name,'suite-vite.config.mjs');
 await fsp.mkdir(dirname(suiteConfig),{recursive:true});
 await fsp.writeFile(suiteConfig,`import original from ${JSON.stringify(pathToFileURL(join(root,'vite.config.ts')).href)};export default async context=>{const c=typeof original==='function'?await original(context):original;return {...c,cacheDir:${JSON.stringify(join(cache,name,'vite-cache'))},optimizeDeps:{...c.optimizeDeps,noDiscovery:true,include:['react','react/jsx-dev-runtime','react-dom','react-dom/client','zustand','nanoid','ag-psd','jszip','@xyflow/react','@tauri-apps/api/core','@tauri-apps/api/path','@tauri-apps/api/event','@tauri-apps/plugin-dialog','@tauri-apps/plugin-fs','@tauri-apps/plugin-store','@tauri-apps/plugin-http']},server:{...c.server,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}};};`);
 const mapped=new Map();
 const artifactMappings=[];
 function remap(value,write=false){
  if(typeof value!=='string'&&!(value instanceof URL))return value;
  const p=resolve(value instanceof URL?fileURLToPath(value):value),r=slash(relative(root,p));
  if(!write){if(mapped.has(p))return mapped.get(p);const parent=[...mapped.keys()].filter(v=>p.startsWith(v+'\\')||p.startsWith(v+'/')).sort((a,b)=>b.length-a.length)[0];return parent?join(mapped.get(parent),relative(parent,p)):p;}
  let dest=p;
  if(r.startsWith('docs/qa/')&&/\.(?:png|jpe?g|webp|gif|svg|ps[bd]|tiff?|zip|pdf|bin|woff2?|ttf|otf|mp4|webm)$/i.test(p)){dest=join(cache,'regression-artifacts',r);if(!artifactMappings.some(row=>row.original===p))artifactMappings.push({original:p,artifact:dest});fs.mkdirSync(dirname(dest),{recursive:true});}
  else if(r.startsWith('docs/qa/')&&!r.startsWith('docs/qa/parts-workflow-20261104/p11-w1/regression-'))dest=join(output,'redirected-evidence',r.slice('docs/qa/'.length));
  else if(r.startsWith('node_modules/.cache/'))dest=join(cache,name,'node-module-cache',r.slice('node_modules/.cache/'.length));
  else if(r.startsWith('work/build-cache/')&&r!=='work/build-cache/p11-w1'&&!r.startsWith('work/build-cache/p11-w1/'))dest=join(cache,name,r.slice('work/build-cache/'.length));
  const d=slash(relative(root,dest));
  if(d!=='work/build-cache/p11-w1'&&!d.startsWith('work/build-cache/p11-w1/')&&!d.startsWith('docs/qa/parts-workflow-20261104/p11-w1/regression-'))throw Error('P11 回归禁止写入：'+p);
  mapped.set(p,dest);return dest;
 }
 const rawWriteFile=fs.writeFileSync.bind(fs);
 process.on('exit',()=>{if(artifactMappings.length)rawWriteFile(join(output,'artifact-mappings-'+process.pid+'.json'),JSON.stringify(artifactMappings,null,2));});
 for(const [object,names] of [[fsp,['mkdir','writeFile','appendFile','rm','unlink','rmdir','truncate']],[fs,['mkdirSync','writeFileSync','appendFileSync','rmSync','unlinkSync','rmdirSync','truncateSync','createWriteStream']]])for(const key of names){const old=object[key].bind(object);object[key]=function(path,...args){return old(remap(path,true),...args);};}
 for(const [object,names]of [[fsp,['readFile','stat','access','readdir']],[fs,['readFileSync','statSync','existsSync','readdirSync','createReadStream']]])for(const key of names){const old=object[key].bind(object);object[key]=function(path,...args){return old(remap(path),...args);};}
 for(const [object,names]of [[fsp,['copyFile','rename']],[fs,['copyFileSync','renameSync']]])for(const key of names){const old=object[key].bind(object);object[key]=function(from,to,...args){return old(remap(from),remap(to,true),...args);};}
 globalThis.__p11MapRequest=url=>{const [path,query]=url.split('?');if(!path.startsWith('/work/build-cache/'))return url;const actual=remap(join(root,path.slice(1)));return '/'+slash(relative(root,actual))+(query?'?'+query:'');};
 // 老测试的自建 HTTP 页固定主端口；跨域测试保留第二个真实素材源。
 const http=(await import('node:http')).default,oldListen=http.Server.prototype.listen;let zeroListeners=0;
 http.Server.prototype.listen=function(...args){if(args[0]===0){zeroListeners++;if(!process.argv[1]?.includes('test-parts-cross-origin')||zeroListeners>1)args[0]=1431;}return oldListen.apply(this,args);};
 // 仅替换 Vite 的构建环境，不替换测试源码、业务源码或断言。
 const viteEntry=createRequire(import.meta.url).resolve('vite'),viteShim='momo-p11-vite:shim';
 registerHooks({resolve(specifier,context,next){if(specifier.startsWith('file:')){const url=new URL(specifier),path=fileURLToPath(url);if(slash(relative(root,path)).startsWith('node_modules/.cache/'))return {url:pathToFileURL(remap(path)).href+url.search,shortCircuit:true};}const found=next(specifier,context);return (specifier==='vite'||found.url===pathToFileURL(viteEntry).href)&&context.parentURL!==viteShim?{url:viteShim,shortCircuit:true}:found;},load(url,context,next){if(url!==viteShim)return next(url,context);const actual=pathToFileURL(viteEntry).href;return {format:'module',shortCircuit:true,source:`export * from ${JSON.stringify(actual)};import {createServer as original} from ${JSON.stringify(actual)};export async function createServer(config={}){config.server??={};config.server.watch??={};config.server.watch.ignored=['**/work/**','**/docs/**','**/src-tauri/**'];config.server.port=1431;config.server.strictPort=true;config.cacheDir=${JSON.stringify(join(cache,name,'vite-cache'))};config.configLoader??='runner';config.optimizeDeps={...config.optimizeDeps,noDiscovery:true,include:['react','react/jsx-dev-runtime','react-dom','react-dom/client','zustand','nanoid','ag-psd','jszip','@xyflow/react','@tauri-apps/api/core','@tauri-apps/api/path','@tauri-apps/api/event','@tauri-apps/plugin-dialog','@tauri-apps/plugin-fs','@tauri-apps/plugin-store','@tauri-apps/plugin-http']};config.plugins=[{name:'p11-cache-path',enforce:'pre',configureServer(s){s.middlewares.use((req,res,next)=>{req.url=globalThis.__p11MapRequest(req.url);next();});}},...(config.plugins??[])];return original(config);}`};}});
 const env=process.env;
 process.env=new Proxy(env,{set(target,key,value){target[key]=['TEMP','TMP','TMPDIR'].includes(String(key))?cache:value;return true;}});
 for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
 process.env.npm_config_cache=join(cache,'npm');
 const playwright=createRequire(import.meta.url)(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
 const originalLaunch=playwright.chromium.launch.bind(playwright.chromium);
 playwright.chromium.launch=async(...args)=>{const browser=await originalLaunch(...args),newPage=browser.newPage.bind(browser);browser.newPage=async(...pageArgs)=>{const page=await newPage(...pageArgs);page.on('console',message=>{if(message.type()==='error')console.error('P11 browser console: '+message.text());});page.on('requestfailed',request=>console.error('P11 request failed: '+request.url().split('?')[0]+' '+request.failure()?.errorText));const wait=page.waitForFunction.bind(page);page.waitForFunction=async(...waitArgs)=>{try{return await wait(...waitArgs);}catch(error){try{console.error('P11 timeout page: '+JSON.stringify(await page.evaluate(()=>({url:location.href,body:document.body?.innerText.slice(0,1500),partsPerf:!!window.partsPerf,perfQA:!!window.perfQA,panelQA:!!window.panelQA,ready:window.perfQA?.ready?.(),current:window.perfQA?.current?.()}))));}catch{}throw error;}};return page;};return browser;};
 for(const key of ['spawn','spawnSync']){const original=childProcess[key].bind(childProcess);childProcess[key]=function(command,args=[],options){
  let next=[...args];
  if(next.some(v=>/node_modules[\\/]vite[\\/]bin[\\/]vite\.js$/.test(v)))next.push('--configLoader','runner','--config',suiteConfig);
  if(/(?:^|[\\/])cmd(?:\.exe)?$/i.test(command)){next=next.map(v=>v==='npm run build'?`npm run build -- --configLoader runner --outDir ${slash(join(cache,'regression-build'))}`:v);}
  else if(/(?:^|[\\/])npm(?:\.cmd)?$/i.test(command)&&next[0]==='run'&&next[1]==='build')next.push('--','--configLoader','runner','--outDir',join(cache,'regression-build'));
  const settings={...options,env:{...process.env,...options?.env,TEMP:cache,TMP:cache,TMPDIR:cache,npm_config_cache:join(cache,'npm')}};
  return original(command,next,settings);
 };}
 syncBuiltinESMExports();
}else{
 await fsp.mkdir(cache,{recursive:true});await fsp.mkdir(join(evidence,'regression-results'),{recursive:true});
 const all=(await fsp.readdir(join(root,'scripts'))).filter(n=>/^test-parts-.*\.mjs$|^test-quick-elements.*\.mjs$|^test-photoshop-tiff-runtime\.mjs$|^test-planar-step-runtime\.mjs$/.test(n));
 const pure=['test-quick-elements.mjs','test-parts-assemble.mjs','test-parts-detect.mjs','test-parts-export.mjs','test-parts-fingerprint.mjs','test-parts-mask.mjs','test-parts-text-color.mjs','test-parts-text-sheet.mjs','test-parts-text-vector.mjs'];
 const args=process.argv.slice(2),names=args[0]==='--pure'?pure:args[0]==='--all'?all:args;
 if(!names.length){console.log(JSON.stringify({all,pure},null,2));process.exit(0);}
 const records=[];
 for(const raw of names){
  const name=basename(raw);if(!all.includes(name))throw Error('非目标回归脚本：'+name);
  const id=(process.env.MOMO_P11_LABEL?process.env.MOMO_P11_LABEL+'-':'')+name.replace(/\.mjs$/,''),out=join(evidence,'regression-results',id);await fsp.mkdir(out,{recursive:true});
  const env={...process.env,MOMO_P11_ROOT:root,MOMO_P11_REGRESSION_CHILD:'1',MOMO_P11_REGRESSION_NAME:id,TEMP:cache,TMP:cache,TMPDIR:cache,npm_config_cache:join(cache,'npm'),MOMO_QA_NODE_MODULES:'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',MOMO_QA_PYTHON:'C:/Users/96311/AppData/Roaming/site.jinpengi.momo/poster/runtime/Scripts/python.exe',MOMO_QA_PORT:'1431',MOMO_QA_EVIDENCE:out,NODE_OPTIONS:`${process.env.NODE_OPTIONS??''} --import=${pathToFileURL(self).href}`.trim()};
  delete env.MOMO_QA_URL;
  const started=new Date().toISOString(),begin=Date.now();
  fs.writeFileSync(join(out,'command.log'),'');
  const result=await new Promise(done=>{const child=spawn(process.execPath,[join('scripts',name)],{cwd:process.env.MOMO_P11_TEST_CWD??root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});let log='',timedOut=false;const timer=setTimeout(()=>{timedOut=true;child.kill();},Number(process.env.MOMO_P11_TIMEOUT_MS??240000));const collect=d=>{log+=d;fs.appendFileSync(join(out,'command.log'),d);};child.stdout.on('data',collect);child.stderr.on('data',collect);child.on('error',e=>{log+=e.stack;});child.on('close',(exitCode,signal)=>{clearTimeout(timer);done({exitCode,signal,timedOut,log});});});
  await fsp.writeFile(join(out,'command.log'),result.log);
  const record={script:'scripts/'+name,started,durationMs:Date.now()-begin,exitCode:result.exitCode,signal:result.signal,timedOut:result.timedOut,log:slash(relative(root,join(out,'command.log')))};records.push(record);
  await fsp.writeFile(join(out,'command.json'),JSON.stringify(record,null,2));console.log(JSON.stringify(record));
 }
 await fsp.writeFile(join(evidence,`regression-${args[0]==='--pure'?'pure':'batch'}-${Date.now()}.json`),JSON.stringify(records,null,2));
 process.exitCode=records.some(r=>r.exitCode!==0)?1:0;
}
