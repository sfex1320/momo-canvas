/** P10a：真实拆件面板的整图指纹、拖动耗时与回收后堆对照；不启动原生应用。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join,resolve,relative} from 'node:path';
import {createServer} from './qa/p13-integ-vite.mjs';
const require=createRequire(import.meta.url),runtime=process.env.MOMO_QA_NODE_MODULES;
assert.ok(runtime,'请指定 MOMO_QA_NODE_MODULES');
const {chromium}=require(join(runtime,'playwright'));
const phase=process.env.MOMO_QA_PHASE??'after',root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p11-w4/perf'),evidence=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-perf-runtime");
await mkdir(cache,{recursive:true});await mkdir(evidence,{recursive:true});
const harness=`import {createRoot} from 'react-dom/client';
import {Profiler} from 'react';
import {flushSync} from 'react-dom';
import {QuickElementsPanel} from '/src/modules/canvas/QuickElementsPanel';
import {useBoard} from '/src/core/stores/boardStore';
import {useUi} from '/src/core/stores/uiStore';
import {quickElementFingerprint,quickElementReady} from '/src/core/quickElementRules';
import {partsAssemblyFingerprint,partsAssemblyCurrent} from '/src/core/partsAssembly';
import {externalizeToMap} from '/src/core/blobStore';
import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';
const job=()=>useBoard.getState().nodes.find(n=>n.id==='perf-source').data.quickElementJob;
let commits=0;const durations=[];
const sheet=document.createElement('canvas');sheet.width=3840;sheet.height=2160;
const ctx=sheet.getContext('2d'),pixels=ctx.createImageData(sheet.width,sheet.height);let seed=0x12345678;
for(let p=0;p<pixels.data.length;p+=4){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;const v=(seed>>>28)*16;pixels.data[p]=pixels.data[p+1]=pixels.data[p+2]=v;pixels.data[p+3]=255;}
ctx.putImageData(pixels,0,0);const src=sheet.toDataURL('image/png');
const small=document.createElement('canvas');small.width=small.height=64;const sc=small.getContext('2d');sc.fillStyle='#247746';sc.fillRect(4,4,56,56);const resultSrc=small.toDataURL('image/png');
let draft={version:1,id:'perf-job',boardId:'perf-board',sourceNodeId:'perf-source',sourceSrc:src,origin:{nodeId:'origin',src},sourceSize:{width:3840,height:2160},requirements:'保持形状',revision:1,config:{resolution:'original',quality:'auto',view:'original'},items:Array.from({length:10},(_,n)=>({id:'part-'+n,name:'部件 '+n,role:'decoration',description:'保持原形',selected:true,status:'done',box:[.02+n*.09,.1,.06,.2],placement:{box:[.02+n*.09,.1,.06,.2],fit:'contain',deviation:0,manual:true}}))};
draft={...draft,items:draft.items.map(i=>({...i,result:{src:resultSrc,rawSrc:resultSrc,width:64,height:64,alpha:{kind:'transparent',message:'透明',transparentFraction:.2,visibleFraction:.8},inputFingerprint:quickElementFingerprint(draft,i),meetsTarget:true,method:'redraw'}}))};
draft={...draft,assembly:{groupId:'perf-group',outputScale:1,background:'transparent',fingerprint:''}};draft={...draft,assembly:{...draft.assembly,fingerprint:partsAssemblyFingerprint(draft)}};
const members=draft.items.map((i,n)=>({id:'member-'+n,type:'image',parentId:'perf-group',position:{x:30+n*25,y:80},data:{src:resultSrc,status:'done',partsSource:{sourceNodeId:draft.sourceNodeId,itemId:i.id},elemMeta:{box:i.placement.box}}}));
const nodes=[{id:'perf-source',type:'image',position:{x:0,y:0},data:{src,status:'done',quickElementJob:draft}},{id:'perf-group',type:'group',position:{x:450,y:0},style:{width:1000,height:650},data:{status:'idle',layerGroup:true,layerOutputScale:1,layerCanvasSize:draft.sourceSize}},...members];
useBoard.setState({activeId:'perf-board',loaded:false,nodes,edges:[],boards:{'perf-board':{meta:{id:'perf-board',name:'P10a 隔离性能',createdAt:1,updatedAt:1},nodes,edges:[]}},archived:{}});
useUi.setState({quickElementStep:4});document.documentElement.dataset.theme='light';
createRoot(document.getElementById('root')).render(<Profiler id="parts" onRender={(_,phase,actual)=>{commits++;durations.push(actual);}}><QuickElementsPanel nodeId="perf-source" onClose={()=>{}} onPoster={()=>{}}/></Profiler>);
window.perfQA={job,useBoard,get commits(){return commits;},durations,sourceBytes:src.length,ready:()=>job().items.map(i=>quickElementReady(job(),i)),current:()=>partsAssemblyCurrent(job()),
drag:async()=>{const frames=[],startCommits=commits;for(let f=0;f<120;f++){await new Promise(requestAnimationFrame);const started=performance.now();flushSync(()=>useBoard.getState().onNodesChange([{id:'member-0',type:'position',position:{x:30+f%24,y:80},dragging:true}]));frames.push(performance.now()-started);if(f%30===29)console.log('拖动帧 '+(f+1));}return {frames,renderCommits:commits-startCommits};},
persist:async()=>{const shape=await externalizeToMap(job(),new Map());return new TextEncoder().encode(JSON.stringify(shape)).length;}};
`;
await writeFile(join(cache,'harness.tsx'),harness);await writeFile(join(cache,'index.html'),'<!doctype html><html><head><meta charset="utf-8"/></head><body><div id="root"></div><script type="module" src="./harness.tsx"></script></body></html>');
const port=Number(process.env.MOMO_QA_PORT??1431),origin=`http://127.0.0.1:${port}`;
const server=await createServer({configLoader:'runner',root,cacheDir:join(cache,'vite-cache'),server:{host:'127.0.0.1',port,strictPort:true,open:false,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});
let browser;const errors=[],result={phase,head:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),frames:120,errors,targets:{medianMs:5,heapDeltaBytes:30*1024**2,persistedJobBytes:64*1024}};
try{
 await server.listen();browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1280,height:900}});
 page.on('pageerror',e=>errors.push(e.message));page.on('crash',()=>errors.push('Chromium renderer crash'));page.on('console',m=>{if(m.text().startsWith('拖动帧'))console.log(m.text());});
 await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():r.abort());
 await page.goto(origin+'/'+relative(root,join(cache,'index.html')).replaceAll('\\','/'),{timeout:120000});await page.waitForFunction(()=>window.perfQA&&document.querySelector('.qe-assemble .btn.primary:not(:disabled)'),{},{timeout:180000});
 result.sourceBytes=await page.evaluate(()=>window.perfQA.sourceBytes);assert.ok(result.sourceBytes>=6*1024**2,'3840×2160 噪声 PNG 必须至少 6MB');
 assert.deepEqual(await page.evaluate(()=>window.perfQA.ready()),Array(10).fill(true));assert.equal(await page.evaluate(()=>window.perfQA.current()),true);
 const cdp=await page.context().newCDPSession(page);await cdp.send('HeapProfiler.enable');await cdp.send('HeapProfiler.collectGarbage');result.heapBefore=(await cdp.send('Runtime.getHeapUsage')).usedSize;
 const drag=await page.evaluate(()=>window.perfQA.drag());const sorted=[...drag.frames].sort((a,b)=>a-b);result.frameMs={median:(sorted[59]+sorted[60])/2,p95:sorted[Math.ceil(sorted.length*.95)-1],max:sorted.at(-1),samples:drag.frames};result.renderCommits=drag.renderCommits;
 await cdp.send('HeapProfiler.collectGarbage');result.heapAfter=(await cdp.send('Runtime.getHeapUsage')).usedSize;result.heapDelta=result.heapAfter-result.heapBefore;
 result.persistedJobBytes=await page.evaluate(()=>window.perfQA.persist());result.currentAfterDrag=await page.evaluate(()=>window.perfQA.current());
 result.passed={median:result.frameMs.median<=5,p95:result.frameMs.p95<=16,heap:result.heapDelta<=30*1024**2,persistence:result.persistedJobBytes<64*1024,noCrash:!errors.length,current:result.currentAfterDrag};
 if(phase!=='head'){
  assert.equal(errors.length,0);for(const [name,pass]of Object.entries(result.passed))assert.ok(pass,`${name} 不达标：${JSON.stringify({...result,frameMs:{median:result.frameMs.median,max:result.frameMs.max}})}`);
  result.integration=[];
  // 在真实面板中验证旧内存稿的空闲迁移，以及同 revision 的引用同步。
  await page.evaluate(async()=>{
   const q=window.perfQA,{beginTask}=await import('/src/core/runControl.ts'),{imageFingerprint}=await import('/src/core/imageKey.ts');
   q.original=q.job();const j=q.original;
   const images=new Map([j.sourceSrc,j.origin.src,j.items[0].result.src].map(s=>['imgkey:'+imageFingerprint(s),s]));
   const revive=v=>typeof v==='string'?(images.get(v)??v):Array.isArray(v)?v.map(revive):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,revive(x)])):v;
   const item=j.items[0],fp=JSON.stringify(revive(JSON.parse(item.result.inputFingerprint)));
   q.legacy={...j,items:[{...item,result:{...item.result,inputFingerprint:fp},previousResults:[{...item.result,inputFingerprint:fp}]}]};
   q.signal=beginTask('quick-elements:'+j.id,'隔离迁移等待',{nodeId:j.sourceNodeId,boardId:j.boardId,editor:'quick'});
   q.useBoard.getState().updateData(j.sourceNodeId,{quickElementJob:q.legacy},{result:true});
   await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
  });
  assert.equal(await page.evaluate(()=>window.perfQA.job()===window.perfQA.legacy),true,'忙时不能迁移');
  await page.evaluate(async()=>{const {endTask}=await import('/src/core/runControl.ts'),q=window.perfQA;endTask('quick-elements:'+q.original.id,q.signal);});
  await page.waitForFunction(()=>window.perfQA.job().items[0].result.inputFingerprint.length<4096);
  const migrated=await page.evaluate(async()=>{const q=window.perfQA,j=q.job();await new Promise(requestAnimationFrame);return {revision:j.revision,expected:q.legacy.revision,same:q.job()===j,ready:q.ready(),history:j.items[0].previousResults[0].inputFingerprint===j.items[0].result.inputFingerprint};});
  assert.equal(migrated.revision,migrated.expected);assert.equal(migrated.same,true);assert.deepEqual(migrated.ready,[true]);assert.equal(migrated.history,true);result.integration.push('忙时保留旧引用；空闲自动压缩并同步同revision结果，之后不再写回');
  await page.evaluate(()=>{const q=window.perfQA;q.useBoard.getState().updateData('perf-source',{quickElementJob:q.original},{result:true});});
  const waitCurrent=async current=>{await page.waitForFunction(current=>window.perfQA.current()===current,current);assert.equal(await page.evaluate(()=>window.perfQA.current()),current);};
  const waitExportReady=()=>page.waitForFunction(()=>Array.from(document.querySelectorAll('.qe-footer button')).find(b=>b.textContent==='继续导出')?.disabled===false);
  await waitCurrent(true);
  for(const field of ['src','itemId','box','posterText','order','member','groupScale','group','active']){
   await page.evaluate(field=>{
    const q=window.perfQA,s=q.useBoard.getState();q.restore={nodes:s.nodes,activeId:s.activeId};
    if(field==='order'){const nodes=[...s.nodes],a=nodes.findIndex(n=>n.id==='member-0'),b=nodes.findIndex(n=>n.id==='member-1');[nodes[a],nodes[b]]=[nodes[b],nodes[a]];q.useBoard.setState({nodes});}
    else if(field==='member')q.useBoard.setState({nodes:s.nodes.filter(n=>n.id!=='member-0')});
    else if(field==='group')q.useBoard.setState({nodes:s.nodes.filter(n=>n.id!=='perf-group')});
    else if(field==='active')q.useBoard.setState({activeId:'other'});
    else if(field==='groupScale')s.updateData('perf-group',{layerOutputScale:2},{result:true});
    else {const d=s.nodes.find(n=>n.id==='member-0').data;const patch=field==='src'?{src:'changed'}:field==='itemId'?{partsSource:{...d.partsSource,itemId:'changed'}}:field==='box'?{elemMeta:{...d.elemMeta,box:[0,0,1,1]}}:{posterText:{mode:'editable',confirmedText:'changed'}};s.updateData('member-0',patch,{result:true});}
   },field);
   await waitCurrent(false);if(field!=='active')await waitExportReady();await page.evaluate(()=>{const q=window.perfQA;q.useBoard.setState(q.restore);});await waitCurrent(true);
  }
  result.integration.push('成员src、itemId、box、posterText、顺序、增删、组设置/删除及切板实时使画布镜像过期，④已准备预览仍可直接导出');
  await page.evaluate(()=>{const q=window.perfQA,j=q.original;q.beforeNoCanvas=q.useBoard.getState().nodes;q.useBoard.setState({nodes:[{...q.beforeNoCanvas.find(n=>n.id==='perf-source'),data:{...q.beforeNoCanvas.find(n=>n.id==='perf-source').data,quickElementJob:{...j,assembly:{...j.assembly,groupId:undefined,fingerprint:''},items:j.items.map((i,n)=>n?{...i,result:undefined,status:'idle'}:i)}}}]});});
  await waitCurrent(false);await waitExportReady();assert.deepEqual(await page.evaluate(()=>window.perfQA.ready()),[true,...Array(9).fill(false)]);
  await page.getByRole('button',{name:'继续导出',exact:true}).click();await page.locator('.qe-dialog[data-parts-step="5"]').waitFor();
  assert.equal(await page.getByRole('button',{name:'导出分层 PSD',exact:true}).isEnabled(),true);
  assert.equal(await page.evaluate(()=>window.perfQA.useBoard.getState().nodes.some(n=>n.type==='group')),false);
  result.integration.push('没有组装到画布且仅一件就绪，④准备预览后可进入⑤并启用PSD导出');
  await page.evaluate(async()=>{const q=window.perfQA;q.useBoard.setState({nodes:q.beforeNoCanvas});const {useUi}=await import('/src/core/stores/uiStore.ts');useUi.setState({quickElementStep:4});});await waitCurrent(true);
  await page.evaluate(async()=>{const {useUi}=await import('/src/core/stores/uiStore.ts');useUi.setState({quickElementStep:1});});
  await page.locator('.qe-planar').waitFor();await page.waitForFunction(()=>!Array.from(document.querySelectorAll('.gp-cell')).find(b=>b.textContent.includes('跟随原效果图'))?.disabled);
  // Thumb 的首次异步解码属于初始化，完成后再统计拖动引起的提交。
  await page.waitForFunction(()=>{const i=document.querySelector('.qe-planar .planar-preview img');return i?.complete&&i.naturalWidth>0&&i.src.length<120000;});
  await page.evaluate(async()=>{await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);});
  const planarDrag=await page.evaluate(()=>window.perfQA.drag());assert.equal(planarDrag.renderCommits,0,'PlanarStep不应随组员position重渲染');result.integration.push('①平面总稿在120帧成员拖动中零React提交');
  const entry=await page.evaluate(async()=>{
   const q=window.perfQA,{quickElementFingerprint,quickElementReady}=await import('/src/core/quickElementRules.ts');
   const src=q.original.items[0].result.src,base={...q.original,sourceSrc:src,origin:undefined,items:[],assembly:undefined};
   const item={...q.original.items[0],previousResults:undefined},fp=JSON.parse(quickElementFingerprint(base,item));fp[0]=src;
   const legacy={...base,items:[{...item,result:{...item.result,inputFingerprint:JSON.stringify(fp)}}]};
   const node={id:'imported',type:'image',position:{x:0,y:0},data:{src,status:'running',quickElementJob:legacy}};
   const generated={...node,id:'imported-gen',type:'imageGen',data:{...node.data,results:[src],picked:0}};
   q.useBoard.getState().insertFragment([node,generated],[]);const inserted=q.useBoard.getState().nodes.filter(n=>n.id.startsWith('imported'));
   const importOK=inserted.length===2&&inserted.every(n=>n.data.status==='running'&&quickElementReady(n.data.quickElementJob,n.data.quickElementJob.items[0]));
   const loadJob={...legacy,boardId:'legacy-board'},nodes=[{...node,id:'perf-source',data:{...node.data,quickElementJob:loadJob}},{...generated,data:{...generated.data,quickElementJob:loadJob}}];
   const board={meta:{id:'legacy-board',name:'旧稿',createdAt:1,updatedAt:1},nodes,edges:[]};
   q.useBoard.setState(s=>({boards:{...s.boards,'legacy-board':board}}));q.useBoard.getState().switchBoard('legacy-board');
   const switchOK=q.useBoard.getState().nodes.every(n=>quickElementReady(n.data.quickElementJob,n.data.quickElementJob.items[0])&&n.data.status==='running');
   await (await import('/src/core/persist.ts')).saveJSON('boards.json','v1',{activeId:'legacy-board',order:['legacy-board'],boards:{'legacy-board':board},archived:{}},{throwOnError:true});
   await q.useBoard.getState().init();const loadOK=q.useBoard.getState().nodes.every(n=>quickElementReady(n.data.quickElementJob,n.data.quickElementJob.items[0])&&n.data.status==='error');
   q.useBoard.setState({loaded:false});return {importOK,switchOK,loadOK};
  });
  assert.deepEqual(entry,{importOK:true,switchOK:true,loadOK:true});result.integration.push('普通图片与生图结果：片段/.momoflow插入、切换画布、跨进程载入均压缩旧指纹，保留各自running/中断规则');
  assert.deepEqual(errors,[]);
 }
}catch(e){result.failure=e.stack??e.message;process.exitCode=1;}finally{
 if(browser)await browser.close();await server.close();await writeFile(join(evidence,`perf-${phase}.json`),JSON.stringify(result,null,2));
 console.log(JSON.stringify({...result,frameMs:result.frameMs?{median:result.frameMs.median,max:result.frameMs.max}:undefined},null,2));
}
