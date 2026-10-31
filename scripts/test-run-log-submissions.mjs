import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
let serial=0;globalThis.__logTest={uid:()=>String(++serial)};
const mocks={ '../persist.ts':'export const loadJSON=async()=>[];export const saveJSON=async()=>{};', '../utils.ts':'export const uid=()=>globalThis.__logTest.uid();' };
const built=await build({entryPoints:['src/core/stores/logStore.ts'],bundle:true,write:false,platform:'node',format:'cjs',logLevel:'silent',plugins:[{name:'隔离日志持久化',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'host'}:undefined);b.onLoad({filter:/.*/,namespace:'host'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,require);const {useRunLog,registerSecretSource,sanitizeBody}=mod.exports;
const push=(method,reqBody,respBody='ok',url='http://127.0.0.1:11434/api/chat',error)=>useRunLog.getState().push({ts:Date.now(),method,url,status:200,ok:true,durMs:1,reqBody,respBody,error});
push('POST','{"model":"9b"}','响应9b');push('POST','{"model":"27b"}','响应27b');let es=useRunLog.getState().entries;
assert.equal(es.length,2,'不同模型的POST请求必须各自留条，不能把9b请求与27b响应拼在一起');assert.equal(es[0].reqBody,'{"model":"27b"}');assert.equal(es[1].respBody,'响应9b');assert.ok(es.every(e=>e.count===1));
push('POST','{"model":"27b"}','第二次响应27b');assert.equal(useRunLog.getState().entries.length,3,'同体重复提交也必须可数');
for(const method of ['PUT','PATCH','DELETE']){push(method,'同体');push(method,'同体');assert.equal(useRunLog.getState().entries[0].count,1);}
push('GET',undefined,'排队','http://local/status/1');push('GET',undefined,'完成','http://local/status/1');es=useRunLog.getState().entries;assert.equal(es[0].count,2);assert.equal(es[0].respBody,'完成');
push('GET','不同GET体','ok','http://local/status/1');assert.equal(useRunLog.getState().entries[0].count,1);
push('GET',undefined,'ok','http://local/status/1','网络错误');assert.equal(useRunLog.getState().entries[0].count,1);
registerSecretSource(()=>['unit-secret-key-123']);assert.ok(!sanitizeBody('unit-secret-key-123').includes('unit-secret-key-123'));assert.ok(sanitizeBody('x'.repeat(3000)).includes('已截断'));
console.log('PASS：POST逐次保留请求/响应，同体重复提交仍独立；仅无体GET轮询合并；脱敏/截断保留');
