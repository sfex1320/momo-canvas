/** P13-W5：真实大稿、真实组件、离线浏览器；基线先落盘，阈值不随阶段放宽。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {createServer} from './qa/p13-integ-vite.mjs';

export const cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p13-perf'),evidence=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-perf-real-runtime");
const fixture=resolve('work/build-cache/parts-fixtures/real-20261106'),port=Number(process.env.MOMO_QA_PORT??1465),origin=`http://127.0.0.1:${port}`;
export async function realHarness(name='perf',{plugin:extraPlugin}={}){
 for(const key of ['TEMP','TMP','TMPDIR']){const sub=relative(cache,resolve(process.env[key]??''));assert.ok(!sub.startsWith('..')&&!isAbsolute(sub),key+' 必须在 p13-perf 缓存目录');}
 await mkdir(cache,{recursive:true});await mkdir(evidence,{recursive:true});const dir=join(cache,name);await mkdir(dir,{recursive:true});
 await writeFile(join(dir,'http.ts'),'export const fetch = globalThis.fetch.bind(globalThis);');
 const source=`import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import {QuickElementsPanel} from '/src/modules/canvas/QuickElementsPanel';import {VectorRebuildPanel} from '/src/modules/canvas/VectorRebuildPanel';
import {useBoard,flushBoards} from '/src/core/stores/boardStore';import {useUi} from '/src/core/stores/uiStore';import {useRunTasks} from '/src/core/runControl';
import * as vectorStore from '/src/core/vectorRebuild/store';import * as draftApi from '/src/core/vectorRebuild/draft';import * as assembly from '/src/core/partsAssembly';
import * as vectorCore from '/src/core/vectorRebuild';import * as partsText from '/src/core/partsText';import * as blobs from '/src/core/blobStore';
import {quickElementFingerprint,quickElementReady} from '/src/core/quickElementRules';import {imageFingerprint} from '/src/core/imageKey';
import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';
const q=window.realQA=Object.assign(window.realQA??{},{useBoard,useUi,useRunTasks,vectorStore,draftApi,assembly,partsText,vectorCore,blobs,flushBoards,errors:[],view:'closed'});
const raw=await (await fetch('/qa/board')).text();const board=JSON.parse(raw.replaceAll('fixture-asset:',location.origin+'/qa/assets/'));
const node=board.nodes.find(n=>n.id==='n_Fs2Tt8VO'),j=node.data.quickElementJob;
// 夹具只改了资源引用，原有就绪指纹仍指向旧路径；在隔离装载中按产品同一算法重新绑定，不修改产品判定。
for(const n of board.nodes){const job=n.data.quickElementJob;if(job)for(const i of job.items){if(i.result)i.result.inputFingerprint=quickElementFingerprint(job,i);if(i.vectorRebuild?.partsTarget)i.vectorRebuild.partsTarget.resultKey=imageFingerprint(i.result?.src);}}
useBoard.setState({activeId:board.boardId,loaded:false,nodes:board.nodes,edges:board.edges,boards:{[board.boardId]:{meta:board.meta,nodes:board.nodes,edges:board.edges}},archived:{},order:[board.boardId]});
q.job=()=>useBoard.getState().nodes.find(n=>n.id===node.id).data.quickElementJob;q.item=()=>q.job().items.find(i=>i.vectorRebuild);q.target=vectorStore.partVectorTargetId(node.id,q.item().id);q.rawBytes=raw.length;
q.putJob=job=>useBoard.setState({nodes:useBoard.getState().nodes.map(n=>n.id===node.id?{...n,data:{...n.data,quickElementJob:job}}:n)});
q.putDraft=next=>{const job=q.job();q.putJob({...job,items:job.items.map(i=>i.id===q.item().id?{...i,vectorRebuild:next}:i)});};
q.readyItems=()=>q.job().items.filter(i=>quickElementReady(q.job(),i)).length;
const root=createRoot(document.getElementById('root'));function View(){return q.view==='parts'?<QuickElementsPanel nodeId={node.id} onClose={()=>q.render('closed')} onPoster={()=>{}}/>:q.view==='vector'?<VectorRebuildPanel nodeId={q.target} onClose={()=>q.render('closed')}/>:<button onClick={()=>q.render('parts')}>打开拆件</button>;}
q.render=view=>{q.view=view;if(view==='vector')useUi.setState({vectorRebuildNodeId:q.target});else useUi.setState({vectorRebuildNodeId:null});flushSync(()=>root.render(<View key={view}/>));};q.render('closed');
q.perform=fn=>new Promise((resolve,reject)=>setTimeout(()=>{try{Promise.resolve(fn()).then(resolve,reject);}catch(e){reject(e);}},0));
q.inject=()=>{const slot=vectorStore.currentMainImage(q.target,q.job().boardId),d=vectorStore.readVectorDraft(slot.node),c=draftApi.normalizeVectorCandidate({...structuredClone(d.candidates[0]),id:'qa-complete-'+crypto.randomUUID(),createdAt:Date.now()},d.source);return vectorStore.saveVectorDraft({...d,execution:'done',candidates:[...d.candidates,c],selectedCandidateId:c.id});};
q.reset=()=>{q.counts={};q.times={};q.longtasks=[];performance.clearMeasures();};q.reset();
q.observer=new PerformanceObserver(list=>q.longtasks.push(...list.getEntries().map(e=>({start:e.startTime,duration:e.duration}))));q.observer.observe({type:'longtask',buffered:true});q.ready=true;`;
 await writeFile(join(dir,'harness.tsx'),source);await writeFile(join(dir,'index.html'),'<!doctype html><html data-theme="light"><meta charset="utf-8"><div id="root"></div><script type="module" src="./harness.tsx"></script></html>');
 const files=new Map();
 const plugin={name:'p13-real-instrumentation',enforce:'pre',configureServer(server){server.middlewares.use(async(req,res,next)=>{try{if(req.url==='/qa/board'){res.setHeader('Content-Type','application/json');res.end(await readFile(join(fixture,'board.fixture.json')));return;}if(req.url?.startsWith('/qa/assets/')){const file=decodeURIComponent(req.url.slice(11));if(!file||file.includes('/')||file.includes('\\'))throw Error('非法素材名');res.setHeader('Content-Type','image/png');res.end(await readFile(join(fixture,'assets',file)));return;}next();}catch(e){res.statusCode=500;res.end(e.message);}});},async transform(code,id){const p=id.replaceAll('\\','/').split('?')[0];const names=p.endsWith('/vectorRebuild/draft.ts')?['normalizeVectorCandidate','asVectorRebuildDraft']:p.endsWith('/structuredCandidate.ts')?['validateStructured','structuredSvg']:p.endsWith('/svgAudit.ts')?['auditSvg']:p.endsWith('/structured/colorMerge.ts')?['prepareColorPalette']:p.endsWith('/structured/raster.ts')?['removeNoise']:p.endsWith('/partsPixelClient.ts')?['runPartsPixelTask']:[];for(const n of names){const token='export function '+n+'(',asyncToken='export async function '+n+'(';if(code.includes(asyncToken))code=code.replace(asyncToken,'async function __perf_'+n+'(');else if(code.includes(token))code=code.replace(token,'function __perf_'+n+'(');else continue;code+='\nexport function '+n+'(...args:Parameters<typeof __perf_'+n+'>){const q=globalThis.window?.realQA,t=performance.now();if(q)q.counts["'+n+'"]=(q.counts["'+n+'"]??0)+1;try{return __perf_'+n+'(...args);}finally{if(q)q.times["'+n+'"]=(q.times["'+n+'"]??0)+performance.now()-t;}}';}return names.length?code:undefined;}};
 const include=['react','react/jsx-dev-runtime','react-dom','react-dom/client','zustand','nanoid','ag-psd','jszip','@xyflow/react','@tauri-apps/api/core','@tauri-apps/api/path','@tauri-apps/api/event','@tauri-apps/plugin-dialog','@tauri-apps/plugin-fs','@tauri-apps/plugin-store','@tauri-apps/plugin-http'];
 const server=await createServer({configFile:false,root:process.cwd(),cacheDir:join(cache,'vite-real'),resolve:{alias:{'@tauri-apps/plugin-http':join(dir,'http.ts')}},esbuild:{jsx:'automatic'},plugins:[plugin,...(extraPlugin?[extraPlugin]:[])],optimizeDeps:{entries:[],noDiscovery:true,include:include.filter(x=>x!=='@tauri-apps/plugin-http')},server:{host:'127.0.0.1',port,strictPort:true,open:false,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});
 await server.listen();const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));let browser;
 try{browser=await chromium.launch({headless:true,args:['--enable-precise-memory-info','--js-flags=--expose-gc']});const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(120000);const errors=[],blocked=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error('浏览器异常：'+e.message);});
 await page.exposeFunction('readFixtureBytes',async path=>{const name=path.split('/').at(-1);return [...await readFile(join(fixture,'assets',name))];});
 await page.addInitScript(()=>{window.realQA={counts:{},times:{}};const stores={},memoryFiles={};let rid=0;window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'qa'},currentWebview:{label:'qa'}},convertFileSrc:p=>p,transformCallback:()=>1,invoke:async(cmd,args={},options={})=>{
 if(cmd==='plugin:store|load'){stores[++rid]=args.path;return rid;}if(cmd==='plugin:store|get')return [null,false];if(cmd==='plugin:store|set'){JSON.stringify(args);return;}if(cmd.startsWith('plugin:store|'))return cmd.endsWith('|entries')?[]:null;
 if(cmd==='plugin:path|join')return args.paths.join('/');if(cmd==='plugin:path|resolve_directory'||cmd==='app_data_dir')return '/qa/data';
 if(cmd==='plugin:fs|read_file')return memoryFiles[args.path]??await window.readFixtureBytes(args.path);if(cmd==='plugin:fs|write_file'){memoryFiles[decodeURIComponent(options.headers.path)]=Array.from(args);return;}if(cmd==='plugin:fs|exists')return false;if(cmd==='plugin:fs|mkdir'||cmd==='plugin:fs|write_text_file'||cmd==='plugin:fs|remove')return;
 if(cmd==='poster_local'&&args.operation==='fonts')return {fonts:[]};if(cmd==='vector_parts_status')return {state:'notInstalled'};if(cmd==='production_apps_status')return {};if(cmd.startsWith('plugin:event|'))return 1;
 throw Error('未授权 IPC '+cmd);
 }};});
 await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():(blocked.push(r.request().url()),r.abort()));
 await page.goto(origin+'/'+relative(process.cwd(),join(dir,'index.html')).replaceAll('\\','/'),{timeout:180000});await page.waitForFunction(()=>window.realQA?.ready);const cdp=await page.context().newCDPSession(page);await cdp.send('HeapProfiler.enable');
 return {page,cdp,errors,blocked,files,close:async()=>{await browser.close();await server.close();}};
 }catch(e){await browser?.close();await server.close();throw e;}
}

export async function runPerformance(){
 const phase=process.env.MOMO_QA_PHASE??'after',result={phase,sourceCommit:'2f6083e',thresholds:{panel:200,assembly:500,completion:300},steps:[],rounds:[],environment:{node:process.version,port,offline:true,ipc:'隔离桩；plugin-store set 仍执行 JSON 序列化；模型零请求'}};let h;
 try{h=await realHarness();const {page,cdp}=h;
 const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>setTimeout(r,50))));
 const measure=async(round,name,action)=>{await page.evaluate(n=>{const q=window.realQA;q.reset();performance.mark(n+':start');},name);const start=await page.evaluate(()=>performance.now());await action();await settle();const row=await page.evaluate(({start,name,round})=>{const q=window.realQA;performance.mark(name+':end');performance.measure(name,name+':start',name+':end');const tasks=q.longtasks.filter(t=>t.start+t.duration>=start);return {round,name,duration:performance.getEntriesByName(name,'measure').at(-1).duration,maxBlocking:Math.max(0,...tasks.map(t=>t.duration)),totalBlocking:tasks.reduce((n,t)=>n+t.duration,0),longtasks:tasks,normalizeCalls:q.counts.normalizeVectorCandidate??0,counts:q.counts,functionMs:q.times,heap:performance.memory?.usedJSHeapSize};},{start,name,round});result.steps.push(row);console.log(JSON.stringify({round,name,max:row.maxBlocking,calls:row.normalizeCalls,ms:row.functionMs}));};
 for(let round=1;round<=3;round++){
 if(!process.argv.includes('--completion-only')){
 await measure(round,'open-parts',async()=>{await page.evaluate(()=>{window.realQA.useUi.setState({quickElementStep:2});window.realQA.render('parts');});await page.locator('.qe-dialog[data-parts-step="2"]').waitFor();});
 await measure(round,'step-3',async()=>{await page.locator('.qe-steps button').filter({hasText:'高清重绘'}).click();await page.locator('.qe-dialog[data-parts-step="3"]').waitFor();});
 await measure(round,'assembly-first',async()=>{await page.locator('.qe-steps button').filter({hasText:'原位组装'}).click();await page.waitForFunction(()=>document.querySelectorAll('.qe-assembly-stage .poster-plan-box').length===window.realQA.readyItems()&&!/正在准备对位预览|正在更新预览/.test(document.querySelector('.qe-assemble')?.textContent??''));});
 await measure(round,'assembly-reentry',async()=>{await page.locator('.qe-steps button').filter({hasText:'高清重绘'}).click();await page.locator('.qe-steps button').filter({hasText:'原位组装'}).click();await page.waitForFunction(()=>!document.querySelector('.qe-assemble')?.textContent.includes('正在更新预览'));});
 await measure(round,'open-vector',async()=>{await page.evaluate(()=>window.realQA.render('vector'));await page.locator('[data-vr-footer-status]').waitFor();});
 await measure(round,'switch-candidate',async()=>{if(!await page.locator('[data-vr-step="3"]').evaluate(el=>el.open))await page.locator('[data-vr-step="3"] summary').click();const trigger=page.locator('[data-vr-step="3"] .pop-trigger').first();await trigger.click();await page.locator('.pop-layer .pop-item:not(.on):not(:disabled)').first().click();});
 await measure(round,'close-vector',()=>page.evaluate(()=>window.realQA.render('closed')));
 }
 await measure(round,'complete-writeback',()=>page.evaluate(()=>window.realQA.perform(()=>{window.realQA.inject();return true;})));
 await page.evaluate(()=>{const q=window.realQA,s=q.useBoard.getState(),b=s.boards[s.activeId],size=JSON.stringify(b).length,copies=Math.max(1,Math.floor(15_000_000/size));const boards=Object.fromEntries(Array.from({length:copies},(_,n)=>[n?s.activeId+'-copy-'+n:s.activeId,n?structuredClone(b):b]));boards[s.activeId]={...b,qaSavePadding:'x'.repeat(Math.max(0,15_000_000-JSON.stringify(boards).length))};q.useBoard.setState({loaded:true,boards});});
 await measure(round,'save-15mb',()=>page.evaluate(()=>window.realQA.perform(()=>window.realQA.flushBoards())));
 await page.evaluate(()=>{const q=window.realQA,s=q.useBoard.getState();q.useBoard.setState({loaded:false,boards:{[s.activeId]:s.boards[s.activeId]}});});
 await cdp.send('HeapProfiler.collectGarbage');result.rounds.push({round,heap:(await cdp.send('Runtime.getHeapUsage')).usedSize});
 }
 result.errors=h.errors;result.blocked=h.blocked;assert.deepEqual(h.errors,[]);assert.deepEqual(h.blocked,[]);
 result.failures=result.steps.filter(s=>s.maxBlocking>(s.name==='assembly-first'||s.name==='assembly-reentry'?500:s.name==='complete-writeback'?300:s.name==='save-15mb'?Infinity:200)).map(s=>({round:s.round,name:s.name,ms:s.maxBlocking}));
 result.heapGrowth=result.rounds.at(-1).heap-result.rounds[0].heap;
 // 基线记录原始失败；after 必须满足同一阈值，保存指标另按 >100ms 决策。
 if(phase!=='before'){for(const row of result.steps.filter(s=>s.name==='assembly-reentry'))assert.equal(row.counts.runPartsPixelTask??0,0,'④往返必须零像素 Worker');assert.deepEqual(result.failures,[],'真实夹具主线程阻塞超出目标');assert.ok(result.heapGrowth<=16*1024*1024,'三轮 GC 后堆增长不得超过16MB');}
 }catch(e){result.failure=e.stack;process.exitCode=1;if(h)result.pageState=await h.page.evaluate(()=>({text:document.body.innerText.slice(-3000),errors:window.realQA.errors,job:window.realQA.job().id})).catch(()=>({unresponsive:true}));}finally{await h?.close();result.finishedAt=new Date().toISOString();result.sourceHashes={};for(const file of ['src/core/vectorRebuild/draft.ts','src/core/vectorRebuild/store.ts','src/core/vectorRebuild/runner.ts','src/core/partsVector.ts','src/core/partsAssembly.ts','src/core/partsText.ts','src/core/blobStore.ts','src/modules/canvas/VectorRebuildPanel.tsx','src/modules/canvas/VectorStructuredControls.tsx','src/core/vectorRebuild/structured/paletteClient.ts','src/core/vectorRebuild/structured/paletteWorker.ts','src/core/vectorRebuild/structured/colorMerge.ts','src/core/vectorRebuild/structured/gradientRegions.ts'])result.sourceHashes[file]=createHash('sha256').update(await readFile(file)).digest('hex');await mkdir(evidence,{recursive:true});const filename=process.argv.includes('--completion-only')?(phase==='before'?'baseline-completion.json':'after-completion.json'):phase==='before'?'baseline.json':'after.json';await writeFile(join(evidence,filename),JSON.stringify(result,null,2));console.log(JSON.stringify({phase,failure:result.failure,failures:result.failures,rounds:result.rounds,pageState:result.pageState}));}
 return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await runPerformance();
