/** P13/P14 回归：运行时依赖指纹、保守回退、受限并行与严格失败分类。 */
import {readdir,mkdir,readFile,writeFile,stat,lstat,rename,unlink} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {spawn,execFileSync} from 'node:child_process';
import {resolve,join,relative,isAbsolute,dirname} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {randomUUID} from 'node:crypto';
import {cpus} from 'node:os';
import ts from 'typescript';
import {dependencies,historicalFailures,continuousKnownFailures,expectedCaseFailures,nativeGroups,classifyExit,classifyContinuous,testExecutionPolicy,runWithTimingRetry,policyVersion,fixtureRoots as knownFixtureRoots,fixtureExcludes,sharedServers,smokeTests,serialModules,parallelModules,testOverrides,producerOutputs} from './qa/p13-integ-policy.mjs';
import {readDependencyReport,dependencySchemaVersion} from './qa/deps-hook.mjs';
import {classifyContinuousShard,mergeContinuousShards} from './qa/continuous-gradient-shards.mjs';
import {fingerprintParts,explainFingerprint,packFingerprintParts,expandFingerprintParts} from './qa/cache-fingerprint.mjs';
import {checkBundleProbes} from './qa/bundle-check.mjs';
import {discoverTests,readOutsideRegistry,registryPath,legacyTest,testFile,testFamily,classifyOutsideFailure,productionTests} from './qa/p18-integ-discovery.mjs';

const runnerFile=fileURLToPath(import.meta.url),policyFile=fileURLToPath(new URL('./qa/p13-integ-policy.mjs',import.meta.url));
const hookFile=fileURLToPath(new URL('./qa/deps-hook.mjs',import.meta.url)),hookURL=pathToFileURL(hookFile).href;
const discoveryFile=fileURLToPath(new URL('./qa/p18-integ-discovery.mjs',import.meta.url));
const typeLoaderFile=fileURLToPath(new URL('./ts-resolve.mjs',import.meta.url)),typeHookFile=fileURLToPath(new URL('./ts-resolve-hook.mjs',import.meta.url));
const shardFile=fileURLToPath(new URL('./qa/shard.mjs',import.meta.url));
const continuousProtocolFile=fileURLToPath(new URL('./qa/continuous-gradient-shards.mjs',import.meta.url));
const fingerprintFile=fileURLToPath(new URL('./qa/cache-fingerprint.mjs',import.meta.url));
const slash=value=>value.replaceAll('\\','/'),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const within=(root,path)=>{const rel=relative(root,path);return rel!=='..'&&!rel.startsWith('..'+(process.platform==='win32'?'\\':'/'))&&!isAbsolute(rel);};
function local(root,value,name){const path=resolve(root,value);if(!/^G:[\\/]/i.test(path)||!within(root,path))throw Error(name+' 必须位于当前 G 盘工作区');return path;}
const testDir=(plan,name)=>join(plan.cache,name.replaceAll('#','-').replaceAll('/','__').replace(/\.(?:mjs|ts)\b/,''));
const sort=values=>[...new Set(values)].sort();
const jsonFile=path=>readFile(path,'utf8').then(JSON.parse).catch(()=>undefined);
const cacheChangeLimit=20,resultsCacheMaxCharacters=200_000_000;
/** 只缩小说明；命中判断与实时 explain 使用的分项证据仍完整保留。 */
function summarizeCacheDecision(decision){
 if(!decision)return decision;
 return {...decision,changes:decision.changes?.map(change=>{
  if(!Array.isArray(change.files))return change;
  const counts=change.truncated&&change.counts?change.counts:change.files.reduce((all,file)=>{all[file.change]=(all[file.change]??0)+1;return all;},{});
  const fileCount=change.truncated&&Number.isSafeInteger(change.fileCount)?change.fileCount:change.files.length;
  return {...change,counts,fileCount,files:change.files.slice(0,cacheChangeLimit),truncated:fileCount>cacheChangeLimit};
 })};
}
function expandResultsCache(saved){
 if(saved?.schemaVersion!==2)return saved;
 const verified=new Map(),tests={};
 for(const [name,row]of Object.entries(saved.tests??{})){
  let deps=row.runtimeDependencies;
  if(deps?.filesRef){
   const {filesRef,...rest}=deps;
   if(!verified.has(filesRef)){
    const files=saved.dependencyFiles?.[filesRef];
    verified.set(filesRef,Array.isArray(files)&&hash(JSON.stringify(files))===filesRef?files:undefined);
   }
   // 缺失或损坏的引用不提供 files，沿用既有的保守回退规则。
   deps={...rest,files:verified.get(filesRef)};
  }
  tests[name]={...row,...(deps?{runtimeDependencies:deps}:{}),...(row.cacheDecision?{cacheDecision:summarizeCacheDecision(row.cacheDecision)}:{})};
 }
 return {...saved,tests};
}
/** 旧清单和新共享格式在内存中都恢复为同一份完整依赖。 */
export async function readResultsCache(path){return expandResultsCache(await jsonFile(path));}
/** 仅改变磁盘表示；不删减依赖、分项哈希或逐路径解释所需的证据。 */
export function compactResultsCache(value){
 const saved=expandResultsCache(value),dependencyFiles={},tests={},memo=new WeakMap(),references=new Set();
 for(const [name,row]of Object.entries(saved.tests??{})){
  let deps=row.runtimeDependencies;
  if(Array.isArray(deps?.files)){
   const {files,...rest}=deps;
   if(!memo.has(files))memo.set(files,hash(JSON.stringify(files)));
   const filesRef=memo.get(files);dependencyFiles[filesRef]??=files;deps={...rest,filesRef};
  }
  tests[name]={...row,...(deps?{runtimeDependencies:deps}:{})};
  for(const part of Object.values(row.fingerprintParts??{}))if(part.entriesRef)references.add(part.entriesRef);
 }
 return {...saved,tests,dependencyFiles,fingerprintEvidence:Object.fromEntries([...references].filter(key=>saved.fingerprintEvidence?.[key]).map(key=>[key,saved.fingerprintEvidence[key]]))};
}
/** 先数紧凑 JSON 的字符，遇到上限立即停止，不先构造整份超大字符串。 */
function checkCacheCharacters(value,limit){
 let length=0;
 function add(size){length+=size;if(length>limit)throw Object.assign(Error('估算至少 '+length+' 字符，超过安全上限 '+limit+' 字符'),{code:'MOMO_QA_CACHE_SIZE'});}
 function string(text){
  add(text.length+2);
  for(const match of text.matchAll(/["\\\u0000-\u001f\ud800-\udfff]/g)){
   const code=match[0].charCodeAt(0),index=match.index;
   if(code>=0xd800&&code<=0xdbff&&text.charCodeAt(index+1)>=0xdc00&&text.charCodeAt(index+1)<=0xdfff||code>=0xdc00&&code<=0xdfff&&text.charCodeAt(index-1)>=0xd800&&text.charCodeAt(index-1)<=0xdbff)continue;
   add(code===34||code===92||[8,9,10,12,13].includes(code)?1:5);
  }
 }
 function visit(item){
  if(typeof item==='string'){string(item);return;}
  if(item===null||typeof item!=='object'){add((JSON.stringify(item)??'null').length);return;}
  if(Array.isArray(item)){add(2+Math.max(0,item.length-1));for(const child of item)visit(child);return;}
  add(2);let count=0;
  for(const key of Object.keys(item))if(!['undefined','function','symbol'].includes(typeof item[key])){if(count++)add(1);string(key);add(1);visit(item[key]);}
 }
 visit(value);return length;
}
/** 缓存体积异常只停止这次缓存写入，旧文件及实际回归结果不受影响。 */
export async function writeResultsCache(path,value,{maxCharacters=resultsCacheMaxCharacters,onError=console.error}={}){
 try{
  const packed=compactResultsCache(value),characters=checkCacheCharacters(packed,maxCharacters);
  await writeJson(path,packed,{compact:true});return {written:true,characters};
 }catch(error){
  if(error.code!=='MOMO_QA_CACHE_SIZE'&&!(error instanceof RangeError))throw error;
  const message='回归结果缓存未写入：'+(error.code==='MOMO_QA_CACHE_SIZE'?error.message:'序列化超过安全上限（'+error.message+'）')+'；已保留旧缓存文件，回归结果仍正常输出 summary。';
  onError(message);return {written:false,error:message};
 }
}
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
async function resolveModule(root,importer,specifier){
 if(!specifier.startsWith('.')&&!specifier.startsWith('/'))return undefined;
 const base=specifier.startsWith('/')?resolve(root,'.'+specifier):resolve(dirname(resolve(root,importer)),specifier);if(!within(root,base))return undefined;
 for(const file of [base,...['.mjs','.js','.ts','.tsx','.json','/index.mjs','/index.ts'].map(e=>base+e)])if((await stat(file).catch(()=>undefined))?.isFile())return slash(relative(root,file));
}
async function scriptClosure(root,name){
 const files=new Set(),roots=new Set(),reasons=[],modules=new Map();
 async function visit(file){
  if(files.has(file))return;files.add(file);const text=await readFile(resolve(root,file),'utf8').catch(()=>undefined);
  if(text===undefined){reasons.push('脚本或静态辅助文件缺失：'+file);return;}
  const info=moduleInfo(text,file);modules.set(file,text);info.roots.forEach(p=>roots.add(p));reasons.push(...info.reasons);
  for(const entry of info.imports){const target=await resolveModule(root,file,entry);if(target?.startsWith('scripts/'))await visit(target);else if(target?.startsWith('src/'))roots.add(target);else if(entry.startsWith('.')||entry.startsWith('/'))reasons.push('未解析本地模块：'+entry);}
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
const productionSnapshots=new WeakMap();
async function productionManifest(plan){
 if(!productionSnapshots.has(plan))productionSnapshots.set(plan,(async()=>{
  const rows=[];for(const file of (await walk(plan.root,plan.dist)).filter(r=>/\.(?:js|css|html)$/.test(r.path)))rows.push([file.path,await readFile(resolve(plan.root,file.path)).then(hash,()=>null)]);
  rows.push(['bundle-report',await readFile(join(plan.cache,'production-bundle.json')).then(hash,()=>null)]);return rows;
 })());return productionSnapshots.get(plan);
}
const conservativeSnapshots=new WeakMap();
async function conservativeFiles(plan){if(!conservativeSnapshots.has(plan))conservativeSnapshots.set(plan,Promise.all(['src','scripts'].map(dir=>sourceFiles(plan.root,dir))).then(rows=>sort(rows.flat())));return conservativeSnapshots.get(plan);}
function updateInputs(plan,test,files,mode,reasons=[],directories=[],fixtureInputs){
 test.inputs.files=sort([...test.inputs.fixedFiles,...files]);test.inputs.mode=mode;test.inputs.reasons=sort(reasons);test.inputs.directories=sort(directories);
 test.inputs.fixtureInputs=mode==='runtime'&&!test.inputs.fixturesDeclared?fixtureInputs:undefined;
 const set=hash(JSON.stringify(test.inputs.files));test.inputs.fileSet=set;plan.inputSets[set]=test.inputs.files;
}
function reusableDependencies(row){
 if(!row)return undefined;
 const deps=row?.runtimeDependencies;
 const safeFixturePath=path=>typeof path==='string'&&!!path&&!isAbsolute(path)&&!/^\w:/.test(path)&&!path.includes('\\')&&!path.split('/').includes('..');
 if(deps?.fixtureInputs&&['files','directories','stats','outputs'].some(key=>deps.fixtureInputs[key]!==undefined&&(!Array.isArray(deps.fixtureInputs[key])||!deps.fixtureInputs[key].every(safeFixturePath))))return undefined;
 return row?.cacheable!==false&&['passed','expected-failure'].includes(row.status)&&!row.timedOut&&!row.notRun&&deps?.schemaVersion===dependencySchemaVersion&&['runtime','conservative'].includes(deps.mode)&&Array.isArray(deps.files)&&deps.files.length&&deps.files.every(f=>typeof f.path==='string'&&!isAbsolute(f.path)&&!f.path.includes('\\')&&!f.path.split('/').includes('..')&&(f.sha256===null||/^[a-f0-9]{64}$/.test(f.sha256)))&&Array.isArray(deps.directories)&&deps.directories.every(d=>typeof d==='string'&&(d==='src'||d==='scripts'||d.startsWith('src/')||d.startsWith('scripts/'))&&!d.split('/').includes('..'))?deps:undefined;
}
async function fingerprint(plan,test,{dependencyResults=[]}={}){
 if(!inputSnapshots.has(plan))inputSnapshots.set(plan,{files:new Map(),fileSets:new Map(),fixtures:new Map(),fixtureHashes:new WeakMap()});const memo=inputSnapshots.get(plan);
 const digest=path=>{if(!memo.files.has(path))memo.files.set(path,readFile(path).then(hash,()=>null));return memo.files.get(path);};
 // 文件内容已有快照；相同输入清单复用行数组，避免逐测试重复解析路径和等待同一批 Promise。
 const fileKey=JSON.stringify(test.inputs.files);
 if(!memo.fileSets.has(fileKey))memo.fileSets.set(fileKey,(async()=>{const rows=[];for(const path of test.inputs.files)rows.push([path,await digest(resolve(plan.root,path))]);return rows;})());
 const files=await memo.fileSets.get(fileKey);
 const directories=[];for(const path of test.inputs.directories??[])directories.push([path,await readdir(resolve(plan.root,path),{withFileTypes:true}).then(entries=>hash(JSON.stringify(entries.map(e=>[e.name,e.isDirectory(),e.isSymbolicLink()]).sort((a,b)=>a[0].localeCompare(b[0])))),()=>null)]);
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
 const data={version:policyVersion,dependencySchemaVersion,files,directories,fixtures,node:process.version,platform:process.platform,arch:process.arch,environment:plan.environment,locations:[plan.cache,plan.evidence,plan.dist],runner:await digest(runnerFile),policy:await digest(policyFile),hook:await digest(hookFile),discovery:await digest(discoveryFile),typeLoader:test.script.endsWith('.test.ts')?[await digest(typeLoaderFile),await digest(typeHookFile)]:undefined,shardHelper:await digest(shardFile),fingerprintHelper:await digest(fingerprintFile),production:test.requiresDist?await productionManifest(plan):undefined,continuousProtocol:test.baseScript==='test-vector-continuous-gradient-real.mjs'?await digest(continuousProtocolFile):undefined,execution:{script:test.script,shard:test.shard,expectedCases:test.expectedCases,expectedFailure:test.expectedFailure,outsideRegistry:plan.driverInputs?.outsideRegistry},dependencyResults};
 return {fingerprint:hash(JSON.stringify(data)),fingerprintParts:packFingerprintParts(fingerprintParts(data),plan.fingerprintEvidence??={}),fixtures,fixtureSet:memo.fixtureHashes.get(fixtures),files:files.map(([path,sha256])=>({path,sha256}))};
}
/** 清单与合成验收共用；不执行测试，也不执行测试模块的顶层代码。 */
export async function createPlan({root=process.cwd(),env=process.env,args=[],tests,overrides={},fixtureRoots=knownFixtureRoots,logicalCores=cpus().length,isolateEvidence=tests===undefined}={}){
 root=resolve(root);local(process.cwd(),root,'root');
 const defaultCache=resolve(root,'work/build-cache/p13-integ'),cache=local(root,env.MOMO_QA_CACHE??defaultCache,'MOMO_QA_CACHE'),evidence=local(root,env.MOMO_QA_EVIDENCE??cache,'MOMO_QA_EVIDENCE'),dist=local(root,env.MOMO_QA_DIST??join(cache,'dist'),'MOMO_QA_DIST');
 const registry=await readOutsideRegistry(root),names=tests??await discoverTests(root),only=args.filter(a=>!a.startsWith('--'));
 const families=sort(names.map(testFamily)),familyArgs=args.filter(a=>a.startsWith('--family=')),family=familyArgs[0]?.slice(9),outsideOnly=args.includes('--outside-only');
 if(familyArgs.length>1||familyArgs.length&&(!family||!families.includes(family)))throw Error('未知或重复家族：'+(family??'')+'；可用：'+families.join('、'));
 const excluded=Object.fromEntries(Object.entries(registry.exclusions).map(([name,row])=>[name,row.reason]));
 const inScope=name=>(!family||testFamily(name)===family)&&(!outsideOnly||!legacyTest(name));
 const available=names.filter(n=>!excluded[n]);
 let selected=available.filter(n=>inScope(n)&&(!only.length||only.some(a=>n===a||n==='test-'+a+'.mjs'||testFile(n)===a)));
 if(!tests&&!only.length&&!family&&!outsideOnly){
  if(!excluded['p12-text-real-e2e.mjs']&&await stat(join(root,'scripts/p12-text-real-e2e.mjs')).catch(()=>undefined))selected.push('p12-text-real-e2e.mjs');
  if(available.includes('test-parts-pdf-font-fallback.mjs'))selected.push('test-parts-pdf-font-fallback.mjs#native');
 }
 const options=name=>({...testOverrides[name],...overrides[name]}),deps=name=>options(name).dependencies??dependencies[name]??[];
 const smokeNames=available.filter(n=>inScope(n)&&(options(n).smoke??smokeTests[n]));
 if(args.includes('--smoke'))selected=smokeNames;else if(!family&&!outsideOnly)selected.push(...smokeNames);
 if(!selected.length)throw Error('没有匹配的叶子测试：'+[...only,family??'',outsideOnly?'outside-only':''].filter(Boolean).join('、'));
 const seen=new Set(),active=new Set(),ordered=[];
 function visit(name){if(excluded[name])throw Error('前置测试已排除：'+name+'：'+excluded[name]);if(seen.has(name))return;if(active.has(name))throw Error('循环依赖：'+name);active.add(name);deps(name).forEach(visit);active.delete(name);seen.add(name);ordered.push(name);}selected.forEach(visit);
 const speed=args.includes('--normal')?'normal':args.includes('--full')?'full':env.MOMO_QA_SPEED==='normal'?'normal':'full',requestedJobs=Number(env.MOMO_QA_JOBS??(speed==='full'?12:6)),requestedBrowser=Number(env.MOMO_QA_BROWSER_JOBS??(speed==='full'?6:4));
 if(!Number.isSafeInteger(requestedJobs)||requestedJobs<1||!Number.isSafeInteger(requestedBrowser)||requestedBrowser<1||!Number.isSafeInteger(logicalCores)||logicalCores<1)throw Error('并发数与逻辑核数必须是正整数');
 const jobs=Math.min(requestedJobs,logicalCores,speed==='full'?12:6),browserJobs=Math.min(jobs,requestedBrowser,speed==='full'?6:4),port=Number(env.MOMO_QA_PORT??1510),portEnd=Number(env.MOMO_QA_PORT_END??port+(speed==='full'?59:39));
 if(port<=1860&&portEnd>=1761)throw Error('QA 端口不得包含 Windows 保留段 1761–1860');
 if(!Number.isInteger(port)||!Number.isInteger(portEnd)||port<1024||portEnd>65535||portEnd<port||portEnd-port+1<jobs)throw Error('端口范围不足以隔离并行测试');
 const config=(await readdir(root)).filter(n=>/^(?:package\.json|(?:package-lock|npm-shrinkwrap)\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|tsconfig.*\.json|vite\.config\.ts|Cargo\.(?:toml|lock))$/.test(n));
 const plan={root,cache,evidence,dist,resultsFile:local(root,env.MOMO_QA_RESULTS_CACHE??'work/build-cache/integ-cache/results.json','MOMO_QA_RESULTS_CACHE'),baseline:env.MOMO_QA_BASELINE_REF??'38cbc0a6de3cd379e12c9cc4d1cf4e0502fcbe4c',port,portEnd,speed,logicalCores,concurrency:{jobs,browserJobs},environment:behaviorEnvironment(env),args,noCache:args.includes('--no-cache')||env.MOMO_QA_NO_CACHE==='1',tests:[],excluded,exclusionDetails:registry.exclusions,discovery:{total:names.length,included:available.length,outside:available.filter(n=>!legacyTest(n)).length,legacy:available.filter(legacyTest).length,excluded:names.filter(n=>excluded[n]).length,families:Object.fromEntries(families.map(f=>[f,available.filter(n=>testFamily(n)===f).length]))},selection:{family,outsideOnly},expectedFailures:{historical:historicalFailures,continuous:continuousKnownFailures,cases:expectedCaseFailures,outside:registry.expectedFailures},fixtureSets:{},inputSets:{}};
 plan.node=process.version;plan.configFiles=config;plan.driverInputs={policyVersion,dependencySchemaVersion,runnerSha256:await readFile(runnerFile).then(hash),policySha256:await readFile(policyFile).then(hash),outsideRegistry:registry,hookSha256:await readFile(hookFile).then(hash)};
 const saved=await readResultsCache(plan.resultsFile),records=saved?.schemaVersion===2?saved.tests??{}:{},durations=await jsonFile(env.MOMO_QA_DURATIONS_FILE?local(root,env.MOMO_QA_DURATIONS_FILE,'MOMO_QA_DURATIONS_FILE'):join(root,'work/seq-durations.json'))??{};let rust;
 plan.fingerprintEvidence={...saved?.fingerprintEvidence};
 plan.buildEstimates=Object.fromEntries(['tsc','build'].map(name=>[name,records[name]?.elapsedMs>0?records[name].elapsedMs:durations[name]>0?durations[name]:30000]));
 const expanded=[];
 for(const baseScript of ordered){
  const option=options(baseScript),closure=await scriptClosure(root,baseScript);let count;
  if(option.shards){
   count=typeof option.shards==='number'?option.shards:option.shards[speed];
   if(!Number.isSafeInteger(count)||count<1||count>256)throw Error(baseScript+' 的分片数必须是 1–256 的整数');
   const reads=new Set();for(const [file,text]of closure.modules){const ast=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);const visit=node=>{if(ts.isPropertyAccessExpression(node)&&node.expression.getText(ast)==='process.env')reads.add(node.name.text);if(ts.isElementAccessExpression(node)&&node.expression.getText(ast)==='process.env'&&ts.isStringLiteralLike(node.argumentExpression))reads.add(node.argumentExpression.text);ts.forEachChild(node,visit);};visit(ast);}
   if(!['MOMO_QA_SHARD_INDEX','MOMO_QA_SHARD_COUNT'].every(key=>reads.has(key)))throw Error(baseScript+' 声明分片，但测试及其本地辅助模块未支持分片环境变量');
  }
  for(let index=0;index<(count??1);index++)expanded.push({script:count?baseScript+'#shard-'+(index+1)+'-of-'+count:baseScript,baseScript,option,closure,...(count?{shard:{index,count}}:{})});
 }
 for(const {script,baseScript,option,closure,shard}of expanded){
  const group=option.group??nativeGroups[baseScript]??'offline',execution=testExecutionPolicy(baseScript),audit=auditResources(baseScript,closure,group,option);
  const previous=reusableDependencies(records[script]),mode=previous?.mode??'conservative',reason=previous?.reasons??['尚无完整的成功运行时依赖报告'];
  const fixedFiles=[testFile(script),...config];
  if(await stat(join(root,registryPath)).catch(()=>undefined))fixedFiles.push(registryPath);
  if(script.endsWith('.test.ts'))for(const file of [typeLoaderFile,typeHookFile])if(within(root,file))fixedFiles.push(slash(relative(root,file)));
  for(const file of [runnerFile,policyFile,hookFile,shardFile,fingerprintFile,discoveryFile])if(within(root,file))fixedFiles.push(slash(relative(root,file)));
  if(group!=='offline'||audit.audit.some(r=>r.includes('原生编译'))){rust??=[...(await walk(root,'src-tauri',{skip:[join(root,'src-tauri/target')]})).map(f=>f.path),'.cargo/config.toml',...await sourceFiles(root,'.cargo')];fixedFiles.push(...rust);}
  const smoke=option.smoke??smokeTests[baseScript],cachedMs=records[script]?.elapsedMs,baseMs=records[baseScript]?.workMs??records[baseScript]?.elapsedMs,measured=Number.isFinite(cachedMs)&&cachedMs>0?cachedMs:Number.isFinite(baseMs)&&baseMs>0?baseMs/(shard?.count??1):undefined,seqMs=durations[baseScript],estimatedMs=measured??(Number.isFinite(seqMs)&&seqMs>0?seqMs/(shard?.count??1):30000);
  const redirects=Object.fromEntries([...closure.modules.keys()].filter(f=>parallelModules[f]).map(f=>[f,parallelModules[f]]));
  const expectedCases=(option.expectedCases??expectedCaseFailures[baseScript]??[]).map(row=>typeof row==='string'?{case:row}:row);
  if(expectedCases.some(row=>!row||typeof row.case!=='string'||!row.case.trim())||new Set(expectedCases.map(row=>row.case)).size!==expectedCases.length)throw Error(baseScript+' 的预期失败 case id 无效或重复');
  // 8 万个真实文件的输出压力自测包含创建和回收，只给这一项独立的 15 分钟预算。
  const timeoutMs=option.timeoutMs??(baseScript==='test-p16-integ-output.mjs'?900000:execution.timeoutMs);
  const test={script,baseScript,family:testFamily(baseScript),outside:!legacyTest(baseScript),isolateEvidence:isolateEvidence&&!legacyTest(baseScript),expectedFailure:registry.expectedFailures[baseScript],requiresDist:productionTests.has(baseScript),...(shard?{shard}:{}),group,...execution,timeoutMs,dependencies:deps(baseScript),lane:option.lane??(execution.exclusive?'serial':audit.lane),audit:[...audit.audit,...(option.lane==='serial'&&audit.lane!=='serial'?['策略指定独占（聚合子测试共享资源）']:[]),...(execution.exclusive?['计时敏感取消检查独占']:[])],redirects,expectedCases,estimatedMs,durationSource:measured!==undefined?'cache':Number.isFinite(seqMs)&&seqMs>0?'seq-durations':'fallback-30s',smoke:smoke??false,alwaysRun:!!(option.alwaysRun||smoke||execution.timingSensitive||audit.timing||registry.expectedFailures[baseScript]),inputs:{fixedFiles:sort(fixedFiles),staticScripts:closure.files,srcEntries:closure.roots,files:[],fixtureRoots:option.fixtures??fixtureRoots}};
  test.inputs.fixturesDeclared=option.fixtures!==undefined;
  updateInputs(plan,test,mode==='runtime'?previous.files.map(f=>f.path):await conservativeFiles(plan),mode,reason,mode==='runtime'?previous.directories:[],previous?.fixtureInputs);
  const value=await fingerprint(plan,test);test.fingerprint=value.fingerprint;test.fingerprintParts=value.fingerprintParts;const fixtureSet=value.fixtureSet;plan.fixtureSets[fixtureSet]=value.fixtures;test.inputs.fixtureSet=fixtureSet;
  const fileSet=hash(JSON.stringify(test.inputs.files));plan.inputSets[fileSet]=test.inputs.files;test.inputs.fileSet=fileSet;Object.defineProperty(test.inputs,'files',{enumerable:false});plan.tests.push(test);
 }
 // W17 全量静态预检 657 入口实测 534 秒；缺历史时按 850ms/入口估算，快档不能沿用旧固定 180 秒。
 const bundleEntries=sort(ordered.map(name=>name.split('#')[0])).length,bundleHistory=await jsonFile(join(plan.evidence,'bundle-check/summary.json'));
 const measuredBundle=Number.isFinite(bundleHistory?.elapsedMs)&&bundleHistory.elapsedMs>0&&Array.isArray(bundleHistory.results)&&bundleHistory.results.length>0;
 plan.bundleEstimate={uniqueEntries:bundleEntries,estimatedMs:Math.ceil(bundleEntries*(measuredBundle?bundleHistory.elapsedMs/bundleHistory.results.length:850)),source:measuredBundle?'prior-bundle-check':'fallback-850ms-per-entry'};
 if(args.includes('--quick')){
  const quickSeconds=Number(args.find(a=>a.startsWith('--quick-seconds='))?.split('=')[1]??env.MOMO_QA_QUICK_SECONDS??60);
  if(!Number.isFinite(quickSeconds)||quickSeconds<=0)throw Error('快档阈值必须是正秒数');
  const byBase=new Map();for(const test of plan.tests){if(!byBase.has(test.baseScript))byBase.set(test.baseScript,[]);byBase.get(test.baseScript).push(test);}
  const safe=name=>byBase.get(name)?.every(t=>t.smoke||t.group==='offline'&&!t.timingSensitive&&!t.audit.some(r=>/原生|计时|性能/.test(r))&&!/perf|benchmark|bench|vspeed|timing|gpu|native|cargo|(?:^|-)real(?:-|\.)/i.test(t.baseScript)&&!t.shard&&t.durationSource!=='fallback-30s'&&t.estimatedMs<=quickSeconds*1000);
  const eligible=new Map();const choose=(name,stack=new Set())=>{if(eligible.has(name))return eligible.get(name);if(stack.has(name)||!safe(name))return false;stack.add(name);const pass=byBase.get(name).every(t=>t.dependencies.every(d=>choose(d,new Set(stack))));eligible.set(name,pass);return pass;};
  const all=plan.tests;plan.tests=all.filter(t=>choose(t.baseScript));
  plan.quick={thresholdSeconds:quickSeconds,bundleCheck:true,selected:sort(plan.tests.map(t=>t.baseScript)),excluded:sort(all.filter(t=>!plan.tests.includes(t)).map(t=>t.baseScript)),note:'仅用于中间迭代；提交前必须整套回归。无历史耗时或真实夹具重测试不入选，链路冒烟每次必跑。'};
 }
 plan.discovery.selected=sort(plan.tests.map(t=>t.baseScript)).length;plan.requiresDist=plan.tests.some(t=>t.requiresDist);
 return plan;
}
function stopChild(child,stream){
 if(child.exitCode!==null||child.signalCode!==null)return Promise.resolve({alreadyExited:true});
 if(process.platform!=='win32')return Promise.resolve({sent:child.kill('SIGKILL')});
 return new Promise(done=>{const killer=spawn('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:['ignore','pipe','pipe']});let message='';
  for(const output of [killer.stdout,killer.stderr])output.on('data',bytes=>{message+=bytes.toString();});
  killer.once('error',error=>done({error:error.message}));killer.once('close',code=>{if(code!==0)stream?.write('\n终止子进程失败，等待其实际退出，不复用结果：'+message+'\n');done({exitCode:code,...(code!==0?{error:message}:{})});});
 });
}
function execute(command,argv,{root,env,stream,timeoutMs}){return new Promise(done=>{
 const child=spawn(command,argv,{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});let timedOut=false,error,termination;
 child.stdout.pipe(stream,{end:false});child.stderr.pipe(stream,{end:false});
 const timer=setTimeout(()=>{timedOut=true;stream.write('\n回归超时，记录为失败，不计作通过。\n');termination=stopChild(child,stream);},timeoutMs);
 child.once('error',e=>{error=e.stack;stream.write(error+'\n');});child.once('close',async(code,signal)=>{clearTimeout(timer);done({code:timedOut?124:code,processExitCode:code,pid:child.pid,signal,timedOut,...(termination?{termination:await termination}:{}),...(error?{error}:{})});});
});}
async function sharedServer(plan,env,stream){
 const module=pathToFileURL(join(plan.root,'scripts/qa/p13-integ-vite.mjs')).href;
 const code=`import {createServer} from ${JSON.stringify(module)};import {observeViteServer} from ${JSON.stringify(hookURL)};const server=observeViteServer(await createServer({configFile:false,root:process.cwd(),esbuild:{jsx:'automatic'},optimizeDeps:{entries:['scripts/qa/quick-elements.html','scripts/qa/parts-p9a.html','scripts/qa/vector-rebuild.html']},server:{host:'::1',hmr:false,open:false},logLevel:'error'}));await server.listen();console.log('MOMO_QA_SERVER_READY');const close=async()=>{await server.close();process.exit(0);};for(const signal of ['SIGINT','SIGTERM'])process.once(signal,close);process.on('message',message=>{if(message==='close')close();});`;
 const child=spawn(process.execPath,['--input-type=module','-e',code],{cwd:plan.root,env,windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});
 const close=()=>new Promise(done=>{if(child.exitCode!==null||child.signalCode!==null)return done();const timer=setTimeout(()=>{stopChild(child,stream);},10000);child.once('close',()=>{clearTimeout(timer);done();});if(child.connected)child.send('close');else stopChild(child,stream);});
 try{await new Promise((done,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('共享 Vite 启动超时')),120000);child.stdout.pipe(stream,{end:false});child.stderr.pipe(stream,{end:false});child.stdout.on('data',data=>{output+=data;if(output.includes('MOMO_QA_SERVER_READY')){clearTimeout(timer);done();}});child.once('error',e=>{clearTimeout(timer);reject(e);});child.once('close',code=>{clearTimeout(timer);reject(Error('共享 Vite 提前退出：'+code));});});return {close,pid:child.pid};}catch(error){await close();throw error;}
}
async function oldEvidence(root){
 const files=execFileSync('git',['ls-files','-z','--','docs/qa'],{cwd:root,encoding:'utf8'}).split('\0').filter(f=>f&&!f.startsWith('docs/qa/p13/')),rows={};
 for(const file of files)rows[file]=await readFile(resolve(root,file)).then(hash,()=>null);return rows;
}
async function sourceDigest(root,dir='src'){const rows=[];for(const file of await sourceFiles(root,dir))rows.push([file,await readFile(resolve(root,file)).then(hash,()=>null)]);return hash(JSON.stringify(rows));}
function testEnvironment(plan,test,env,port){
 const dir=testDir(plan,test.script),runId=randomUUID(),common={...env,TEMP:dir,TMP:dir,TMPDIR:dir,MOMO_P13_INTEG:'1',MOMO_QA_PHASE:'after',MOMO_QA_BASELINE_REF:plan.baseline,MOMO_QA_PORT:String(port),QA_PORT:String(port),MOMO_QA_DIST:plan.dist,MOMO_QA_BUNDLE_REPORT:join(plan.cache,'production-bundle.json'),MOMO_QA_NATIVE_PDF_CACHE:join(plan.cache,'native-pdf'),MOMO_QA_NODE_MODULES:env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',npm_config_cache:join(dir,'npm-cache'),PATH:'C:/Program Files/Git/mingw64/bin;'+env.PATH,MOMO_QA_CACHE:dir,MOMO_QA_EVIDENCE:dir,MOMO_QA_OUT:dir,MOMO_QA_VITE_CACHE:join(dir,'vite'),MOMO_QA_DEPS_OUT:join(dir,'deps-'+runId+'.jsonl'),MOMO_QA_DEPS_ROOT:plan.root,MOMO_QA_DEPS_RUN:runId,MOMO_QA_DEPS_FIXTURES:JSON.stringify(test.inputs.fixtureRoots),NODE_OPTIONS:[env.NODE_OPTIONS,'--import='+hookURL].filter(Boolean).join(' '),VECTOR_REFERENCE_PROJECT:plan.root,VECTOR_STRUCTURE_PROJECT:plan.root,VECTOR_REBUILD_EVIDENCE_DIR:dir,MOMO_QA_COLOR_RESULTS:join(testDir(plan,'test-parts-text-color-real.mjs'),'color-real.json'),MOMO_QA_REAL_CACHE:testDir(plan,'test-vector-structure-optimize-real.mjs'),VECTOR_PROJECTIVE_INTEGRATION_OUT:join(plan.cache,'projective-fixture'),VECTOR_PROJECTIVE_FILE_EVIDENCE:join(plan.cache,'projective-fixture'),VECTOR_PROJECTIVE_UI_OUT:dir};
 for(const key of ['MOMO_QA_URL','QA_URL','P13_CONTINUOUS_FIXTURE','P13_CONTINUOUS_CHILD','P13_CONTINUOUS_CASE','P13_CONTINUOUS_COLORS','P13_CONTINUOUS_BASELINE','P13_CONTINUOUS_PREFIX'])delete common[key];
 for(const key of ['VECTOR_GLYPH_EVIDENCE_DIR','VECTOR_PROJECTION_EVIDENCE_DIR','VECTOR_PROJECTIVE_EVIDENCE_DIR','VECTOR_VISIBILITY_EVIDENCE_DIR','VECTOR_REFERENCE_EDITOR_EVIDENCE_DIR','VECTOR_SOURCE_REFERENCE_OUT'])common[key]=dir;
 for(const route of Object.values(test.redirects??{}))for(const [key,value]of Object.entries(route.environment??{}))common[key]=local(plan.root,join(dir,value),key);
 delete common.MOMO_QA_SHARD_INDEX;delete common.MOMO_QA_SHARD_COUNT;
 if(test.shard){common.MOMO_QA_SHARD_INDEX=String(test.shard.index);common.MOMO_QA_SHARD_COUNT=String(test.shard.count);}
 if(test.baseScript==='test-vector-reference-projective-integration.mjs'){common.MOMO_QA_EVIDENCE=join(plan.cache,'projective-fixture');common.MOMO_QA_OUT=common.MOMO_QA_EVIDENCE;}
 if(test.isolateEvidence){common.MOMO_QA_EVIDENCE=join(dir,'runs',runId);common.MOMO_QA_OUT=common.MOMO_QA_EVIDENCE;}
 if(test.script==='test-vector-vguard-snapshot-real.mjs'){common.MOMO_QA_CACHE=testDir(plan,'p13-vguard-snapshot-fixtures.mjs');common.MOMO_QA_OUT=common.MOMO_QA_CACHE;common.MOMO_QA_EVIDENCE=common.MOMO_QA_CACHE;}return common;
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
 const changes=previous?.fingerprint===inputs.fingerprint?[]:explainFingerprint(expandFingerprintParts(previous?.fingerprintParts,plan.fingerprintEvidence??{}),expandFingerprintParts(inputs.fingerprintParts,plan.fingerprintEvidence??{}));
 if(previous?.fingerprint!==inputs.fingerprint)reasons.push('输入指纹变化');
 if(!previous?.log||!within(plan.root,resolve(plan.root,previous.log))||!await stat(resolve(plan.root,previous.log)).catch(()=>undefined))reasons.push('原日志不存在或不在工作区');
 const dir=testDir(plan,test.script),caseDir=previous?.outputDir&&within(plan.root,resolve(plan.root,previous.outputDir))?resolve(plan.root,previous.outputDir):dir,caseHash=await readFile(join(caseDir,'case-results.json')).then(hash,()=>undefined);
 if(!(previous?.caseResultsSha256?previous.caseResultsSha256===caseHash:!test.shard&&!caseHash))reasons.push('用例报告缺失或变化');
 if(test.shard&&test.baseScript==='test-vector-continuous-gradient-real.mjs'&&previous?.continuousResultSha256!==await readFile(join(dir,'after-real-results.json')).then(hash,()=>undefined))reasons.push('完整渐变报告缺失或变化');
 const output=await artifacts(plan,test);if(output&&(!output.files.length||previous?.artifacts?.digest!==output.digest))reasons.push('生产者产物缺失或变化');
 return {hit:!reasons.length,reasons,changes};
}
/** 只读：与执行器共用日志、产物、指纹和强制执行判定，不创建目录或启动测试。 */
export async function explainCache(plan,{env=process.env}={}){
 const saved=await readResultsCache(plan.resultsFile),records=saved?.schemaVersion===2?saved.tests??{}:{},completed=new Map(),shards=new Map(),rows=[];
 for(const test of plan.tests){
  const dependencyResults=[];
  for(const script of test.dependencies){const row=completed.get(script),producer=plan.tests.find(t=>t.script===script);dependencyResults.push({script,status:row?.status,fingerprint:row?.fingerprint,artifacts:producer?(await artifacts(plan,producer))?.digest:undefined});}
  const inputs=await fingerprint(plan,test,{dependencyResults}),previous=records[test.script];
  let notRun=test.group!=='offline'&&env['MOMO_QA_RUN_'+test.group.toUpperCase()]!=='1'?'未启用 '+test.group:undefined;
  if(test.group==='python'&&!notRun&&(!env.MOMO_QA_PYTHON||!env.MOMO_POSTER_MODELS))notRun='缺少显式 Python / OCR / LaMa 模型路径';
  const decision=await cacheDecision(plan,test,previous,inputs,{notRun});
  const dependencyMiss=test.dependencies.filter(name=>!completed.get(name)?.wouldReuse);if(dependencyMiss.length)decision.condition='前置生产者 '+dependencyMiss.join('、')+' 将执行；命中判断以其仍成功且实际产物不变为条件';
  rows.push({script:test.script,...decision,dependencyCollection:{mode:test.inputs.mode,reasons:test.inputs.reasons,fileCount:test.inputs.files.length}});
  const row={...previous,script:test.script,shard:test.shard,status:previous?.status??'not-run',exitCode:previous?.exitCode??null,fingerprint:inputs.fingerprint,wouldReuse:decision.hit};completed.set(test.script,row);
  if(test.shard){if(!shards.has(test.baseScript))shards.set(test.baseScript,[]);const group=shards.get(test.baseScript);group.push(row);if(group.length===test.shard.count)completed.set(test.baseScript,{...mergeShards(test,group.map(r=>({...r,cached:true}))),wouldReuse:group.every(r=>r.wouldReuse)});}
 }
 return {speed:plan.speed,executed:false,hits:rows.filter(r=>r.hit).length,misses:rows.filter(r=>!r.hit).length,tests:rows};
}
/** 所有 JSON 目标共享同一写队列；测试可在真实文件系统的 rename 边界注入短暂占用。 */
export function createJsonWriter({renameFile=rename,sleep=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 let tail=Promise.resolve();
 async function retry(action){for(let attempt=0;;attempt++)try{return await action();}catch(error){if(!['EPERM','EBUSY','EACCES'].includes(error.code)||attempt===9)throw error;await sleep(Math.min(250,20*2**attempt));}}
 return (path,value,{compact=false}={})=>{
  const json=JSON.stringify(value,null,compact?undefined:2);
  const result=tail.catch(()=>{}).then(async()=>{
   await mkdir(dirname(path),{recursive:true});const tmp=path+'.'+process.pid+'.'+randomUUID()+'.tmp';
   try{await retry(()=>writeFile(tmp,json));await retry(()=>renameFile(tmp,path));}finally{await unlink(tmp).catch(error=>{if(error.code!=='ENOENT')throw error;});}
  });tail=result;return result;
 };
}
const writeJson=createJsonWriter();
function schedulingPhases(plan){
 const exclusive=new Set(plan.tests.filter(t=>t.lane==='serial').map(t=>t.baseScript??t.script));let changed=true;
 while(changed){changed=false;for(const t of plan.tests)if(!exclusive.has(t.baseScript??t.script)&&t.dependencies.some(d=>exclusive.has(d))){exclusive.add(t.baseScript??t.script);changed=true;}}
 return [plan.tests.filter(t=>!exclusive.has(t.baseScript??t.script)),plan.tests.filter(t=>exclusive.has(t.baseScript??t.script))];
}
function nextScheduled(pending,completed,running,concurrency,exclusive){
 if(running.length>=(exclusive?1:concurrency.jobs))return;
 const browsers=running.filter(t=>t.lane==='browser').length;
 return pending.filter(t=>t.dependencies.every(d=>completed.has(d))&&(exclusive||t.lane!=='browser'||browsers<concurrency.browserJobs)).sort((a,b)=>(b.estimatedMs??30000)-(a.estimatedMs??30000)||a.script.localeCompare(b.script))[0];
}
/** 与执行器共用分段/就绪/槽位规则；假定所选项全部执行，不猜测缓存命中或环境跳过。 */
export function estimatePlan(plan){
 const phases=schedulingPhases(plan),completed=new Set(),finished=new Set(),groups=new Map();
 for(const test of plan.tests){const name=test.baseScript??test.script;if(!groups.has(name))groups.set(name,[]);groups.get(name).push(test.script);}
 const buildWallMs=plan.args.includes('--skip-build')&&!plan.requiresDist?0:(plan.args.includes('--skip-build')?[plan.buildEstimates?.build??30000]:Object.values(plan.buildEstimates??{tsc:30000,build:30000})).reduce((n,v)=>n+v,0);
 let wall=buildWallMs,totalWorkMs=buildWallMs,maxParallel=0;const phaseMs=[];
 for(const [index,tests]of phases.entries()){
  const pending=[...tests],running=[],start=wall;
  while(pending.length||running.length){
   let next;while((next=nextScheduled(pending,completed,running.map(r=>r.test),plan.concurrency,index===1))){pending.splice(pending.indexOf(next),1);const ms=next.estimatedMs??30000;running.push({test:next,end:wall+ms});totalWorkMs+=ms;maxParallel=Math.max(maxParallel,running.length);}
   if(!running.length)throw Error('无法估算前置生产者：'+pending.map(t=>t.script).join('、'));
   wall=Math.min(...running.map(r=>r.end));
   for(let i=running.length-1;i>=0;i--)if(running[i].end===wall){const {test}=running.splice(i,1)[0];finished.add(test.script);const base=test.baseScript??test.script;if(groups.get(base).every(name=>finished.has(name)))completed.add(base);}
  }phaseMs.push(wall-start);
 }
 const bundleCheckMs=plan.quick?(plan.bundleEstimate?.estimatedMs??180000):0;
 return {speed:plan.speed,logicalCores:plan.logicalCores,concurrency:plan.concurrency,portRange:[plan.port,plan.portEnd],exclusivePosition:'last',logicalTests:groups.size,queueItems:plan.tests.length,estimatedWallMs:wall+bundleCheckMs,bundleCheckBudgetMs:bundleCheckMs,bundleEstimate:plan.bundleEstimate,...(plan.quick?{quick:plan.quick}:{}),totalWorkMs,averageParallelism:wall?totalWorkMs/wall:0,maxParallel,buildWallMs,parallelWallMs:phaseMs[0],exclusiveWallMs:phaseMs[1],durationSources:Object.fromEntries(['cache','seq-durations','fallback-30s'].map(source=>[source,plan.tests.filter(t=>t.durationSource===source).length])),unknownDurations:plan.tests.filter(t=>t.durationSource==='fallback-30s').map(t=>t.script),assumption:'所选项全部执行，不扣除缓存命中或未启用的原生项；缺耗时的项按30秒，忽略负载变化及调度开销；快档静态预检按完整所选入口数量与历史耗时估算'};
}
async function caseResults(dir,test,result,log){
 let bytes;
 try{bytes=await readFile(join(dir,'case-results.json'));}catch(error){if(error.code==='ENOENT'&&!test.shard)return {};return {status:'failed',caseResultsError:error.code==='ENOENT'?'分片缺少 case-results.json':error.message};}
 try{
  const rows=JSON.parse(bytes),ids=new Set();
  if(!Array.isArray(rows)||rows.some(r=>!r||typeof r.case!=='string'||!r.case.trim()||!['passed','failed'].includes(r.status)||r.error!==undefined&&typeof r.error!=='string'||ids.has(r.case)||!ids.add(r.case)))throw Error('case-results.json 必须为唯一 case id、passed/failed 和可选 error 的数组');
  const failed=rows.filter(r=>r.status==='failed'),known=new Set((test.expectedCases??[]).map(r=>r.case));
  const clean=!result.notRun&&!result.timedOut&&!result.signal&&!result.error&&[0,1].includes(result.code)&&!/(?:^|\n)(?:Node\.js v\d|(?:TypeError|ReferenceError|SyntaxError|RangeError):)/.test(log);
  const status=clean&&result.code===0&&!failed.length?'passed':clean&&result.code===1&&failed.length&&failed.every(r=>known.has(r.case))?'expected-failure':'failed';
  return {status,caseResults:rows,caseResultsSha256:hash(bytes)};
 }catch(error){return {status:'failed',caseResultsError:error.message};}
}
function mergeShards(test,rows){
 rows.sort((a,b)=>a.shard.index-b.shard.index);const cases=rows.flatMap(r=>r.caseResults??[]),duplicates=cases.filter((r,i)=>cases.findIndex(v=>v.case===r.case)!==i).map(r=>r.case);
 const status=duplicates.length||rows.some(r=>!['passed','expected-failure'].includes(r.status))?'failed':rows.some(r=>r.status==='expected-failure')?'expected-failure':'passed';
 const executed=rows.filter(r=>!r.cached),exitCode=rows.every(r=>r.exitCode===0)?status==='failed'?1:0:rows.find(r=>r.exitCode!==0).exitCode??1;
 const merged={script:test.baseScript,group:test.group,status,code:exitCode,exitCode,elapsedMs:executed.length?Math.max(...executed.map(r=>Date.parse(r.time)))-Math.min(...executed.map(r=>Date.parse(r.startedAt))):0,workMs:rows.reduce((n,r)=>n+r.elapsedMs,0),cached:rows.every(r=>r.cached),lane:test.lane,shards:rows.map(r=>r.script),caseResults:cases,fingerprint:hash(JSON.stringify(rows.map(r=>[r.script,r.fingerprint,r.status,r.caseResultsSha256,...(r.continuousResultSha256?[r.continuousResultSha256]:[])]))),...(duplicates.length?{caseResultsError:'分片重复 case id：'+duplicates.join('、')}:{})};
 merged.fingerprintParts={shards:{hash:merged.fingerprint,entries:Object.fromEntries(rows.map(r=>[r.script,r.fingerprint]))}};
 if(test.baseScript==='test-vector-continuous-gradient-real.mjs'){Object.assign(merged,mergeContinuousShards(rows));if(duplicates.length)merged.status='failed';if(merged.status==='failed'&&merged.exitCode===0)merged.code=merged.exitCode=1;}return merged;
}
/** 临时伪项目也使用同一调度器；生产 CLI 使用当前工作区和完整发现清单。 */
export async function runPlan(plan,{env=process.env,onEvent=()=>{},verifyWorkspace=true,resultsCacheMaxCharacters:cacheLimit=resultsCacheMaxCharacters}={}){
 inputSnapshots.delete(plan);productionSnapshots.delete(plan);
 const start=Date.now(),phase=env.MOMO_QA_RUN_LABEL??'run-'+new Date().toISOString().replaceAll(/[:.]/g,'-');
 await mkdir(plan.cache,{recursive:true});await mkdir(plan.evidence,{recursive:true});
 const git=verifyWorkspace&&await stat(join(plan.root,'.git')).catch(()=>undefined);
 if(git)execFileSync('git',['cat-file','-e',plan.baseline+'^{tree}'],{cwd:plan.root,stdio:['ignore','ignore','pipe']});
 const initialEvidence=git?await oldEvidence(plan.root):{},productSha256=await sourceDigest(plan.root),saved=await readResultsCache(plan.resultsFile),records=saved?.schemaVersion===2?saved.tests??{}:{};
 const config={};for(const file of plan.configFiles)config[file]=await readFile(join(plan.root,file)).then(hash,()=>null);
 const summary={schemaVersion:2,...plan,node:process.version,phase,startedAt:new Date().toISOString(),productSha256,oldEvidenceFiles:Object.keys(initialEvidence).length,verificationInputs:{scripts:await sourceDigest(plan.root,'scripts'),fixtures:hash(JSON.stringify(plan.fixtureSets)),config,node:process.version,environment:hash(JSON.stringify(plan.environment)),tests:plan.tests.map(t=>({script:t.script,fingerprint:t.fingerprint}))},results:[],shardResults:[],expectedFailureTable:[],maxParallel:0,exclusivePosition:'last'};
 let persistQueue=Promise.resolve();const byName=new Map(),finishedShards=new Map();
 function recordResult(test,row){
  byName.set(test.script,row);
  if(!test.shard){summary.results.push(row);return;}
  summary.shardResults.push(row);if(!finishedShards.has(test.baseScript))finishedShards.set(test.baseScript,[]);const rows=finishedShards.get(test.baseScript);rows.push(row);
  if(rows.length===test.shard.count){const merged=mergeShards(test,rows);summary.results.push(merged);byName.set(test.baseScript,merged);records[test.baseScript]={...merged,...(merged.cached?{elapsedMs:records[test.baseScript]?.elapsedMs??0,workMs:records[test.baseScript]?.workMs??0}:{})};}
 }
 function totals(){
  for(const [key,status]of Object.entries({passed:'passed',expectedFailed:'expected-failure',failed:'failed',notRun:'not-run'}))summary[key]=summary.results.filter(r=>r.status===status).length;
  summary.cached=summary.results.filter(r=>r.cached).length;summary.elapsedMs=Date.now()-start;
  summary.verificationInputs.tests=plan.tests.map(t=>({script:t.script,fingerprint:t.fingerprint}));
  const executions=[...summary.results.filter(r=>!r.shards),...summary.shardResults];
  summary.dependencyCollection={runtime:executions.filter(r=>r.runtimeDependencies?.mode==='runtime').length,conservative:executions.filter(r=>r.runtimeDependencies?.mode==='conservative').length,fallbacks:executions.filter(r=>r.runtimeDependencies?.mode==='conservative').map(r=>({script:r.script,reasons:r.runtimeDependencies.reasons}))};
  summary.timingSensitiveTests=summary.results.filter(r=>r.timingSensitive).map(({script,exitCode,status,timingAttempts,passedAfterRetry,log})=>({script,exitCode,status,timingAttempts,passedAfterRetry,log}));
  summary.unexpectedPasses=Object.entries({...historicalFailures,...plan.expectedFailures.outside}).filter(([script])=>summary.results.some(r=>r.script===script&&r.status==='passed')).map(([script,known])=>({script,reason:known.reason,message:'预期失败已通过，请清除登记'}));
  summary.expectedFailureTable=[...Object.entries(plan.expectedFailures.outside).map(([script,known])=>({script,...known,actual:summary.results.find(r=>r.script===script)?.status??'未选择'})),...Object.entries(historicalFailures).map(([script,known])=>({script,...known,actual:summary.results.find(r=>r.script===script)?.status??'未选择'})),...continuousKnownFailures.map(row=>({script:'test-vector-continuous-gradient-real.mjs',...row,actual:summary.results.find(r=>r.script==='test-vector-continuous-gradient-real.mjs')?.matrix?.find(r=>r.group===row.group)?.status??'未执行'})),...Object.entries(expectedCaseFailures).flatMap(([script,rows])=>rows.map(row=>({script,...row,actual:summary.results.find(r=>r.script===script)?.caseResults?.find(r=>r.case===row.case)?.status??'未上报'})))];
 }
 function persist(){persistQueue=persistQueue.then(async()=>{
  totals();summary.updatedAt=new Date().toISOString();
  const saved=await writeResultsCache(plan.resultsFile,{schemaVersion:2,node:process.version,updatedAt:summary.updatedAt,fingerprintEvidence:plan.fingerprintEvidence,tests:records},{maxCharacters:cacheLimit,onError:message=>{if(summary.cacheWriteError!==message)console.error(message);summary.cacheWriteError=message;}});
  if(saved.written)delete summary.cacheWriteError;
  await writeJson(join(plan.evidence,'summary.json'),summary);await writeJson(join(plan.evidence,phase+'.json'),summary);
 });return persistQueue;}
 async function dependencyInputs(test){const rows=[];for(const script of test.dependencies){const row=byName.get(script),producer=plan.tests.find(t=>t.script===script);rows.push({script,status:row?.status,fingerprint:row?.fingerprint,artifacts:producer?(await artifacts(plan,producer))?.digest:undefined});}return rows;}
 async function runTest(test,port,{command,argv,startReady=Promise.resolve(),releaseStart=()=>{}}={}){
  const dir=testDir(plan,test.script);await mkdir(dir,{recursive:true});const effective=testEnvironment(plan,test,env,port),dependencyResults=await dependencyInputs(test),inputs=await fingerprint(plan,test,{dependencyResults});let notRun;
  test.fingerprint=inputs.fingerprint;
  if(test.group!=='offline'&&env['MOMO_QA_RUN_'+test.group.toUpperCase()]!=='1')notRun='未启用真实 '+test.group+' 环境（MOMO_QA_RUN_'+test.group.toUpperCase()+'=1）；隔离桩不能代替真实验收';
  if(test.group==='python'&&!notRun){if(!effective.MOMO_QA_PYTHON||!effective.MOMO_POSTER_MODELS)notRun='缺少显式 Python / OCR / LaMa 模型路径';else{local(plan.root,effective.MOMO_QA_PYTHON,'MOMO_QA_PYTHON');local(plan.root,effective.MOMO_POSTER_MODELS,'MOMO_POSTER_MODELS');}}
  const blocked=test.dependencies.find(dep=>byName.get(dep)?.status!=='passed');if(blocked)notRun='前置生产者失败：'+blocked;
  if(test.requiresDist&&byName.get('build')?.status!=='passed')notRun='生产构建未成功，未执行产物验收';
  await mkdir(effective.MOMO_QA_EVIDENCE,{recursive:true});
  const previous=records[test.script],caseFile=join(effective.MOMO_QA_EVIDENCE,'case-results.json');
  const continuousFile=test.shard&&test.baseScript==='test-vector-continuous-gradient-real.mjs'?join(dir,'after-real-results.json'):undefined;
  await startReady;
  const decision=await cacheDecision(plan,test,previous,inputs,{notRun});
  if(decision.hit){
   releaseStart();const row={...previous,cached:true,lane:test.lane,elapsedMs:0,reusedFrom:previous.time};recordResult(test,row);console.log('缓存 '+test.script+' '+row.status+' exit='+row.exitCode);await persist();return row;
  }
  const logPath=join(dir,phase+'.log'),stream=createWriteStream(logPath),started=Date.now();let result,server,didStart=false;command??=process.execPath;argv??=[...(test.script.endsWith('.test.ts')?['--import',pathToFileURL(join(dirname(runnerFile),'ts-resolve.mjs')).href,'--experimental-strip-types']:[]),testFile(test.script),...(test.script.includes('#native')?['--native']:[])];const timeoutMs=Number(env.MOMO_QA_TEST_TIMEOUT_MS??test.timeoutMs);
  const startEvent=()=>{if(!didStart){didStart=true;onEvent({type:'start',script:test.script,lane:test.lane,port});}};
  try{
   if(notRun){releaseStart();stream.write('未执行：'+notRun+'\n');result={code:null,notRun};}
   else{
    if(sharedServers.has(test.baseScript??test.script)){startEvent();const opening=sharedServer(plan,effective,stream);releaseStart();server=await opening;}
    const run=async(runEnv=effective)=>{for(const file of [caseFile,continuousFile].filter(Boolean))await unlink(file).catch(error=>{if(error.code!=='ENOENT')throw error;});startEvent();const running=execute(command,argv,{root:plan.root,env:runEnv,stream,timeoutMs});releaseStart();return running;};
    if(test.script==='test-parts-core-perf-runtime.mjs'){const before=await run({...effective,MOMO_QA_PHASE:'before'});result=before.code===0?{...await run(),baseline:before}:{...before,baseline:before};}
    else result=await runWithTimingRetry(test.baseScript??test.script,async attempt=>{const at=Date.now();if(test.timingSensitive)stream.write('\n计时敏感：第 '+attempt+' 次实际执行\n');return {...await run(),elapsedMs:Date.now()-at};},()=>{stream.write('\n计时敏感首次失败，重试一次。\n');console.log('RETRY '+test.script);});
   }
  }catch(error){result={code:1,error:error.stack};stream.write(error.stack+'\n');}
  finally{await server?.close();await new Promise(r=>stream.end(r));if(didStart)onEvent({type:'end',script:test.script,lane:test.lane,port});}
  const log=await readFile(logPath,'utf8'),row={script:test.script,baseScript:test.baseScript,...(test.shard?{shard:test.shard}:{}),command:[command,...argv],group:test.group,...result,exitCode:result.code,elapsedMs:Date.now()-started,startedAt:new Date(started).toISOString(),outputDir:slash(relative(plan.root,effective.MOMO_QA_EVIDENCE)),log:slash(relative(plan.root,logPath)),status:test.expectedFailure?classifyOutsideFailure(test.expectedFailure,result,log):classifyExit(test.baseScript??test.script,result,log),cached:false,lane:test.lane,port,fingerprint:inputs.fingerprint,fingerprintParts:inputs.fingerprintParts,cacheDecision:summarizeCacheDecision(decision),time:new Date().toISOString()};
  if(!result.notRun)Object.assign(row,await caseResults(effective.MOMO_QA_EVIDENCE,test,result,log));
  if(row.status==='passed'&&(test.expectedFailure||historicalFailures[test.baseScript]))console.log('预期失败已通过，请清除登记：'+test.baseScript);
  if(continuousFile&&!result.notRun){try{const bytes=await readFile(continuousFile);row.continuousResult=JSON.parse(bytes);row.continuousResultSha256=hash(bytes);Object.assign(row,classifyContinuousShard(row.continuousResult,row,log));if(row.caseResultsError)row.status='failed';}catch(error){row.status='failed';row.matrixError=error.message;}}
  if(test.script==='test-vector-continuous-gradient-real.mjs'&&!result.notRun&&!row.caseResults&&!row.caseResultsError){try{Object.assign(row,classifyContinuous(JSON.parse(await readFile(join(dir,'after-real-results.json'),'utf8')),log,result));}catch(error){row.status='failed';row.matrixError=error.message;}}
  if(!['tsc','build'].includes(test.script)&&['passed','expected-failure'].includes(row.status)&&!row.timedOut){
   const pids=[result.pid,server?.pid,...(result.timingAttempts??[]).map(a=>a.pid),result.baseline?.pid],report=await readDependencyReport(effective.MOMO_QA_DEPS_OUT,{root:plan.root,runId:effective.MOMO_QA_DEPS_RUN,pids,entry:testFile(test.script),fixtureRoots:test.inputs.fixtureRoots});
   updateInputs(plan,test,report.mode==='runtime'?report.files:await conservativeFiles(plan),report.mode,report.reasons,report.mode==='runtime'?report.directories:[],report.fixtureInputs);
   const final=await fingerprint(plan,test,{dependencyResults});row.fingerprint=final.fingerprint;row.fingerprintParts=final.fingerprintParts;test.fingerprint=final.fingerprint;
   row.runtimeDependencies={schemaVersion:dependencySchemaVersion,mode:report.mode,reasons:report.reasons,files:final.files,directories:test.inputs.directories,fixtureInputs:report.fixtureInputs,reportedFileCount:report.files.length,processCount:report.processCount??0,sources:report.sources??[],systemProbes:report.systemProbes??[]};
   if(report.mode==='conservative')console.log('依赖回退 '+test.script+'：'+report.reasons.join('；'));
  }
  row.scriptSha256=await readFile(join(plan.root,testFile(test.script))).then(hash,()=>null);row.artifacts=await artifacts(plan,test);records[test.script]={...row};recordResult(test,row);console.log(row.status.toUpperCase()+' '+test.script+' exit='+row.exitCode+' '+row.elapsedMs+'ms');await persist();return row;
 }
 if(!plan.args.includes('--skip-build')||plan.requiresDist){
  const inputs={files:sort([...await sourceFiles(plan.root,'src'),...await sourceFiles(plan.root,'scripts'),'package.json','vite.config.ts']),fixtureRoots:[]},base={group:'offline',lane:'serial',timeoutMs:300000,dependencies:[],alwaysRun:true,inputs};
  if(!plan.args.includes('--skip-build'))await runTest({...base,script:'tsc'},plan.port,{argv:['node_modules/typescript/bin/tsc','--noEmit']});
  await runTest({...base,script:'build'},plan.port,{argv:['node_modules/vite/bin/vite.js','build','--configLoader','runner','--config','scripts/qa/p18-integ-build.config.mjs','--outDir',plan.dist]});
 }
 const ports=new Set();
 // 独占只在末尾连续运行一次；并行段不因独占项就绪而停止补位。
 for(const [phaseIndex,tests]of schedulingPhases(plan).entries()){
  const pending=[...tests],running=new Map();let startQueue=Promise.resolve();
  function launch(test){
   pending.splice(pending.indexOf(test),1);let port=plan.port;while(port<=plan.portEnd&&ports.has(port))port++;if(port>plan.portEnd)throw Error('端口范围不足以隔离并行测试');ports.add(port);
   // 准备可并行，启动按 LPT 顺序放行；不等待前一测试执行或落盘结束。
   const startReady=startQueue;let released=false,release;startQueue=new Promise(r=>{release=r;});const releaseStart=()=>{if(!released){released=true;release();}};
   const promise=runTest(test,port,{startReady,releaseStart}).finally(releaseStart).then(row=>({script:test.script,row}));running.set(test.script,{test,port,promise});summary.maxParallel=Math.max(summary.maxParallel,running.size);
  }
  while(pending.length||running.size){
   let next;while((next=nextScheduled(pending,byName,[...running.values()].map(r=>r.test),plan.concurrency,phaseIndex===1)))launch(next);
   if(running.size){const done=await Promise.race([...running.values()].map(r=>r.promise)),slot=running.get(done.script);ports.delete(slot.port);running.delete(done.script);}
   else if(pending.length)throw Error('无法调度前置生产者：'+pending.map(t=>t.script).join('、'));
  }
 }
 summary.finishedAt=new Date().toISOString();summary.productUnchanged=productSha256===await sourceDigest(plan.root);const afterEvidence=git?await oldEvidence(plan.root):{};summary.oldEvidenceChanges=Object.keys(initialEvidence).filter(f=>initialEvidence[f]!==afterEvidence[f]);
 if(!summary.productUnchanged||summary.oldEvidenceChanges.length)for(const row of [...summary.results,...summary.shardResults]){row.cacheable=false;records[row.script]={...row};}
 const index=n=>n==='tsc'?-2:n==='build'?-1:plan.tests.findIndex(t=>t.script===n||t.baseScript===n);summary.results.sort((a,b)=>index(a.script)-index(b.script));summary.shardResults.sort((a,b)=>index(a.script)-index(b.script));await persist();summary.exitCode=summary.failed||!summary.productUnchanged||summary.oldEvidenceChanges.length?1:0;await persist();return summary;
}
const outputFields=(value,keys)=>Object.fromEntries(keys.filter(key=>value[key]!==undefined).map(key=>[key,value[key]]));
/** 读取共享路径表和范围编号；兼容旧清单及 verbose 的完整数组，返回独立副本。 */
export function restoreInputSet(inputSets,fileSet){
 if(!inputSets?.format&&Array.isArray(inputSets?.[fileSet]))return [...inputSets[fileSet]];
 const files=inputSets?.files,encoded=inputSets?.sets?.[fileSet];
 const invalid=()=>Error('输入清单缺失或范围编号无效：'+fileSet);
 if(inputSets?.format!=='path-ranges-v1'||!Array.isArray(files)||typeof encoded!=='string')throw invalid();
 const restored=[];let last=-1;
 if(encoded)for(const range of encoded.split(',')){
  if(!/^[0-9a-z]+(?:-[0-9a-z]+)?$/.test(range))throw invalid();
  const [from,to=from]=range.split('-').map(value=>parseInt(value,36));
  if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<=last||to<from||to>=files.length)throw invalid();
  for(let index=from;index<=to;index++){if(typeof files[index]!=='string')throw invalid();restored.push(files[index]);}
  last=to;
 }
 return restored;
}
/** 每条路径只存一次；已排序输入的连续编号合并为范围，避免重复列出整个保守清单。 */
function compactInputSets(inputSets){
 const unique=new Set();for(const files of Object.values(inputSets))for(const file of files)unique.add(file);
 const files=[...unique].sort(),indices=new Map(files.map((file,index)=>[file,index]));
 const sets=Object.fromEntries(Object.entries(inputSets).map(([key,paths])=>{
  const ranges=[];let from,end;
  const flush=()=>{if(from!==undefined)ranges.push(from===end?from.toString(36):from.toString(36)+'-'+end.toString(36));};
  for(const path of paths){
   const index=indices.get(path);if(from===undefined)from=index;else if(index!==end+1){flush();from=index;}end=index;
  }
  flush();return [key,ranges.join(',')];
 }));
 return {format:'path-ranges-v1',files,sets};
}
/** 仅投影标准输出；完整计划和缓存判定仍使用原对象，不丢校验输入。 */
export function planOutput(plan,verbose){
 if(verbose)return plan;
 const fields=['root','cache','evidence','dist','resultsFile','baseline','port','portEnd','speed','logicalCores','concurrency','args','noCache','excluded','exclusionDetails','discovery','selection','requiresDist','expectedFailures','node','configFiles','driverInputs','buildEstimates','bundleEstimate','quick'];
 const testFields=['script','baseScript','family','outside','isolateEvidence','expectedFailure','requiresDist','shard','group','timeoutMs','timingSensitive','exclusive','timingReason','dependencies','lane','audit','redirects','expectedCases','estimatedMs','durationSource','smoke','alwaysRun'];
 const tests=plan.tests.map(test=>({...outputFields(test,testFields),inputs:outputFields(test.inputs,['mode','fixtureRoots','fixturesDeclared','fileSet','fixtureSet'])}));
 const inputSets=compactInputSets(Object.fromEntries([...new Set(tests.map(t=>t.inputs.fileSet))].map(key=>[key,plan.inputSets[key]])));
 const fixtureSets=Object.fromEntries(Object.entries(plan.fixtureSets).map(([key,fixture])=>[key,{...outputFields(fixture,['roots','excluded','missing','mode']),fileCount:fixture.files.length}]));
 return {...outputFields(plan,fields),tests,inputSets,fixtureSets,outputNote:'输入清单共享路径表与范围编号，可用 restoreInputSet 还原；夹具仅列根路径和数量，省略指纹证据与逐项输入；完整内容请加 --verbose。'};
}
function cacheOutput(report,verbose){
 if(verbose)return report;
 return {...report,tests:report.tests.map(test=>({...test,changes:test.changes.map(change=>{
  if(!change.files)return change;
  return {...change,files:change.files.slice(0,10),fileCount:change.files.length,omittedFiles:Math.max(0,change.files.length-10)};
 })})),outputNote:'文件差异每个分项最多列 10 条；fileCount 为总数，完整差异请加 --verbose。'};
}
const outputError=error=>String(error).replace(/\s+/g,' ').slice(0,800);
async function main(){
 const args=process.argv.slice(2),plan=await createPlan({args});if(args.some(a=>['--list','--dry-run','--inputs'].includes(a))){console.log(JSON.stringify(planOutput(plan,args.includes('--verbose')),null,2));return;}
 if(args.includes('--explain-cache')){console.log(JSON.stringify(cacheOutput(await explainCache(plan),args.includes('--verbose')),null,2));return;}
 if(args.includes('--estimate')){console.log(JSON.stringify(estimatePlan(plan),null,2));return;}
 if(args.includes('--bundle-check')||args.includes('--quick')){
  const bundlePlan=args.includes('--quick')?await createPlan({args:args.filter(a=>a!=='--quick'&&!a.startsWith('--quick-seconds='))}):plan;
  const precheck=await checkBundleProbes(bundlePlan,{onResult:row=>{console.log('BUNDLE '+row.status.toUpperCase()+' '+row.script+' '+row.elapsedMs+'ms'+(row.errors.length?'：'+outputError(row.errors[0].error):''));}});
  console.log(JSON.stringify({mode:'bundle-check',speed:precheck.speed,passed:precheck.passed,failed:precheck.failed,unsupported:precheck.unsupported,partial:precheck.partial,elapsedMs:precheck.elapsedMs,report:join(bundlePlan.evidence,'bundle-check/summary.json'),exitCode:precheck.exitCode}));
  if(args.includes('--bundle-check')||precheck.exitCode){process.exitCode=precheck.exitCode;return;}
 }
 const summary=await runPlan(plan);console.log(JSON.stringify({speed:summary.speed,passed:summary.passed,expectedFailed:summary.expectedFailed,failed:summary.failed,notRun:summary.notRun,unexpectedPasses:summary.unexpectedPasses,cached:summary.cached,elapsedMs:summary.elapsedMs,maxParallel:summary.maxParallel,oldEvidenceChanges:args.includes('--verbose')?summary.oldEvidenceChanges:summary.oldEvidenceChanges.slice(0,10),oldEvidenceChangeCount:summary.oldEvidenceChanges.length,summary:join(plan.evidence,'summary.json'),exitCode:summary.exitCode}));process.exitCode=summary.exitCode;
}
if(process.argv[1]&&resolve(process.argv[1])===runnerFile)await main();
