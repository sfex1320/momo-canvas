/** P13-W4：真实画布夹具、拆件面板与上游收集；模型仅使用本地确定性桩。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve,relative} from 'node:path';
import {createHash} from 'node:crypto';
import {createServer} from './qa/p13-integ-vite.mjs';

const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p13-link','planar-runtime');
const out=resolve(process.env.MOMO_QA_EVIDENCE??process.env.MOMO_QA_OUT??"work/build-cache/qa/test-parts-planar-link-runtime"),phase=process.env.MOMO_QA_PHASE??'after';
for(const key of ['TEMP','TMP','TMPDIR'])assert.match(process.env[key]??'',/^G:[\\/]/i);
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const fixture=JSON.parse(await readFile('work/build-cache/parts-fixtures/real-20261106/board.fixture.json','utf8'));
const sourceId='n_gYSeT5dC',sheetId='n_Fs2Tt8VO';
const sourceFiles=['src/core/planarSheet.ts','src/core/quickElements.ts','src/core/runner.ts','src/core/stores/boardStore.ts','src/core/types.ts','src/modules/canvas/QuickElementsPanel.tsx','src/modules/canvas/nodes/ImageNode.tsx','src/modules/canvas/parts/PlanarStep.tsx'];
const sourceSHA256=Object.fromEntries(await Promise.all(sourceFiles.map(async f=>[f,createHash('sha256').update(await readFile(resolve(process.env.MOMO_QA_BASELINE_DIR??root,f))).digest('hex')])));
assert.equal(fixture.nodes.find(n=>n.id===sheetId).data.quickElementJob.items.length,6);
await mkdir(cache,{recursive:true});await mkdir(out,{recursive:true});
await writeFile(join(cache,'index.html'),'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><div id="root"></div><script type="module" src="./harness.tsx"></script></html>');
await writeFile(join(cache,'harness.tsx'),`import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import {LayerEditor} from '/src/modules/canvas/LayerEditor';import {ImageNode} from '/src/modules/canvas/nodes/ImageNode';import {ReactFlowProvider,ReactFlow} from '@xyflow/react';
import {useBoard,defaultData,wouldCycle} from '/src/core/stores/boardStore';import {useUi} from '/src/core/stores/uiStore';import {useSettings} from '/src/core/stores/settingsStore';
import {useAssets} from '/src/core/stores/assetStore';import {DEFAULT_SETTINGS} from '/src/core/types';import * as engine from '/src/core/quickElements';import * as planar from '/src/core/planarSheet';
import * as runner from '/src/core/runner';import {quickElementReady,quickElementFingerprint} from '/src/core/quickElementRules';import {beginTask,endTask,useRunTasks} from '/src/core/runControl';
import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';
const root=createRoot(document.getElementById('root')!);let version=0;const q:any={useBoard,useUi,useSettings,engine,planar,runner,quickElementReady,quickElementFingerprint,wouldCycle,defaultData,beginTask,endTask,useRunTasks,calls:[]};
q.open=(id:string,step?:number)=>{flushSync(()=>{useUi.setState({layerEditorMode:'quick',quickElementStep:step??null});useUi.getState().setLayerEditorNodeId(id);});};
q.close=()=>flushSync(()=>useUi.getState().setLayerEditorNodeId(null));
q.install=(fixture:any)=>{q.close();const b=structuredClone(fixture),id=b.boardId;const meta={id,name:'真实拆件夹具',createdAt:1,updatedAt:1,...b.meta};const board={meta,nodes:b.nodes,edges:b.edges};
 useBoard.setState({activeId:id,nodes:b.nodes,edges:b.edges,boards:{[id]:board},order:[id],archived:{},loaded:false});
 useAssets.setState({items:[],folders:[],loaded:false});useSettings.setState({settings:{...DEFAULT_SETTINGS,models:{providers:[{id:'qa',name:'本地桩',baseUrl:'http://127.0.0.1:1',apiKey:'qa-only',models:{image:{protocol:'openai',models:['gpt-image-2.5']}}}],defaults:{image:'qa::gpt-image-2.5'}}}});
 q.calls=[];root.render(<LayerEditor key={++version}/>);};
q.showNodes=()=>{q.close();const s=useBoard.getState();root.render(<ReactFlowProvider><div style={{width:1000,height:700}}><ReactFlow nodes={s.nodes} edges={s.edges} nodeTypes={{image:ImageNode}} fitView/></div></ReactFlowProvider>);};
q.job=(id:string)=>useBoard.getState().nodes.find(n=>n.id===id)?.data.quickElementJob;
window.planarQA=q;document.documentElement.dataset.theme='light';`);
const port=Number(process.env.MOMO_QA_PORT??1464),origin=`http://[::1]:${port}`;
const server=await createServer({configFile:false,root,cacheDir:join(cache,'vite-cache'),esbuild:{jsx:'automatic'},optimizeDeps:{entries:[join(cache,'harness.tsx')]},server:{host:'::1',port,strictPort:true,open:false,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error',plugins:[{name:'p13-baseline',async load(id){const file=relative(root,id.split('?')[0]).replaceAll('\\','/');if(process.env.MOMO_QA_BASELINE_DIR&&sourceFiles.includes(file))return readFile(resolve(process.env.MOMO_QA_BASELINE_DIR,file),'utf8');}}]});
let browser;const checks=[],errors=[],screenshots=[],metrics={};
const check=async(name,fn)=>{try{await fn();checks.push({name,status:'PASS'});console.log('通过：'+name);}catch(e){checks.push({name,status:'FAIL',error:String(e)});console.error('失败：'+name+' '+e.message);}};
try{
 await server.listen();browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1280,height:900}});page.setDefaultTimeout(10000);page.setDefaultNavigationTimeout(180000);
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():r.abort());
 // 持久化只写本页内存；真实 boardStore 的加载、补线和防抖保存照常执行。
 await page.route('**/src/core/persist.ts*',r=>r.fulfill({contentType:'text/javascript',body:`const p=window.planarPersistence={files:new Map(),writes:[]};export const loadJSON=async(f,k)=>p.files.get(f+':'+k)??null;export const loadJSONChecked=async(f,k)=>({ok:true,value:await loadJSON(f,k)});export const saveJSON=async(f,k,v)=>{p.files.set(f+':'+k,structuredClone(v));p.writes.push(f);};`}));
 await page.route('**/src/core/imageGeneration.ts*',r=>r.fulfill({contentType:'text/javascript',body:`export async function generateImage(card,req){window.planarQA.calls.push({prompt:req.prompt,refs:req.refImages});const c=document.createElement('canvas');c.width=384;c.height=192;const x=c.getContext('2d');x.fillStyle='#247746';x.fillRect(20,20,340,150);return [c.toDataURL()];}`}));
 await page.goto(origin+'/'+relative(root,join(cache,'index.html')).replaceAll('\\','/'));await page.waitForFunction(()=>window.planarQA,null,{timeout:180000});
 const prepared=JSON.parse(JSON.stringify(fixture).replaceAll('fixture-asset:',origin+'/work/build-cache/parts-fixtures/real-20261106/assets/'));
 // 只把原图及指纹使用的来源还原为原始 dataURL；结果素材仍走本地 URL，保留真实付费指纹。
 await page.evaluate(async fixture=>{const sources=new Set(fixture.nodes.flatMap(n=>[n.data.src,n.data.quickElementJob?.sourceSrc,n.data.quickElementJob?.origin?.src]).filter(Boolean));const replacements=new Map();
  for(const src of sources){const blob=await(await fetch(src)).blob();const value=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});replacements.set(src,value);}
  const restore=value=>typeof value==='string'?(replacements.get(value)??value):Array.isArray(value)?value.map(restore):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([key,v])=>[key,restore(v)])):value;window.planarFixture=restore(fixture);
  // 夹具经排序键的 JSON 重写；用保存的输入记录恢复对象键序，值和付费指纹保持原样。
  const ordered=(value,record)=>Object.fromEntries([...Object.keys(record).filter(k=>Object.hasOwn(value,k)),...Object.keys(value).filter(k=>!Object.hasOwn(record,k))].map(k=>[k,value[k]]));
  for(const node of window.planarFixture.nodes){const j=node.data.quickElementJob,fp=j?.items.find(i=>i.result?.inputFingerprint)?.result?.inputFingerprint;if(!fp)continue;const input=JSON.parse(fp);j.sourceSize=ordered(j.sourceSize,input[1]);j.config=ordered(j.config,input[3]);for(const item of j.items)if(item.config)item.config=ordered(item.config,input[3]);}
 },prepared);
 const install=async()=>page.evaluate(()=>window.planarQA.install(window.planarFixture));
 const open=async(id=sourceId,step)=>{await page.evaluate(({id,step})=>window.planarQA.open(id,step),{id,step});await page.locator('.qe-dialog').waitFor();};
 const step=()=>page.locator('.qe-dialog').getAttribute('data-parts-step');
 await check('首次加载即保存补线标记，不依赖后续用户编辑',async()=>{
  await install();await page.evaluate(async fixture=>{const q=window.planarQA,b=structuredClone(fixture),id=b.boardId;window.planarPersistence.files.set('boards.json:v1',{activeId:id,order:[id],boards:{[id]:{meta:{id,name:'加载验收',createdAt:1,updatedAt:1,...b.meta},nodes:b.nodes,edges:b.edges}},archived:{}});await q.useBoard.getState().init();},prepared);
  const loaded=await page.evaluate(()=>{const s=window.planarQA.useBoard.getState();return {links:s.edges.filter(e=>s.nodes.find(n=>n.id===e.target)?.data.planarSheet?.sourceNodeId===e.source).length,marked:s.nodes.filter(n=>n.data.planarSheet?.linked).length};});metrics.loaded=loaded;assert.deepEqual(loaded,{links:2,marked:2});
  await page.waitForFunction(()=>window.planarPersistence.writes.includes('boards.json'),null,{timeout:3000});
  const saved=await page.evaluate(()=>{const s=window.planarPersistence.files.get('boards.json:v1'),b=s.boards[s.activeId];return {links:b.edges.filter(e=>b.nodes.find(n=>n.id===e.target)?.data.planarSheet?.sourceNodeId===e.source).length,marked:b.nodes.filter(n=>n.data.planarSheet?.linked).length};});metrics.saved=saved;assert.deepEqual(saved,loaded);
 });
 await check('旧数据在切入画布时补线、标记且幂等，手动删线后不补',async()=>{
  await install();const result=await page.evaluate(()=>{const q=window.planarQA,s=q.useBoard.getState(),id=s.activeId;const parking={meta:{id:'parking',name:'空画布',createdAt:1,updatedAt:1},nodes:[],edges:[]};q.useBoard.setState({activeId:'parking',nodes:[],edges:[],boards:{...s.boards,parking}});q.useBoard.getState().switchBoard(id);const first=q.useBoard.getState();const links=first.edges.filter(e=>first.nodes.find(n=>n.id===e.target)?.data.planarSheet?.sourceNodeId===e.source);const marked=first.nodes.filter(n=>n.data.planarSheet?.linked===true).length;
   if(!links.length)return {links:0,marked};q.useBoard.getState().repairPlanarSheetLinks();const stable=q.useBoard.getState().edges.length===first.edges.length;q.useBoard.getState().onEdgesChange([{id:links[0].id,type:'remove'}]);q.useBoard.getState().repairPlanarSheetLinks();q.useBoard.getState().switchBoard('parking');q.useBoard.getState().switchBoard(id);return {links:links.length,marked,stable,deleted:!q.useBoard.getState().edges.some(e=>e.id===links[0].id),relation:q.useBoard.getState().nodes.find(n=>n.id===links[0].target).data.planarSheet.sourceNodeId===links[0].source};});
  metrics.migration=result;assert.deepEqual(result,{links:2,marked:2,stable:true,deleted:true,relation:true});
 });
 await check('从立体图打开读取平面稿6件和完成状态，来源草稿逐字不变',async()=>{
  await install();const before=await page.evaluate(id=>JSON.stringify(window.planarQA.job(id)),sourceId);await open();metrics.initialOpen=await page.evaluate(()=>{const q=window.planarQA,id=q.useUi.getState().layerEditorNodeId,j=q.job(id);return {nodeId:id,step:document.querySelector('.qe-dialog')?.getAttribute('data-parts-step'),items:j?.items.length??0};});await page.waitForFunction(id=>window.planarQA.useUi.getState().layerEditorNodeId===id,sheetId);assert.equal(await step(),'3');
  await page.waitForFunction(()=>document.querySelectorAll('.qe-task').length===6);const state=await page.evaluate(({sourceId,sheetId})=>({source:JSON.stringify(window.planarQA.job(sourceId)),items:window.planarQA.job(sheetId).items.map(i=>i.status),ready:window.planarQA.job(sheetId).items.filter(i=>window.planarQA.quickElementReady(window.planarQA.job(sheetId),i)).length}),{sourceId,sheetId});metrics.open={step:await step(),items:state.items.length,ready:state.ready,sourceUnchanged:state.source===before};assert.equal(state.source,before);assert(state.items.every(s=>s==='done'));assert.equal(state.ready,6);
  for(const theme of ['light','dark','black']){await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);const shot=join(out,`linked-sheet-${theme}.png`);await page.screenshot({path:shot});screenshots.push(relative(root,shot));}
 });
 await check('下游只收平面稿，引用顺序和@图N与补线前完全一致',async()=>{
  await install();const result=await page.evaluate(({sourceId,sheetId})=>{const q=window.planarQA,s=q.useBoard.getState(),target={id:'gen',type:'imageGen',position:{x:1600,y:1000},data:{...q.defaultData('imageGen'),prompt:'保持@图1的设计'}};q.useBoard.setState({nodes:[...s.nodes,target],edges:[{id:'sheet-gen',source:sheetId,target:'gen',sourceHandle:'out',targetHandle:'in'}]});
   const read=()=>({up:q.runner.collectUpstream('gen'),refs:q.runner.collectImageRefsFor('gen'),prompt:q.runner.imagePromptInput('gen')});const before=read();q.useBoard.getState().repairPlanarSheetLinks();const after=read(),nodes=q.useBoard.getState().nodes;return {before,after,sheet:nodes.find(n=>n.id===sheetId).data.src,source:nodes.find(n=>n.id===sourceId).data.src,provenanceInput:q.runner.collectUpstream(sheetId).images};},{sourceId,sheetId});
  metrics.upstream={images:result.after.up.images.length,refs:result.after.refs.length,identical:JSON.stringify(result.after)===JSON.stringify(result.before),sourceIncluded:result.after.up.images.includes(result.source)};assert.deepEqual(result.after,result.before);assert.deepEqual(result.after.up.images,[result.sheet]);assert.deepEqual(result.after.refs.map(i=>i.src),[result.sheet]);assert(!result.after.up.images.includes(result.source));assert.deepEqual(result.provenanceInput,[]);
 });
 await check('组内总稿和额外参考图保持原顺序、明细与@图N编号',async()=>{
  await install();const result=await page.evaluate(({sourceId,sheetId})=>{const q=window.planarQA,s=q.useBoard.getState(),group={id:'sheet-group',type:'group',position:{x:1600,y:200},data:q.defaultData('group')},ref={id:'extra-ref',type:'image',position:{x:1600,y:0},data:{...q.defaultData('image'),name:'额外参考',src:'extra.png'}},target={id:'gen',type:'imageGen',position:{x:2000,y:0},data:{...q.defaultData('imageGen'),prompt:'图1保持颜色，图2保持构图'}};
   q.useBoard.setState({nodes:[...s.nodes.map(n=>n.id===sheetId?{...n,parentId:group.id,position:{x:0,y:0}}:n),group,ref,target],edges:[{id:'ref-gen',source:ref.id,target:target.id},{id:'group-gen',source:group.id,target:target.id}]});const read=()=>({up:q.runner.collectUpstream('gen'),refs:q.runner.collectImageRefsFor('gen'),parts:q.runner.collectUpstreamParts('gen'),prompt:q.runner.imagePromptInput('gen')});const before=read();q.useBoard.getState().repairPlanarSheetLinks();return {before,after:read(),sheet:s.nodes.find(n=>n.id===sheetId).data.src};},{sourceId,sheetId});
  assert.deepEqual(result.after,result.before);assert.deepEqual(result.after.up.images,['extra.png',result.sheet]);assert.deepEqual(result.after.refs.map(r=>r.src),result.after.up.images);assert.deepEqual(result.after.parts.filter(p=>p.kind==='image').map(p=>p.value),result.after.up.images);metrics.groupRefs={count:result.after.refs.length,identical:true};
 });
 await check('溯源来源是未就绪生成节点时，下游执行链也不补跑它',async()=>{
  await install();const result=await page.evaluate(({sourceId,sheetId})=>{const q=window.planarQA,s=q.useBoard.getState(),target={id:'gen',type:'imageGen',position:{x:1600,y:1000},data:q.defaultData('imageGen')};q.useBoard.setState({nodes:[...s.nodes.map(n=>n.id===sourceId?{...n,type:'imageGen',data:{...q.defaultData('imageGen'),results:[n.data.src]}}:n),target],edges:[{id:'sheet-gen',source:sheetId,target:'gen',sourceHandle:'out',targetHandle:'in'}]});const before=q.runner.flowRunNodeIds('gen');q.useBoard.getState().repairPlanarSheetLinks();return {before,after:q.runner.flowRunNodeIds('gen')};},{sourceId,sheetId});assert.deepEqual(result.before,['gen']);assert.deepEqual(result.after,result.before);
 });
 await check('多张总稿默认最新，①可切换，继续恢复所选草稿当前步骤',async()=>{
  await install();await page.evaluate(id=>{const q=window.planarQA,s=q.useBoard.getState(),original=s.nodes.find(n=>n.id===id),copy=structuredClone(original);copy.id='second-sheet';copy.data.name='第二张平面总稿';copy.data.quickElementJob.sourceNodeId=copy.id;copy.data.quickElementJob.id='second-job';copy.data.quickElementJob.step=2;copy.data.quickElementJob.items=copy.data.quickElementJob.items.slice(0,2);q.useBoard.setState({nodes:[...s.nodes,copy]});},sheetId);
  await open();await page.waitForFunction(()=>window.planarQA.useUi.getState().layerEditorNodeId==='second-sheet');assert.equal(await step(),'2');await page.getByRole('button',{name:'1 平面总稿',exact:true}).click();await page.getByRole('button',{name:'已有平面总稿',exact:true}).click();await page.getByRole('button',{name:'平面总稿 1',exact:true}).click();await page.getByRole('button',{name:'用此总稿继续',exact:true}).click();await page.waitForFunction(id=>window.planarQA.useUi.getState().layerEditorNodeId===id,sheetId);assert.equal(await step(),'3');await page.waitForFunction(()=>document.querySelectorAll('.qe-task').length===6);
 });
 await check('从平面稿返回①再生成，仍用原立体图并为新结果连线',async()=>{
  await install();await open(sheetId,1);await page.getByRole('button',{name:'重新生成',exact:true}).click();await page.getByRole('button',{name:'确认生成',exact:true}).click();await page.waitForFunction(()=>window.planarQA.calls.length===1&&window.planarQA.useBoard.getState().nodes.length===5);
  const state=await page.evaluate(sourceId=>{const q=window.planarQA,s=q.useBoard.getState(),n=s.nodes.at(-1);return {refs:q.calls[0].refs,source:s.nodes.find(n=>n.id===sourceId).data.src,origin:n.data.planarSheet.sourceNodeId,linked:n.data.planarSheet.linked,edge:s.edges.some(e=>e.source===sourceId&&e.target===n.id&&e.sourceHandle==='out'&&e.targetHandle==='in')};},sourceId);assert.deepEqual(state.refs,[state.source]);assert.equal(state.origin,sourceId);assert.equal(state.linked,true);assert.equal(state.edge,true);
 });
 await check('删除全部关联平面稿后，来源回到①未绘制状态',async()=>{
  await install();await page.evaluate(id=>window.planarQA.useBoard.getState().removeElements([id],[]),sheetId);await open();assert.equal(await step(),'1');assert.equal(await page.getByRole('button',{name:'用此总稿继续',exact:true}).count(),0);assert.equal(await page.getByText('等待生成平面总稿',{exact:true}).count(),1);
 });
 await check('复制画布草稿归属独立，编辑副本不改原件，切画布不串',async()=>{
  await install();const old=await page.evaluate(id=>JSON.stringify(window.planarQA.job(id)),sheetId);await page.evaluate(()=>{const q=window.planarQA,s=q.useBoard.getState(),b=structuredClone(s.boards[s.activeId]);b.meta.id='copy-board';q.useBoard.setState({boards:{...s.boards,'copy-board':b},order:[...s.order,'copy-board']});q.useBoard.getState().switchBoard('copy-board');});await open();await page.waitForFunction(id=>window.planarQA.useUi.getState().layerEditorNodeId===id&&window.planarQA.job(id).boardId==='copy-board',sheetId);
  const state=await page.evaluate(({sourceId,sheetId})=>{const q=window.planarQA,s=q.useBoard.getState(),j=q.job(sheetId);q.engine.editQuickElements(j,{requirements:'副本独立修改'});const copy=q.job(sheetId);q.useBoard.getState().switchBoard(Object.keys(s.boards).find(id=>id!=='copy-board'));return {board:copy.boardId,node:copy.sourceNodeId,original:JSON.stringify(q.job(sheetId)),source:q.job(sourceId).items.length,closed:q.useUi.getState().layerEditorNodeId===null};},{sourceId,sheetId});assert.equal(state.board,'copy-board');assert.equal(state.node,sheetId);assert.equal(state.original,old);assert.equal(state.source,0);assert.equal(state.closed,true);
 });
 await check('运行中任务和查看导航继续归属平面稿节点',async()=>{
  await install();await open();await page.waitForFunction(id=>window.planarQA.useUi.getState().layerEditorNodeId===id,sheetId);const state=await page.evaluate(id=>{const q=window.planarQA,j=q.job(id),taskId='quick-elements:'+j.id,signal=q.beginTask(taskId,'元素快速拆件',{nodeId:j.sourceNodeId,boardId:j.boardId,editor:'quick'}),task=q.useRunTasks.getState().tasks[taskId];q.useUi.getState().navigateRun(task);const navigation=q.useUi.getState().runNavigation;q.endTask(taskId,signal);return {task:task.nodeId,navigation:navigation.nodeId,board:navigation.boardId};},sheetId);assert.equal(state.task,sheetId);assert.equal(state.navigation,sheetId);assert.equal(state.board,fixture.boardId);
 });
 await check('同时复制来源图和总稿后，副本关系和草稿来源均指向副本',async()=>{
  await install();const state=await page.evaluate(async({sourceId,sheetId})=>{const q=window.planarQA,s=q.useBoard.getState(),before=JSON.stringify(q.job(sheetId)),map=s.cloneNodes([sourceId,sheetId]),copySource=map.get(sourceId),copySheet=map.get(sheetId),node=q.useBoard.getState().nodes.find(n=>n.id===copySheet);const job=await q.engine.newQuickElements(copySheet,node.data.src,new AbortController().signal);return {source:copySource,sheet:copySheet,relation:node.data.planarSheet.sourceNodeId,owner:job.sourceNodeId,origin:job.origin.nodeId,independent:job.id!==q.job(sheetId).id,unchanged:JSON.stringify(q.job(sheetId))===before};},{sourceId,sheetId});assert.equal(state.relation,state.source);assert.equal(state.owner,state.sheet);assert.equal(state.origin,state.source);assert.equal(state.independent,true);assert.equal(state.unchanged,true);
 });
 await check('平面稿输入口可见，普通图片仍无输入口；普通回环判定不变',async()=>{
  await install();await page.evaluate(()=>window.planarQA.showNodes());await page.locator(`.react-flow__node[data-id="${sheetId}"] .react-flow__handle.target`).waitFor({state:'attached'});assert.equal(await page.locator(`.react-flow__node[data-id="${sheetId}"] .react-flow__handle.target`).count(),1);assert.equal(await page.locator(`.react-flow__node[data-id="${sourceId}"] .react-flow__handle.target`).count(),0);
  const cycles=await page.evaluate(()=>{const q=window.planarQA,edges=[{source:'a',target:'b'},{source:'b',target:'c'}];return [q.wouldCycle(edges,'c','a'),q.wouldCycle(edges,'a','c'),q.wouldCycle(edges,'b','b')];});assert.deepEqual(cycles,[true,false,true]);
 });
 await check('浏览器无未处理异常',async()=>assert.deepEqual(errors,[]));
}catch(e){checks.push({name:'验收环境初始化或清理',status:'FAIL',error:String(e)});process.exitCode=1;console.error(e);
}finally{
 await browser?.close();await server.close();const report={at:new Date().toISOString(),phase,fixture:'work/build-cache/parts-fixtures/real-20261106/board.fixture.json',sourceSHA256,port,modelsAdded:0,metrics,checks,errors,screenshots,pass:checks.filter(c=>c.status==='PASS').length,fail:checks.filter(c=>c.status==='FAIL').length};
 await writeFile(join(out,phase==='before'?'red.json':'runtime.json'),JSON.stringify(report,null,2)+'\n');if(report.fail)process.exitCode=1;
}
