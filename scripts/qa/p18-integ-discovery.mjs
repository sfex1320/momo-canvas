/** 默认全收录；旧家族仅用于 --outside-only，逐项登记不得用通配符。 */
import {readFile} from 'node:fs/promises';
import {readDirectoryNames as readdir} from './deps-hook.mjs';
import {join} from 'node:path';
export const registryPath='scripts/qa/p18-integ-outside.json';
const formerSuites=new Set(['test-parts-p5b-suite.mjs','test-parts-p6b-suite.mjs','test-parts-p6c-suite.mjs','test-parts-p11-regression.mjs','test-parts-w5-regression.mjs','test-parts-selection-regressions.mjs','test-p13-perf-suite.mjs','test-vector-vspeed-suite.mjs']);
export const legacyTest=input=>{const name=input.split("#")[0];return ["p12-text-real-e2e.mjs","p13-vguard-snapshot-fixtures.mjs"].includes(name)||!formerSuites.has(name)&&/^test-(parts-|vector-|quick-elements|planar-step|photoshop-tiff|run-chips|run-window|run-task-coverage|run-log-submissions|run-flow-outcome|p13-integration|p13-integ-driver|enhance-(?:seedvr|visibility|engines|vector|vector-precheck)\.mjs$)/.test(name)&&name.endsWith('.mjs');};
export const testFile=name=>name.startsWith('src/')?name.split('#')[0]:'scripts/'+name.split('#')[0];
export function testFamily(name){
 if(name.startsWith('src/'))return 'core';
 if(name.startsWith('test-local-mcp-'))return 'mcp';
 if(name.startsWith('test-quick-elements'))return 'quick-elements';
 return name.replace(/^test-/,'').split(/[-.]/)[0];
}
export async function discoverTests(root){
 const names=(await readdir(join(root,'scripts'))).filter(n=>/^test-.*\.mjs$/.test(n));
 async function visit(dir){for(const entry of await readdir(join(root,dir),{withFileTypes:true}).catch(error=>{if(error.code==='ENOENT')return [];throw error;})){const file=dir+'/'+entry.name;if(entry.isSymbolicLink())continue;if(entry.isDirectory())await visit(file);else if(entry.isFile()&&entry.name.endsWith('.test.ts'))names.push(file);}}
 await visit('src');return names.sort();
}
export async function readOutsideRegistry(root){
 let data;try{data=JSON.parse(await readFile(join(root,registryPath),'utf8'));}catch(error){if(error.code==='ENOENT')return {exclusions:{},expectedFailures:{}};throw Error(registryPath+' 无法读取：'+error.message);}
 if(!data||typeof data!=='object'||Array.isArray(data))throw Error(registryPath+' 必须是对象');
 for(const key of Object.keys(data))if(!['exclusions','expectedFailures','description'].includes(key))throw Error(registryPath+' 未知字段：'+key);
 const categories=new Set(['python','comfy','gpu','network','paid-model','native-app']);
 for(const key of ['exclusions','expectedFailures']){
  data[key]??={};if(typeof data[key]!=='object'||Array.isArray(data[key]))throw Error(key+' 必须为逐项对象');
  for(const [name,row]of Object.entries(data[key])){
   if(!/^(?:test-[\w.-]+\.mjs|src\/(?:[\w.-]+\/)*[\w.-]+\.test\.ts|p12-text-real-e2e\.mjs)$/.test(name)||name.split('/').includes('..'))throw Error('登记项必须为测试文件名：'+name);
   if(!row||typeof row.reason!=='string'||!row.reason.trim())throw Error(name+' 缺少登记原因');
   if(key==='exclusions'&&!categories.has(row.category))throw Error(name+' 排除原因类别无效');
   if(key==='expectedFailures'){
    if(data.exclusions[name])throw Error(name+' 不能同时排除和预期失败');
    if(typeof row.signature!=='string'||!row.signature.trim())throw Error(name+' 缺少预期失败 signature');
    try{new RegExp(row.signature);}catch{throw Error(name+' 的 signature 无效');}
   }
  }
 }
 return data;
}
/** 只有登记的非零失败才降级；超时、信号和无关 JS 崩溃仍属失败。 */
export function classifyOutsideFailure(known,result,log){
 if(result.notRun)return 'not-run';if(result.code===0)return 'passed';
 if(!known||result.code!==1||result.timedOut||result.signal||result.error||/\b(?:TypeError|ReferenceError|SyntaxError|RangeError):/.test(log))return 'failed';
 return new RegExp(known.signature).test(log)?'expected-failure':'failed';
}
export const productionTests=new Set(['test-parts-p5b-suite.mjs','test-parts-p6b-suite.mjs','test-parts-p6c-suite.mjs','test-vector-vspeed-suite.mjs','test-enhance-hybrid-worker.mjs','test-enhance-worker.mjs','test-p18-w4-panels.mjs','test-p18-w4-startup.mjs','test-p18-w4-bundle.mjs']);
