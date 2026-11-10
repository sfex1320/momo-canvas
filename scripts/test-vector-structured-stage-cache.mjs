/** P14-V1：真实阶段的热/冷路径逐字节对照；所有检测只读夹具或离线桩。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {stageCacheCases,stageCacheCaseId,stageCacheSelection,stageCacheCaseResults} from './qa/structured-stage-cache-cases.mjs';
import {build,backend,out} from './vector-structured-test-utils.mjs';
import {loadInput} from './test-vector-structured-parity.mjs';
const bundle=await build({stdin:{contents:"export * from './src/core/vectorRebuild/structured/refit';export * from './src/core/vectorRebuild/structured/pipeline';export * from './src/core/vectorRebuild/structured/stageCache';export * from './src/core/vectorRebuild/structured/client';export * from './src/core/vectorRebuild/structuredCandidate';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});
const file=path.join(out,'stage-cache-api.mjs');await fs.writeFile(file,bundle.outputFiles[0].text);
const api=await import(pathToFileURL(file).href+'?'+Date.now()),rows=[],skips=[],failures=[],caseResults=[];
const selection=stageCacheSelection(),caseOut=path.resolve(process.env.MOMO_QA_OUT??out),caseRunId=process.env.MOMO_QA_STAGE_CACHE_CHILD?process.env.MOMO_QA_STAGE_CACHE_RUN_ID??randomUUID():randomUUID();
await fs.mkdir(caseOut,{recursive:true});let activeCase,executionError,unitExecuted=false;
const evidence=path.resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-vector-structured-stage-cache");await fs.mkdir(evidence,{recursive:true});
const resultFile=path.join(evidence,process.argv.includes('--unit')?'stage-cache-unit.json':process.env.MOMO_QA_FIXTURE?'stage-cache-'+process.env.MOMO_QA_FIXTURE+'.json':'stage-cache-results.json');
let saveTail=Promise.resolve();const save=()=>{const json=JSON.stringify({unit:true,rows,skips,failures,unitExecuted,caseRunId,executionError,cases:caseResults,...(selection.sharded?{shard:{index:selection.index,count:selection.count}}:{})},null,2),cases=JSON.stringify(caseResults,null,2);saveTail=saveTail.then(async()=>{await fs.writeFile(resultFile,json);await fs.writeFile(path.join(caseOut,'case-results.json'),cases);});return saveTail;};
const compare=(a,b,label)=>{for(const key of ['svg','plan','parts','metrics'])assert.equal(typeof a[key]==='string'?a[key]:JSON.stringify(a[key]),typeof b[key]==='string'?b[key]:JSON.stringify(b[key]),label+' / '+key+' 必须逐字节一致');};
async function unchanged(before,cache){const after=await cache.fingerprints();for(const [key,hash] of Object.entries(before))if(key in after)assert.equal(after[key],hash,'缓存被下游修改：'+key);}
async function checked(cache,input){const before=await cache.fingerprints(),events=[],start=performance.now();try{const result=await api.structuredRedraw(input,backend,p=>events.push(p),undefined,undefined,cache);return {result,events,elapsedMs:performance.now()-start};}finally{await unchanged(before,cache);}}
function synthetic(){
 const width=72,height=56,rgba=new Uint8ClampedArray(width*height*4).fill(255),masks=[];
 for(const [n,label] of ['body','hand'].entries()){
  const left=8+n*30,mask=new Uint8Array(width*height);for(let y=8;y<46;y++)for(let x=left;x<left+24;x++){mask[y*width+x]=1;rgba.set(x===left||x===left+23||y===8||y===45?[0,0,0,255]:n?[20,150,220,255]:[220,70,20,255],(y*width+x)*4);}
  masks.push({label,score:.99,bbox:[left,8,left+24,46],mask,source:'fixture-'+n});
 }
 return {width,height,rgba,masks,options:{tolerance:1,structureOptimize:'off',gradient:'off',layering:'cutout',computeDevice:'cpu',partEngine:'local'}};
}
async function unit(){
 const input=synthetic(),cache=new api.StructuredStageCache(),first=await checked(cache,input),second=await checked(cache,input);compare(first.result,second.result,'重复');assert.ok(second.events.some(p=>p.detail?.includes('结果已就绪')));
 const k=await api.structuredStageKeys(input);
 for(const [patch,firstChanged] of [[{tolerance:.75},'geometry'],[{structureOptimize:'auto'},'output'],[{computeDevice:'auto'},'output'],[{layering:'stacked'},'palette'],[{colorCount:6},'palette'],[{gradient:'auto'},'palette'],[{partEngine:'geometry'},'output']]){
  const value={...input,options:{...input.options,...patch}},keys=await api.structuredStageKeys(value),names=['palette','parts','strokes','geometry','output'];
  for(const name of names)assert.equal(keys[name]===k[name],names.indexOf(name)<names.indexOf(firstChanged),JSON.stringify(patch)+' / '+name);
  const warm=await checked(cache,value),cold=await api.structuredRedraw(value,backend);compare(warm.result,cold,'合成改动 '+JSON.stringify(patch));
 }
 for(const correction of [{kind:'ownershipLine',source:'键校验'},{kind:'laceRegion',source:'键校验'},{kind:'unknown',source:'未来校对'}]){
  const keys=await api.structuredStageKeys({...input,structureCorrections:[correction]});assert.equal(keys.palette===k.palette,correction.kind!=='unknown');assert.notEqual(keys.parts,k.parts);
 }
 const masks=structuredClone(input.masks);masks[0].mask[0]=1;assert.notEqual((await api.structuredStageKeys({...input,masks})).parts,k.parts,'掩码实际字节参与键');
 const returned=await checked(cache,input);returned.result.plan.parts[0].semanticNotes.push('不能污染缓存');returned.result.parts[0].name='不能污染缓存';compare((await checked(cache,input)).result,first.result,'返回值隔离');
 const s=new api.StructuredRefitSessions(),r=await s.run('a',input,backend),candidate=api.compactStructuredResult(r,1);candidate.replay=await api.createReplay(r,input.masks);
 const patch={[candidate.parts[0].id]:{tolerance:1.25,smoothing:70}},expected=await s.refit('a',candidate,patch,backend),hashes=await s.stageCache.fingerprints();s.release('a');assert.equal(s.has('a'),false);assert.ok(s.canRecover(candidate));
 const events=[],actual=await s.refit('a',candidate,patch,backend,p=>events.push(p));assert.equal(actual.svg,expected.svg);assert.deepEqual(actual.candidate,expected.candidate);await unchanged(hashes,s.stageCache);assert.ok(!events.some(p=>['主色','部件','笔触','层序'].includes(p.stage)),'会话丢失不得重跑前置阶段');
 // 有界淘汰后只剩完整输出，也必须能重建局部拟合会话，不能再次跑主色。
 s.stageCache.delete(k.source,k.palette);s.stageCache.delete(k.source,k.strokes);s.release('a');const retainedEvents=[];
 const retained=await s.run('retained-output',input,backend,p=>retainedEvents.push(p));compare(retained,r,'完整输出独立恢复');assert.ok(retainedEvents.some(p=>p.detail?.includes('结果已就绪')),'完整输出缓存不能依赖已淘汰的前置阶段');
 assert.equal((await s.refit('retained-output',candidate,patch,backend)).svg,expected.svg);
 const bad=structuredClone(candidate);bad.replay.fingerprint='a'.repeat(64);s.release('a');await assert.rejects(()=>s.refit('a',bad,patch,backend,undefined,input),/逐字节核验失败/);
 const bounded=new api.StructuredStageCache(4000,2);bounded.set('a','one',{x:'a'.repeat(100)});bounded.set('b','one',{x:'b'.repeat(100)});bounded.get('a','one');bounded.set('c','one',{x:'c'.repeat(100)});assert.equal(bounded.imageCount,2);assert.equal(bounded.has('b','one'),false);bounded.set('c','huge',new Uint8Array(10000));assert.ok(bounded.bytes<=4000);
 api.structuredInputCache.clear();let calls=0;const load=async()=>{calls++;return {masks:[{mask:new Uint8Array([1,0])}]};};
 const [one,two]=await Promise.all([api.cachedStructuredInput('image','vision:model-a',load),api.cachedStructuredInput('image','vision:model-a',load)]);assert.equal(calls,1,'并发桩视觉请求不能重复计费');one.value.masks[0].mask[0]=0;assert.equal(two.value.masks[0].mask[0],1);
 await api.cachedStructuredInput('image','vision:model-a',load);assert.equal(calls,1);await api.cachedStructuredInput('image','vision:model-b',load);assert.equal(calls,2);await api.cachedStructuredInput('image','vision:model-a',load,undefined,true);assert.equal(calls,3,'显式重新识别必须调用一次');
 const ctrl=new AbortController();ctrl.abort();await assert.rejects(()=>api.cachedStructuredInput('image','cancel',load,ctrl.signal),{name:'AbortError'});assert.equal(calls,3);
 let failCalls=0;await assert.rejects(()=>api.cachedStructuredInput('image','fail',async()=>{failCalls++;throw Error('桩失败');}),/桩失败/);await api.cachedStructuredInput('image','fail',async()=>{failCalls++;return {};});assert.equal(failCalls,2);
 const originalWorker=globalThis.Worker,pool=[];globalThis.Worker=class{constructor(){pool.push(this);}postMessage(m){this.message=m;}terminate(){this.terminated=true;}reply(bytes=0){this.onmessage({data:{type:'result',result:{},retainedBytes:bytes}});}};
 try{
  const request=(id,source)=>api.startStructuredRedraw(input,{candidateId:'pool-'+id,sourceHash:'pool-'+source});
  let task=request('a','same');pool.at(-1).reply();await task.promise;task=request('b','same');assert.equal(pool.length,1,'同图不同候选必须复用 Worker');pool.at(-1).reply();await task.promise;
  task=request('c','other');pool.at(-1).reply();await task.promise;task=request('d','third');pool.at(-1).reply();await task.promise;assert.ok(pool[0].terminated,'第三图必须淘汰最旧空闲图');assert.equal(api.structuredCacheStats().workerCount,2);
  await api.cachedStructuredInput('pool-preparing','decode',async()=>({rgba:new Uint8Array(4)}));assert.equal(api.structuredCacheStats().imageCount,2,'主线程输入与 Worker 必须共用两图总额度');assert.equal(api.structuredCacheStats().workerCount,1,'新图准备阶段即释放最旧空闲 Worker');
  task=request('e','third');const worker=pool.at(-1);task.cancel();await assert.rejects(task.promise,{name:'AbortError'});assert.ok(worker.terminated,'取消应终止该图 Worker');
  task=request('limit','large');pool.at(-1).reply(api.STRUCTURED_RETAINED_BYTES+1);await task.promise;assert.equal(api.structuredCacheStats().workerCount,0,'超出总保留预算必须淘汰整图');
  const canceled=new AbortController();canceled.abort();await assert.rejects(api.startStructuredRedraw(input,{sourceHash:'aborted',signal:canceled.signal}).promise,{name:'AbortError'});
 }finally{if(originalWorker===undefined)delete globalThis.Worker;else globalThis.Worker=originalWorker;}
 console.log('PASS：阶段失效、深拷贝、真实缓存哈希、分层会话恢复/指纹拒绝、LRU/预算、识别桩复用/刷新/失败取消');
}
async function real(name,input,short=false){
 const cache=new api.StructuredStageCache(),base={...input,options:{...input.options,tolerance:1,gradient:'auto',layering:'stacked',structureOptimize:'auto',computeDevice:'cpu',partEngine:input.masks?.length?'local':'geometry'}};
 const a=await checked(cache,base);compare(a.result,await api.structuredRedraw(base,backend),name+' 首次');
 const colors=[...new Set(a.result.plan.palette.map(p=>p.hex))];
 const variants=[['容差', {...base,options:{...base.options,tolerance:.75}}],['结构优化', {...base,options:{...base.options,structureOptimize:'off'}}]];
 if(!short){
  variants.push(['叠放',{...base,options:{...base.options,layering:'cutout'}}],['颜色数',{...base,options:{...base.options,colorCount:6}}],['渐变',{...base,options:{...base.options,gradient:'off'}}]);
  if(colors.length>1)variants.push(['色板合并',{...base,structureCorrections:[...base.structureCorrections??[],{kind:'paletteMerge',from:[colors[1]],into:colors[0],source:'P14 离线色板合并验收'}]}]);
  const detected=a.result.plan.parts.filter(p=>p.detection);if(detected.length>1){const [x,y]=detected;const near=p=>[(p.detection.box[0]+p.detection.box[2])/2,(p.detection.box[1]+p.detection.box[3])/2];variants.push(['归属线',{...base,structureCorrections:[...base.structureCorrections??[],{kind:'ownershipLine',source:'P14 离线归属线验收',partA:{part:x.part,near:near(x)},partB:{part:y.part,near:near(y)},line:[[base.width/2,0],[base.width/2,base.height]],sideA:'left'}]}]);}else throw Error(name+' 缺少两个可校对的检测部件');
  variants.push(['部件来源',{...base,masks:[],structureCorrections:(base.structureCorrections??[]).filter(c=>c.kind!=='ownershipLine'&&c.kind!=='laceRegion'),options:{...base.options,partEngine:'geometry'}}]);
 }
 if(selection.sharded)assert.deepEqual(variants.map(([change])=>stageCacheCaseId(name,change)),stageCacheCases.filter(c=>c.name===name).map(c=>c.case),'分片清单必须与原夹具的全部改动一致');
 for(const [change,input] of variants){
  const caseId=stageCacheCaseId(name,change);if(selection.sharded&&!selection.cases.some(c=>c.case===caseId))continue;activeCase=caseId;
  let warm,cold,warmError,coldError;const warmStart=performance.now();try{warm=await checked(cache,input);}catch(error){warmError=error.message;}const warmMs=performance.now()-warmStart,start=performance.now();try{cold=await api.structuredRedraw(input,backend);}catch(error){coldError=error.message;}const coldMs=performance.now()-start;
  if(warmError||coldError){assert.ok(warmError&&coldError,name+' / '+change+' 热冷拒绝不一致');assert.equal(warmError,coldError,name+' / '+change+' 拒绝原因不一致');failures.push({name,change,error:warmError,reason:'冷热均被产品门禁拒绝，未完成 svg/plan/parts/metrics 比较，不能算通过'});}else compare(warm.result,cold,name+' / '+change);
  const back=await checked(cache,base);compare(back.result,a.result,name+' / A→B→A');assert.ok(back.events.some(p=>p.detail?.includes('结果已就绪')),name+' 第二次 A 应完全命中缓存');
  const row={name,change,warmMs:warm?.elapsedMs??warmMs,coldMs,reused:warm?.events.filter(p=>p.detail?.startsWith('复用：')).map(p=>p.detail)??[],byteEqual:!warmError,cacheBytes:cache.bytes,cacheIntegrity:true,...(warmError?{error:warmError}:{}),roundTripByteEqual:true,roundTripFullHit:true};rows.push(row);caseResults.push(...stageCacheCaseResults(caseId,warmError));console.log(JSON.stringify(row));await save();activeCase=undefined;
 }
}
await save();
try{
if(selection.sharded&&(process.env.MOMO_QA_FIXTURE||process.env.MOMO_QA_STAGE_CACHE_CHILD))throw Error('分片不能同时使用旧夹具/子进程选择变量，避免漏跑分配用例');
if(selection.runUnit){activeCase='阶段缓存 · 单元检查';await unit();unitExecuted=true;caseResults.push({case:activeCase,status:'passed'});activeCase=undefined;await save();}
if(!process.argv.includes('--unit')&&!process.env.MOMO_QA_FIXTURE&&!selection.sharded){
 const names=['秋日','画板 1','画板 2','画板 3','启航'];let next=0;
 await Promise.all(Array.from({length:3},async()=>{
  while(next<names.length){const index=next++,name=names[index],cache=path.join(out,'fixture-'+index);await fs.mkdir(cache,{recursive:true});const log=await fs.open(path.join(cache,'run.log'),'w');
   const code=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,[path.resolve('scripts/test-vector-structured-stage-cache.mjs')],{cwd:process.cwd(),env:{...process.env,MOMO_QA_FIXTURE:name,MOMO_QA_STAGE_CACHE_CHILD:'1',MOMO_QA_STAGE_CACHE_RUN_ID:caseRunId,MOMO_QA_OUT:cache,MOMO_QA_CACHE:cache,TEMP:cache,TMP:cache,TMPDIR:cache},stdio:['ignore',log.fd,log.fd]});child.on('error',reject);child.on('exit',resolve);});await log.close();
   let result;try{result=JSON.parse(await fs.readFile(path.join(evidence,'stage-cache-'+name+'.json'),'utf8'));}catch{result={rows:[],skips:[],failures:[{name,error:'测试未生成完整报告；退出码 '+code,log:path.relative(process.cwd(),path.join(cache,'run.log'))}]};}
   // 新报告只认可本轮子进程；异常/旧报告须用表外id阻止误归为既有拒绝。
   if(result.caseRunId===caseRunId&&Array.isArray(result.cases))caseResults.push(...result.cases);else caseResults.push({case:name+' · 执行报告',status:'failed',error:'缺少本轮用例报告；退出码 '+code});
   rows.push(...result.rows);skips.push(...result.skips);failures.push(...result.failures);if(code&&!result.failures.length)failures.push({name,error:'子进程异常退出 '+code});console.log(JSON.stringify({name,exitCode:code,rows:result.rows.length,failures:result.failures.length}));await save();
  }
 }));
}else
if(!process.argv.includes('--unit')){
 for(const name of ['秋日','画板 1','画板 2','画板 3','启航']){
  if(process.env.MOMO_QA_FIXTURE&&process.env.MOMO_QA_FIXTURE!==name)continue;
  if(selection.sharded&&!selection.cases.some(c=>c.name===name))continue;
  let input;try{
   if(name.startsWith('画板'))input=await loadInput(name);
   else input=await backend.decode(await fs.readFile(name==='秋日'?'work/build-cache/parts-fixtures/autumn-poster-crop.png':'work/build-cache/parts-fixtures/real-20261106/assets/1793975966184_gPwZZ1.png'));
  }catch(error){if(error.code==='ENOENT'||String(error).includes('SKIP')){skips.push({name,reason:String(error)});continue;}throw error;}
  if(name==='秋日'){
   // 秋日未提供 GSAM：固定两块本地识别桩，只测试缓存合同，不宣称识别质量。
   input.masks=['body','text'].map((label,n)=>{const mask=new Uint8Array(input.width*input.height),y0=n?Math.floor(input.height/2):0,y1=n?input.height:Math.floor(input.height/2);mask.fill(1,y0*input.width,y1*input.width);return {label,score:.99,bbox:[0,y0,input.width,y1],source:'offline-local-'+n,mask};});
  }
  await real(name,input,name==='启航');
 }
}
if(selection.sharded&&!process.argv.includes('--unit'))assert.deepEqual(caseResults.filter(r=>selection.cases.some(c=>c.case===r.case)).map(r=>r.case).sort(),selection.cases.map(c=>c.case).sort(),'本片必须完整执行所有分配用例，不得跳过或重复');
}catch(error){
 executionError=String(error.stack??error);
 if(activeCase){const row=caseResults.find(r=>r.case===activeCase);if(row)Object.assign(row,{status:'failed',error:executionError});else caseResults.push({case:activeCase,status:'failed',error:executionError});}
 caseResults.push({case:'执行检查 · '+(selection.sharded?'分片 '+selection.index:process.env.MOMO_QA_FIXTURE??'总控'),status:'failed',error:executionError});
 throw error;
}finally{await save();}
console.log((failures.length?'FAIL':'PASS')+'：缓存等价 '+rows.filter(r=>r.byteEqual).length+' 项；未通过 '+failures.length+'；SKIP '+skips.length);if(failures.length)process.exitCode=1;
