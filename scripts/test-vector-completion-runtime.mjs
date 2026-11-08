/** P13-W5：真实结构化收尾 Worker、取消、逐字节产物与资源回收。 */
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {realHarness,evidence} from './test-parts-perf-real-runtime.mjs';
const result={};let h;
try{
 h=await realHarness('completion',{plugin:{name:'inspect-structured-session-lifetime',enforce:'pre',transform(code,id){if(id.replaceAll('\\','/').split('?')[0].endsWith('/structured/client.ts'))return code+'\nexport const __sessionStats=()=>({workers:workers.size,checkpoints:checkpoints.size,busy:[...workers.values()].filter(e=>e.busy).length});\nexport const __discardSessionSource=id=>discard(sourceFor(id));';}}});
 result.worker=await h.page.evaluate(async()=>{
  const client=await import('/src/core/vectorRebuild/structured/client.ts');
  if(typeof client.prepareStructuredOutput!=='function')throw Error('完成结果尚未交给独立 Worker');
  const {structuredRedraw}=await import('/src/core/vectorRebuild/structured/pipeline.ts');
  const {createOffscreenRasterBackend}=await import('/src/core/vectorRebuild/structured/backend.ts');
  const local=await import('/src/core/vectorRebuild/structuredRender.ts');
  const width=64,height=48,rgba=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)rgba.set(x>10&&x<50&&y>8&&y<40?(x<14||y<12||x>46||y>36?[15,25,35,255]:[30,90,200,255]):[255,255,255,255],(y*width+x)*4);
  const input={width,height,rgba,options:{gradient:'off',layering:'cutout',tolerance:1,computeDevice:'cpu',partEngine:'geometry',colorCount:4}};
  const result=await structuredRedraw(input,createOffscreenRasterBackend());
  const request={result,tolerance:1,background:null,masks:[],semantic:false},expected=await local.prepareStructuredOutputLocal(request);
  const Original=window.Worker,live=new Set(),releaseMessages=[];let created=0;
  window.Worker=class extends Original{constructor(...args){super(...args);live.add(this);created++;}postMessage(...args){if(args[0]?.type==='release')releaseMessages.push(args[0].candidateId);return super.postMessage(...args);}terminate(){live.delete(this);super.terminate();}};
  try{
    const stages=[],actual=await client.prepareStructuredOutput(request,{onProgress:p=>stages.push(p)});
    if(actual.svg!==expected.svg||JSON.stringify(actual.structured)!==JSON.stringify(expected.structured)||actual.bytes.length!==expected.bytes.length||!actual.bytes.every((n,i)=>n===expected.bytes[i]))throw Error('Worker/原收尾输出字节不同');
    if(live.size)throw Error('结果交付后收尾 Worker 未释放');
    const ctrl=new AbortController(),pending=client.prepareStructuredOutput(request,{signal:ctrl.signal});ctrl.abort();let cancelled=false;
    try{await pending;}catch(e){cancelled=e.name==='AbortError';}if(!cancelled||live.size)throw Error('取消未拒绝或未释放 Worker');
    let invalid=false;try{await client.prepareStructuredOutput({...request,tolerance:9});}catch{invalid=true;}if(!invalid||live.size)throw Error('无效结果未拒绝或未释放 Worker');
    const sessions=[];
    for(let i=0;i<3;i++){await client.startStructuredRedraw(input,{candidateId:'qa-session-'+i}).promise;sessions.push(client.__sessionStats());}
    if(sessions.some(s=>s.workers>2||s.checkpoints>2||s.busy))throw Error('拟合会话或检查点无界增长');
    for(let i=0;i<3;i++)client.releaseStructuredSession('qa-session-'+i);
    const released=client.__sessionStats(),releasedCache=client.structuredCacheStats();
    if(released.checkpoints||released.busy||released.workers!==1||live.size!==1||releasedCache.workerCount!==1)throw Error('显式释放后检查点、忙碌状态或常驻 Worker 数量不正确');
    if(JSON.stringify(releaseMessages)!==JSON.stringify(['qa-session-0','qa-session-1','qa-session-2']))throw Error('未向 Worker 发送全部候选的会话释放消息');
    if(!Number.isFinite(releasedCache.totalBytes)||!Number.isFinite(releasedCache.limitBytes)||releasedCache.totalBytes<0||releasedCache.limitBytes<=0||releasedCache.totalBytes>releasedCache.limitBytes)throw Error('结构化缓存保留字节超限或统计无效');
    client.__discardSessionSource('qa-session-0');
    const discarded=client.__sessionStats(),discardedCache=client.structuredCacheStats();
    if(discarded.workers||discarded.checkpoints||discarded.busy||live.size||discardedCache.workerCount||discardedCache.imageCount||discardedCache.workerBytes||discardedCache.inputBytes||discardedCache.totalBytes!==discardedCache.checkpointBytes)throw Error('丢弃图片缓存后 Worker 或缓存统计未归零');
    return {created,live:live.size,stages,cancelled,invalid,sessions,released,releasedCache,releaseMessages,discarded,discardedCache,svgChars:actual.svg.length,pngBytes:actual.bytes.length,byteIdentical:true};
  }finally{for(const w of live)w.terminate();window.Worker=Original;}
 });
 assert.equal(result.worker.byteIdentical,true);assert.equal(result.worker.live,0);assert.ok(result.worker.stages.every(p=>p.startsWith('保存结果')));assert.deepEqual(h.errors,[]);
}catch(e){result.failure=e.stack;process.exitCode=1;}finally{await h?.close();await writeFile(join(evidence,'completion-worker.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));}
