/** P14：只上报依赖；预加载传给子 Node，加载器在独立线程同步追加 JSONL。 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import Module,{register,syncBuiltinESMExports} from 'node:module';
import childProcess from 'node:child_process';
import * as threads from 'node:worker_threads';
import {resolve as absolute,relative,isAbsolute,basename,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {promisify} from 'node:util';
import {AsyncLocalStorage} from 'node:async_hooks';

export const dependencySchemaVersion=3;
const slash=s=>s.replaceAll('\\','/'),rawAppend=fs.appendFileSync,rawRealpath=fs.realpathSync.native,rawReaddir=fsp.readdir,rawRead=fs.readFileSync;
const moduleSources=new Set(['node-load','node-resolve','commonjs','esbuild','vite']);
const moduleLoaders=new Set(['js','jsx','ts','tsx','json','css','local-css','global-css','empty']);
const resolutionSuffixes=['.ts','/index.ts','.tsx','.json'];
const activeResolutionProbes=[];
const codeRoots=['src','scripts','integrations','skills','public'];
const pathIdentity=path=>process.platform==='win32'?path.toLowerCase():path;
const canonicalPaths=new Map(),hookPath=pathIdentity(slash(fileURLToPath(import.meta.url)));
// fs 的普通路径保留百分号字面值；仅 URL 和编码的栈位置解码一次，避免把 %2520 误认成空格。
function normalizedPath(value,base=config?.root,{query=false,encoded=false}={}){
 try{
  let path=value instanceof URL?value.href:Buffer.isBuffer(value)?value.toString():value;
  if(typeof path!=='string'||!path||path.includes('\0'))return;
  if(path.startsWith('node:'))return slash(path);
  if(path.startsWith('file:')){const url=new URL(path);url.search='';url.hash='';path=fileURLToPath(url);}
  else{
   if(/^[a-z][a-z\d+.-]*:/i.test(path)&&!/^[a-z]:[\\/]/i.test(path))return;
   path=path.replace(/^\/@fs\//,'');if(query)path=path.split('?')[0];if(encoded)path=decodeURIComponent(path);
   if(process.platform==='win32'&&/^\/[a-z]:[\\/]/i.test(path))path=path.slice(1);
  }
  return slash(absolute(base??process.cwd(),path));
 }catch{}
}
function stackLocation(line){
 // 原生帧、命名/匿名函数、async 与带空格/括号的 URL 都只提取末尾的位置字段。
 let path=line.trim().replace(/^at /,'');
 if(path.endsWith(')')){const start=path.lastIndexOf(' (');if(start<0)return;path=path.slice(start+2,-1);}
 path=path.replace(/^async /,'').replace(/:\d+(?::\d+)?$/,'');
 if(!/^(?:file:|node:|[a-z]:[\\/]|\/)/i.test(path))return;
 if(path.startsWith('file:')||path.startsWith('node:'))return normalizedPath(path);
 const literal=normalizedPath(path);
 if(!path.includes('%'))return literal;
 // CJS 栈常为未编码的真实路径，先尊重字面文件；仅不存在时接受可核实的编码别名。
 // 否则 %6eode_modules 一类用户目录可能被错误认成可信加载器。
 try{return slash(rawRealpath(literal));}catch{}
 const decoded=normalizedPath(path,undefined,{encoded:true});
 if(decoded)try{return slash(rawRealpath(decoded));}catch{}
}
function canonicalFile(file){
 if(process.platform!=='win32')return file;
 const key=pathIdentity(file);if(canonicalPaths.has(key))return canonicalPaths.get(key);
 try{const actual=slash(rawRealpath(file));canonicalPaths.set(key,actual);return actual;}catch{return file;}
}
const initialPrepareStackTrace=Error.prepareStackTrace;
let config=process.env.MOMO_QA_DEPS_OUT&&process.env.MOMO_QA_DEPS_RUN?{out:process.env.MOMO_QA_DEPS_OUT,root:absolute(process.env.MOMO_QA_DEPS_ROOT??process.cwd()),runId:process.env.MOMO_QA_DEPS_RUN,fixtureRoots:JSON.parse(process.env.MOMO_QA_DEPS_FIXTURES??'[]'),dist:process.env.MOMO_QA_DEPS_DIST}:undefined;
const writer=process.pid+':'+threads.threadId+':'+randomUUID(),seen=new Set(),pending=new Set();let sequence=0,writeError=false;
function emit(type,data={}){
 if(!config)return;
 try{rawAppend(config.out,JSON.stringify({v:dependencySchemaVersion,runId:config.runId,pid:process.pid,threadId:threads.threadId,ownerThreadId:config.ownerThreadId??threads.threadId,writer,seq:++sequence,type,...data})+'\n');}catch{writeError=true;}
}
function codePath(value,base=config?.root,{directory=false}={}){
 if(!config||value==null)return;
 try{
  let file=normalizedPath(value,base,{query:true});if(!file||file.startsWith('node:'))return;
  const initial=slash(relative(config.root,file)),initialIdentity=pathIdentity(initial);
  if(isAbsolute(initial)||!codeRoots.some(root=>initialIdentity.startsWith(root+'/')||directory&&initialIdentity===root))return;
  // Windows 相同文件的不同盘符/路径大小写归为一个身份；不改变 Linux 的大小写语义。
  file=canonicalFile(file);
  const rel=slash(relative(config.root,file)),identity=pathIdentity(rel);
  if(!isAbsolute(rel)&&codeRoots.some(root=>identity.startsWith(root+'/')||directory&&identity===root))return rel;
 }catch{}
}
function dataQuery(value){
 try{
  const text=value instanceof URL?value.href:String(value),query=text.includes('?')?text.slice(text.indexOf('?')+1).split('#')[0]:'';
  // raw/url/worker 等资源查询必须保留原文；Vite 的时间戳及依赖版本不改变读取语义。
  return [...new URLSearchParams(query).keys()].some(key=>!['t','v','import'].includes(key));
 }catch{return true;}
}
function recordFile(value,source,base,access,knownPath){
 access=access==='data'||!moduleSources.has(source)||dataQuery(value)?'data':'module';
 const path=knownPath??codePath(value,base),key='file:'+source+':'+access+':'+path;if(path&&!seen.has(key)){seen.add(key);emit('file',{path,source,access});}
 if(moduleSources.has(source))try{fixtureAccess(typeof value==='string'&&value.startsWith('file:')?new URL(value):typeof value==='string'?absolute(base??config?.root??process.cwd(),value):value,'read');}catch{}
 return path;
}
function recordDirectory(value,knownPath){const path=knownPath??codePath(value,process.cwd(),{directory:true});if(path&&!seen.has('directory:'+path)){seen.add('directory:'+path);emit('directory',{path,source:'fs',access:'data'});}}
function recordDirectoryNames(value,knownPath){const path=knownPath??codePath(value,process.cwd(),{directory:true});if(path&&!seen.has('directory-names:'+path)){seen.add('directory-names:'+path);emit('directory-names',{path});}}
/** 明确只观察名称的可信入口；普通 readdir 仍保留目录内文件的原始内容依赖。 */
export async function readDirectoryNames(value,options){
 const path=codePath(value,process.cwd(),{directory:true});recordDirectoryNames(value,path);
 if(options?.recursive&&(path||fixturePath(value)))emit('incomplete',{reason:'递归目录名称枚举尚无完整的逐级清单'});
 fixtureAccess(value,'directory');return rawReaddir.call(fsp,value,options);
}
const bundledWatcherRanges=new Map();
const watcherRealpathContext=new AsyncLocalStorage();
function watcherCaller(file,frame){
 // 项目源码中的同名目录不能冒充可信依赖包。
 if(codePath(file))return false;
 if(/\/node_modules\/(?:chokidar|readdirp)\//i.test(file))return true;
 if(!/\/node_modules\/vite\/dist\/node\/(?:chunks\/)?[^/]+\.m?js$/i.test(file))return false;
 const line=Number(/:(\d+):\d+\)?$/.exec(frame)?.[1]);if(!Number.isSafeInteger(line)||line<1)return false;
 const key=pathIdentity(file);
 if(!bundledWatcherRanges.has(key)){
  const ranges=[],regions=[];
  try{
   // Vite 将 chokidar/readdirp 打入发布 bundle：只信实际来源区段，不信整份 Vite 文件。
   const lines=rawRead(file,'utf8').split('\n');
   for(let index=0;index<lines.length;index++){
    if(/^\s*\/\/#region\s/.test(lines[index]))regions.push({start:index+1,watcher:/\/node_modules\/(?:chokidar|readdirp)\//.test(lines[index])});
    else if(/^\s*\/\/#endregion\b/.test(lines[index])){const region=regions.pop();if(region?.watcher)ranges.push([region.start,index+1]);}
   }
  }catch{}
  bundledWatcherRanges.set(key,ranges);
 }
 return bundledWatcherRanges.get(key).some(([start,end])=>line>=start&&line<=end);
}
function filesystemSource(){
 // 只看直接调用者，不能因栈中存在加载器就吞掉用户模块或插件主动读取的原文。
 // 自定义 Error.stack 或未知调用者无法证明时，保持原始字节依赖。
 try{
  if(Error.prepareStackTrace!==initialPrepareStackTrace)return 'fs';
  const watcherRealpath=watcherRealpathContext.getStore()===true;let internalFs=false;
  for(const line of String(new Error().stack).split('\n').slice(1)){
   // util.promisify 的这层 Promise 没有文件位置；它不是用户代码调用者。
   if(/^\s*at new Promise \(<anonymous>\)\s*$/.test(line))continue;
   const caller=stackLocation(line);if(!caller)return 'fs';
   const identity=pathIdentity(caller);
   if(identity===hookPath||caller==='node:internal/util')continue;
   if(/^node:(?:fs(?:\/promises)?$|internal\/fs\/)/.test(caller)){internalFs=true;continue;}
   if(watcherRealpath&&caller==='node:internal/process/task_queues')continue;
   if(watcherCaller(caller,line))return 'watcher';
   if(/^node:internal\/modules\/(?:cjs|esm)\//.test(caller))return 'node-load';
   if(/\/node_modules\/vite\/dist\/node\//i.test(caller))return 'vite';
   if(identity===pathIdentity(normalizedPath('scripts/ts-resolve-hook.mjs',config.root)))return 'node-load';
   return 'fs';
  }
  // fs.realpath 在 Windows 逐段异步 lstat；nextTick 后已无包栈，只接受可信作用域。
  if(watcherRealpath&&internalFs)return 'watcher';
 }catch{}
 return 'fs';
}
const observedRealpaths=new WeakMap();
function observeRealpath(original){
 if(observedRealpaths.has(original))return observedRealpaths.get(original);
 const wrapped=function(...args){
  // 非 watcher 调用必须清掉继承标记：用户回调中的 realpath 仍按普通 fs 采集。
  const execute=()=>original.apply(this,args);
  return filesystemSource()==='watcher'?watcherRealpathContext.run(true,execute):watcherRealpathContext.run(false,execute);
 };
 observedRealpaths.set(original,wrapped);
 for(const key of Reflect.ownKeys(original))if(!['length','name','prototype','arguments','caller'].includes(key)){
  const descriptor=Object.getOwnPropertyDescriptor(original,key);
  if((key==='native'||key===promisify.custom)&&typeof descriptor.value==='function')descriptor.value=observeRealpath(descriptor.value);
  Object.defineProperty(wrapped,key,descriptor);
 }
 return wrapped;
}
function fixturePath(value){
 if(!config?.fixtureRoots?.length||value==null)return;
 try{
  const file=normalizedPath(value,process.cwd());if(!file||file.startsWith('node:'))return;
  const matches=rel=>!isAbsolute(rel)&&!rel.split('/').includes('..')&&config.fixtureRoots.some(root=>pathIdentity(rel)===pathIdentity(root)||pathIdentity(rel).startsWith(pathIdentity(root)+'/'));
  const rel=slash(relative(config.root,file));if(!matches(rel))return;
  const actual=slash(relative(config.root,canonicalFile(file)));if(matches(actual))return actual;
 }catch{}
}
function fixtureAccess(value,operation){const path=fixturePath(value),key='fixture:'+operation+':'+path;if(path&&!seen.has(key)){seen.add(key);emit('fixture-'+operation,{path});}}
function sameResolutionFamily(probe,result){
 if(pathIdentity(probe.parent)!==pathIdentity(result.parent)||pathIdentity(probe.path)===pathIdentity(result.path))return false;
 const target=pathIdentity(result.path),candidate=pathIdentity(probe.path);
 return resolutionSuffixes.some(suffix=>target.endsWith(suffix)&&[target.slice(0,-suffix.length),...resolutionSuffixes.map(other=>target.slice(0,-suffix.length)+other)].includes(candidate));
}
function inheritedDomain(env,options){
 try{return pathIdentity(normalizedPath(env.MOMO_QA_DEPS_ROOT??options.cwd??process.cwd())??'')===pathIdentity(normalizedPath(config.root)??'')&&JSON.stringify(JSON.parse(env.MOMO_QA_DEPS_FIXTURES??'[]'))===JSON.stringify(config.fixtureRoots)&&pathIdentity(normalizedPath(env.MOMO_QA_DEPS_DIST)??'')===pathIdentity(normalizedPath(config.dist)??'');}catch{return false;}
}
function expectedLibrary(url){
 const path=normalizedPath(url)??'',kind=/\/esbuild\/lib\/main\.js(?:$|\?)/.test(path)?'esbuild':/\/vite\/dist\/node\/index\.(?:js|mjs)(?:$|\?)/.test(path)?'vite':undefined;
 if(kind&&!seen.has('expected:'+kind)){seen.add('expected:'+kind);emit('source-expected',{kind});}
}
const startSource=kind=>{const id=randomUUID();pending.add(id);emit('source-start',{kind,id});return id;};
function endSource(kind,id,complete,extra={}){pending.delete(id);emit('source-end',{kind,id,complete,...extra});}
function pluginInputs(result,base){
 for(const file of result?.watchFiles??[]){const path=absolute(base,file);recordFile(path,'esbuild-watch',base,'data');fixtureAccess(path,'read');}
 for(const directory of result?.watchDirs??[]){const path=absolute(base,directory);recordDirectory(path);fixtureAccess(path,'directory');}
}
/** 插件返回的内联 JS 与真正的文件资源分开；同时保留插件声明的额外读入。 */
function observeBuildPlugins(options,state){
 if(!options.plugins?.length)return options;
 return {...options,plugins:options.plugins.map(plugin=>({...plugin,setup(build){
  const wrap=(callback,remember)=>function(...args){
   const capture=result=>{pluginInputs(result,options.absWorkingDir??process.cwd());if(remember&&result?.contents!==undefined&&!result.errors?.length)state.loads.set(args[0].namespace+'\0'+args[0].path,{loader:result.loader??'js'});return result;};
   const result=callback.apply(this,args);return result&&typeof result.then==='function'?result.then(capture):capture(result);
  };
  return plugin.setup.call(plugin,{...build,
   onResolve(options,callback){return build.onResolve(options,wrap(callback,false));},
   onLoad(options,callback){return build.onLoad(options,wrap(callback,true));},
  });
 }}))};
}
function reportMetafile(result,options,id,state){
 const inputs=result?.metafile?.inputs;
 if(!inputs||typeof inputs!=='object'){endSource('esbuild',id,false,{reason:'缺少 esbuild metafile.inputs'});return;}
 for(const file of Object.keys(inputs)){
  // metafile 中插件命名空间可能保留 raw:/vite-raw:/momo-vite: 前缀。
  const namespace=/^([^:/\\]+):(?!(?:\/\/))/.exec(file),prefixed=namespace&&!/^[a-z]:[\\/]/i.test(file)&&!file.startsWith('file:');
  const candidate=prefixed?file.slice(namespace[0].length):file;
  const inline=prefixed?state?.loads.get(namespace[1]+'\0'+candidate):undefined;
  const extension=/\.[^.\\/?]+(?=\?|$)/.exec(candidate)?.[0],loader=inline?.loader??options.loader?.[extension];
  const resource=inline?!moduleLoaders.has(loader):prefixed&&/raw|text|url|file|binary|base64/i.test(namespace[1])||loader&&!moduleLoaders.has(loader);
  const path=recordFile(candidate,'esbuild',options.absWorkingDir??process.cwd(),resource?'data':undefined);
  if(!path&&prefixed&&/raw|text|url|file|binary|base64/i.test(namespace[1])&&!/node_modules/.test(candidate)&&!(inline&&moduleLoaders.has(loader)))emit('incomplete',{reason:'无法定位 esbuild 原文资源：'+file});
 }
 endSource('esbuild',id,!(result.errors?.length),{inputs:Object.keys(inputs).length});
}
const hideMetafile=(result,options)=>{if(options.metafile)return result;const {metafile,...original}=result;return original;};
const wrappedBuilds=new WeakMap();
function observeEsbuild(api){
 if(wrappedBuilds.has(api))return wrappedBuilds.get(api);
 emit('source-ready',{kind:'esbuild'});
 const wrapBuild=(name,sync)=>function(options={}){
  const id=startSource('esbuild'),state={loads:new Map()};
  try{
   const result=api[name](observeBuildPlugins({...options,metafile:true},state));
   if(sync){reportMetafile(result,options,id,state);return hideMetafile(result,options);}
   return result.then(r=>{reportMetafile(r,options,id,state);return hideMetafile(r,options);},e=>{endSource('esbuild',id,false,{reason:'esbuild 执行失败'});throw e;});
  }catch(e){endSource('esbuild',id,false,{reason:'esbuild 执行失败'});throw e;}
 };
 const wrapped={...api,build:wrapBuild('build',false),buildSync:wrapBuild('buildSync',true),context:async(options={})=>{
  const id=startSource('esbuild'),state={loads:new Map()};let buildId;
  try{
   const observed=observeBuildPlugins(options,state);
   const context=await api.context({...observed,metafile:true,plugins:[...observed.plugins??[],{name:'momo-qa-deps',setup(build){
    build.onStart(()=>{state.loads.clear();buildId=startSource('esbuild');});build.onEnd(result=>reportMetafile(result,options,buildId,state));
   }}]});
   endSource('esbuild',id,true,{context:true});
   return {...context,rebuild:async()=>hideMetafile(await context.rebuild(),options)};
  }catch(e){endSource('esbuild',id,false,{reason:'esbuild context 创建失败'});throw e;}
 }};
 for(const key of Reflect.ownKeys(api))if(!Object.prototype.propertyIsEnumerable.call(api,key))Object.defineProperty(wrapped,key,Object.getOwnPropertyDescriptor(api,key));
 wrappedBuilds.set(api,wrapped);wrappedBuilds.set(wrapped,wrapped);return wrapped;
}

const observedServers=new WeakSet();
/** 公共 Vite 入口及驱动自建服务共用；关闭前读取，关闭成功后才提交完整标记。 */
export function observeViteServer(server){
 if(!config||observedServers.has(server))return server;
 observedServers.add(server);const id=startSource('vite'),close=server.close;let reported=false;
 server.close=function(...args){
  if(reported)return close.apply(this,args);reported=true;let modules=0,complete=true,reason;
  try{
   const graphs=new Set([server.moduleGraph,...Object.values(server.environments??{}).map(e=>e.moduleGraph)].filter(Boolean));
   if(!graphs.size)throw Error('Vite 没有可读取的 moduleGraph');
   for(const graph of graphs){
    if(!graph.idToModuleMap&&!graph.fileToModulesMap)throw Error('Vite moduleGraph 格式不支持');
    for(const module of graph.idToModuleMap?.values()??[]){modules++;recordFile(module.file??module.id,'vite',undefined,dataQuery(module.id??module.url)?'data':undefined);}
    for(const [file,entries]of graph.fileToModulesMap??[]){
     const resource=[...(entries??[])].some(module=>dataQuery(module.id??module.url));
     recordFile(file,'vite',undefined,resource?'data':undefined);
    }
   }
   if(!modules)throw Error('Vite 模块图为空');
  }catch(error){complete=false;reason=error.message;}
  try{return Promise.resolve(close.apply(this,args)).then(value=>{endSource('vite',id,complete,{modules,...(reason?{reason}:{})});return value;},error=>{endSource('vite',id,false,{reason:'Vite 关闭失败'});throw error;});}
  catch(error){endSource('vite',id,false,{reason:'Vite 关闭失败'});throw error;}
 };
 return server;
}

const observedViteApis=new WeakMap();
const safeViteHelpers=new Set(['defineConfig','createFilter','normalizePath','transformWithEsbuild']);
function viteExports(source){
 // Vite 发布入口是显式 export 列表；新版本换形状时宁可保守，不留下未包装的执行入口。
 const names=[];let clauses=0,invalid=false;
 const text=typeof source==='string'?source:source instanceof ArrayBuffer?Buffer.from(source).toString('utf8'):ArrayBuffer.isView(source)?Buffer.from(source.buffer,source.byteOffset,source.byteLength).toString('utf8'):'';
 const rest=text.replace(/^\s*export\s*\{([^}]+)\}\s*;?\s*$/gm,(_,body)=>{
  clauses++;for(const item of body.split(',')){const name=item.trim().split(/\s+as\s+/).at(-1);if(!/^[$A-Z_a-z][$\w]*$/.test(name)||name==='default')invalid=true;else names.push(name);}return '';
 });
 return clauses&&!invalid&&!/^\s*export\b/m.test(rest)?[...new Set(names)]:undefined;
}
/** 包装公共入口才可证明“只导入 Vite、未创建服务”；不能用加载库本身冒充模块图。 */
export function observeViteApi(api,{exportsComplete=false}={}){
 if(!config)return api;
 if(observedViteApis.has(api))return observedViteApis.get(api);
 if(!exportsComplete)emit('incomplete',{reason:'Vite 公共入口的导出结构无法完整验证'});
 emit('source-ready',{kind:'vite'});
 const wrapped={...api,
  async createServer(...args){
   const id=startSource('vite');
   try{const server=observeViteServer(await api.createServer(...args));endSource('vite',id,true,{creatingServer:true});return server;}
   catch(error){endSource('vite',id,false,{reason:'Vite 创建服务失败'});throw error;}
  },
  async build(options={}){
   const id=startSource('vite');let modules=0,collected=false;
   const observer={name:'momo-qa-module-inputs',apply:'build',generateBundle(){
    collected=true;
    for(const file of this.getModuleIds()){modules++;recordFile(file,'vite',options.root??process.cwd());}
    for(const file of this.getWatchFiles?.()??[]){recordFile(file,'vite-watch',options.root??process.cwd(),'data');fixtureAccess(file,'read');}
   }};
   try{
    const result=await api.build({...options,plugins:[options.plugins??[],observer]});
    const complete=collected&&modules>0&&!options.build?.watch;
    endSource('vite',id,complete,{modules,...(!complete?{reason:'Vite 构建没有完整模块图，或使用持续监听'}:{})});return result;
   }catch(error){endSource('vite',id,false,{reason:'Vite 构建失败'});throw error;}
  },
  async preview(...args){
   const id=startSource('vite');
   try{
    const server=await api.preview(...args),out=server.config?.build?.outDir,root=server.config?.root;
    const actual=typeof out==='string'&&typeof root==='string'?normalizedPath(out,root):undefined,covered=normalizedPath(config.dist,config.root);
    const rel=actual&&slash(relative(config.root,actual)),complete=!!(actual&&covered&&pathIdentity(actual)===pathIdentity(covered)&&rel&&!isAbsolute(rel)&&!rel.split('/').includes('..'));
    // 此目录由驱动的 productionManifest 整体摘要。未声明或目录不符仍然保守。
    endSource('vite',id,complete,{preview:true,...(complete?{artifactRoot:rel}:{reason:'Vite 预览产物没有匹配的生产指纹覆盖'})});return server;
   }catch(error){endSource('vite',id,false,{reason:'Vite 预览失败'});throw error;}
  },
 };
 for(const [name,value]of Object.entries(api))if(typeof value==='function'&&!['createServer','build','preview'].includes(name)&&!safeViteHelpers.has(name))wrapped[name]=new Proxy(value,{
  apply(target,thisArg,args){emit('incomplete',{reason:'Vite 公共入口尚无完整采集：'+name});return Reflect.apply(target,thisArg,args);},
  construct(target,args,newTarget){emit('incomplete',{reason:'Vite 公共入口尚无完整采集：'+name});return Reflect.construct(target,args,newTarget);},
 });
 observedViteApis.set(api,wrapped);return wrapped;
}

function install(){
 emit('node-start',{ppid:process.ppid});
 register(import.meta.url,{parentURL:import.meta.url,data:{...config,ownerThreadId:threads.threadId}});
 const originalLoad=Module._load;
 Module._load=function(request,parent,isMain){
  let value,file;try{value=originalLoad.apply(this,arguments);}catch(error){const candidate=String(request).startsWith('.')&&parent?.filename?absolute(dirname(parent.filename),request):request;if(codePath(candidate,process.cwd()))emit('incomplete',{reason:'CommonJS 源码加载失败，可能有可选依赖：'+request});throw error;}
  try{file=Module._resolveFilename(request,parent,isMain);}catch{}
  if(typeof file==='string'){
   recordFile(file,'commonjs');expectedLibrary(file);
   if(/\/esbuild\/lib\/main\.js$/i.test(normalizedPath(file)??'')){const wrapped=observeEsbuild(value);if(Module._cache[file])Module._cache[file].exports=wrapped;return wrapped;}
  }
  return value;
 };
 for(const [target,names]of [[fs,['realpath','realpathSync']],[fsp,['realpath']]])for(const name of names)target[name]=observeRealpath(target[name]);
 for(const [target,names]of [[fs,['readFile','readFileSync','open','openSync','createReadStream','stat','statSync','lstat','lstatSync','access','accessSync','exists','existsSync','readdir','readdirSync','opendir','opendirSync']],[fsp,['readFile','open','stat','lstat','access','readdir','opendir']]])for(const name of names){
  const original=target[name],observe=fn=>function(...args){
   const enumeration=/readdir|opendir/.test(name),metadata=/stat|access|exists/i.test(name),cwd=process.cwd();
   // 一次解析同时供文件、元数据和枚举记录使用；访问方式仍按每次直接调用者判定。
   const path=codePath(args[0],cwd,{directory:enumeration||metadata}),fixture=fixturePath(args[0]),directoryOnly=path&&codeRoots.includes(pathIdentity(path));
   const source=path||fixture?filesystemSource():'fs';
   const writing=name.startsWith('open')&&(typeof args[1]==='number'?!!(args[1]&(fs.constants.O_WRONLY|fs.constants.O_RDWR)):typeof args[1]==='string'&&/[wa+]/.test(args[1]));
   if(source==='watcher'&&(enumeration||metadata)){
    // 扫描器只关注成员名/类型；stat 文件时观察其父目录，不把文件伪装成目录。
    const directory=enumeration?normalizedPath(args[0],cwd):dirname(normalizedPath(args[0],cwd));
    recordDirectoryNames(directory);fixtureAccess(directory,'directory');
   }else if(path){
    if(enumeration)recordDirectory(args[0],path);else if(!directoryOnly)recordFile(args[0],source,cwd,undefined,path);
    if(metadata&&source==='fs')recordDirectory(args[0],path);
   }
   if(enumeration&&args[1]?.recursive&&(path||fixture))emit('incomplete',{reason:'递归目录枚举尚无完整的逐级清单'});
   // watcher 真正 readFile/open 仍属数据输入，绝不因它来自扫描器而省略内容。
   if(!(source==='watcher'&&(enumeration||metadata)))fixtureAccess(args[0],writing?'write':enumeration?'directory':metadata?'stat':'read');return fn.apply(this,args);
  };
  target[name]=observe(original);if(typeof original[promisify.custom]==='function')Object.defineProperty(target[name],promisify.custom,{value:observe(original[promisify.custom]),configurable:true});
 }
 for(const [target,names]of [[fs,['writeFile','writeFileSync','appendFile','appendFileSync','createWriteStream','mkdir','mkdirSync','unlink','unlinkSync','rm','rmSync','rename','renameSync','copyFile','copyFileSync']],[fsp,['writeFile','appendFile','mkdir','unlink','rm','rename','copyFile']]])for(const name of names){const original=target[name];target[name]=function(...args){fixtureAccess(args[0],'write');if(/rename|copyFile/.test(name))fixtureAccess(args[1],'write');return original.apply(this,args);};}
 // execFile/exec 带 util.promisify.custom：promisify 后应得到 {stdout,stderr}。包装时必须一并包装这个
 // 定制版本，否则 promisify(execFile) 只拿到 stdout 字符串（P15 原生 PDF 测试因此写出 NaN 日志）。
 const observe=(name,original)=>function(...args){
   const node=name==='fork'||/^node(?:js)?(?:\.exe)?$/i.test(basename(String(args[0])));
   // Vite 在 Windows 用此只读系统查询处理盘符；它不加载项目代码。
   if((name==='exec'||name==='execSync')&&/^\s*net(?:\.exe)?\s+use\s*$/i.test(String(args[0]))){emit('system-probe',{kind:'windows-network-drives'});return original.apply(this,args);}
   if(!node){if(name==='exec'||name==='execSync'||/^(?:npm|npx|pnpm|yarn|corepack|cmd|powershell|pwsh|bash|sh|python\d*|py|cargo|rustc)(?:\.(?:cmd|bat|exe))?$/i.test(basename(String(args[0]))))emit('incomplete',{reason:'外部解释器无法证明完整采集：'+(name==='exec'||name==='execSync'?'shell':basename(String(args[0])))});return original.apply(this,args);}
   const options=args.find((a,i)=>i>0&&a&&typeof a==='object'&&!Array.isArray(a))??{},env=options.env??process.env;
   const inherited=env.MOMO_QA_DEPS_OUT===config.out&&env.MOMO_QA_DEPS_RUN===config.runId&&inheritedDomain(env,options)&&String(env.NODE_OPTIONS??'').includes(import.meta.url);
   let child;try{const result=original.apply(this,args);child=result?.child??result;return result;}finally{emit('node-child',{childPid:child?.pid??null,inherited,method:name});}
 };
 for(const name of ['spawn','spawnSync','execFile','execFileSync','fork','exec','execSync']){
  const original=childProcess[name],wrapped=observe(name,original),custom=original[promisify.custom];
  if(typeof custom==='function')Object.defineProperty(wrapped,promisify.custom,{value:observe(name,custom),configurable:true});
  childProcess[name]=wrapped;
 }
 syncBuiltinESMExports();
 process.once('exit',()=>emit('node-end',{pending:[...pending],writeError}));
}

/** register 的加载器导出；resolve 与 load 都记录，避免 CJS 和 strip-types 分支漏报。 */
export function initialize(data){config=data;emit('loader-start');}
export async function resolve(specifier,context,nextResolve){
 let result;try{result=await nextResolve(specifier,context);}catch(error){
  let candidate=specifier;try{if(specifier.startsWith('.'))candidate=new URL(specifier,context.parentURL).href;}catch{}
  const path=codePath(candidate),parent=codePath(context.parentURL);
  fixtureAccess(candidate,'stat');
  if(path){
   if(parent&&['ERR_MODULE_NOT_FOUND','ERR_UNSUPPORTED_DIR_IMPORT'].includes(error.code)&&pathIdentity(normalizedPath(error.url)??'')===pathIdentity(normalizedPath(candidate)??'')){
    // 负输入不可删：后来新增无后缀文件、或更优先的后缀，必须使指纹失效。
    recordFile(candidate,'node-probe',undefined,'data',path);activeResolutionProbes.push({path,parent});emit('resolve-probe',{path,parent,errorCode:error.code});
   }else emit('incomplete',{reason:'源码模块解析失败，可能有可选依赖：'+specifier});
  }
  throw error;
 }
 recordFile(result.url,'node-resolve');expectedLibrary(result.url);
 const path=codePath(result.url),parent=codePath(context.parentURL);
 if(path&&parent&&activeResolutionProbes.some(probe=>sameResolutionFamily(probe,{path,parent}))){emit('resolve-success',{path,parent});for(let index=activeResolutionProbes.length-1;index>=0;index--)if(sameResolutionFamily(activeResolutionProbes[index],{path,parent}))activeResolutionProbes.splice(index,1);}
 // Node 的 CJS→ESM 翻译器可保留旧 exports 快照；用薄 ESM 入口显式取包装后的 require 导出。
 if(context.conditions?.includes('import')&&/\/esbuild\/lib\/main\.js$/i.test(normalizedPath(result.url)??''))return {url:'momo-qa-esbuild:'+encodeURIComponent(result.url),shortCircuit:true};
 if(context.conditions?.includes('import')&&/\/vite\/dist\/node\/index\.(?:js|mjs)$/i.test(normalizedPath(result.url)??'')&&!new URL(result.url).searchParams.has('momo-qa-vite-original'))return {url:'momo-qa-vite:'+encodeURIComponent(result.url),shortCircuit:true};
 return result;
}
export async function load(url,context,nextLoad){
 if(url.startsWith('momo-qa-esbuild:')){
  const original=decodeURIComponent(url.slice('momo-qa-esbuild:'.length));
  return {format:'module',shortCircuit:true,source:`import {createRequire} from 'node:module';const api=createRequire(${JSON.stringify(original)})(${JSON.stringify(fileURLToPath(original))});export const {build,buildSync,context,transform,transformSync,formatMessages,formatMessagesSync,analyzeMetafile,analyzeMetafileSync,initialize,stop,version}=api;export default api;`};
 }
 if(url.startsWith('momo-qa-vite:')){
  const original=new URL(decodeURIComponent(url.slice('momo-qa-vite:'.length)));original.searchParams.set('momo-qa-vite-original','1');
  const source=await nextLoad(original.href,{...context,format:'module'}),names=viteExports(source.source);
  return {format:'module',shortCircuit:true,source:`import * as api from ${JSON.stringify(original.href)};import {observeViteApi} from ${JSON.stringify(import.meta.url)};export * from ${JSON.stringify(original.href)};const observed=observeViteApi(api,{exportsComplete:${!!names}});export const {${(names??['createServer','build','preview']).join(',')}}=observed;`};
 }
 const result=await nextLoad(url,context);recordFile(url,'node-load');expectedLibrary(url);return result;
}
if(config&&!threads.isInternalThread&&(threads.isMainThread||threads.isInternalThread===false))install();

/** 严格读取当前一次报告；缺钩子、子进程遗漏、未结束来源、坏行或空图一律保守。 */
export async function readDependencyReport(file,{root,runId,pids=[],entry,fixtureRoots=[]}={}){
 const reasons=[],fixtureReasons=[],files=new Set(),directories=new Set(),directoryNames=new Set(),fileAccess=new Map(),paths=new Map(),nodes=new Map(),loaders=new Set(),sources=new Map(),expected=new Map(),ready=new Set(),children=[],writers=new Map(),systemProbes=new Set(),probes=[],resolutions=[];let rows;
 const incomplete=(reason,affectsFixtures=true)=>{reasons.push(reason);if(affectsFixtures)fixtureReasons.push(reason);};
 try{const text=await fsp.readFile(file,'utf8');if(!text.trim())throw Error('上报文件为空');rows=text.trimEnd().split('\n').map(line=>JSON.parse(line));}catch(error){const reason='运行时依赖报告缺失或损坏：'+error.message;return {mode:'conservative',files:[],fileAccess:{},directories:[],directoryNames:[],fixtureCollection:{complete:false,reasons:[reason]},reasons:[reason]};}
 const safe=path=>typeof path==='string'&&!isAbsolute(path)&&!path.includes('\\')&&!path.split('/').includes('..');
 const local=path=>safe(path)&&codeRoots.some(root=>pathIdentity(path)===root||pathIdentity(path).startsWith(root+'/'));
 const canonical=path=>{
  const key=pathIdentity(path);if(paths.has(key))return paths.get(key);
  let value=path;
  if(process.platform==='win32'&&root)try{const actual=slash(relative(root,rawRealpath(absolute(root,path))));if(local(actual)||fixture(actual))value=actual;}catch{}
  paths.set(key,value);return value;
 };
 const fixture=path=>safe(path)&&fixtureRoots.some(root=>pathIdentity(path)===pathIdentity(root)||pathIdentity(path).startsWith(pathIdentity(root)+'/'));
 const fixtureReads=new Set(),fixtureDirectories=new Set(),fixtureWrites=new Set(),fixtureStats=new Set();
 const scope=e=>e.pid+':'+(e.ownerThreadId??e.threadId);
 const kind=e=>['esbuild','vite'].includes(e.kind),count=n=>n===undefined||Number.isInteger(n)&&n>=0;
 const valid=e=>{
  if(!e||typeof e!=='object'||Array.isArray(e))return false;
  if(['file','directory','directory-names'].includes(e.type))return local(e.path)&&(e.source===undefined||typeof e.source==='string')&&(e.access===undefined||['module','data'].includes(e.access));
  if(e.type==='resolve-probe')return local(e.path)&&local(e.parent)&&['ERR_MODULE_NOT_FOUND','ERR_UNSUPPORTED_DIR_IMPORT'].includes(e.errorCode);
  if(e.type==='resolve-success')return local(e.path)&&local(e.parent);
  if(['fixture-read','fixture-directory','fixture-write','fixture-stat'].includes(e.type))return fixture(e.path);
  if(e.type==='node-start')return Number.isInteger(e.ppid);
  if(e.type==='loader-start')return true;
  if(e.type==='node-end')return typeof e.writeError==='boolean'&&Array.isArray(e.pending)&&e.pending.every(id=>typeof id==='string');
  if(e.type==='node-child')return (e.childPid===null||Number.isInteger(e.childPid)&&e.childPid>0)&&typeof e.inherited==='boolean'&&typeof e.method==='string';
  if(['source-ready','source-expected'].includes(e.type))return kind(e);
  if(e.type==='source-start')return kind(e)&&typeof e.id==='string';
  if(e.type==='source-end')return kind(e)&&typeof e.id==='string'&&typeof e.complete==='boolean'&&count(e.inputs)&&count(e.modules);
  return e.type==='incomplete'?typeof e.reason==='string':e.type==='system-probe'&&e.kind==='windows-network-drives';
 };
 for(const e of rows){
  if(!valid(e)||e.v!==dependencySchemaVersion||e.runId!==runId||!Number.isInteger(e.pid)||e.pid<=0||!Number.isInteger(e.threadId)||e.threadId<0||!Number.isInteger(e.ownerThreadId)||e.ownerThreadId<0||typeof e.writer!=='string'||e.seq!==(writers.get(e.writer)??0)+1){incomplete('依赖报告结构、版本、会话或行序不完整');continue;}writers.set(e.writer,e.seq);
  const key=scope(e);
  if(e.type.startsWith('fixture-')){const path=canonical(e.path);if(e.type==='fixture-write')fixtureWrites.add(path);else if(e.type==='fixture-read'&&!fixtureWrites.has(path))fixtureReads.add(path);else if(e.type==='fixture-directory')fixtureDirectories.add(path);else if(e.type==='fixture-stat'&&!fixtureWrites.has(path))fixtureStats.add(path);}
  else if(['file','directory','directory-names'].includes(e.type)){
   if(!local(e.path))incomplete('依赖报告路径无效');
   else{
    const path=canonical(e.path);(e.type==='file'?files:e.type==='directory'?directories:directoryNames).add(path);
    if(e.type==='file'){
     const current=fileAccess.get(path)??{sources:new Set(),access:'module'},source=e.source??'unknown';current.sources.add(source);
     if(e.access==='data'||!moduleSources.has(source))current.access='data';fileAccess.set(path,current);
    }
   }
  }
  else if(e.type==='resolve-probe')probes.push({...e,path:canonical(e.path),parent:canonical(e.parent)});
  else if(e.type==='resolve-success')resolutions.push({...e,path:canonical(e.path),parent:canonical(e.parent)});
  else if(e.type==='node-start')nodes.set(key,{...e,ended:false});
  else if(e.type==='loader-start')loaders.add(key);
  else if(e.type==='node-end'){if(!nodes.has(key))incomplete('缺少 Node 预加载起始标记');else nodes.get(key).ended=true;if(e.writeError||e.pending?.length)incomplete('Node 上报写入失败或来源未结束');}
  else if(e.type==='node-child')children.push(e);
  else if(e.type==='source-ready')ready.add(key+':'+e.kind);
  else if(e.type==='system-probe'){if(e.kind==='windows-network-drives')systemProbes.add(e.kind);else incomplete('未知系统查询');}
  else if(e.type==='incomplete')incomplete(e.reason??'采集入口未覆盖');
  else if(e.type==='source-expected'){if(!expected.has(key))expected.set(key,new Set());expected.get(key).add(e.kind);}
  else if(e.type==='source-start')sources.set(e.id,{...e,ended:false});
  else if(e.type==='source-end'){const source=sources.get(e.id);if(!source||source.kind!==e.kind||scope(source)!==key)incomplete('采集来源起止不匹配');else Object.assign(source,e,{ended:true});if(!e.complete)incomplete(e.reason??e.kind+' 上报不完整');}
  else incomplete('未知依赖报告记录');
 }
 for(const probe of probes){
  const access=fileAccess.get(probe.path);
  if(access?.access!=='data'||!access.sources.has('node-probe')){incomplete('解析探测缺少原始负输入记录：'+probe.path);continue;}
  const recovered=resolutions.some(result=>result.writer===probe.writer&&result.seq>probe.seq&&sameResolutionFamily(probe,result));
  if(!recovered)incomplete('源码模块解析失败，可能有可选依赖：'+probe.path,false);
 }
 for(const pid of pids.filter(Boolean))if(![...nodes.values()].some(n=>n.pid===pid&&n.threadId===0))incomplete('Node 钩子未加载：pid '+pid);
 for(const [key,node]of nodes){if(!node.ended||!loaders.has(key))incomplete('Node/加载器未完整上报：'+key);}
 for(const child of children){if(!child.inherited)incomplete('派生 Node 未继承依赖钩子');if(child.childPid&&!nodes.has(child.childPid+':0'))incomplete('派生 Node 缺少上报：pid '+child.childPid);}
 const anonymous=children.filter(c=>!c.childPid);for(const pid of new Set(anonymous.map(c=>c.pid)))if(anonymous.filter(c=>c.pid===pid).length>[...nodes.values()].filter(n=>n.ppid===pid).length)incomplete('同步派生 Node 上报数量不足');
 for(const source of sources.values())if(!source.ended)incomplete(source.kind+' 未完成上报');
 for(const [key,kinds]of expected)for(const kind of kinds)if(!ready.has(key+':'+kind)&&!(kind==='vite'&&[...sources.values()].some(s=>scope(s)===key&&s.kind===kind&&s.ended)))incomplete(kind+' 已加载但没有完整采集入口');
 if(!nodes.size||!files.size||entry&&![...files].some(path=>pathIdentity(path)===pathIdentity(entry)))incomplete('运行时依赖为空或缺少测试入口');
 const unique=[...new Set(reasons)].sort();return {mode:unique.length?'conservative':'runtime',files:[...files].sort(),fileAccess:Object.fromEntries([...fileAccess].sort(([a],[b])=>a.localeCompare(b)).map(([path,row])=>[path,{sources:[...row.sources].sort(),access:row.access}])),directories:[...directories].sort(),directoryNames:[...directoryNames].sort(),fixtureInputs:{files:[...fixtureReads].sort(),directories:[...fixtureDirectories].sort(),stats:[...fixtureStats].filter(path=>!fixtureWrites.has(path)).sort(),outputs:[...fixtureWrites].filter(path=>!fixtureReads.has(path)).sort()},fixtureCollection:{complete:!fixtureReasons.length,reasons:[...new Set(fixtureReasons)].sort()},reasons:unique,processCount:new Set([...nodes.values()].map(n=>n.pid)).size,systemProbes:[...systemProbes],sources:[...sources.values()].map(({kind,complete,inputs,modules})=>({kind,complete,...(inputs!==undefined?{inputs}:{}),...(modules!==undefined?{modules}:{})}))};
}
