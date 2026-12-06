/** 编译指纹的纯离线边界；不启动真实业务测试、浏览器或模型。 */
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {resolve,join,dirname,relative,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {createDependencyHasher,compiledTransformOptions} from './qa/compiled-fingerprint.mjs';

const out=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/stk3-r/compiled-selftest');
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??out),workspace=process.cwd();
for(const path of [out,evidence]){
 const rel=relative(workspace,path);
 assert.ok(/^G:[\\/]/i.test(path)&&!isAbsolute(rel)&&!rel.split(/[\\/]/).includes('..'),'临时文件必须在当前 G 盘工作区');
 await mkdir(path,{recursive:true});
}
if(process.env.MOMO_QA_PORT!==undefined){const port=Number(process.env.MOMO_QA_PORT);assert.ok(Number.isInteger(port)&&port>=1&&port<=65535,'接受驱动分配的合法端口');}
const root=await mkdtemp(join(out,'case-')),cacheFile=join(root,'work/compiled-hashes.json');
const moduleAccess={access:'module',sources:['esbuild']},dataAccess={access:'data',sources:['esbuild','fs']};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),checks=[];
const put=async(file,text)=>{await mkdir(dirname(join(root,file)),{recursive:true});await writeFile(join(root,file),text);};
const hasher=options=>createDependencyHasher({root,cacheFile,...options});
async function digest(text,{file='src/value.ts',context={access:moduleAccess},options={}}={}){
 await put(file,text);const instance=hasher(options),row=await instance.digest(file,context);await instance.flush();return {row,stats:{...instance.stats}};
}
async function equivalent(name,a,b,file='src/value.ts'){
 const first=await digest(a,{file}),second=await digest(b,{file});
 assert.equal(first.row.hashKind,'compiled',name);assert.equal(second.row.hashKind,'compiled',name);
 assert.notEqual(first.row.rawSha256,second.row.rawSha256,name+' 原始字节应不同');
 assert.equal(first.row.sha256,second.row.sha256,name+' 运行时代码不变');checks.push(name);
}
async function changed(name,a,b,file='src/value.ts'){
 const first=await digest(a,{file}),second=await digest(b,{file});
 assert.equal(first.row.hashKind,'compiled',name);assert.equal(second.row.hashKind,'compiled',name);
 assert.notEqual(first.row.sha256,second.row.sha256,name+' 必须使缓存失效');checks.push(name);
}

await equivalent('普通注释','export const value=1;','// 只改注释\nexport const value=1; /* 末尾 */');
await equivalent('版权与保留注释','export const value=1;','/*! 保留注释也去掉 */\nexport const value=1;');
await equivalent('类型标注','export const value:number=1;','export const value:1|number=1;');
await equivalent('import type',"export const value=1;","import type {Missing} from './types';export const value=1;");
await equivalent('interface',"export interface Shape {a:string};export const value=1;","export interface Shape {a:string;b?:number};export const value=1;");
await equivalent('仅类型声明文件','export interface Shape {a:string}','export interface Shape {a:string;b?:number}', 'src/value.d.ts');
await equivalent('CRLF 与 LF','export const value=1;\nexport function get(){\n return value;\n}\n','export const value=1;\r\nexport function get(){\r\n return value;\r\n}\r\n');
await equivalent('TSX 类型与注释','export const View=({a}:{a:string})=><div>{a}</div>;','/* 注释 */ export const View=({a}:{a:string;b?:number})=><div>{a}</div>;','src/view.tsx');
await changed('常量','export const value=1;','export const value=2;');
await changed('表达式','export const value=a+b;','export const value=a-b;');
await changed('运行时导入值',"import {first} from './dep';export const value=first;","import {second} from './dep';export const value=second;");
await changed('运行时导入路径',"import {value} from './a';export {value};","import {value} from './b';export {value};");
await changed('enum','export enum State {Ready=1};','export enum State {Ready=2};');
await changed('运行时 JSX','export const View=()=> <div/>;','export const View=()=> <span/>;','src/view.jsx');
for(const extension of ['ts','tsx','mts','cts','js','mjs','cjs','jsx']){
 const {row}=await digest('export const value=1;',{file:'src/ext.'+extension});assert.equal(row.hashKind,'compiled',extension+' loader');
}
checks.push('八种代码扩展名');
assert.equal(compiledTransformOptions.target,'esnext');assert.equal(compiledTransformOptions.legalComments,'none');
assert.equal(compiledTransformOptions.minifyWhitespace,true);assert.equal(compiledTransformOptions.minifyIdentifiers,false);assert.equal(compiledTransformOptions.minifySyntax,false);
assert.equal(compiledTransformOptions.jsx,'automatic');assert.equal(compiledTransformOptions.format,undefined);
checks.push('转换选项不改名、不语法压缩、保留模块格式');
const cjs=await digest('module.exports={value:1};',{file:'src/format.cjs'});assert.equal(cjs.row.hashKind,'compiled');
await put('src/mixed.ts','export const mixed:number=1;');const mixed=hasher();
assert.equal((await mixed.digest('src/mixed.ts',{access:moduleAccess})).hashKind,'compiled');
const mixedRaw=await mixed.digest('src/mixed.ts',{access:dataAccess});assert.equal(mixedRaw.hashKind,'raw');assert.equal(mixedRaw.sha256,mixedRaw.rawSha256);
assert.equal(await mixed.raw('src/mixed.ts'),mixedRaw.rawSha256);checks.push('同一实例中的模块与文本访问不能互相覆盖');

for(const [name,context]of [
 ['任何数据读取优先原始字节',{access:dataAccess}],
 ['未知来源优先原始字节',{access:{access:'module',sources:['unknown']}}],
 ['缺访问证据优先原始字节',{}],
 ['保守模式优先原始字节',{mode:'conservative',access:moduleAccess}],
 ['目录枚举优先原始字节',{enumerated:true,access:moduleAccess}],
 ['类型检查优先原始字节',{access:moduleAccess,forceRawReason:'类型检查'}],
 ['raw 导入优先原始字节',{access:{access:'module',sources:['vite-raw']}}],
 ['混合来源优先原始字节',{access:{access:'module',sources:['esbuild','fs']}}],
]){
 const source='// 内容也是输入\nexport const value:number=1;', {row}=await digest(source,{context});
 assert.equal(row.hashKind,'raw',name);assert.equal(row.sha256,sha(source),name);assert.ok(row.hashReason,name);checks.push(name);
}
for(const file of ['scripts/test-sample.mjs','src/value.test.ts','package.json','pnpm-lock.yaml','package-lock.json','yarn.lock','bun.lock','tsconfig.json','tsconfig.node.json','vite.config.ts','src/view.css','src/data.json','src/view.html','src/picture.png']){
 const source=file.endsWith('.json')?'{}':'// 原始内容\nexport const value=1;', {row}=await digest(source,{file});
 assert.equal(row.hashKind,'raw',file+' 必须原始哈希');assert.equal(row.sha256,sha(source));
}
checks.push('测试、配置、锁文件与非代码保持原始字节');
const invalid=await digest('export const = ;');assert.equal(invalid.row.hashKind,'raw');assert.equal(invalid.row.sha256,invalid.row.rawSha256);assert.match(invalid.row.hashReason,/编译|转换|语法/);assert.equal(invalid.stats.errors,1);
checks.push('语法错误回退且不抛出');
const absent=await hasher().digest('src/missing.ts',{access:moduleAccess});assert.equal(absent.hashKind,'raw');assert.equal(absent.sha256,null);
checks.push('缺失文件回退');

const sample='export const stable = 71811;',file='src/persistent.ts';await put(file,sample);
const first=hasher();const cold=await first.digest(file,{access:moduleAccess});await first.flush();assert.equal(first.stats.transforms,1);
const second=hasher();const warm=await second.digest(file,{access:moduleAccess});assert.equal(warm.sha256,cold.sha256);assert.equal(second.stats.transforms,0);assert.equal(second.stats.persistentHits,1);
await second.digest(file,{access:moduleAccess});assert.equal(second.stats.memoryHits,1);assert.equal(second.stats.transforms,0);
if(process.platform==='win32'){const alias=await second.digest('SRC/PERSISTENT.TS',{access:moduleAccess});assert.equal(alias.sha256,warm.sha256);assert.equal(second.stats.transforms,0);assert.equal(alias.path,file);}
checks.push('同路径内存快照、Windows 大小写与跨运行缓存命中');
const changedVersion=hasher({esbuildVersion:'测试版本-'+Date.now()});await changedVersion.digest(file,{access:moduleAccess});assert.equal(changedVersion.stats.transforms,1);assert.equal(changedVersion.stats.persistentHits,0);await changedVersion.flush();
const changedOptions=hasher({transformOptions:{charset:'ascii'}});await changedOptions.digest(file,{access:moduleAccess});assert.equal(changedOptions.stats.transforms,1);assert.equal(changedOptions.stats.persistentHits,0);await changedOptions.flush();
checks.push('esbuild 版本和编译选项变化均失效');
await put(file,'export const stable = 71812;');const changedRaw=hasher();assert.notEqual((await changedRaw.digest(file,{access:moduleAccess})).sha256,cold.sha256);assert.equal(changedRaw.stats.transforms,1);await changedRaw.flush();
checks.push('原始 sha 变化检查新的编译产物');
await writeFile(cacheFile,'{"损坏":');const repaired=hasher();const rebuilt=await repaired.digest(file,{access:moduleAccess});assert.equal(rebuilt.hashKind,'compiled');assert.equal(repaired.stats.transforms,1);await repaired.flush();
const repairedFile=JSON.parse(await readFile(cacheFile,'utf8'));assert.ok(repairedFile&&typeof repairedFile==='object');
checks.push('损坏缓存丢弃重建');
const bounded=hasher({maxEntries:2});for(let index=0;index<5;index++){const file='src/bounded-'+index+'.ts';await put(file,'export const unique='+index+';');await bounded.digest(file,{access:moduleAccess});}await bounded.flush();
const limited=JSON.parse(await readFile(cacheFile,'utf8'));assert.ok(Object.keys(limited.entries).length<=2,'磁盘缓存条目有上限');
checks.push('持久缓存条目上限');
assert.ok(first.stats.transformMs>=0&&Number.isFinite(first.stats.transformMs));
const report={passed:true,exitCode:0,checks,root,compilation:{cold:first.stats,warm:second.stats,changedVersion:changedVersion.stats,changedOptions:changedOptions.stats}};
await writeFile(join(evidence,'compiled-fingerprint-results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
