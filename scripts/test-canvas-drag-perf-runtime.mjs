/** P10d3：沿用 P10d2 真实画布；仅测试转换插入逐边剪刀计数，不改生产渲染代码。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createServer} from 'vite';
const require=createRequire(import.meta.url),runtime=process.env.MOMO_QA_NODE_MODULES;
assert.ok(runtime,'请设置 MOMO_QA_NODE_MODULES');
const {chromium}=require(join(runtime,'playwright'));
const root=process.cwd(),phase=process.env.MOMO_QA_PHASE??'after',port=Number(process.env.MOMO_QA_PORT??1435);
const temp=resolve(process.env.TEMP??'work/build-cache/p10d3'),cache=join(temp,'canvas-drag'),out=resolve('docs/qa/perf-20261104/p10d3');
const baseline=process.env.MOMO_QA_BASELINE_DIR;
assert.match(temp,/^G:[/\\]/i,'临时文件必须在 G 盘');
await mkdir(cache,{recursive:true});await mkdir(out,{recursive:true});
const hook=`window.__dragStats={enabled:false,commits:0,counts:{},instances:{},cutCalculations:{}};
window.__dragCountCut=id=>{const q=window.__dragStats;if(q.enabled)q.cutCalculations[id]=(q.cutCalculations[id]||0)+1;};
window.__REACT_DEVTOOLS_GLOBAL_HOOK__={supportsFiber:true,inject:()=>1,onCommitFiberUnmount:()=>{},onCommitFiberRoot:(_,root)=>{
 window.__dragRoot=root;
 const q=window.__dragStats;if(!q.enabled)return;q.commits++;
 const walk=(f,path)=>{for(;f;f=f.sibling){const t=f.type,name=typeof t==='function'?t.displayName||t.name:t?.render?.displayName||t?.render?.name||t?.displayName||t?.type?.name;
 const own=f.memoizedProps?.id??f.memoizedProps?.nodeId,key=path+'/'+(name||f.tag)+(own?':'+own:f.key?':'+f.key:'');
 if(name&&[0,11,14,15].includes(f.tag)&&(f.flags&1)){q.counts[name]=(q.counts[name]||0)+1;q.instances[key]=(q.instances[key]||0)+1;}
 if(f.child&&f.child!==f.alternate?.child)walk(f.child,key);
 }};walk(root.current,'');}};`;
const harness=`import {createRoot} from 'react-dom/client';import {useState} from 'react';import {flushSync} from 'react-dom';
import {ReactFlowProvider} from '@xyflow/react';
import {SmartCanvas} from '/src/modules/canvas/SmartCanvas';import {Titlebar} from '/src/modules/shell/Titlebar';
import {AssetLibrary} from '/src/modules/assets/AssetLibrary';import {AgentPanel} from '/src/modules/agent/AgentPanel';
import {AgentInputControls} from '/src/modules/agent/AgentInputControls';import {AgentSeedControls} from '/src/modules/agent/AgentSeedControls';
import {AgentStaticTextControls} from '/src/modules/agent/AgentStaticTextControls';import {AgentSharedOutputControls} from '/src/modules/agent/AgentSharedOutputControls';
import {AgentGroupInputControls} from '/src/modules/agent/AgentGroupInputControls';
import {CanvasInputReview} from '/src/modules/canvas/CanvasInputReview';import {DesignTools} from '/src/modules/canvas/DesignTools';import {ProductionPanel} from '/src/modules/canvas/ProductionPanel';
import {PosterRebuildPanel} from '/src/modules/canvas/PosterRebuildPanel';import {SegmentWriter} from '/src/modules/studio/scripts/SegmentWriter';
import {GenPromptBar} from '/src/modules/canvas/GenPromptBar';
import {useBoard,defaultData} from '/src/core/stores/boardStore';import {useUi} from '/src/core/stores/uiStore';
import {useDirector} from '/src/core/stores/directorStore';import {useAgentRuns,loadAgentRuns} from '/src/core/agentRuntime/store';
import {useCanvasPlans,loadCanvasPlans} from '/src/core/canvasTask/store';
import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/shell/shell.css';
const sheet=document.createElement('canvas');sheet.width=320;sheet.height=240;const ctx=sheet.getContext('2d');ctx.fillStyle='#357458';ctx.fillRect(0,0,320,240);const src=sheet.toDataURL();
const groups=[0,1,2].map(i=>({id:'group-'+i,type:'group',position:{x:i*1600,y:1600},style:{width:1400,height:1000},data:{...defaultData('group'),...(i===1?{layerGroup:true,layerCanvasSize:{width:640,height:480}}:i===2?{frameless:true,layerGroup:true,storyCols:2,storyOrder:['image-8','image-9','image-10','image-11']}:{layoutMode:'grid',layoutColumns:2})}}));
const nodes=[...groups],kinds=['image','imageGen','prompt','multiAngle','relight','sceneComposite','director'];
for(let i=0;i<57;i++){const kind=kinds[i%kinds.length],id=kind+'-'+Math.floor(i/kinds.length),n={id,type:kind,position:{x:(i%10)*420,y:Math.floor(i/10)*580},data:{...defaultData(kind)}};
 if(kind==='image')n.data={...n.data,src,status:'done'};
 if(kind==='imageGen')n.data={...n.data,results:[src],prompt:'隔离样例',status:'done'};
 if(kind==='prompt')n.data.text='保持产品外形';
 if(kind==='sceneComposite')n.data={...n.data,autoAnalyze:false,autoPlace:false};
 if(kind==='director')n.data.projectId=useDirector.getState().createProject(id,'drag-board','性能项目').id;
 nodes.push(n);}
// 三类组各有四个成员；拖动 group-0 中的 image-1，另一个组不应更新。
for(let i=0;i<12;i++){const n=nodes.find(n=>n.id==='image-'+i)||nodes.filter(n=>n.type==='imageGen')[i-9];if(!n)continue;n.parentId='group-'+Math.floor(i/4);n.position={x:30+(i%2)*500,y:90+Math.floor(i%4/2)*400};}
const edges=[];for(let i=0;i<8;i++)for(const kind of ['imageGen','multiAngle','relight','director'])edges.push({id:'edge-'+kind+i,source:'image-'+i,target:kind+'-'+i,sourceHandle:'out',targetHandle:'in'});
useBoard.setState({activeId:'drag-board',loaded:false,nodes,edges,boards:{'drag-board':{meta:{id:'drag-board',name:'60 节点隔离画布',createdAt:1,updatedAt:1},nodes,edges}},archived:{}});
await loadAgentRuns();await loadCanvasPlans();useUi.setState({assetLibOpen:false,agentOpen:false,genPanelSuppressed:true});
const task={id:'task-image',nodeId:'imageGen-0',kind:'imageGen',status:'succeeded',goal:'隔离任务',dependsOn:[],inputs:[],attempts:[],outputAssetIds:[],quality:[]};
const run={schemaVersion:1,id:'drag-run',boardId:'drag-board',revision:1,applied:true,status:'succeeded',mode:'manual',goal:'隔离拖动回归',tasks:[task],summary:'隔离订阅样例',questions:[],events:[],limits:{allowUnknownCost:false,maxCalls:0,maxCost:0},requirements:[],qualityNotes:[]};
useAgentRuns.setState({loaded:true,runs:[run],error:undefined});
useCanvasPlans.setState({loaded:true,records:[{schemaVersion:1,taskId:'drag-plan',boardId:'drag-board',sourceNodeId:'image-0',status:'preview',planRevision:1,goal:'隔离方案',nodeIds:{output:'imageGen-0'},plan:{summary:'隔离方案',branches:[],nodes:[],edges:[]},model:{name:'离线示例'},aspect:'1:1',resolution:'1K'}]});
const poster={schemaVersion:1,id:'drag-poster',boardId:'drag-board',sourceNodeId:'image-0',sourceHash:'offline',sourceSrc:src,sourceSize:{width:320,height:240},inferenceSize:{width:320,height:240},outputSize:{width:320,height:240},sourceToInference:[1,0,0,1,0,0],inferenceToOutput:[1,0,0,1,0,0],stage:'draft',inputRevision:1,revision:1,splitEngine:'sam2',texts:[],layers:[],issues:[],completedStages:{}};
const studio={...useDirector.getState().projects[0],scenes:[{id:'drag-scene',location:'房间',segments:[{id:'drag-segment',sceneId:'drag-scene',summary:'离线镜头',durationSec:5,dialogue:[],slots:[],takes:[],shots:[{id:'drag-shot',startSec:0,endSec:5,action:'转身',camera:'中景',audio:''}]}]}]};
function AgentFixtures(){return <div style={{display:'none'}}><AgentInputControls run={run} task={task} busy={false} act={()=>{}}/><AgentSeedControls run={run} task={task} busy={false} act={()=>{}}/><AgentStaticTextControls run={run} task={{...task,kind:'prompt',nodeId:'prompt-0'}} busy={false} act={()=>{}}/><AgentSharedOutputControls run={run} task={task} oldId="image-0" newId="image-1" reason="隔离" disabled={false} pending={false} act={()=>{}}/><AgentGroupInputControls run={run} busy={false} onBoard act={()=>{}}/><CanvasInputReview nodeId="imageGen-0"/><GenPromptBar nodeId="imageGen-0" kind="imageGen"/><ProductionPanel/><SegmentWriter project={studio}/><DesignTools onClose={()=>{}}/><PosterRebuildPanel nodeId="image-0" onClose={()=>{}} fixture={{job:poster,fonts:[]}}/></div>}
function Harness(){const [agent,setAgent]=useState(false);window.setDragAgent=v=>{useUi.setState({agentOpen:v});setAgent(v)};return <ReactFlowProvider><Titlebar/><div style={{height:'calc(100vh - 42px)',display:'flex'}}><SmartCanvas/>{agent?<><AgentPanel/><AgentFixtures/></>:null}</div><AssetLibrary/></ReactFlowProvider>}
createRoot(document.getElementById('root')).render(<Harness/>);
window.dragQA={useBoard,useUi,src,nodes,run,refs(){let refs;const walk=(f,inside=false)=>{for(;f;f=f.sibling){const t=f.type,name=(typeof t==='function'?t.name:t?.render?.name||t?.type?.name||'').replace(/\\d+$/,'');const own=inside||name==='GenPromptBar'&&f.memoizedProps.nodeId==='imageGen-0';if(own&&name==='AtTextArea')refs=f.memoizedProps.refs;if(f.child)walk(f.child,own);}};walk(window.__dragRoot.current);return refs;},async drag(id){const start=useBoard.getState().nodes.find(n=>n.id===id).position,frames=[],intervals=[];let previous=0;
 for(let frame=0;frame<120;frame++){const time=await new Promise(requestAnimationFrame);if(previous)intervals.push(time-previous);previous=time;const begin=performance.now();flushSync(()=>useBoard.getState().onNodesChange([{id,type:'position',position:{x:start.x+frame%16,y:start.y},dragging:true}]));document.querySelector('.react-flow__viewport')?.getBoundingClientRect();frames.push(performance.now()-begin);}
 flushSync(()=>useBoard.getState().onNodesChange([{id,type:'position',position:start,dragging:false}]));await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);return {frames,intervals};}};
`;
const baselineFiles=new Set(['FlowEdge','NodeShell','SmartCanvas'].map(n=>'src/modules/canvas/'+n+'.tsx'));
const server=await createServer({root,configFile:false,optimizeDeps:{entries:['index.html']},cacheDir:join(cache,'vite-cache'),logLevel:'error',server:{watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']},host:'::1',port,strictPort:true,hmr:false,open:false},plugins:[{name:'drag-perf-fixture',enforce:'pre',configureServer(s){s.middlewares.use((req,res,next)=>{
if(req.url==='/drag-perf.html'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><html data-theme="dark"><meta charset="utf-8"><style>.design-overlay,.le-overlay{display:none!important}</style><body><div id="root"></div><script>'+hook+'</script><script type="module" src="/drag-perf.tsx"></script></body></html>');}else next();});},resolveId(id){if(id==='/drag-perf.tsx')return '\0drag-perf.tsx';},load(id){if(id==='\0drag-perf.tsx')return {code:harness,map:null};const rel=id.replaceAll('\\','/').slice(root.replaceAll('\\','/').length+1);if(baseline&&baselineFiles.has(rel))return readFileSync(join(baseline,rel),'utf8');},transform(code,id){if(id==='\0drag-perf.tsx')return import('vite').then(v=>v.transformWithEsbuild(code,id,{loader:'tsx',jsx:'automatic'}));if(id.replaceAll('\\','/').endsWith('/src/modules/canvas/FlowEdge.tsx')){assert.ok(code.includes('findVisibleEdgeCutPositions(path,'),'必须计数实际剪刀几何调用');return code.replaceAll('findVisibleEdgeCutPositions(path,','findVisibleEdgeCutPositions((window.__dragCountCut(id),path),');}}}]});
let browser;const errors=[],result={phase,port,nodeCount:60,frames:120,errors,scenarios:[],sourceHash:createHash('sha256').update(harness+hook).digest('hex'),sourceFiles:Object.fromEntries([...baselineFiles].map(file=>[file,createHash('sha256').update(readFileSync(join(baseline??root,file))).digest('hex')]))};
const summarize=values=>{const a=[...values].sort((x,y)=>x-y);return {median:(a[Math.floor((a.length-1)/2)]+a[Math.ceil((a.length-1)/2)])/2,p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)};};
try{
await server.listen();browser=await chromium.launch({headless:true,args:['--disable-background-timer-throttling']});const page=await browser.newPage({viewport:{width:1500,height:950}});
page.on('pageerror',e=>{errors.push(e.stack??e.message);console.error(e.stack??e.message);});page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,500));});
const origin='http://[::1]:'+port;await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():r.abort());
await page.goto(origin+'/drag-perf.html',{timeout:120000});await page.waitForFunction(()=>window.dragQA&&document.querySelectorAll('.react-flow__node').length===60,null,{timeout:120000});
await page.waitForTimeout(1800);assert.deepEqual(errors,[]);
for(const assistant of process.env.MOMO_QA_ASSISTANT_ONLY==='1'?[true]:[false,true]){
 await page.evaluate(v=>window.setDragAgent(v),assistant);await page.waitForTimeout(700);
 assert.deepEqual(errors,[]);assert.equal(await page.locator('.react-flow__node').count(),60,'采样期间画布必须仍挂载');
 const mounted=await page.evaluate(()=>{const counts={};const walk=f=>{for(;f;f=f.sibling){const t=f.type,name=(typeof t==='function'?t.displayName||t.name:t?.render?.name||t?.type?.name||'').replace(/\d+$/,'');if(name)counts[name]=(counts[name]||0)+1;if(f.child)walk(f.child);}};walk(window.__dragRoot.current);return counts;});
 if(assistant)for(const name of ['RunMessage','PlanCard','CanvasInputReview','GenPromptBar','ShotBiblePinControls','PosterRebuildPanel','ProductionPanel','DesignTools'])assert.ok(mounted[name],name+' 必须真实挂载');
 for(const id of ['prompt-7','image-1']){
  await page.evaluate(()=>Object.assign(window.__dragStats,{enabled:true,commits:0,counts:{},instances:{},cutCalculations:{}}));
  const profile=process.env.MOMO_QA_PROFILE==='1'?await page.context().newCDPSession(page):null;
  if(profile){await profile.send('Profiler.enable');await profile.send('Profiler.start');}
  const timing=await page.evaluate(id=>window.dragQA.drag(id),id);
  if(profile){const data=await profile.send('Profiler.stop');await writeFile(join(out,phase+'-'+assistant+'-'+id+'.cpuprofile'),JSON.stringify(data.profile));await profile.detach();}
  const counts=await page.evaluate(()=>{window.__dragStats.enabled=false;return window.__dragStats;});
  assert.ok(counts.counts.SmartCanvas>=120,'每个真实 onNodesChange 必须提交到画布');
  const edgeRenders=Object.fromEntries(Object.entries(counts.instances).filter(([path])=>/^FlowEdge\d*(?::|$)/.test(path.split('/').at(-1))).map(([path,count])=>[path.split(':').at(-1),count]));
  const scenario={assistant,id,mounted,flowEdge:{renders:edgeRenders,maxRenders:Math.max(0,...Object.values(edgeRenders)),maxCutCalculations:Math.max(0,...Object.values(counts.cutCalculations))},frameMs:summarize(timing.frames),rafIntervalMs:summarize(timing.intervals),...counts,samples:timing.frames};delete scenario.enabled;
  result.scenarios.push(scenario);console.log(JSON.stringify({assistant,id,frameMs:scenario.frameMs,flowEdge:scenario.flowEdge,top:Object.entries(counts.counts).sort((a,b)=>b[1]-a[1]).slice(0,14)}));
 }
}
assert.deepEqual(errors,[]);
const targets=['NodePreview','PromptNode','MultiAngleNode','RelightNode','SceneCompositeNode','DirectorNode','GroupNode','RunningNodes','Titlebar','CanvasSearch','AssetLibrary','AtTextArea','GenPromptBar','AgentInputControls','AgentGroupInputControls','AgentSharedOutputControls','AgentStaticTextControls','AgentSeedControls','CanvasInputReview','DesignTools','ProductionPanel','PosterRebuildPanel','ShotBiblePinControls','RunMessage','PlanCard'];
result.targets=targets;result.violations=[];
for(const s of result.scenarios){for(const [path,count] of Object.entries(s.instances)){const name=path.split('/').at(-1).split(':')[0].replace(/\d+$/,'');if(!targets.includes(name)||count<=2||name==='GroupNode'&&s.id==='image-1'&&path.endsWith(':group-0')||path.includes(':'+s.id+'/')||path.endsWith(':'+s.id))continue;result.violations.push({assistant:s.assistant,id:s.id,name,count,path});}}
result.passed={renderCounts:!result.violations.length,cutCalculations:result.scenarios.every(s=>s.flowEdge.maxCutCalculations<=2),p95:result.scenarios.every(s=>s.frameMs.p95<=16),noErrors:!errors.length};
result.remainingHotspots=result.scenarios.map(s=>({assistant:s.assistant,id:s.id,components:Object.fromEntries(['FlowEdge2','NodeWrapper','EdgeWrapper'].map(name=>[name,s.counts[name]??0]))}));
// P95 是实测目标，未达到时保留 false 并报告瓶颈；统计/订阅行为回归仍须硬性通过。
if(phase!=='before'){assert.ok(result.passed.renderCounts,'订阅范围渲染次数不达标');assert.ok(result.passed.cutCalculations,'每条边剪刀计算必须 ≤ 2 次');assert.ok(result.passed.noErrors,'页面运行错误');}
result.integration=[];
await page.evaluate(()=>{const q=window.dragQA,c=document.createElement('canvas');c.width=320;c.height=240;const p=c.getContext('2d');p.fillStyle='#3366aa';p.fillRect(0,0,320,240);q.blue=c.toDataURL();p.fillStyle='#aa6633';p.fillRect(0,0,320,240);q.orange=c.toDataURL();q.useBoard.getState().updateData('image-0',{src:q.blue},{result:true});});
await page.waitForFunction(()=>window.dragQA.refs()?.[0]?.src===window.dragQA.blue);result.integration.push('真实 GenPromptBar/@ 编辑器跟随上游换图');
await page.evaluate(()=>{const q=window.dragQA;q.useBoard.getState().updateData('image-2',{src:q.orange},{result:true});q.useBoard.setState(s=>({edges:[...s.edges,{id:'refs-extra',source:'image-2',target:'imageGen-0',sourceHandle:'out',targetHandle:'in'}]}));});
await page.waitForFunction(()=>{const q=window.dragQA,r=q.refs();return r?.length===2&&r[0].src===q.blue&&r[1].src===q.orange;});result.integration.push('新增连接实时进入真实 @ 参考列表');
await page.evaluate(()=>{const q=window.dragQA,b=q.useBoard.getState(),n=b.nodes.find(n=>n.id==='image-0');b.onNodesChange([{id:'image-2',type:'position',position:{x:n.position.x,y:n.position.y-5},dragging:true}]);});
await page.waitForFunction(()=>{const q=window.dragQA,r=q.refs();return r?.[0]?.src===q.orange&&r[1]?.src===q.blue;});result.integration.push('真实成员跨行拖动使 @ 列表按发送阅读顺序更新');assert.deepEqual(errors,[]);
}catch(e){result.failure=e.stack;process.exitCode=1;}finally{if(browser)await browser.close();await server.close();await writeFile(join(out,'drag-'+phase+'.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({phase,passed:result.passed,violations:result.violations?.length,failure:result.failure}));}
