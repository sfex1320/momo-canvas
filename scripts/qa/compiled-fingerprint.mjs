/** 只按实际模块访问编译；文本、元数据和不完整依赖继续比较原始字节。 */
import {readFile,writeFile,mkdir,rename,unlink,realpath,stat} from 'node:fs/promises';
import {resolve,relative,isAbsolute,dirname,basename,extname} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {performance} from 'node:perf_hooks';

const require=createRequire(import.meta.url);
// pnpm 的依赖可能只挂在 Vite 下；沿现有解析链取项目已安装的 esbuild。
let esbuild;
try{esbuild=require('esbuild');}catch(error){
 if(error.code!=='MODULE_NOT_FOUND')throw error;
 esbuild=createRequire(require.resolve('vite/package.json'))('esbuild');
}
const hash=bytes=>createHash('sha256').update(bytes).digest('hex'),hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const slash=value=>value.replaceAll('\\','/'),identity=value=>process.platform==='win32'?value.toLowerCase():value;
const within=(root,file)=>{const rel=relative(root,file);return !isAbsolute(rel)&&!rel.split(/[\\/]/).includes('..');};
const moduleSources=new Set(['node-load','node-resolve','commonjs','esbuild','vite']);
const codeLoaders={'.ts':'ts','.tsx':'tsx','.mts':'ts','.cts':'ts','.js':'js','.jsx':'jsx','.mjs':'js','.cjs':'js'};
const cacheSchemaVersion=1,cacheMaxBytes=16*1024*1024;
export const compiledTransformOptions=Object.freeze({target:'esnext',legalComments:'none',minifyWhitespace:true,minifyIdentifiers:false,minifySyntax:false,treeShaking:false,jsx:'automatic',jsxImportSource:'react',charset:'utf8'});
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
const integrity=(key,sha256)=>hash(JSON.stringify([key,sha256]));

function rawReason(path,{mode,access,forceRawReason,enumerated}){
 if(forceRawReason)return forceRawReason;
 if(mode!=='runtime')return '依赖采集不完整，按原始字节计算';
 if(enumerated)return '文件曾被目录枚举，按原始字节计算';
 const name=basename(path);
 if(/^(?:package\.json|package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.ya?ml|yarn\.lock|bun\.lockb?|tsconfig.*\.json|vite\.config\.[cm]?[jt]s)$/i.test(name))return '配置或锁文件，按原始字节计算';
 if(/(?:^|\/)test-[^/]+\.(?:[cm]?[jt]s|[jt]sx)$/i.test(path)||/\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(name))return '测试脚本本身，按原始字节计算';
 if(!codeLoaders[extname(path).toLowerCase()])return '非代码文件，按原始字节计算';
 if(access?.access!=='module'||!Array.isArray(access.sources)||!access.sources.length||!access.sources.every(source=>moduleSources.has(source)))return '曾按数据读取或访问方式未知，按原始字节计算';
 return undefined;
}

/** 一次实例对应一份输入快照；磁盘只存有完整键与校验码的编译摘要。 */
export function createDependencyHasher({root=process.cwd(),cacheFile,esbuildVersion=esbuild.version,transformOptions={},maxEntries=20000}={}){
 root=resolve(root);cacheFile=resolve(root,cacheFile??'work/build-cache/integ-cache/compiled-hashes.json');
 if(!within(root,cacheFile))throw Error('编译指纹缓存必须在当前工作区');
 if(!Number.isSafeInteger(maxEntries)||maxEntries<1)throw Error('编译指纹缓存上限必须是正整数');
 const stats={transformMs:0,transforms:0,persistentHits:0,persistentMisses:0,memoryHits:0,errors:0};
 const paths=new Map(),snapshots=new Map(),compiled=new Map();let cachePromise,dirty=false;
 // 可调项用于选项版本验收；固定的安全选项不能被调用方改成压缩或模块转换。
 const options={...compiledTransformOptions,...transformOptions,target:'esnext',legalComments:'none',minifyWhitespace:true,minifyIdentifiers:false,minifySyntax:false,treeShaking:false,jsx:'automatic'};
 for(const key of ['format','bundle','sourcefile','sourcemap','minify'])delete options[key];
 async function cache(){
  if(!cachePromise)cachePromise=(async()=>{
   try{
    const info=await stat(cacheFile);if(info.size>cacheMaxBytes)return new Map();
    const saved=JSON.parse(await readFile(cacheFile,'utf8'));if(saved?.schemaVersion!==cacheSchemaVersion||!saved.entries||typeof saved.entries!=='object'||Array.isArray(saved.entries))return new Map();
    const entries=[];
    for(const [key,row]of Object.entries(saved.entries))if(hex(key)&&row&&hex(row.sha256)&&row.integrity===integrity(key,row.sha256)&&Number.isFinite(row.usedAt))entries.push([key,row]);
    return new Map(entries.sort((a,b)=>b[1].usedAt-a[1].usedAt).slice(0,maxEntries));
   }catch{return new Map();}
  })();
  return cachePromise;
 }
 async function canonical(path){
  const file=resolve(root,path),key=identity(file);
  if(!within(root,file))throw Error('依赖文件必须在当前工作区');
  if(!paths.has(key))paths.set(key,(async()=>{
   const actual=await realpath(file).catch(()=>file);
   if(!within(root,actual))return {file,path:slash(relative(root,file)),key,external:true};
   return {file:actual,path:slash(relative(root,actual)),key:identity(actual)};
  })());
  return paths.get(key);
 }
 async function snapshot(path){
  const file=await canonical(path);
  if(!snapshots.has(file.key))snapshots.set(file.key,(async()=>{
   const bytes=file.external?undefined:await readFile(file.file).catch(()=>undefined);
   return {...file,bytes,rawSha256:bytes===undefined?null:hash(bytes)};
  })());
  return snapshots.get(file.key);
 }
 async function raw(path){return (await snapshot(path)).rawSha256;}
 async function digest(path,context={}){
  const input=await snapshot(path),{rawSha256}=input,access=context.access;
  const sources=Array.isArray(access?.sources)?[...new Set(access.sources)].sort():[];
  const result={path:input.path,sha256:rawSha256,rawSha256,hashKind:'raw',hashReason:rawReason(input.path,{mode:context.mode??'runtime',...context}),access:access?.access==='module'&&sources.length&&sources.every(source=>moduleSources.has(source))?'module':'data',sources};
  if(input.bytes===undefined){result.hashReason=input.external?'链接指向工作区外，保守记录为缺失输入':'文件缺失或不可读取，按原始字节计算';return result;}
  if(result.hashReason)return result;
  const loader=codeLoaders[extname(input.path).toLowerCase()],actualOptions={...options,loader};
  const key=hash(JSON.stringify(stable({rawSha256,esbuildVersion,options:actualOptions})));
  if(compiled.has(input.key)){stats.memoryHits++;return {...result,...await compiled.get(input.key)};}
  compiled.set(input.key,(async()=>{
   const entries=await cache(),cached=entries.get(key);
   if(cached){stats.persistentHits++;cached.usedAt=Date.now();return {sha256:cached.sha256,hashKind:'compiled',hashReason:'仅按模块加载，比较去类型和注释后的编译产物'};}
   stats.persistentMisses++;stats.transforms++;const start=performance.now();
   try{
    const output=esbuild.transformSync(input.bytes.toString('utf8'),actualOptions),sha256=hash(output.code);
    entries.set(key,{sha256,integrity:integrity(key,sha256),usedAt:Date.now()});dirty=true;
    return {sha256,hashKind:'compiled',hashReason:'仅按模块加载，比较去类型和注释后的编译产物'};
   }catch{
    stats.errors++;return {sha256:rawSha256,hashKind:'raw',hashReason:'编译失败，退回原始字节计算'};
   }finally{stats.transformMs+=performance.now()-start;}
  })());
  return {...result,...await compiled.get(input.key)};
 }
 async function flush(){
  if(!dirty)return {written:false};const entries=await cache();
  const rows=[...entries].sort((a,b)=>b[1].usedAt-a[1].usedAt).slice(0,maxEntries);let text=JSON.stringify({schemaVersion:cacheSchemaVersion,entries:Object.fromEntries(rows)});
  // 固定条目数之外也限制文件体积，避免坏缓存或未来字段膨胀拖慢启动。
  while(Buffer.byteLength(text)>cacheMaxBytes&&rows.length){rows.pop();text=JSON.stringify({schemaVersion:cacheSchemaVersion,entries:Object.fromEntries(rows)});}
  const temporary=cacheFile+'.'+process.pid+'.'+randomUUID()+'.tmp';
  try{await mkdir(dirname(cacheFile),{recursive:true});await writeFile(temporary,text);await rename(temporary,cacheFile);dirty=false;return {written:true,entries:rows.length};}
  catch(error){return {written:false,error:error.message};}
  finally{await unlink(temporary).catch(()=>{});}
 }
 return {digest,raw,flush,stats};
}
