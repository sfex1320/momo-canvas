import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
const out = process.env.MOMO_QA_EVIDENCE?path.join(process.env.MOMO_QA_EVIDENCE,'occlusion-budget-result.json'):"work/build-cache/qa/test-vector-reference-redraw-budget";
if (isMainThread) {
  await fs.mkdir(path.dirname(out),{recursive:true});
  const req=createRequire(import.meta.url), ts=req('typescript');
  const code=ts.transpileModule(await fs.readFile('src/core/vectorRebuild/referenceRedraw.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
  const worker = new Worker(new URL(import.meta.url),{workerData:{code,cancel:!process.argv.includes('--budget-only')}});
  let started=false;
  const messages=[];
  const result=await new Promise(resolve=>{
    const timer=setTimeout(async()=>{await worker.terminate();resolve({timedOutAfterMs:5000,started,messages});},5000);
    worker.on('message',m=>{messages.push(m);if(m.stage==='started')started=true;if(m.stage==='finished'){clearTimeout(timer);resolve({started,messages});}});
    worker.on('error',e=>{clearTimeout(timer);resolve({started,error:String(e),messages});});
  });
  await fs.writeFile(out,JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2)); assert.equal(result.timedOutAfterMs,undefined,"超时不能作为取消或预算通过"); const final=result.messages.find(m=>m.stage==="finished"); assert.ok(final,"必须产生明确终态"); assert.equal(final.status,"rejected");
  if(process.argv.includes('--budget-only')) { assert.match(final.error,/预算/); assert.equal(final.abortDeliveredAtMs,null); }
  else {
    assert.match(final.error,/AbortError/);
    assert.ok(final.abortDeliveredAtMs>=100&&final.abortDeliveredAtMs<1000,"必须实际递送运行中取消，不能以预算拒绝或超时替代");
    assert.ok(final.abortDeliveredAtMs <= final.elapsedMs, "必须在运行结束前递送取消");
  }
} else {
  const api=await import('data:text/javascript;base64,'+Buffer.from(workerData.code).toString('base64'));
  const source={hash:'a'.repeat(64),width:512,height:512,revision:0},reference={hash:'b'.repeat(64),width:1024,height:1024};
  const geometry={kind:'bezier',contours:[{closed:false,segments:[[[0,512],[333,512],[666,512],[1000,512]]]}]};
  const occluders=Array.from({length:32},(_,mi)=>({targets:['front'],rings:Array.from({length:16},(_,ri)=>Array.from({length:128},(_,i)=>[+(i*7.8+(mi*16+ri)*.001).toFixed(3),i%2===0?511:513]))}));
  const plan={schemaVersion:1,source,reference,referenceToSource:[.5,0,0,.5,0,0],maxResidualPx:.5,objects:[{id:'one',geometry,master:{id:'line',version:'1',sha256:createHash('sha256').update(JSON.stringify(geometry)).digest('hex'),shapeConfirmed:true},front:[{model:[0,0],reference:[0,0]},{model:[1000,0],reference:[1000,0]},{model:[0,1000],reference:[0,1000]}],planar:true,joins:[],style:{fill:'none',stroke:'#000000',strokeWidth:1,opacity:1},occluders}]};
  const ctrl=new AbortController();
  const cancelDelayMs = 100;
  const started = performance.now();
  let abortDeliveredAtMs = null;
  let firstTimerFireMs = null;
  let timerRescheduleCount = 0;
  if (workerData.cancel) {
    const deliverAbort = () => {
      const elapsedMs = performance.now() - started;
      firstTimerFireMs ??= elapsedMs;
      const remainingMs = cancelDelayMs - elapsedMs;
      // 定时器按整数毫秒调度，送达前按记录耗时的时钟复核。
      if (remainingMs > 0) {
        timerRescheduleCount++;
        setTimeout(deliverAbort, Math.ceil(remainingMs));
        return;
      }
      abortDeliveredAtMs = elapsedMs;
      ctrl.abort();
    };
    setTimeout(deliverAbort, cancelDelayMs);
  }
  parentPort.postMessage({stage:'started',planChars:JSON.stringify(plan).length,countedIntersectionWork:65536,cancelScheduledAtMs:workerData.cancel?cancelDelayMs:null});
  let status='done',error;
  try{await api.buildReferenceRedraw(plan,source,reference,ctrl.signal);}catch(e){status='rejected';error=String(e);}
  parentPort.postMessage({stage:'finished',elapsedMs:performance.now()-started,abortDeliveredAtMs,firstTimerFireMs,timerRescheduleCount,status,error});
}
