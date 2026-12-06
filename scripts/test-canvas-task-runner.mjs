import assert from 'node:assert/strict';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');

// 真 runner / retry / 并发闸；只隔离桌面 store 与外部模型服务，不发真实请求。
const q = globalThis.__canvasRunnerQA = {};
const noop = () => {};
const card = { id:'provider', model:'test-image', name:'测试模型', protocol:'openai' };
const boardListeners=new Set();
const state = { activeId:'board-a', boards:{}, archived:{}, nodes:[], edges:[], updateData(id, patch, options={}) {
  const boardId=options?.boardId??this.activeId,target=boardId===this.activeId?this:this.boards[boardId];
  if(!target)throw Error("隔离画布缺失");
  target.nodes=target.nodes.map(n=>n.id===id?{...n,data:{...n.data,...patch}}:n);
  if(boardId===this.activeId&&this.boards[boardId])this.boards[boardId].nodes=this.nodes;
  boardListeners.forEach(fn=>fn(state));
} };
Object.assign(q, {
  loadAgentRuns:async()=>{},useAgentRuns:{getState:()=>({runs:[]})},
  useBoard:{getState:()=>state,subscribe:fn=>{boardListeners.add(fn);return()=>boardListeners.delete(fn)}}, NODE_LABEL:{imageGen:'生图',videoGen:'生视频'},
  resolveModelCard:()=>card, modelKey:(a,b)=>`${a}::${b}`,
  useSettings:{getState:()=>({settings:{comfy:{host:'http://local-comfy'},save:{autoSave:false},retry:{submitMax:2,fallbackImage:'backup',fallbackVideo:'backup',backoffBaseMs:1,backoffMaxMs:1}}})},
  useComfy:{getState:()=>({templates:[{id:'template',name:'隔离模板'}]})},effectiveParams:()=>[{key:'prompt',kind:'text'}],
  runComfyTemplate:async(_host,_tpl,_params,opts)=>{await opts.beforeSubmit?.();q.requests.push('comfy');await q.onRequest?.();if(q.comfyFailure)throw q.comfyFailure;return {images:[],texts:['本轮Comfy文字'],videos:['fresh-comfy-video']}},
  useAssets:{getState:()=>({collect:async (input,guard)=>{q.assets.push(input);q.assetGuards.push(guard);guard?.assertCurrent();await q.onCollect?.();guard?.assertCurrent();q.collected=true;return {id:guard?.assetId??`asset-${input.src}`,path:input.src};}})},
  useUi:{getState:()=>({addGallery:noop})}, usePromptHist:{getState:()=>({record:noop})},
  useUsage:{getState:()=>({record:noop})}, budgetGate:()=>q.gate ?? {}, estimateCost:()=>1,
  brandPrompt:(_id,p)=>p, imageFamily:()=> 'gpt', familyMaxCount:()=>4,
  // GPT Image 2.6 能力判断：测试模型不是 2.6，新参数一律不发送（与真实 filterGptImageOptions 对非 2.6 的结果一致）。
  grsaiGptRoute:c=>c, gptImage26Features:()=>({gif:false,svg:false,complexity:false,reason:'测试模型不是 GPT Image 2.6'}),
  filterGptImageOptions:()=>({request:{}}), gptImageOutputOptions:()=>({}), imageResultDimensions:()=>null, isSvgImageResult:()=>false,
  prepareVideoReferenceImages:async images=>[...images],
  videoFamily:()=> 'generic', videoMeta:()=>({aspects:['16:9'],defaultDuration:'5',defaultResolution:'720p'}),
  errMsg:e=>e instanceof Error?e.message:String(e), isTauri:false, uid:()=> 'generated-id',
  isTransientError:m=>/网络|超时|500/.test(m), isRetryableStatus:s=>s>=500,
  imageDims:async()=>({w:1024,h:1024}), imageSizeNotice:()=>undefined,
  chatOnce:async()=>{q.translated++;return 'translated cat'},
  chatPromptResult:async(_card,messages,system)=>{q.textSystem=system;q.textMessages=messages;return '青年将钥匙交给同伴，门在身后关闭。'},
  chatStream:async(_card,messages,options)=>{q.requests.push('structured-text');q.structuredRequest={messages,options};return {text:JSON.stringify(q.structuredResponse)};},
  parseJsonLoose:JSON.parse,
  resolveImageSize:()=>({size:'1024x1024',aspect:'1:1'}),
  generateImage:async(_c,req)=>{q.requests.push(req);await q.onRequest?.(req); if(q.failure)throw Error(q.failure);return q.imageResults??['fresh-image'];},
  generateVideo:async(_c,req)=>{q.requests.push(req);await q.onRequest?.(); if(q.failure)throw Error(q.failure);return 'fresh-video';},
});
globalThis.window = {confirm:()=>{q.confirms++;return true;}};
function reset(kind='imageGen') {
  Object.assign(q,{requests:[],assets:[],assetGuards:[],imageResults:undefined,failure:undefined,comfyFailure:undefined,onRequest:undefined,onCollect:undefined,collected:false,confirms:0,gate:undefined,translated:0});
  state.activeId='board-a'; state.edges=[];
  state.nodes=[{id:'node',type:kind,position:{x:0,y:0},data:{status:'done',prompt:'画猫',count:1,parallel:1,size:'default',results:['old-image'],resultUrl:'old-video'}}];
  state.boards={'board-a':{meta:{id:'board-a',name:'隔离画布',updatedAt:0},nodes:state.nodes,edges:state.edges}};
}
const dir=await mkdtemp(join(tmpdir(),'momo-canvas-runner-'));
try {
  const real = /(?:runner\.ts|retry\.ts|runControl\.ts|canvasTask[\\/](?:runnerPolicy|textContract)\.ts)$/;
  const result=await build({stdin:{resolveDir:process.cwd(),loader:'ts',contents:"export * from './src/core/runner.ts';export {hasCanvasNodeFlight} from './src/core/canvasTask/runnerPolicy.ts';"},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'桌面与服务隔离',setup(b){
    b.onResolve({filter:/.*/},async a=>{
      if(a.path==='./agentRuntime/store')return {path:a.path,namespace:'mock',pluginData:['loadAgentRuns','useAgentRuns']};
      // 类型模块的运行时导出均为纯值/纯函数，直接使用真实实现，避免前置 type import 漏掉后续导出。
      if(a.path==='./types')return;
      if(!a.importer || !real.test(a.importer) || /(?:\.\/retry|\.\/runControl|\.\/canvasTask\/(?:runnerPolicy|textContract)|\.\.\/errorText|\.\/services\/imageRequestDispatch|\.\/imageCount|zustand)$/.test(a.path))return;
      const src=await readFile(a.importer,'utf8');
      const matched=[...src.matchAll(/import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+["']([^"']+)["']/g)].find(m=>m[2]===a.path);
      const names=matched?.[1].split(',').map(s=>s.trim()).filter(s=>s&&!s.startsWith('type ')).map(s=>s.split(/\s+as\s+/)[0]) ?? [];
      // 运行时 `const {a,b}=await import('./x')` 也要给出同名替身，否则动态导入只拿到静态 import 的名字。
      const dynamic=[...src.matchAll(/\{\s*((?:[\w$]+(?:\s*:\s*[\w$]+)?\s*,\s*)*[\w$]+(?:\s*:\s*[\w$]+)?)\s*,?\s*\}\s*=\s*await\s+import\(\s*["']([^"']+)["']\s*\)/g)].filter(m=>m[2]===a.path).flatMap(m=>m[1].split(',').map(s=>s.trim().split(/\s*:\s*/)[0]).filter(Boolean));
      for(const name of dynamic)if(!names.includes(name))names.push(name);
      return {path:a.path,namespace:'mock',pluginData:names};
    });
    b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.pluginData.map(n=>`export const ${n}=globalThis.__canvasRunnerQA.${n} ?? (()=>{});`).join('\n'),loader:'js'}));
  }}]});
  const file=join(dir,'runner.cjs');await writeFile(file,result.outputFiles[0].contents);
  const runner=createRequire(import.meta.url)(file);
  assert.equal(typeof runner.runCanvasTaskNode,'function','必须提供画布任务单步入口');
  const opts={boardId:'board-a',beforeSubmit:async()=>{q.before=(q.before??0)+1;}};
  reset(); q.before=0;
  let r=await runner.runCanvasTaskNode('node',opts);
  assert.equal(r.status,'done',JSON.stringify(r));assert.deepEqual(r.outputs,['fresh-image']);assert.equal(q.requests.length,1);assert.equal(q.before,1);assert.equal(q.requests[0].singleSubmit,true,'原严格runner必须向适配器继承单次实际提交限制');
  console.log('通过：旧成功结果不阻止本次单步提交，本次结果独立返回。');
  for(const [error,status] of [['请求超时','unknown'],['网络中断','unknown'],['已取消','unknown'],['HTTP 408 Request Timeout','unknown'],['HTTP 500','unknown'],['下载视频失败 404','unknown'],['HTTP 400 参数错误','unknown'],['请求失败 404','unknown'],['轮询请求失败 401','unknown'],['供应商任务失败: rejected','failed'],['视频生成失败（供应商返回 FAIL）','failed'],['视频生成失败: invalid prompt','failed']]){
    reset();q.failure=error;r=await runner.runCanvasTaskNode('node',opts);
    assert.equal(r.status,status,error);assert.deepEqual(r.outputs,[]);assert.equal(q.requests.length,1,'不重试或换备用');
  }
  console.log('通过：未知请求仅提交一次，明确拒绝与未知结果分开。');
  reset();r=await runner.runCanvasTaskNode('node',{...opts,beforeSubmit:async()=>{throw Error('输入已修改');}});
  assert.equal(r.status,'blocked');assert.equal(q.requests.length,0);
  reset();state.nodes[0].data.parallel=2;r=await runner.runCanvasTaskNode('node',opts);assert.equal(r.status,'blocked');assert.equal(q.requests.length,0);
  reset();q.gate={block:'超预算'};r=await runner.runCanvasTaskNode('node',opts);assert.equal(r.status,'blocked');assert.equal(q.requests.length,0);
  reset();q.gate={confirm:'阈值确认'};r=await runner.runCanvasTaskNode('node',opts);assert.equal(r.status,'done');assert.equal(q.confirms,0);
  console.log('通过：提交闸、并行拒绝、预算阻断及批次确认生效。');
  reset();let finish;const waiting=new Promise(r=>{finish=r;});q.onRequest=()=>waiting;
  const manual=runner.runFlow('node');
  // 原runFlow先异步读取持久事务；确认已进入同一真实flight再测试在途手动碰撞。
  for(let i=0;i<20&&(!runner.hasCanvasNodeFlight('board-a','node')||!q.requests.length);i++)await new Promise(r=>setImmediate(r));
  assert(runner.hasCanvasNodeFlight('board-a','node'));
  assert.notEqual(q.requests[0].singleSubmit,true,'手动原路径不继承Agent单次限制');
  const observing=runner.runCanvasTaskNode('node',opts);
  await new Promise(r=>setTimeout(r,5));assert.equal(q.requests.length,1);finish();await manual;r=await observing;
  assert.equal(r.observed,true);assert.equal(r.status,'done');assert.deepEqual(r.outputs,['fresh-image']);
  reset();const p1=runner.runCanvasTaskNode('node',opts);const p2=runner.runFlow('node');await Promise.all([p1,p2]);assert.equal(q.requests.length,1);
  console.log('通过：任务与手动运行双向碰撞、排队期重入均只提交一次。');
  for(const kind of ['imageGen','videoGen']){
    reset(kind);q.onRequest=async()=>{state.activeId='board-b';state.nodes=[];};r=await runner.runCanvasTaskNode('node',opts);
    assert.equal(r.status,'done',JSON.stringify({kind,result:r,requests:q.requests.length}));assert.deepEqual(r.outputs,[kind==='imageGen'?'fresh-image':'fresh-video']);
    assert.equal(q.assets[0].boardId,'board-a');assert.equal(q.assets[0].nodeId,'node');
    assert.deepEqual(r.assetIds,[kind==='imageGen'?'asset-fresh-image':'asset-fresh-video']);
  }
  console.log('通过：切到空画布后，晚到结果仍返回且归属原画布。');
  reset();q.onCollect=()=>new Promise(r=>setTimeout(r,15));r=await runner.runCanvasTaskNode('node',opts);
  assert.equal(q.collected,true,'任务完成必须等待本次资产收录完成');
  console.log('通过：任务完成之前等待资产收录结束。');
  reset();let releaseBusy;const busy=new Promise(r=>{releaseBusy=r;});q.onRequest=()=>busy;
  state.nodes=Array.from({length:4},(_,i)=>({...state.nodes[0],id:`queue-${i}`,data:{...state.nodes[0].data}}));
  const active=[0,1,2].map(i=>runner.runCanvasTaskNode(`queue-${i}`,opts));
  await new Promise(r=>setTimeout(r,5));assert.equal(q.requests.length,3);
  const queuedManual=runner.runFlow('queue-3');for(let i=0;i<20&&!runner.hasCanvasNodeFlight('board-a','queue-3');i++)await new Promise(r=>setImmediate(r));assert(runner.hasCanvasNodeFlight('board-a','queue-3'));const queuedTask=runner.runCanvasTaskNode('queue-3',opts);
  await new Promise(r=>setTimeout(r,5));assert.equal(q.requests.length,3);
  releaseBusy();await Promise.all([...active,queuedManual]);r=await queuedTask;
  assert.equal(q.requests.length,4);assert.equal(r.observed,true);
  console.log('通过：全局并发已满时，排队手动任务与调度任务只运行一次。');
  reset();q.failure=`请求异常 data:image/png;base64,${'A'.repeat(5000)}`;r=await runner.runCanvasTaskNode('node',opts);
  assert.ok(r.error.length<1200);assert.ok(!r.error.includes('A'.repeat(200)),'错误结果不可携带媒体编码');
  reset();state.nodes[0].data.status='running';r=await runner.runCanvasTaskNode('node',opts);
  assert.equal(r.status,'unknown');assert.equal(q.requests.length,0,'无法认领的运行标记不能重提');
  reset();state.nodes.push({id:'upstream',type:'imageGen',position:{x:0,y:0},data:{status:'idle',prompt:'上游不得自动提交'}});
  state.edges=[{source:'upstream',target:'node'}];r=await runner.runCanvasTaskNode('node',opts);
  assert.equal(q.requests.length,1);assert.equal(q.requests[0].prompt,'画猫');
  console.log('通过：错误限长脱敏、不认领陈旧运行标记、不递归运行上游。');
  reset();const cancelled=new AbortController();q.onRequest=async()=>{state.updateData('node',{prompt:'用户新输入'});cancelled.abort()};
  r=await runner.runCanvasTaskNode('node',{...opts,signal:cancelled.signal});assert.equal(r.status,'unknown');assert.equal(state.nodes[0].data.prompt,'用户新输入');assert.deepEqual(state.nodes[0].data.results,['old-image']);assert.equal(q.assets.length,0,'忽略取消的服务不能晚写新图或冒领资产');
  reset();q.onRequest=async()=>{state.updateData('node',{prompt:'新配置'})};
  r=await runner.runCanvasTaskNode('node',{...opts,assertCurrent:()=>{if(state.nodes[0].data.prompt!=='画猫')throw Error('输入已变化')}});assert.equal(r.status,'unknown');assert.deepEqual(state.nodes[0].data.results,['old-image']);
  console.log('通过：取消与版本守卫在响应后复核，忽略signal的服务也不能覆盖新输入。');
  reset();state.nodes[0].data.lang='en';
  r=await runner.runCanvasTaskNode('node',{...opts,beforeSubmit:async()=>{throw Error('达到调用预算')}});assert.equal(q.translated,0,'严格路径不能在预算闸前隐式调用翻译模型');assert.equal(q.requests.length,0);assert.equal(r.status,'blocked');
  reset('comfy');state.nodes[0].data.templateId='template';r=await runner.runCanvasTaskNode('node',opts);assert.equal(r.status,'done');assert.deepEqual(r.outputs,['fresh-comfy-video','本轮Comfy文字']);assert.equal(q.assets[0].nodeId,'node');assert.equal(q.assets[0].boardId,'board-a');
  reset('comfy');state.nodes[0].data.templateId='template';const comfyAbort=new AbortController();q.onCollect=async()=>{state.updateData('node',{videoResults:['user-new-video']});comfyAbort.abort()};r=await runner.runCanvasTaskNode('node',{...opts,signal:comfyAbort.signal});assert.equal(r.status,'unknown');assert.deepEqual(state.nodes[0].data.videoResults,['user-new-video'],'视频落库等待中取消不能晚写用户新结果');
  console.log('通过：严格Comfy单次提交、文字/媒体回传、原图库归属及落库后的取消守卫。');
  reset('comfy');state.nodes[0].data.templateId='template';q.comfyFailure=Object.assign(Error('供应商任务失败（ComfyUI history.status=error）：network node error'),{providerTaskFailed:true});r=await runner.runCanvasTaskNode('node',opts);assert.equal(r.status,'failed','供应商明确终态失败不会因详情含network误判unknown');assert.equal(q.requests.length,1,'有限重试由调度器控制，runner不重复提交');
  reset('llmText');Object.assign(state.nodes[0].data,{op:'custom',custom:'写一段剧本',customMode:'create'});state.nodes.push({id:'goal',type:'prompt',data:{text:'科幻短片目标'}});state.edges=[{source:'goal',target:'node'}];r=await runner.runCanvasTaskNode('node',opts);assert.equal(r.status,'done');assert.ok(q.textSystem.includes('实际作品正文'),'创作任务必须生成正文，不能沿用仅编辑提示词的系统规则');
  assert.ok(q.textMessages[0].text.lastIndexOf('写一段剧本')>q.textMessages[0].text.indexOf('科幻短片目标'),'创作消息必须在上游素材之后重申当前任务，不能把整个项目目标直接当成本轮指令');
  reset('llmText');Object.assign(state.nodes[0].data,{op:'custom',custom:'只改错别字'});state.nodes.push({id:'goal',type:'prompt',data:{text:'保留原来的短句'}});state.edges=[{source:'goal',target:'node'}];r=await runner.runCanvasTaskNode('node',opts);assert.equal(r.status,'done');assert.equal(q.textMessages[0].text,'保留原来的短句','旧编辑模式仍直接处理原文');
  console.log('通过：正文创作区分素材与当前任务、旧编辑消息保持原文。');
  reset('llmText');Object.assign(state.nodes[0].data,{op:'custom',custom:'本项只写剧本',customMode:'create'});
  state.nodes.push({id:'goal',type:'prompt',data:{text:'原始目标'}});state.edges=[{source:'goal',target:'node'}];
  const structured={system:'本项剧本协议',user:'冻结且隔离的实际请求',outputKind:'script',requiredAssetIds:['ref-a'],environmentSoundAllowed:['脚步'],jsonSchema:{type:'object'}};
  q.structuredResponse={artifact:'script',content:{起因:'人物相遇。',交接:'先接触并夹稳，再松手。',结果:'接收者收回车票。'},references:['ref-a'],environmentSoundSources:['脚步']};
  card.protocol='ollama';r=await runner.runCanvasTaskNode('node',{...opts,textRequest:structured});card.protocol='openai';
  assert.equal(r.status,'done',JSON.stringify(r));assert.deepEqual(q.structuredRequest.messages,[{role:'user',text:structured.user}]);assert.deepEqual(q.structuredRequest.options.jsonSchema,structured.jsonSchema);
  assert.ok(r.outputs[0].includes('交接：先接触并夹稳，再松手。'));assert.equal(r.modelResponseText,JSON.stringify(q.structuredResponse));assert.equal(state.nodes[0].data.result,r.outputs[0]);
  reset('llmText');Object.assign(state.nodes[0].data,{op:'custom',customMode:'create'});q.structuredResponse={artifact:'scene',content:{},references:['ref-a'],environmentSoundSources:[]};
  state.nodes.push({id:'goal',type:'prompt',data:{text:'原始目标'}});state.edges=[{source:'goal',target:'node'}];
  r=await runner.runCanvasTaskNode('node',{...opts,textRequest:structured});assert.equal(r.status,'failed');assert.equal(r.contentRejected,true);assert.equal(q.requests.length,1);assert.equal(r.modelResponseText,JSON.stringify(q.structuredResponse));assert.ok(!state.nodes[0].data.result,'结构错误候选不写入成功正文');
  console.log('通过：正文结构解码复用原runner、保存真实原文，种类错误只失败一次且不采用。');
  // 私有逐请求端口复用真runner与真稳定ID函数；仅模型和图库I/O为隔离宿主。
  function ledgerOptions(extra={}) {
    q.ledgerOrder=[];q.receiptAssets=[];
    const ledger={owner:{runId:'run',boardId:'board-a',taskId:'task',nodeId:'node',attemptId:'attempt',revision:1},inputAssetIds:['source-asset'],assertCurrent:()=>{},assertReceiptOwner:()=>{},beforeRequest:async()=>{q.ledgerOrder.push('intent');return 'posted-'+q.ledgerOrder.filter(x=>x==='intent').length;},received:async()=>{q.ledgerOrder.push('response')},assets:async(_id,ids)=>{assert(q.collected);q.receiptAssets=[...ids];q.ledgerOrder.push('assets')},failed:async()=>{}};
    return {...opts,...extra,beforeSubmit:async()=>ledger};
  }
  async function deliver(req,sources=['fresh-image']) {assert.equal(req.singleSubmit,true);const requestId=await req.imageRequests.beforeRequest({protocol:'openai',requestSha256:'a'.repeat(64),requestedImages:1});await req.imageRequests.received(requestId,sources.length);await req.onRequestImages(requestId,sources);}
  reset();q.onRequest=deliver;r=await runner.runCanvasTaskNode('node',ledgerOptions());assert.equal(r.status,'done',JSON.stringify(r));assert.equal(q.assets.length,1,'已逐笔收录不能在批末重复收录');assert.equal(r.assetIds.length,1);assert.deepEqual(q.receiptAssets,r.assetIds);assert.match(q.assetGuards[0].assetId,/^canvasreg_[a-f0-9]{32}_[a-f0-9]{32}$/);assert.deepEqual(q.assets[0].agentRun,{runId:'run',taskId:'task',attemptId:'attempt',inputAssetIds:['source-asset'],version:1});assert.equal(q.assets[0].boardId,'board-a');assert.equal(q.assets[0].group.groupSlot,'posted-1:0');assert.deepEqual(q.ledgerOrder,['intent','response','assets']);
  reset();q.onRequest=req=>deliver(req,['partial-first','partial-second']);q.onCollect=async()=>{if(q.assets.length===2)throw Error('第二张图库保存失败')};r=await runner.runCanvasTaskNode('node',ledgerOptions());assert.equal(r.status,'unknown');assert.equal(q.requests.length,1);assert.deepEqual(r.outputs,['partial-first']);assert.equal(r.assetIds.length,1);assert.deepEqual(q.receiptAssets,r.assetIds,'后项失败不能抹掉前项资产');
  reset();const imageAbort=new AbortController();q.onRequest=deliver;q.onCollect=async()=>{state.updateData('node',{prompt:'用户新稿',results:['user-new-image']});imageAbort.abort()};r=await runner.runCanvasTaskNode('node',ledgerOptions({signal:imageAbort.signal}));assert.equal(r.status,'unknown');assert.equal(r.assetIds.length,1,'已付费原响应沿原请求归属保留');assert.deepEqual(state.nodes[0].data.results,['user-new-image'],'已知资产不能晚覆盖新稿');assert.deepEqual(q.receiptAssets,r.assetIds);
  reset();r=await runner.runCanvasTaskNode('node',ledgerOptions());assert.equal(r.status,'unknown','服务漏掉逐笔回调不能伪称完成');assert.equal(q.assets.length,0);assert.deepEqual(state.nodes[0].data.results,['old-image']);
  console.log('通过：原runner私有图片回执逐笔受控落库/稳定资产ID/无重复收录、部分失败与取消保全及漏回调拒绝。');
  reset();state.nodes[0].data.count=2;q.imageResults=['fresh-image','fresh-image'];q.onRequest=async req=>{assert.equal(req.n,2);await deliver(req);await deliver(req)};r=await runner.runCanvasTaskNode('node',ledgerOptions());assert.equal(r.status,'done',JSON.stringify(r));assert.equal(q.assets.length,2);assert.equal(new Set(r.assetIds).size,2,'相同图片不同实际请求不能认领同一资产');assert.equal(new Set(q.assets.map(a=>a.group.groupSlot)).size,2,'分组槽位不得替换前笔文件');assert.deepEqual(q.assets.map(a=>a.group.groupSlot),['posted-1:0','posted-2:0']);
  reset();state.nodes[0].data.count=2;q.imageResults=['fresh-image','fresh-image'];q.onRequest=async req=>{await deliver(req);await deliver(req)};q.onCollect=async()=>{if(q.assets.length===2)throw Error('第二请求图库保存失败')};r=await runner.runCanvasTaskNode('node',ledgerOptions());assert.equal(r.status,'unknown');assert.equal(r.assetIds.length,1);assert.deepEqual(r.outputs,['fresh-image']);assert.equal(q.requests.length,1,'strict runner不得回退整批重投');
  reset();state.nodes[0].data.count=5;r=await runner.runCanvasTaskNode('node',ledgerOptions());assert.equal(r.status,'blocked','超过原模型家族上限不静默夹到四张');assert.equal(q.requests.length,0);assert.equal(q.ledgerOrder.length,0,'无效数量不能创建提交意图');
  console.log('通过：原runner多请求逐笔稳定ID/分组槽位、后笔失败保留前笔及数量超限零提交。');
  reset();state.nodes[0].data.count=2;q.imageResults=['fresh-image','fresh-image'];q.onRequest=async req=>{const id=await req.imageRequests.beforeRequest({protocol:'openai',requestSha256:'a'.repeat(64),requestedImages:2});await req.imageRequests.received(id,2);await req.onRequestImages(id,['fresh-image'],0);await req.onRequestImages(id,['fresh-image'],1);};r=await runner.runCanvasTaskNode('node',ledgerOptions());assert.equal(r.status,'done',JSON.stringify(r));assert.equal(new Set(r.assetIds).size,2);assert.deepEqual(q.receiptAssets,r.assetIds);assert.deepEqual(q.assets.map(a=>a.group.groupSlot),['posted-1:0','posted-1:1']);
  reset();state.nodes[0].data.count=2;q.onRequest=async req=>{const id=await req.imageRequests.beforeRequest({protocol:'openai',requestSha256:'a'.repeat(64),requestedImages:2});await req.imageRequests.received(id,2);await req.onRequestImages(id,['fresh-image'],1)};r=await runner.runCanvasTaskNode('node',ledgerOptions());assert.equal(r.status,'unknown');assert.equal(q.assets.length,0,'错误原响应偏移不可替换或新建资产');
  console.log('通过：同一POST多次任务回包按累计偏移登记原图库，旧资产前缀与槽位不被覆盖。');


} finally { await rm(dir,{recursive:true,force:true});delete globalThis.__canvasRunnerQA; }
