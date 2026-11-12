import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const out=resolve(process.argv[2]??(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/test-model-request-scope'));await mkdir(out,{recursive:true});
const q={hits:0};globalThis.__requestScopeQA=q;
const ports={
 './http':'export const xfetch=()=>{throw Error("禁止联网")};export const trimBase=v=>v;export const readErrorBody=async()=>"error";',
 // GIF/SVG 转换由真实浏览器用例覆盖；本桩只保留既有静态参考，不接执行入口。
 '../imageUpload': "export const prepareImageReference=async s=>{const lower=s.toLowerCase(),path=lower.split('?')[0].split('#')[0];if(lower.startsWith('data:image/gif')||lower.startsWith('data:image/svg+xml')||path.endsWith('.gif')||path.endsWith('.svg'))throw Error('本用例禁止执行 GIF/SVG 转换');return s;};",
 '../utils':'export const shrinkForVision=async x=>x;',
 '../modelMeta':'export const builtinSearchTools=()=>undefined;export const anthropicWebSearchTools=()=>undefined;',
 './ollama':'export const ollamaCompletionDiagnostic=()=>"";export const streamOllamaChat=()=>{throw Error("禁止本地模型")};',
 './localLlm':'export const ensureRunningFromCard=()=>{throw Error("禁止启动模型")};export const isLocalGgufCard=()=>false;',
 '../codexBridge':`export async function codexText(request,signal){const q=globalThis.__requestScopeQA;signal.throwIfAborted();q.hits++;if(q.fail)throw Error('受控服务失败');await q.hold;return {text:'真实端口隔离响应'};}`,
};
const b=await build({stdin:{contents:'export {chatStream} from "./src/core/services/llm"; export {installModelRequestScope} from "./src/core/services/modelRequestScope";',resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'只隔离模型服务IO，作用域与服务调用链保留原代码',setup(b){b.onResolve({filter:/.*/},a=>a.importer.endsWith('llm.ts')&&Object.hasOwn(ports,a.path)?{path:a.path,namespace:'qa'}:undefined);b.onLoad({filter:/.*/,namespace:'qa'},a=>({contents:ports[a.path],loader:'js'}));}}]});const f=join(out,'actual-llm-scope.cjs');await writeFile(f,b.outputFiles[0].contents);const m=require(f);
const checks=[];async function check(name,fn){q.hits=0;q.fail=false;delete q.hold;try{await fn();checks.push({name,passed:true});console.log('PASS '+name);}catch(e){checks.push({name,passed:false,error:e.message});console.error('FAIL '+name+': '+e.message);}}
const card={id:'member',name:'会员',model:'codex-chat',protocol:'codex',apiKey:'NEVER_LOG_THIS'},request=()=>m.chatStream(card,[{role:'user',text:'当前任务'}]);
await check('无作用域时原服务返回与调用行为不变',async()=>{assert.equal((await request()).text,'真实端口隔离响应');assert.equal(q.hits,1);});
await check('意图先持久化，原服务只调用一次，超上限在服务前拒绝',async()=>{const log=[];const scope=m.installModelRequestScope({maxCalls:1,assertCurrent(){},record(records){log.push({hits:q.hits,records});}});try{await request();assert.equal(log[0].hits,0);assert.equal(log[0].records[0].status,'intent');assert.equal(log[1].records[0].status,'received');await assert.rejects(request(),/上限/);assert.equal(q.hits,1);assert.ok(!JSON.stringify(log).includes('NEVER_LOG_THIS'));}finally{scope.release();}});
await check('失败占用一次未知记录，不以失败释放预算自动重发',async()=>{q.fail=true;const scope=m.installModelRequestScope({maxCalls:1,assertCurrent(){},record(){}});try{await assert.rejects(request(),/受控服务失败/);assert.equal(scope.snapshot()[0].status,'unknown');await assert.rejects(request(),/上限/);assert.equal(q.hits,1);}finally{scope.release();}});
await check('持久化失败关闭本轮且不提交原服务',async()=>{const scope=m.installModelRequestScope({maxCalls:3,assertCurrent(){},record(){throw Error('磁盘失败');}});try{await assert.rejects(request(),/保存失败/);await assert.rejects(request(),/上限/);assert.equal(q.hits,0);}finally{scope.release();}});
await check('任务归属变化先拒绝，不占新请求或修改原记录',async()=>{const scope=m.installModelRequestScope({maxCalls:3,assertCurrent(){throw Error('画布变化');},record(){}});try{await assert.rejects(request(),/画布变化/);assert.equal(scope.snapshot().length,0);assert.equal(q.hits,0);}finally{scope.release();}});
await check('并发请求不穿透上限，在途不能释放后另开作用域',async()=>{let release;q.hold=new Promise(r=>release=r);const scope=m.installModelRequestScope({maxCalls:1,assertCurrent(){},record(){}});const first=request();try{await Promise.resolve();assert.throws(()=>scope.release(),/在途/);assert.throws(()=>m.installModelRequestScope({maxCalls:1,assertCurrent(){},record(){}}),/已存在/);await assert.rejects(request(),/上限/);release();await first;assert.equal(q.hits,1);}finally{release();await first;scope.release();}});
await check('释放后的新独立任务重新计自己的范围，不污染下一任务',async()=>{const first=m.installModelRequestScope({maxCalls:1,assertCurrent(){},record(){}});await request();first.release();const next=m.installModelRequestScope({maxCalls:1,assertCurrent(){},record(){}});try{assert.equal(next.snapshot().length,0);await request();assert.equal(next.snapshot().length,1);assert.equal(first.snapshot().length,1);}finally{next.release();}});
await writeFile(join(out,'result.json'),JSON.stringify({checks,realModelCalls:0,scope:'实际chatStream及原请求作用域，模型服务端口隔离；不冒称真实模型'},null,2));if(checks.some(c=>!c.passed))process.exitCode=1;
