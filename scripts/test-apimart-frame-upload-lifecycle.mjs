import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {webcrypto,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

// 明示 HTTP/持久 store 隔离；实际 runner、flight、policy、retry、预检及服务源码不替身。
const here=path.dirname(fileURLToPath(import.meta.url));
const source=path.resolve(process.argv[2]??path.join(here,'..'));
const output=process.argv[3]?path.resolve(process.argv[3]):null;
const root=path.resolve(process.env.MOMO_TEST_REPOSITORY_ROOT??process.cwd());
const ts=createRequire(root+'/package.json')('typescript');
const plain=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
const sha=x=>createHash('sha256').update(x).digest('hex');
const first='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
const last='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==';
const card={id:'fixture-video',role:'video',name:'原选模型',baseUrl:'https://api.apimart.ai',apiKey:'fixture-not-real-key',model:'doubao-seedance-2.0-fast-face',protocol:'custom:preset-apimart-video'};
const initial={prompt:'两帧 "动作"',image:first,lastFrame:last,duration:'5',aspect:'16:9',resolution:'720p',audio:false};
const cases=[],test=(name,run)=>cases.push({name,run});
const actual=new Set(['src/core/agentRuntime/mediaPromptExecution.ts','src/core/agentRuntime/mediaText.ts','src/core/mockProviderPolicy.ts','src/core/modelKeys.ts','src/core/runner.ts','src/core/canvasTask/runnerPolicy.ts','src/core/retry.ts','src/core/videoMeta.ts','src/core/videoInputPreflight.ts','src/core/videoReferenceInputs.ts','src/core/protoPresets.ts','src/core/services/videoGen.ts','src/core/services/customProto.ts','src/core/services/videoProtocolParameters.ts','src/core/services/remoteSubmitGuard.ts','src/core/services/apimartVideoInputs.ts']);

function context(options={}){
 const cache=new Map(),events=[],calls=[],controllers=new Map(),boardListeners=new Set();
 const state={uploads:0,generations:0,polls:0,revision:1,localBytes:{a:first,b:last},card:structuredClone(card),jobs:[]};
 let settings;
 const board={activeId:'board',nodes:[{id:'a',type:'image',position:{x:0,y:0},data:{src:options.local?'asset:a':first,rev:0}},{id:'b',type:'image',position:{x:0,y:1},data:{src:options.local?'asset:b':last,rev:0}},{id:'consumer',type:'videoGen',position:{x:10,y:0},data:{status:'idle',prompt:initial.prompt,duration:'5',resolution:'720p',aspect:'16:9',useTail:true,refMode:'frame',parallel:1,modelId:'fixture-video::doubao-seedance-2.0-fast-face',...options.data}}],edges:[{id:'ea',source:'a',target:'consumer'},{id:'eb',source:'b',target:'consumer'}],boards:{},archived:{}};
 board.boards.board={meta:{id:'board',updatedAt:0},nodes:board.nodes,edges:board.edges};
 // AST提取并执行真实boardStore.updateData边界，只有其闭包store/persist端口被隔离。
 const boardFile=fs.existsSync(path.join(source,'src/core/stores/boardStore.ts'))?path.join(source,'src/core/stores/boardStore.ts'):path.join(root,'src/core/stores/boardStore.ts');
 const boardAST=ts.createSourceFile(boardFile,fs.readFileSync(boardFile,'utf8'),ts.ScriptTarget.Latest,true);const methods=[];
 const findMethod=n=>{if(ts.isPropertyAssignment(n)&&n.name.getText(boardAST)==='updateData'&&ts.isArrowFunction(n.initializer))methods.push(n.initializer);ts.forEachChild(n,findMethod);};findMethod(boardAST);assert.equal(methods.length,1);
 const updateCode=ts.transpileModule('('+methods[0].getText(boardAST)+')',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 board.updateData=vm.runInNewContext(updateCode,{get:()=>board,set:patch=>{Object.assign(board,patch);boardListeners.forEach(fn=>fn(board));},persist(){state.persistCount=(state.persistCount??0)+1;},compactError:s=>String(s),snapshot(){},snapshotSoft(){},useGenPref:{getState:()=>({remember(){}})},defaultData:()=>({}),Date});
 const transport=async(url,init={},opts={})=>{
  init.signal?.throwIfAborted();await opts.dispatchGuard?.beforeDispatch();opts.dispatchGuard?.assertDispatch();init.signal?.throwIfAborted();opts.dispatchGuard?.onDispatch();
  if(url.endsWith('/v1/uploads/images')){
   assert.equal(init.method,'POST');assert.ok(init.body instanceof FormData);assert.deepEqual([...init.body.keys()],['file']);assert.equal(new Headers(init.headers).get('content-type'),null,'multipart boundary由原xfetch生成');
   const file=init.body.get('file'),bytes=Buffer.from(await file.arrayBuffer());assert.ok(file instanceof Blob);
   const index=++state.uploads;events.push('upload:'+index);calls.push({url,method:'POST',filename:file.name,mime:file.type,bytes:bytes.toString('hex')});
   if(options.holdUpload)await options.holdUpload;
   if(options.uploadFail===index)throw Error('fetch failed upload fixture');
   const receipt={url:'https://upload.apimart.ai/f/image/fixture-'+index+'.png',filename:file.name,content_type:file.type,bytes:bytes.length,created_at:Math.floor(Date.now()/1000)};
   if(options.renameUpload)receipt.filename='provider-renamed-'+index+'.png';
   if(options.badUpload===index)receipt.bytes++;
   options.afterUpload?.(index,{state,board,controllers});
   return new Response(JSON.stringify(receipt),{headers:{'content-type':'application/json'}});
  }
  if(init.method==='POST'){
   const index=++state.generations,body=JSON.parse(init.body);events.push('generate:'+index);calls.push({url,method:'POST',body});
   options.afterGeneration?.({state,board,controllers});
   if(options.generationFail&&(options.generationFail==='always'||index===1))return new Response('fixture temporary failure',{status:503});
   return new Response(JSON.stringify({code:200,data:[{status:'submitted',task_id:'task_fixture_'+index}]}),{headers:{'content-type':'application/json'}});
  }
  events.push('poll');state.polls++;calls.push({url,method:'GET'});
  const id=url.split('/').at(-1),urlResult='https://cdn.apimart.ai/fixture/'+id+'.mp4';
  const videos=options.videos===undefined?[{url:options.arrayURL?[urlResult]:urlResult}]:options.videos;
  return new Response(JSON.stringify({code:200,data:{id,status:'completed',result:{videos}}}),{headers:{'content-type':'application/json'}});
 };
 const unavailable=rel=>new Proxy({},{get:(_t,k)=>{if(k==='__esModule')return false;return()=>{throw Error('未授权的外部路径 '+rel+':'+String(k));};}});
 const load=rel=>{
  rel=rel.replaceAll('\\','/');if(cache.has(rel))return cache.get(rel).exports;
  if(rel==='src/core/services/http.ts')return{xfetch:transport,trimBase:s=>s.replace(/\/+$/,''),readErrorBody:async r=>r.text(),bodyTooLargeHint:()=> 'too large'};
  if(rel==='src/core/stores/boardStore.ts')return{useBoard:{getState:()=>board,subscribe:fn=>{boardListeners.add(fn);return()=>boardListeners.delete(fn)}},NODE_LABEL:{videoGen:'视频'},outPortType:kind=>kind==='image'?'image':kind==='prompt'?'text':'video'};
  if(rel==='src/core/stores/settingsStore.ts')return{useSettings:{getState:()=>({settings})},resolveModelCard:()=>structuredClone(state.card),modelKey:(a,b)=>a+'::'+b};
  if(rel==='src/core/runControl.ts')return{beginTask:(id)=>{events.push('flight');const c=new AbortController();controllers.set(id,c);return c.signal;},taskSignal:id=>controllers.get(id)?.signal,endTask:id=>controllers.delete(id),abortNode:id=>controllers.get(id)?.abort(),acquireSlot:async()=>()=>{},isAbortError:e=>/abort|取消/i.test(e?.name+' '+e?.message)};
  if(rel==='src/core/capability/budget.ts')return{budgetGate:()=>{events.push('budget');return options.block?{block:'预算120已满'}:options.confirm?{confirm:'fixture确认'}:{};}};
  if(rel==='src/core/pricing.ts')return{estimateCost:()=>0};
  if(rel==='src/core/stores/uiStore.ts')return{pushError(){},toast(){},useUi:{getState:()=>({addGallery(){}})}};
  if(rel==='src/core/stores/usageStore.ts')return{useUsage:{getState:()=>({record(){}})}};
  if(rel==='src/core/stores/promptHistStore.ts')return{usePromptHist:{getState:()=>({record(){}})}};
  if(rel==='src/core/stores/assetStore.ts')return{useAssets:{getState:()=>({collect:async()=>null})}};
  if(rel==='src/core/services/assetFiles.ts')return{localAssetPath:s=>s.startsWith('asset:')?s.slice(6):null,assetToDataUrl:async p=>{options.afterLocalRead?.(p,{state,board,controllers});return state.localBytes[p];},assetUrl:x=>x};
  if(rel==='src/core/utils.ts')return{isTauri:false,errMsg:e=>e?.message??String(e),uid:()=> 'fixture-id'};
  if(rel==='src/core/errorText.ts')return{compactError:s=>String(s)};
  if(rel==='src/core/errorHelp.ts')return{isTransientError:s=>/503|fetch failed/.test(s),isRetryableStatus:s=>s===503};
  if(rel==='src/core/services/imageResult.ts')return{normalizeImageResult:s=>s};
  if(rel==='src/core/modelAssignment.ts')return{modelAssignmentIssue:()=>null};
  if(rel==='src/core/modelMeta.ts')return{grsaiGptRoute:x=>x};
  if(!actual.has(rel))return unavailable(rel);
  const file=fs.existsSync(path.join(source,rel))?path.join(source,rel):path.join(root,rel);
  const module={exports:{}};cache.set(rel,module);
  const compiled=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},fileName:file,reportDiagnostics:true});
  assert.equal((compiled.diagnostics??[]).filter(d=>d.category===ts.DiagnosticCategory.Error).length,0,'源码转译 '+rel);
  const requireLocal=id=>{if(!id.startsWith('.'))return unavailable(id);let n=path.posix.normalize(path.posix.join(path.posix.dirname(rel),id));if(!n.endsWith('.ts'))n+='.ts';return load(n);};
  const sandbox={exports:module.exports,module,require:requireLocal,console:{warn(){},info(){},log(){}},window:{confirm:()=>!options.cancelConfirm},crypto:webcrypto,TextEncoder,TextDecoder,AbortController,AbortSignal,FormData,Headers,Blob,File,Response,URL,Uint8Array,atob,btoa,structuredClone,Date,setTimeout:(fn,ms)=>{if(ms>=10000)return setTimeout(fn,ms);queueMicrotask(fn);return 1;},clearTimeout:id=>{if(id!==1)clearTimeout(id);}};
  // 此专项验证生产API：DEV绑定false；CommonJS VM保留源模块URL，未执行的Worker工厂仍不能被调用。
  vm.runInNewContext(compiled.outputText.replace(/import\.meta\.env(?:\?\.|\.)DEV/gu,'false').replaceAll('import.meta.url',JSON.stringify(new URL('file:///'+file.replaceAll('\\','/')).href)),sandbox,{filename:file});return module.exports;
 };
 const presets=load('src/core/protoPresets.ts'),preset={id:'preset-apimart-video',...presets.PROTO_PRESETS.find(p=>p.key==='apimart-video').proto};
 settings={customProtocols:[preset],retry:{submitMax:2,idempotentMax:0,backoffBaseMs:1,backoffMaxMs:1,fallbackVideo:'fallback'}};
 const run=()=>load('src/core/runner.ts').runCanvasTaskNode('consumer',{boardId:'board',beforeSubmit:async()=>{events.push('submit');if(options.submitFail)throw Error('提交授权拒绝');},assertCurrent:()=>assert.equal(state.revision,1,'任务来源已变化')});
 const manual=async()=>{const p=load('src/core/canvasTask/runnerPolicy.ts');const policy=new p.CanvasRunnerPolicy('board');const control=load('src/core/runControl.ts');control.beginTask('consumer');try{return await p.canvasNodeFlight('board:consumer',async()=>{await load('src/core/runner.ts').runVideoGen('consumer',policy);return policy.result();}).promise;}finally{control.endTask('consumer');}};
 return{load,run,manual,board,state,events,calls,preset,settings,consumer:()=>board.nodes.find(n=>n.id==='consumer')?.data};
}

function switchWithCollision(board){
 board.boards.board={meta:{id:'board',updatedAt:0},nodes:board.nodes,edges:board.edges};
 const other={id:'consumer',type:'videoGen',position:{x:20,y:20},data:{status:'idle',prompt:'其他板同ID原文',frameUploadReport:[{source:'other-board-untouched'}]}};
 board.nodes=[other];board.edges=[];board.activeId='other';board.boards.other={meta:{id:'other',updatedAt:0},nodes:board.nodes,edges:board.edges};return plain(other);
}

test('原 strict runner 在 budget→submit 后只上传原两帧，原 proof→生成→查询成功',async()=>{
 const c=context(),r=await c.run();assert.equal(r.status,'done',r.error);assert.deepEqual(c.events.slice(0,6),['flight','budget','submit','upload:1','upload:2','generate:1']);assert.equal(c.state.polls,1);
 assert.deepEqual(c.calls.filter(x=>x.filename).map(x=>({name:x.filename,mime:x.mime,bytes:x.bytes})),[{name:'momo-first_frame.png',mime:'image/png',bytes:Buffer.from(first.split(',')[1],'base64').toString('hex')},{name:'momo-last_frame.png',mime:'image/png',bytes:Buffer.from(last.split(',')[1],'base64').toString('hex')}]);
 const body=c.calls.find(x=>x.body).body;assert.equal(body.model,card.model);assert.deepEqual(body.image_with_roles,[{url:'https://upload.apimart.ai/f/image/fixture-1.png',role:'first_frame'},{url:'https://upload.apimart.ai/f/image/fixture-2.png',role:'last_frame'}]);assert.equal(body.duration,5);
 const report=c.consumer().frameUploadReport;assert.equal(report.length,1);assert.equal(report[0].state,'complete');assert.equal(report[0].providerJob.id,'task_fixture_1');assert.equal(report[0].entries.length,2);
 assert.equal(report[0].entries[0].sourceSHA256,sha(Buffer.from(first.split(',')[1],'base64')));assert.equal(report[0].entries[1].urlSHA256,sha('https://upload.apimart.ai/f/image/fixture-2.png'));
 assert.deepEqual(plain(report[0].preparedProof.sourceMedia),[{role:'firstFrame',sha256:sha(first)},{role:'lastFrame',sha256:sha(last)}]);assert.equal(report[0].preparedProof.preparedMedia[0].sha256,sha('https://upload.apimart.ai/f/image/fixture-1.png'));
 assert.ok(!JSON.stringify(report).includes('data:image'));assert.ok(!JSON.stringify(report).includes(card.apiKey));
});
test('预算120已满或原 submit 拒绝时保持0上传0生成',async()=>{for(const opts of [{block:true},{submitFail:true}]){const c=context(opts);const r=await c.run();assert.notEqual(r.status,'done');assert.equal(c.state.uploads,0);assert.equal(c.state.generations,0);}});
test('服务端合法重命名保留请求/响应文件名，来源仍由真实multipart和字节SHA绑定',async()=>{const c=context({renameUpload:true}),r=await c.run();assert.equal(r.status,'done',r.error);assert.equal(c.state.uploads,2);assert.equal(c.consumer().frameUploadReport[0].entries[0].requestFilename,'momo-first_frame.png');assert.equal(c.consumer().frameUploadReport[0].entries[0].responseFilename,'provider-renamed-1.png');});
test('纯预检/prepare/capture/直接调用和拼装回执均0网络且不能 mint owner',async()=>{
 const c=context(),v=c.load('src/core/services/videoGen.ts'),p=c.load('src/core/videoInputPreflight.ts'),h=c.load('src/core/services/apimartVideoInputs.ts'),g=c.load('src/core/services/remoteSubmitGuard.ts');
 assert.equal(p.describeVideoInputCapability(card,c.preset).adapter.lastFrame,'forwarded');p.prepareStrictVideoInputs(card,{images:[first,last],videos:[],audios:[],refMode:'frame',useTail:true},c.preset);
 await assert.rejects(v.prepareRemoteVideoSubmission(card,initial,()=>{}));await assert.rejects(v.generateVideo(card,initial));
 const entries=[];for(const [src,role,i]of[[first,'first_frame',1],[last,'last_frame',2]]){const image=h.readApimartFrameImage(src,role);entries.push(await h.bindApimartFrameUpload(image,{url:'https://upload.apimart.ai/f/image/fixture-'+i+'.png',filename:image.filename,content_type:image.mime,bytes:image.bytes.length,created_at:Math.floor(Date.now()/1000)}));}
 const forged={...initial,image:entries[0].url,lastFrame:entries[1].url,[h.APIMART_FRAME_PREPARATION]:entries,[g.REMOTE_SOURCE]:[{role:'firstFrame',value:first},{role:'lastFrame',value:last}],canvasFrameUpload:{policy:{submitted:true,strict:true,boardId:'board'},nodeId:'consumer',assertCurrent(){},revalidate:async()=>{}}};
 await assert.rejects(v.generateVideo(card,forged));await assert.rejects(v.prepareRemoteVideoSubmission(card,forged,()=>{}));
 const flow=c.load('src/core/services/customProto.ts');await assert.rejects(flow.runCustomFlow(c.preset,v.buildCustomVideoVars(card,initial)));assert.equal(c.calls.length,0);
});
test('第一上传已返回后取消，保留安全回执且不上传第二张/不生成',async()=>{const c=context({afterUpload:(i,{controllers})=>{if(i===1)controllers.get('consumer').abort();}});await c.run();assert.equal(c.state.uploads,1);assert.equal(c.state.generations,0);assert.equal(c.consumer().frameUploadReport[0].entries.length,1);});
test('即使准备误带真实policy/flight上下文，captureRemote也绝不能触发上传',async()=>{const c=context(),p=c.load('src/core/canvasTask/runnerPolicy.ts'),g=c.load('src/core/services/remoteSubmitGuard.ts'),v=c.load('src/core/services/videoGen.ts'),policy=new p.CanvasRunnerPolicy('board');policy.submitted=true;await assert.rejects(p.canvasNodeFlight('board:consumer',()=>g.captureRemote(h=>v.generateVideo(card,{...initial,submitGuard:h,canvasFrameUpload:{policy,nodeId:'consumer',slot:0,assertCurrent(){},revalidate:async()=>{},onReport(){}}}),()=>{})).promise);assert.equal(c.state.uploads,0);assert.equal(c.state.generations,0);});
test('上传后角色来源/节点参数/模型路由漂移拒绝，保留已有回执',async()=>{for(const mutate of [(b,s)=>b.nodes.find(n=>n.id==='a').data.src=last,(b,s)=>b.nodes.find(n=>n.id==='consumer').data.duration='10',(b,s)=>s.card.apiKey='changed-fixture-key',(b,s)=>b.activeId='other']){const c=context({afterUpload:(i,{state,board})=>{if(i===1)mutate(board,state);}});await c.run();assert.equal(c.state.uploads,1);assert.equal(c.state.generations,0);}});
test('同路径本地原图字节在上传后变化也拒绝',async()=>{const c=context({local:true,afterUpload:(i,{state})=>{if(i===1)state.localBytes.a=last;}});await c.run();assert.equal(c.state.uploads,1);assert.equal(c.state.generations,0);assert.equal(c.consumer().frameUploadReport[0].entries.length,1);});
test('第二上传响应被拒仍保留安全响应SHA；网络未得响应仅保留首回执，无重试/备用',async()=>{for(const options of [{badUpload:2},{uploadFail:2}]){const c=context(options);await c.manual();assert.equal(c.state.uploads,2);assert.equal(c.state.generations,0);const entries=c.consumer().frameUploadReport[0].entries;assert.equal(entries.length,options.badUpload?2:1);if(options.badUpload){assert.equal(entries[1].outcome,'rejected');assert.match(entries[1].responseSHA256,/^[a-f0-9]{64}$/);}}});
test('双帧生成503在原普通runner也不自动重试/备用重投',async()=>{const c=context({generationFail:'always'});await c.manual();assert.equal(c.state.uploads,2);assert.equal(c.state.generations,1);assert.notEqual(c.consumer().status,'done');});
test('结果 url:string 或恰一项string[]是限定兼容，两者走同原轮询',async()=>{for(const arrayURL of [false,true]){const c=context({arrayURL});const r=await c.run();assert.equal(r.status,'done',r.error);assert.equal(c.state.generations,1);assert.equal(c.state.polls,1);assert.equal(c.calls.at(-1).url,'https://api.apimart.ai/v1/tasks/task_fixture_1');}});
test('结果缺失/多结果/多URL/非字符串拒绝，保留已知ID且不重发生成',async()=>{for(const videos of [[],[{}],[{url:['https://cdn.example/a.mp4','https://cdn.example/b.mp4']}],[{url:'https://cdn.example/a.mp4'},{url:'https://cdn.example/b.mp4'}],[{url:{value:'https://cdn.example/a.mp4'}}]]){const c=context({videos});const r=await c.run();assert.notEqual(r.status,'done');assert.equal(c.state.generations,1);const report=c.consumer().frameUploadReport[0];assert.equal(report.providerJob.id,'task_fixture_1');assert.equal(report.providerJob.query.url,'https://api.apimart.ai/v1/tasks/task_fixture_1');}});
test('生成已回任务ID但此时取消仍先保存ID，不允许再发生成',async()=>{const c=context({afterGeneration:({controllers})=>controllers.get('consumer').abort()});await c.run();assert.equal(c.state.generations,1);assert.equal(c.consumer().frameUploadReport[0].providerJob.id,'task_fixture_1');});
test('原同节点flight并发观察不产生第二组上传或提交',async()=>{let release;const holdUpload=new Promise(r=>release=r),c=context({holdUpload});const one=c.run(),two=c.run();await new Promise(r=>setImmediate(r));release();const both=await Promise.all([one,two]);assert.ok(both.some(x=>x.observed===true));assert.equal(c.state.uploads,2);assert.equal(c.state.generations,1);});
test('普通并行仍限制为1–3，每条原调用最多2上传/1生成',async()=>{const c=context({data:{parallel:9}});const r=await c.manual();assert.equal(r.status,'done',r.error);assert.equal(c.state.uploads,6);assert.equal(c.state.generations,3);assert.equal(c.consumer().frameUploadReport.length,3);assert.ok(c.consumer().frameUploadReport.every(x=>x.entries.length===2));});
test('旧纯文/单首帧请求无上传且原普通自动重试策略保留',async()=>{for(const textOnly of [false,true]){const c=context({data:{useTail:false},generationFail:'once'});c.board.edges=textOnly?[]:c.board.edges.filter(e=>e.source==='a');await c.manual();assert.equal(c.state.uploads,0);assert.equal(c.state.generations,2);assert.ok(c.calls.find(x=>x.body).body.image_urls===undefined);assert.equal(c.calls.find(x=>x.body).body.model,card.model);}});
test('旧与新query凭证均保留，不接受签名/跨域查询',async()=>{const c=context(),r=c.load('src/core/services/remoteSubmitGuard.ts'),jobs=[];for(const prefix of ['/v1/videos/tasks/','/v1/tasks/'])await r.reportRemoteJob(card,{submitGuard:{onProviderJob:async j=>jobs.push(j),assertCurrent(){}}},'known',{method:'GET',url:card.baseUrl+prefix+'known'});assert.equal(jobs.length,2);assert.ok(jobs.every(x=>x.query));await assert.rejects(r.reportRemoteJob(card,{submitGuard:{onProviderJob:async j=>jobs.push(j),assertCurrent(){}}},'known',{method:'GET',url:card.baseUrl+'/v1/tasks/known?token=fixture'}));assert.equal(jobs.at(-1).query,undefined);});
test('上传回执后切到同ID另一板：原板得回执，另一板全部原样',async()=>{let other;const c=context({afterUpload:(i,{board})=>{if(i===1)other=switchWithCollision(board);}});await c.run();const original=c.board.boards.board.nodes.find(n=>n.id==='consumer');assert.equal(original.data.frameUploadReport[0].entries.length,1);assert.deepEqual(plain(c.board.nodes[0]),other);assert.equal(c.state.generations,0);});
test('生成回执后切到同ID另一板：原板得已知ID，另一板全部原样',async()=>{let other;const c=context({afterGeneration:({board})=>other=switchWithCollision(board)});await c.run();const original=c.board.boards.board.nodes.find(n=>n.id==='consumer');assert.equal(original.data.frameUploadReport[0].providerJob.id,'task_fixture_1');assert.deepEqual(plain(c.board.nodes[0]),other);assert.equal(c.state.generations,1);});
test('显式boardId目标缺板/归档/缺节点不得回退写同ID，旧无boardId路径保持',async()=>{for(const kind of ['missing-board','archived','missing-node']){const c=context();switchWithCollision(c.board);const original=c.board.boards.board;if(kind==='archived')c.board.archived.board=original;if(kind!=='missing-node')delete c.board.boards.board;else original.nodes=[];const before=plain({nodes:c.board.nodes,boards:c.board.boards,archived:c.board.archived});assert.throws(()=>c.board.updateData('consumer',{frameUploadReport:[{source:'late'}]},{result:true,boardId:'board'}));assert.deepEqual(plain({nodes:c.board.nodes,boards:c.board.boards,archived:c.board.archived}),before);}
 const c=context();switchWithCollision(c.board);c.board.updateData('consumer',{progress:'legacy-current'},{result:true});assert.equal(c.board.nodes[0].data.progress,'legacy-current');c.board.nodes=[];c.board.updateData('consumer',{progress:'legacy-first-match'},{result:true});assert.equal(c.board.boards.board.nodes.find(n=>n.id==='consumer').data.progress,'legacy-first-match');
});
test('原审计被外部替换后保留该记录并停止，不覆盖或污染其他板',async()=>{const external=[{source:'external-authoritative-record'}];const c=context({afterUpload:(i,{board})=>{if(i===1)board.nodes.find(n=>n.id==='consumer').data={...board.nodes.find(n=>n.id==='consumer').data,frameUploadReport:external};}});await c.run();assert.deepEqual(plain(c.consumer().frameUploadReport),external);assert.equal(c.state.uploads,1);assert.equal(c.state.generations,0);});
test('首次本地读图await期间切到同ID板并停止，catch与最终inputSig均不得串写',async()=>{let other,changed=false;const c=context({local:true,afterLocalRead:(_p,{state,board})=>{if(!changed){changed=true;other=switchWithCollision(board);state.revision=2;}}});await c.run();assert.ok(changed);assert.deepEqual(plain(c.board.nodes[0]),other);assert.equal(c.state.uploads,0);assert.equal(c.state.generations,0);});

const results=[];for(const c of cases){try{await c.run();results.push({name:c.name,status:'PASS'});}catch(e){results.push({name:c.name,status:'FAIL',error:String(e.stack??e).slice(0,2200)});}}
const result={status:results.every(x=>x.status==='PASS')?'PASS_LIMITED_ISOLATED_ORIGINAL_RUNNER_UPLOAD_LIFECYCLE':'FAIL',source,passed:results.filter(x=>x.status==='PASS').length,failed:results.filter(x=>x.status==='FAIL').length,realApiCalls:0,realUploads:0,realModelCalls:0,transport:'EXPLICIT_HTTP_FIXTURE',backendAcceptance:'UNVERIFIED',resultShapes:'CONTROLLED_COMPATIBILITY_NOT_OFFICIAL_SCHEMA_PROOF',results};
if(output){fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n',{flag:'wx'});}console.log(JSON.stringify(result,null,2));process.exitCode=result.failed?1:0;
