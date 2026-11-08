/** 隔离 Worker 协议：检查点淘汰不能终止其它候选正在执行的任务。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {build,out} from './vector-structured-test-utils.mjs';
const bundle=await build({entryPoints:['src/core/vectorRebuild/structured/client.ts'],bundle:true,write:false,format:'esm',platform:'node'}),file=out+'/client-contract.mjs';await fs.writeFile(file,bundle.outputFiles[0].text);
const api=await import(pathToFileURL(file).href+'?'+Date.now()),original=globalThis.Worker,pool=[];
globalThis.Worker=class{
 constructor(){pool.push(this);}
 postMessage(message){this.message=message;}
 terminate(){this.terminated=true;}
 reply(id){this.onmessage?.({data:{type:'result',result:{id},checkpoint:{id}}});}
};
try{
 const a=api.startStructuredRedraw({}, {candidateId:'a',sourceHash:'image-a'});pool[0].reply('a');await a.promise;
 const b=api.startStructuredRedraw({}, {candidateId:'b',sourceHash:'image-b'});pool[1].reply('b');await b.promise;
 const options={recover:async()=>{throw Error('协议测试不可恢复原图');}};
 const pendingA=api.startRefitParts('a',{}, {},options),pendingB=api.startRefitParts('b',{}, {},options);
 const c=api.startStructuredRedraw({}, {candidateId:'c',sourceHash:'image-c'});pool[2].reply('c');await c.promise;
 assert.equal(!!pool[0].terminated,false,'淘汰主线程检查点不得终止正在调节的 a Worker');
 assert.equal(!!pool[1].terminated,false,'不得影响正在调节的 b Worker');
 pool[0].reply('a');await pendingA.promise;pool[1].reply('b');await pendingB.promise;
 console.log('PASS：第三候选检查点写入不终止其它在途任务，所有请求正常完成');
 for(const mode of ['同一 tick','结果先一个微任务','取消先一个微任务'])for(const useSignal of [true,false]){
   const id=`race-${mode}-${useSignal}`,controller=new AbortController();
   const task=api.startRefitParts(id,{}, {},{...options,signal:controller.signal}),worker=pool.at(-1),late=worker.onmessage;
   const rejected=assert.rejects(task.promise,{name:'AbortError'},`${mode} 应丢弃取消的结果`);
   const cancel=()=>useSignal?controller.abort():task.cancel();
   if(mode==='取消先一个微任务'){cancel();await Promise.resolve();late({data:{type:'refitResult',result:{id}}});}
   else {worker.reply(id);if(mode==='结果先一个微任务')await Promise.resolve();cancel();}
   await rejected;
   assert.equal(worker.onmessage,null,'请求结束必须清除消息入口');api.releaseStructuredSession(id);
 }
 console.log('PASS：同 tick、结果先/后一个微任务，signal/显式取消均拒绝迟到结果');
}finally{for(const id of ['a','b','c'])api.releaseStructuredSession(id);if(original===undefined)delete globalThis.Worker;else globalThis.Worker=original;}
