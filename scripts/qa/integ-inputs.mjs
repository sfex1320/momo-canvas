/** 结果相关的输入边界、依赖与指纹核心；外围展示和存储独立。 */
import {readdir,readFile,stat,lstat} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import ts from 'typescript';
import {createDependencyHasher} from './compiled-fingerprint.mjs';
import {serialModules,parallelModules,sharedServers,fixtureExcludes,producerOutputs,historicalFailures,continuousKnownFailures,policyVersion,classifyExit,classifyContinuous,runWithTimingRetry} from './p13-integ-policy.mjs';
import {dependencySchemaVersion} from './deps-hook.mjs';
import {fingerprintParts,packFingerprintParts,expandFingerprintParts,explainFingerprint} from './cache-fingerprint.mjs';
import {testFile,classifyOutsideFailure} from './p18-integ-discovery.mjs';
const runnerFile=fileURLToPath(new URL('../run-p13-integ.mjs',import.meta.url));
const hookFile=fileURLToPath(new URL('./deps-hook.mjs',import.meta.url)),hookURL=pathToFileURL(hookFile).href;
const typeLoaderFile=fileURLToPath(new URL('../ts-resolve.mjs',import.meta.url)),typeHookFile=fileURLToPath(new URL('../ts-resolve-hook.mjs',import.meta.url));
const continuousProtocolFile=fileURLToPath(new URL('./continuous-gradient-shards.mjs',import.meta.url));
const driverCoreFiles=['integ-inputs.mjs','integ-execution.mjs','integ-execution-policy.mjs','deps-hook.mjs','compiled-fingerprint.mjs','shard.mjs','p18-integ-discovery.mjs'].map(name=>fileURLToPath(new URL('./'+name,import.meta.url)));
const slash=value=>value.replaceAll('\\','/'),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const within=(root,path)=>{const rel=relative(root,path);return rel!=='..'&&!rel.startsWith('..'+(process.platform==='win32'?'\\':'/'))&&!isAbsolute(rel);};
function local(root,value,name){const path=resolve(root,value);if(!/^G:[\\/]/i.test(path)||!within(root,path))throw Error(name+' 必须位于当前 G 盘工作区');return path;}
const testDir=(plan,name)=>join(plan.cache,name.replaceAll('#','-').replaceAll('/','__').replace(/\.(?:mjs|ts)\b/,''));
const sort=values=>[...new Set(values)].sort();
const jsonFile=path=>readFile(path,'utf8').then(JSON.parse).catch(()=>undefined);
async function walk(root,dir,{skip=[]}={}){
 // 元数据读取限流并行，结果仍按原来的排序、深度优先顺序拼接。
 let active=0;const waiting=[];
 async function io(read){
  if(active>=16)await new Promise(done=>waiting.push(done));else active++;
  try{return await read();}finally{const next=waiting.shift();if(next)next();else active--;}
 }
 async function visit(path){
  if(skip.some(s=>path===s||within(s,path)))return [];
  const info=await io(()=>lstat(path)).catch(()=>undefined);if(!info)return [];
  // 不跟随链接点读取其他工作区；链接变化本身仍进入清单。
  if(info.isDirectory()&&!info.isSymbolicLink()){
   const entries=(await io(()=>readdir(path))).sort(),rows=new Array(entries.length);let next=0;
   await Promise.all(Array.from({length:Math.min(16,entries.length)},async()=>{while(next<entries.length){const index=next++;rows[index]=await visit(join(path,entries[index]));}}));
   return rows.flat();
  }
  return [{path:slash(relative(root,path)),size:info.size,mtimeMs:info.mtimeMs,link:info.isSymbolicLink()}];
 }
 return visit(resolve(root,dir));
}
const sourceFiles=async(root,dir)=>(await walk(root,dir)).map(r=>r.path);
function property(object,name){return object&&ts.isObjectLiteralExpression(object)?object.properties.find(p=>ts.isPropertyAssignment(p)&&p.name.getText().replaceAll(/["']/g,'')===name)?.initializer:undefined;}
function moduleInfo(text,file){
 const ast=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),constants=new Map(),imports=[],roots=new Set(),reasons=[],requireNames=new Set(['require']);
 const collect=node=>{if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&node.initializer){if(constants.has(node.name.text))constants.set(node.name.text,null);else constants.set(node.name.text,node.initializer);if(ts.isCallExpression(node.initializer)&&node.initializer.expression.getText(ast)==='createRequire')requireNames.add(node.name.text);}ts.forEachChild(node,collect);};collect(ast);
 function literal(node,seen=new Set()){
  if(!node)return undefined;if(ts.isStringLiteralLike(node))return node.text;
  if(ts.isIdentifier(node)&&!seen.has(node.text)){seen.add(node.text);return literal(constants.get(node.text),seen);}
  if(ts.isParenthesizedExpression(node))return literal(node.expression,seen);
  if(ts.isBinaryExpression(node)&&node.operatorToken.kind===ts.SyntaxKind.PlusToken){const a=literal(node.left,new Set(seen)),b=literal(node.right,new Set(seen));if(a!==undefined&&b!==undefined)return a+b;}
 }
 function sourcePath(value){if(typeof value==='string'&&/^(?:\.\/|\/)?src\//.test(value))roots.add(value.replace(/^(?:\.\/|\/)/,''));}
 function embedded(value){if(value!==undefined){sourcePath(value);for(const entry of ts.preProcessFile(value,true,true).importedFiles)sourcePath(entry.fileName);}}
 const visit=node=>{
  if((ts.isImportDeclaration(node)||ts.isExportDeclaration(node))&&node.moduleSpecifier&&ts.isStringLiteralLike(node.moduleSpecifier))imports.push(node.moduleSpecifier.text);
  if(ts.isStringLiteralLike(node))embedded(node.text);
  if(ts.isTemplateExpression(node)&&/\bsrc\//.test(node.getText(ast)))reasons.push('动态 src 路径');
  if(ts.isCallExpression(node)){
   const name=ts.isIdentifier(node.expression)?node.expression.text:ts.isPropertyAccessExpression(node.expression)?node.expression.name.text:'';
   if(requireNames.has(name)){const value=literal(node.arguments[0]);if(value===undefined)reasons.push('动态 require');else if(value.startsWith('.'))imports.push(value);}
   if(node.expression.kind===ts.SyntaxKind.ImportKeyword){
    const value=literal(node.arguments[0]);if(value?.startsWith('.')){imports.push(value);reasons.push('动态模块加载');}
    else if(!(node.getText(ast).includes('outputFiles')&&/data:text\/javascript/.test(node.getText(ast))))reasons.push('无法静态确定动态模块');
   }
   if(['build','buildSync'].includes(name)){
    const options=node.arguments[0],entries=property(options,'entryPoints'),input=property(options,'stdin');
    if(property(options,'plugins'))reasons.push('自定义打包插件');
    if(['alias','inject','resolveExtensions','tsconfig','tsconfigRaw','conditions','mainFields'].some(key=>property(options,key)))reasons.push('自定义模块解析');
    if(entries&&ts.isArrayLiteralExpression(entries)){for(const entry of entries.elements){const value=literal(entry);if(value===undefined)reasons.push('动态打包入口');else sourcePath(value);}}
    else if(entries)reasons.push('动态入口列表');
    if(input){const value=literal(property(input,'contents'));if(value===undefined)reasons.push('动态 stdin 内容');else embedded(value);}
    if(!entries&&!input)reasons.push('无法确定打包参数');
   }
   if(['readFile','readFileSync'].includes(name)&&node.arguments[0]){
    const value=literal(node.arguments[0]);if(value===undefined)reasons.push('动态文件读取');else if(value.startsWith('scripts/'))imports.push('/'+value);
   }
  }
  ts.forEachChild(node,visit);
 };visit(ast);
 if(/import\.meta\.glob|\beval\s*\(|new\s+Function\s*\(/.test(text))reasons.push('运行时加载代码');
 return {imports,roots:[...roots],reasons:sort(reasons)};
}
async function resolveModule(root,importer,specifier,{resolveSources=true}={}){
 if(!specifier.startsWith('.')&&!specifier.startsWith('/'))return undefined;
 const base=specifier.startsWith('/')?resolve(root,'.'+specifier):resolve(dirname(resolve(root,importer)),specifier);if(!within(root,base))return undefined;
 if(!resolveSources&&slash(relative(root,base)).startsWith('src/'))return slash(relative(root,base));
 for(const file of [base,...['.mjs','.js','.ts','.tsx','.json','/index.mjs','/index.ts'].map(e=>base+e)])if((await stat(file).catch(()=>undefined))?.isFile())return slash(relative(root,file));
}
async function scriptClosure(root,name,{resolveSources=true}={}){
 const files=new Set(),roots=new Set(),reasons=[],modules=new Map();
 async function visit(file){
  if(files.has(file))return;files.add(file);const text=await readFile(resolve(root,file),'utf8').catch(()=>undefined);
  if(text===undefined){reasons.push('脚本或静态辅助文件缺失：'+file);return;}
  const info=moduleInfo(text,file);modules.set(file,text);info.roots.forEach(p=>roots.add(p));reasons.push(...info.reasons);
  for(const entry of info.imports){const target=await resolveModule(root,file,entry,{resolveSources});if(target?.startsWith('scripts/'))await visit(target);else if(target?.startsWith('src/'))roots.add(target);else if(entry.startsWith('.')||entry.startsWith('/'))reasons.push('未解析本地模块：'+entry);}
 }
 await visit(testFile(name));return {files:[...files],roots:[...roots],reasons:sort(reasons),modules};
}
function auditResources(script,closure,group,option){
 const reasons=[];let browser=sharedServers.has(script),native=group!=='offline';
 for(const [file,text]of closure.modules){
  if(['scripts/qa/deps-hook.mjs','scripts/qa/p13-integ-policy.mjs'].includes(file))continue; // 采集器和策略说明中的工具名不代表实际资源占用；依赖指纹照常包含。
  browser ||= /playwright|puppeteer|selenium|chromium|createServer|browserQA|browserHarness|realHarness|runtimeQA/.test(text);
  native ||= option.nativeResources!==false&&/\b(?:cargo|rustc)\b|spawn[^\n]*python|execFile[^\n]*python/.test(text);
  if(serialModules[file])reasons.push(serialModules[file]);
  if(parallelModules[file])continue;
  for(const line of text.split(/\r?\n/)){
   if(/(?:writeFile|appendFile|mkdir|copyFile|rm)\([^\n]*['"](?:docs\/qa|work\/)/.test(line)&&!/process\.env\.(?:MOMO_QA_|VECTOR_)/.test(line))reasons.push(file+'：固定输出路径');
   if(/(?:const|let)\s+\w*(?:cache|out|dir)\w*\s*=\s*(?:(?:path\.)?resolve\()?['"](?:docs\/qa|work\/)/i.test(line)&&!/process\.env\.(?:MOMO_QA_|VECTOR_)/.test(line))reasons.push(file+'：固定缓存/证据目录');
   if(/(?:\.listen|port:)\s*\(?\s*\d{4,5}/.test(line)&&!/MOMO_QA_PORT|QA_PORT/.test(line))reasons.push(file+'：固定端口');
  }
 }
 const timing=/perf|benchmark|bench|vspeed-timings|redraw-budget/.test(script);
 if(timing)reasons.push('计时/性能测量独占');if(native)reasons.push('真实环境或原生编译独占');
 return {lane:reasons.length?'serial':browser?'browser':'cpu',audit:sort(reasons),timing,browser};
}
const ignoredEnvironment=new Set(['MOMO_QA_DURATIONS_FILE','MOMO_QA_QUICK_SECONDS','MOMO_QA_BUNDLE_CHECK','MOMO_QA_RUN_LABEL','MOMO_QA_JOBS','MOMO_QA_BROWSER_JOBS','MOMO_QA_SPEED','MOMO_QA_SHARD_INDEX','MOMO_QA_SHARD_COUNT','MOMO_QA_PORT','MOMO_QA_PORT_END','MOMO_QA_NO_CACHE','MOMO_QA_CACHE','MOMO_QA_EVIDENCE','MOMO_QA_OUT','MOMO_QA_DIST','MOMO_QA_RESULTS_CACHE','MOMO_QA_DEPS_OUT','MOMO_QA_URL','QA_URL','QA_PORT']);
function behaviorEnvironment(env){return Object.fromEntries(Object.entries(env).filter(([key])=>/^(?:MOMO_|P13_|VECTOR_|QA_|NODE_|VITE_|ESBUILD_|PYTHON|OMP_|MKL_|RAYON_|PATH$|PATHEXT$|COMSPEC$|(?:HTTP|HTTPS|ALL|NO)_PROXY$|CI$|TZ$|LANG$|LC_|CARGO_|RUST|ORT_)/i.test(key)&&!ignoredEnvironment.has(key.toUpperCase())&&!/^MOMO_QA_DEPS_/i.test(key)).sort(([a],[b])=>a.localeCompare(b)).map(([key,value])=>[key,hash(value)]));}
async function fixtureManifest(plan,roots){
 const files=[],missing=[];
 for(const dir of roots){const path=local(plan.root,dir,'夹具路径');if(!await stat(path).catch(()=>undefined))missing.push(dir);else files.push(...await walk(plan.root,dir,{skip:[plan.evidence,plan.cache,dirname(plan.resultsFile),...fixtureExcludes.map(p=>resolve(plan.root,p))]}));}
 return {roots,excluded:fixtureExcludes,missing,files:[...new Map(files.map(r=>[r.path,r])).values()].sort((a,b)=>a.path.localeCompare(b.path))};
}
const inputSnapshots=new WeakMap();
const compilationTotals=new WeakMap();
const productionSnapshots=new WeakMap();
async function productionManifest(plan){
 if(!productionSnapshots.has(plan))productionSnapshots.set(plan,(async()=>{
  const rows=[];for(const file of (await walk(plan.root,plan.dist)))rows.push([file.path,await readFile(resolve(plan.root,file.path)).then(hash,()=>null)]);
  rows.push(['bundle-report',await readFile(join(plan.cache,'production-bundle.json')).then(hash,()=>null)]);return rows;
 })());return productionSnapshots.get(plan);
}
const conservativeSnapshots=new WeakMap();
async function conservativeFiles(plan){if(!conservativeSnapshots.has(plan))conservativeSnapshots.set(plan,Promise.all(['src','scripts','integrations','skills','public'].map(dir=>sourceFiles(plan.root,dir))).then(rows=>sort(rows.flat())));return conservativeSnapshots.get(plan);}
async function updateInputs(plan,test,files,mode,reasons=[],directories=[],fixtureInputs,fileAccess={},directoryNames=[],fixtureCollection){
 const enumerated=[],access={...fileAccess};
 for(const directory of directories)for(const entry of await readdir(resolve(plan.root,directory),{withFileTypes:true}).catch(()=>[]))if(!entry.isDirectory()){
  const path=slash(join(directory,entry.name));enumerated.push(path);access[path]={sources:sort([...(access[path]?.sources??[]),'fs-directory']),access:'data'};
 }
 test.inputs.fileAccess=access;
 const injected=new Set(['scripts/run-p13-integ.mjs','scripts/qa/p13-integ-policy.mjs','scripts/qa/p18-integ-outside.json','scripts/qa/deps-hook.mjs','scripts/qa/shard.mjs','scripts/qa/cache-fingerprint.mjs','scripts/qa/compiled-fingerprint.mjs','scripts/qa/results-cache.mjs','scripts/qa/p18-integ-discovery.mjs']);
 // 旧记录把固定驱动项也塞进 files；只有无实际访问来源且不在静态闭包的注入项才可剔除。
 const actual=mode==='runtime'?files.filter(path=>!injected.has(path)||test.inputs.staticScripts?.includes(path)||access[path]?.sources?.length):files;
 test.inputs.files=sort([...test.inputs.fixedFiles,...actual,...enumerated]);test.inputs.mode=mode;test.inputs.reasons=sort(reasons);test.inputs.directories=sort(directories);test.inputs.directoryNames=sort(directoryNames);test.inputs.fixtureCollection=fixtureCollection;
 test.inputs.fixtureInputs=(mode==='runtime'||fixtureCollection?.complete===true)&&!test.inputs.fixturesDeclared?fixtureInputs:undefined;
 const set=hash(JSON.stringify(test.inputs.files));test.inputs.fileSet=set;plan.inputSets[set]=test.inputs.files;
}
function reusableDependencies(row){
 if(!row)return undefined;
 const deps=row?.runtimeDependencies;
 const safeFixturePath=path=>typeof path==='string'&&!!path&&!isAbsolute(path)&&!/^\w:/.test(path)&&!path.includes('\\')&&!path.split('/').includes('..');
 if(deps?.directoryNames!==undefined&&(!Array.isArray(deps.directoryNames)||!deps.directoryNames.every(path=>safeFixturePath(path)&&['src','scripts','integrations','skills','public'].some(root=>path===root||path.startsWith(root+'/')))))return undefined;
 if(deps?.fixtureCollection!==undefined&&(!deps.fixtureCollection||typeof deps.fixtureCollection.complete!=='boolean'||!Array.isArray(deps.fixtureCollection.reasons)||!deps.fixtureCollection.reasons.every(reason=>typeof reason==='string')))return undefined;
 if(deps?.fixtureInputs&&['files','directories','stats','outputs'].some(key=>deps.fixtureInputs[key]!==undefined&&(!Array.isArray(deps.fixtureInputs[key])||!deps.fixtureInputs[key].every(safeFixturePath))))return undefined;
 return row?.cacheable!==false&&['passed','expected-failure'].includes(row.status)&&!row.timedOut&&!row.notRun&&deps?.schemaVersion===dependencySchemaVersion&&['runtime','conservative'].includes(deps.mode)&&Array.isArray(deps.files)&&deps.files.length&&deps.files.every(f=>typeof f.path==='string'&&!isAbsolute(f.path)&&!f.path.includes('\\')&&!f.path.split('/').includes('..')&&(f.sha256===null||/^[a-f0-9]{64}$/.test(f.sha256))&&['compiled','raw'].includes(f.hashKind)&&typeof f.hashReason==='string'&&['module','data'].includes(f.access)&&Array.isArray(f.sources)&&f.sources.every(s=>typeof s==='string'))&&Array.isArray(deps.directories)&&deps.directories.every(d=>typeof d==='string'&&['src','scripts','integrations','skills','public'].some(root=>d===root||d.startsWith(root+'/'))&&!d.split('/').includes('..'))?deps:undefined;
}
/** 类型检查与观察函数文本/调用位置的测试保留原始源码，注释不参与此策略识别。 */
function rawSourceReason(closure){
 let reason;
 for(const [file,text]of closure.modules){
  if(!/\.(?:[cm]?js|[cm]?ts|tsx|jsx)$/.test(file)||file==='scripts/run-p13-integ.mjs'||file.startsWith('scripts/qa/'))continue;
  const ast=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);
  const visit=node=>{
   if(ts.isCallExpression(node)){
    const name=ts.isIdentifier(node.expression)?node.expression.text:ts.isPropertyAccessExpression(node.expression)?node.expression.name.text:'';
    if(['createProgram','createIncrementalProgram','createWatchProgram','getPreEmitDiagnostics','getSemanticDiagnostics','getSyntacticDiagnostics'].includes(name))reason??='测试调用 TypeScript 类型检查';
    if(name==='toString'&&!node.arguments.length)reason??='测试可能观察函数源码文本';
   }
   if(ts.isStringLiteralLike(node)&&(/^(?:tsc(?:\.cmd)?|(?:.*[\\/])typescript[\\/]bin[\\/]tsc)$/.test(node.text)||/(?:^|\s)(?:npm\s+run|pnpm|yarn|vite)\s+(?:build|typecheck)(?:\s|$)|(?:^|\s)tsc\s+--/.test(node.text)))reason??='测试运行类型检查或构建命令';
   if(ts.isPropertyAccessExpression(node)&&node.name.text==='stack'&&ts.isNewExpression(node.expression))reason??='测试观察调用栈位置';
   ts.forEachChild(node,visit);
  };visit(ast);
 }
 return reason;
}
const hashCounts=files=>files.reduce((all,file)=>{all[file.hashKind]=(all[file.hashKind]??0)+1;return all;},{compiled:0,raw:0});
function inputMemo(plan){
 if(!inputSnapshots.has(plan)){
  const hasher=createDependencyHasher({root:plan.root});
  inputSnapshots.set(plan,{hasher,rawFiles:new Map(),fileSets:new Map(),fixtures:new Map(),fixtureHashes:new WeakMap()});
  refreshCompilation(plan);
 }
 return inputSnapshots.get(plan);
}
function refreshCompilation(plan){
 const previous=compilationTotals.get(plan)??{},stats=inputSnapshots.get(plan)?.hasher.stats??{};
 plan.compilation={...plan.compilation,...Object.fromEntries(Object.entries(stats).map(([key,value])=>[key,value+(previous[key]??0)]))};
 return plan.compilation;
}
async function flushCompiled(plan){const memo=inputSnapshots.get(plan);if(memo){const result=await memo.hasher.flush();refreshCompilation(plan);if(result.error)plan.compilation.cacheWriteError=result.error;}}
async function fingerprint(plan,test,{dependencyResults=[]}={}){
 const memo=inputMemo(plan),digest=path=>{if(within(plan.root,resolve(plan.root,path)))return memo.hasher.raw(path);if(!memo.rawFiles.has(path))memo.rawFiles.set(path,readFile(path).then(hash,()=>null));return memo.rawFiles.get(path);};
 const mode=test.inputs.mode??'conservative';
 // 相同路径按访问策略区分；不能把其他测试的 compiled 结果复用于显式读取源码的测试。
 const fileKey=JSON.stringify(mode==='conservative'?[mode,test.inputs.files]:[mode,test.inputs.files,test.inputs.fixedFiles,test.inputs.fileAccess,test.inputs.forceRawReason,test.inputs.directories]);
 if(!memo.fileSets.has(fileKey))memo.fileSets.set(fileKey,(async()=>{
  const fixed=new Set(test.inputs.fixedFiles??[]),rows=[];
  // 保留 realpath 和链接边界检查，以有界并发摊平文件读取等待；Promise.all 保持原输入顺序。
  const batchSize=16;
  for(let offset=0;offset<test.inputs.files.length;offset+=batchSize){
   const batch=test.inputs.files.slice(offset,offset+batchSize);
   rows.push(...await Promise.all(batch.map(path=>memo.hasher.digest(path,{mode,access:test.inputs.fileAccess?.[path],forceRawReason:test.inputs.forceRawReason??(fixed.has(path)?'测试入口、驱动或配置固定使用原始哈希':undefined),enumerated:(test.inputs.directories??[]).some(dir=>path===dir||path.startsWith(dir+'/'))}))));
  }
  return rows;
 })());
 const fileRows=await memo.fileSets.get(fileKey),files=fileRows.map(({path,sha256})=>[path,sha256]);
 test.hashCounts=hashCounts(fileRows);
 const directories=[];for(const path of sort([...(test.inputs.directories??[]),...(test.inputs.directoryNames??[])]))directories.push([path,await readdir(resolve(plan.root,path),{withFileTypes:true}).then(entries=>hash(JSON.stringify(entries.map(e=>[e.name,e.isDirectory(),e.isSymbolicLink()]).sort((a,b)=>a[0].localeCompare(b[0])))),()=>null)]);
 const key=JSON.stringify([test.inputs.fixtureRoots,test.inputs.fixtureInputs]);
 if(!memo.fixtures.has(key))memo.fixtures.set(key,(async()=>{
  if(!test.inputs.fixtureInputs)return fixtureManifest(plan,test.inputs.fixtureRoots);
  const {files:paths=[],directories:dirs=[],stats=[],outputs=[]}=test.inputs.fixtureInputs,files=[];
  for(const path of paths)files.push({path,sha256:await digest(resolve(plan.root,path))});
  for(const path of dirs){const entries=await readdir(resolve(plan.root,path),{withFileTypes:true}).then(rows=>rows.filter(e=>!outputs.includes(slash(join(path,e.name)))).map(e=>[e.name,e.isDirectory(),e.isSymbolicLink()]).sort((a,b)=>a[0].localeCompare(b[0])),()=>null);files.push({path,sha256:hash(JSON.stringify(entries)),directory:true});}
  for(const path of stats){const info=await stat(resolve(plan.root,path)).then(s=>[s.isFile(),s.isDirectory(),s.size,s.mtimeMs,s.mode],()=>null);files.push({path,sha256:hash(JSON.stringify(info)),metadata:true});}
  return {roots:test.inputs.fixtureRoots,excluded:[],missing:[],files:files.sort((a,b)=>a.path.localeCompare(b.path)),mode:'runtime'};
 })());const fixtures=await memo.fixtures.get(key);
 if(!memo.fixtureHashes.has(fixtures))memo.fixtureHashes.set(fixtures,hash(JSON.stringify(fixtures)));
 const data={fingerprintSchema:2,version:policyVersion,dependencySchemaVersion,files,directories,fixtures,node:process.version,platform:process.platform,arch:process.arch,environment:plan.environment,locations:[plan.cache,plan.evidence,plan.dist],driverCore:await Promise.all(driverCoreFiles.map(async file=>[file.split(/[\\/]/).pop(),await digest(file)])),policyLogic:{exit:hash(classifyExit.toString()),timing:hash(runWithTimingRetry.toString()),outside:hash(classifyOutsideFailure.toString()),...(test.baseScript==='test-vector-continuous-gradient-real.mjs'?{continuous:hash(classifyContinuous.toString())}:{})},typeLoader:test.script.endsWith('.test.ts')?[await digest(typeLoaderFile),await digest(typeHookFile)]:undefined,hashPolicy:{mode,forceRawReason:test.inputs.forceRawReason,kinds:hash(JSON.stringify(fileRows.map(f=>[f.path,f.hashKind])))},production:test.requiresDist?await productionManifest(plan):undefined,continuousProtocol:test.baseScript==='test-vector-continuous-gradient-real.mjs'?await digest(continuousProtocolFile):undefined,execution:{script:test.script,shard:test.shard,expectedCases:test.expectedCases,expectedFailure:test.expectedFailure,historicalFailure:historicalFailures[test.baseScript],...(test.baseScript==='test-vector-continuous-gradient-real.mjs'?{continuousKnownFailures}:{}),group:test.group,timeoutMs:test.timeoutMs,timingSensitive:test.timingSensitive,exclusive:test.exclusive,lane:test.lane,concurrency:plan.concurrency,dependencies:test.dependencies,redirects:test.redirects,smoke:test.smoke,alwaysRun:test.alwaysRun,isolateEvidence:test.isolateEvidence,sharedServer:sharedServers.has(test.baseScript),producer:producerOutputs[test.baseScript],requiresDist:test.requiresDist,baseline:plan.baseline},dependencyResults};
 return {fingerprint:hash(JSON.stringify(data)),fingerprintParts:packFingerprintParts(fingerprintParts(data),plan.fingerprintEvidence??={}),fixtures,fixtureSet:memo.fixtureHashes.get(fixtures),files:fileRows};
}
async function artifacts(plan,test){
 const producer=producerOutputs[test.script];if(!producer)return undefined;
 const path=producer.test?join(testDir(plan,producer.test),producer.path):join(plan.cache,producer.cache),files=(await walk(plan.root,path)).filter(r=>!r.path.endsWith('.log'));
 return {path:slash(relative(plan.root,path)),files,digest:hash(JSON.stringify(files))};
}
async function cacheDecision(plan,test,previous,inputs,{notRun}={}){
 const reasons=[];
 if(notRun)reasons.push(notRun);
 if(plan.noCache)reasons.push('已禁用缓存');
 if(test.alwaysRun)reasons.push(test.expectedFailure?'预期失败登记每轮复核':'链路冒烟、计时或显式策略每次必跑');
 if(!reusableDependencies(previous))reasons.push('没有可复用的成功记录或依赖报告不完整');
 const beforeFiles=new Map((previous?.runtimeDependencies?.files??[]).map(f=>[f.path,f]));
 const unchangedCompiled=inputs.files.filter(f=>f.hashKind==='compiled'&&beforeFiles.get(f.path)?.hashKind==='compiled'&&beforeFiles.get(f.path)?.rawSha256!==f.rawSha256&&beforeFiles.get(f.path)?.sha256===f.sha256).map(({path})=>({path,hashKind:'compiled',reason:'原始内容变了，但编译后不变 → 命中'}));
 const changes=previous?.fingerprint===inputs.fingerprint?[]:explainFingerprint(expandFingerprintParts(previous?.fingerprintParts,plan.fingerprintEvidence??{}),expandFingerprintParts(inputs.fingerprintParts,plan.fingerprintEvidence??{}));
 const currentFiles=new Map(inputs.files.map(f=>[f.path,f]));
 for(const change of changes)if(change.component==='files')for(const file of change.files??[]){const current=currentFiles.get(file.path);if(current){file.hashKind=current.hashKind;file.reason=current.hashKind==='compiled'?'编译后变了 → 重跑':'原始内容变了 → 重跑（'+current.hashReason+'）';}}
 if(previous?.fingerprint!==inputs.fingerprint)reasons.push('输入指纹变化');
 if(!previous?.log||!within(plan.root,resolve(plan.root,previous.log))||!await stat(resolve(plan.root,previous.log)).catch(()=>undefined))reasons.push('原日志不存在或不在工作区');
 const dir=testDir(plan,test.script),caseDir=previous?.outputDir&&within(plan.root,resolve(plan.root,previous.outputDir))?resolve(plan.root,previous.outputDir):dir,caseHash=await readFile(join(caseDir,'case-results.json')).then(hash,()=>undefined);
 if(!(previous?.caseResultsSha256?previous.caseResultsSha256===caseHash:!test.shard&&!caseHash))reasons.push('用例报告缺失或变化');
 if(test.shard&&test.baseScript==='test-vector-continuous-gradient-real.mjs'&&previous?.continuousResultSha256!==await readFile(join(dir,'after-real-results.json')).then(hash,()=>undefined))reasons.push('完整渐变报告缺失或变化');
 const output=await artifacts(plan,test);if(output&&(!output.files.length||previous?.artifacts?.digest!==output.digest))reasons.push('生产者产物缺失或变化');
 return {hit:!reasons.length,reasons,changes,...(unchangedCompiled.length?{unchangedCompiled}:{}),hashCounts:hashCounts(inputs.files)};
}

export {slash,hash,within,local,testDir,sort,jsonFile,walk,sourceFiles,scriptClosure,auditResources,behaviorEnvironment,conservativeFiles,updateInputs,reusableDependencies,rawSourceReason,hashCounts,inputSnapshots,compilationTotals,productionSnapshots,refreshCompilation,flushCompiled,fingerprint,artifacts,cacheDecision,runnerFile,hookURL,typeLoaderFile,typeHookFile,driverCoreFiles};
