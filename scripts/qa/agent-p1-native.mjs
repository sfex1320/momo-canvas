// 真实 Tauri WebView + 原 IPC 验收；只允许本轮独立画布，不替换生成后端。
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const out='work/agent-runs/20261016-agent-p1-video',mode=process.argv[2]||'inspect';
const browser=await chromium.connectOverCDP('http://127.0.0.1:9222');
const pages=browser.contexts().flatMap(c=>c.pages()).filter(p=>p.url()==='http://localhost:14300/');assert.equal(pages.length,1);
const page=pages[0];
if(mode==='setup'){await page.addInitScript(()=>performance.setResourceTimingBufferSize(10000));await page.reload();await page.waitForFunction(()=>document.body.innerText.includes('MOMO'));}
await page.evaluate(async()=>{
 const loaded=path=>performance.getEntriesByType('resource').filter(r=>new URL(r.name).pathname===path).at(-1)?.name||path;
 const paths=['stores/boardStore','stores/agentStore','stores/uiStore','stores/assetStore','stores/comfyStore','stores/directorStore','agentRuntime/store','agentRuntime/runtime','agentRuntime/models','agentRuntime/plan','utils','services/assetFiles'];
 const [b,a,u,assets,c,d,store,runtime,models,plan,utils,files]=await Promise.all(paths.map(path=>import(/* @vite-ignore */loaded(`/src/core/${path}.ts`))));
 if(!utils.isTauri)throw Error('必须是真实Tauri');
 await Promise.all([store.loadAgentRuns(),d.useDirector.getState().init()]);
 window.p1={board:b.useBoard,agent:a.useAgent,ui:u.useUi,assets:assets.useAssets,comfy:c.useComfy,director:d.useDirector,store,runtime,models,plan,files,loaded};
});
if(mode!=='setup'){const setup=JSON.parse(await readFile(`${out}/native-setup.json`,'utf8'));await page.waitForFunction(id=>window.p1.board.getState().activeId===id,setup.boardId,{timeout:10000});assert.equal(await page.evaluate(()=>window.p1.board.getState().activeId),setup.boardId,'只允许本轮独立测试画布');}
if(['render','repair'].includes(mode)){await page.evaluate(()=>window.p1.ui.getState().setAgentOpen(true));if(!await page.locator('.ar-run').count())await page.getByRole('button',{name:'Agent 自主创作',exact:true}).click();}
let result;
if(mode==='setup'){
 result=await page.evaluate(()=>{const q=window.p1,b=q.board.getState(),original={boardId:b.activeId,modelId:q.agent.getState().modelId};b.newBoard();const bid=q.board.getState().activeId;q.board.getState().renameBoard(bid,'P1 真实视频与成片验收 20261016');const image=q.assets.getState().items.find(a=>a.id==='qP4P2o6w-V'&&!a.deletedAt);if(!image)throw Error('缺P0实际关键帧');const nodeId=q.board.getState().addNode('image',{x:80,y:80},{src:q.files.assetUrl(image.path),name:'既有P0真实关键帧'});q.board.getState().onNodesChange(q.board.getState().nodes.map(n=>({type:'select',id:n.id,selected:n.id===nodeId})));q.agent.setState({modelId:'w5gKFyrb::qwen3.5:9b'});q.ui.getState().setAgentOpen(true);return {boardId:bid,nodeId,imageAssetId:image.id,original,template:q.comfy.getState().templates.find(t=>t.id==='jiVodXYj')};});
 await writeFile(`${out}/native-setup.json`,JSON.stringify(result,null,2));
}else if(mode==='plan'){
 const goal=await readFile(`${out}/goal.txt`,'utf8');
 const setup=JSON.parse(await readFile(`${out}/native-setup.json`,'utf8'));
 await page.evaluate(nodeId=>{const q=window.p1;q.agent.setState({modelId:'w5gKFyrb::qwen3.5:9b'});q.board.getState().onNodesChange(q.board.getState().nodes.map(n=>({type:'select',id:n.id,selected:n.id===nodeId})));q.ui.getState().setAgentOpen(true)},setup.nodeId);
 if(!await page.getByLabel('自主创作目标',{exact:true}).count())await page.getByRole('button',{name:'Agent 自主创作',exact:true}).click();
 await page.getByLabel('自主创作目标',{exact:true}).fill(goal);
 await page.getByRole('button',{name:'生成计划并落图',exact:true}).click();
 result={classification:'真实原生UI输入目标并规划',goal};
}else if(mode==='inspect'){
 result=await page.evaluate(()=>{const q=window.p1,b=q.board.getState();return {boardId:b.activeId,runs:q.store.useAgentRuns.getState().runs.filter(r=>r.boardId===b.activeId),nodes:b.nodes,projects:q.director.getState().projects.filter(p=>p.boardId===b.activeId),body:document.body.innerText.slice(-9000)};});
 await writeFile(`${out}/native-inspect.json`,JSON.stringify(result,null,2));
 console.log(JSON.stringify({runs:result.runs.map(r=>({id:r.id,status:r.status,error:r.error,tasks:r.tasks.map(t=>({id:t.id,kind:t.kind,status:t.status,error:t.error,attempts:t.attempts.length}))})),projects:result.projects.map(p=>({id:p.id,name:p.name}))},null,2));
}else if(mode==='start'){
 const runId=process.argv[3];assert.ok(runId);await page.evaluate(id=>{window.p1.execution=window.p1.runtime.startAgentRun(id).catch(e=>window.p1.error=String(e));},runId);result={started:runId};
}else if(mode==='seed'){
 const first=await readFile(`${out}/shot1.txt`,'utf8'),second=await readFile(`${out}/shot2.txt`,'utf8');
 const setup=JSON.parse(await readFile(`${out}/native-setup.json`,'utf8'));
 result=await page.evaluate(async({first,second,nodeId})=>{const q=window.p1;const {readCanvasContext}=await import(/* @vite-ignore */q.loaded('/src/core/canvasTask/context.ts'));const ctx=readCanvasContext(q.board.getState().activeId,[nodeId]);const now=Date.now(),id='agent_p1_'+now;
 const draft=q.plan.validateAgentPlan({summary:'显式双镜头协议验收，真实后端；非自然语言规划成功',assumptions:['首帧与原图库复用','固定124帧24fps','只验证短片小样'],questions:[],tasks:[{id:'brief',kind:'prompt',goal:'双镜头小样目标',data:{text:'清晨换乘：镜头一空间视差；镜头二递票接触因果。首帧复用P0实际素材。'},dependsOn:[],inputs:[],agent:'planner',skills:[]},...['shot1','shot2'].map((shot,i)=>({id:shot,kind:'comfy',goal:i?'第二镜：递票接触因果':'第一镜：低机位空间视差',data:{templateId:'jiVodXYj',variantId:'default',params:{'8.prompt':i?second:first,'11.noise_seed':2026101601+i}},dependsOn:['brief'],inputs:[nodeId],agent:'production',skills:[]}))]},[nodeId]);
 const run={...draft,id,schemaVersion:1,boardId:q.board.getState().activeId,goal:'清晨换乘·真实H3双镜头协议验收',mode:'confirm',status:'ready',revision:1,createdAt:now,updatedAt:now,applied:false,limits:{...q.plan.DEFAULT_AGENT_LIMITS,maxCalls:6,maxRetries:0,maxParallel:1,perModelParallel:1,timeoutMs:3600000},planningCalls:0,contextSignatures:ctx.snapshot.signatures,modelsSignature:q.models.agentModelsSignature(),tasks:draft.tasks.map(t=>({...t,nodeId:id+'_'+t.id,status:'pending',attempts:[],outputAssetIds:[],quality:[]})),events:[{id:'explicit-fixture',at:now,type:'qa',message:'本轮显式协议DAG；H3实际生成，不冒充语言模型规划成功'}]};
 await q.store.changeAgentRuns(rs=>[...rs,run]);await q.runtime.materializeAgentRun(id);q.ui.getState().setAgentOpen(true);return q.store.getAgentRun(id);
 },{first,second,nodeId:setup.nodeId});await writeFile(`${out}/native-video-seed.json`,JSON.stringify(result,null,2));console.log(JSON.stringify({id:result.id,tasks:result.tasks.map(t=>({id:t.id,kind:t.kind}))}));
}else if(mode==='ui-start'){
 const id=process.argv[3];assert.ok(id);await page.evaluate(()=>window.p1.ui.getState().setAgentOpen(true));
 if(!await page.locator('.ar-run').count())await page.getByRole('button',{name:'Agent 自主创作',exact:true}).click();
 const index=await page.evaluate(id=>[...window.p1.store.useAgentRuns.getState().runs].reverse().filter(r=>r.boardId===window.p1.board.getState().activeId).findIndex(r=>r.id===id),id);assert.ok(index>=0);
 await page.locator('.ar-run').nth(index).getByRole('button',{name:'审阅并执行 / 恢复',exact:true}).click();result={classification:'真实原生UI执行显式视频DAG',id};
}else if(mode==='evidence'){
 const label=process.argv[3];assert.match(label,/^[a-z0-9-]+$/);
 result=await page.evaluate(()=>{const q=window.p1,b=q.board.getState();const runs=q.store.useAgentRuns.getState().runs.filter(r=>r.boardId===b.activeId),projects=q.director.getState().projects.filter(p=>p.boardId===b.activeId);const ids=new Set([...runs.flatMap(r=>r.tasks.flatMap(t=>t.outputAssetIds)),...projects.flatMap(p=>p.deliveries?.flatMap(d=>[d.assetId,...d.sourceAssetIds])??[])]);return {capturedAt:Date.now(),boardId:b.activeId,runs,nodes:b.nodes,projects,assets:q.assets.getState().items.filter(a=>a.boardId===b.activeId||ids.has(a.id)),body:document.body.innerText};});
 await writeFile(`${out}/${label}.json`,JSON.stringify(result,null,2));result={saved:label,runs:result.runs.map(r=>({id:r.id,status:r.status})),projects:result.projects.map(p=>({id:p.id,deliveries:p.deliveries?.length??0}))};
}else if(mode==='recover'){
 await page.evaluate(()=>window.p1.ui.getState().setAgentOpen(true));if(!await page.locator('.ar-run').count())await page.getByRole('button',{name:'Agent 自主创作',exact:true}).click();
 const card=page.locator('.ar-run').filter({has:page.locator('.ar-goal',{hasText:'清晨换乘·真实H3双镜头协议验收'})});
 for(const [id,name] of [['shot1','第一镜：低机位空间视差'],['shot2','第二镜：递票接触因果']]){const task=card.locator('.ar-task').filter({has:page.getByRole('button',{name,exact:true})});await task.getByRole('button',{name:'查询原Comfy任务并恢复',exact:true}).click();await page.waitForFunction(id=>window.p1.store.getAgentRun('agent_p1_1792166336241').tasks.find(t=>t.id===id).status==='succeeded',id,{timeout:30000});}
 result={classification:'真实原生UI从两个原job恢复MP4，零新生成'};
}else if(mode==='post-fixture'){
 result=await page.evaluate(async()=>{const q=window.p1,r=q.store.getAgentRun('agent_p1_1792166336241'),p=q.director.getState().getById(r.directorBinding?.projectId);if(!p)throw Error('缺原导演绑定');if(p.deliveries?.length)throw Error('已渲染后不重复注入后期测试数据');const t=await import(/* @vite-ignore */q.loaded('/src/core/directorTimeline.ts'));t.addSubtitle(p.id,.5,3.5,'清晨换乘 · 空间视差');t.addSubtitle(p.id,5.7,9.2,'递票一刻 · 接触因果');const d=await import(/* @vite-ignore */q.loaded('/src/core/stores/directorStore.ts'));await d.flushDirectorProjects();return {projectId:p.id,classification:'显式原后期字幕fixture，非LLM生成'}});
}else if(mode==='render'){
 const id=process.argv[3];assert.ok(id);const card=page.locator('.ar-run').filter({has:page.locator('.ar-goal',{hasText:'清晨换乘·真实H3双镜头协议验收'})});assert.equal(await card.count(),1);const button=card.getByRole('button',{name:/^(生成 \/ 更新成片|另存成片新版本)$/});await button.click();result={renderedFrom:'真实原生Agent成片按钮',id};
}else if(mode==='repair'){
 const instruction=await readFile(`${out}/repair-shot2.txt`,'utf8');const card=page.locator('.ar-run').filter({has:page.locator('.ar-goal',{hasText:'清晨换乘·真实H3双镜头协议验收'})});const task=card.locator('.ar-task').filter({has:page.getByRole('button',{name:'第二镜：递票接触因果',exact:true})});assert.equal(await task.count(),1);await task.getByRole('button',{name:'只重做此项及下游',exact:true}).click();await task.getByLabel('第二镜：递票接触因果局部修改要求',{exact:true}).fill(instruction);await task.getByRole('button',{name:'建立局部返工',exact:true}).click();result={rework:'shot2',instruction,classification:'真实UI局部返工，未执行'};
}else if(mode==='verify'){
 result=await page.evaluate(async()=>{const q=window.p1,r=q.store.getAgentRun('agent_p1_1792166336241'),p=q.director.getState().getById(r.directorBinding?.projectId);const d=await import(/* @vite-ignore */q.loaded('/src/core/directorDelivery.ts')),b=await import(/* @vite-ignore */q.loaded('/src/core/agentRuntime/directorBridge.ts'));b.assertAgentDirectorReady(r.id,p.id);if(!d.isDirectorDeliveryCurrent(p))throw Error('重开后的实际Store没有有效当前交付');return {at:Date.now(),runId:r.id,projectId:p.id,current:true,exportAssetId:p.exportAssetId,deliveryIds:p.deliveries.map(d=>d.id),attempts:r.tasks.map(t=>({id:t.id,attempts:t.attempts.length,jobs:t.attempts.map(a=>a.providerJob?.id)})),directorNode:q.board.getState().nodes.find(n=>n.id===p.nodeId)}});
 await writeFile(`${out}/native-ready-${process.argv[3]||'final'}.json`,JSON.stringify(result,null,2));
}else if(mode==='package'){
 result=await page.evaluate(async()=>{const q=window.p1,r=q.store.getAgentRun('agent_p1_1792166336241'),p=q.director.getState().getById(r.directorBinding?.projectId);if(!p||p.deliveries?.length!==2)throw Error('仅允许完成本轮双版本项目后导出');const ids=new Set([...p.scenes.flatMap(s=>s.segments.flatMap(s=>[...s.slots.flatMap(t=>t.assetIds),...s.takes.map(t=>t.assetId)])),...p.deliveries.flatMap(d=>[d.assetId,...d.sourceAssetIds])].filter(Boolean));const assets=[],assetSources=[];for(const [i,id]of [...ids].entries()){const a=q.assets.getState().items.find(a=>a.id===id&&!a.deletedAt);if(!a)throw Error('项目素材缺失');const ext=a.path.split('.').pop();const rel=`assets/${i}_${a.kind}.${ext}`;assets.push({rel,hash:a.contentHash??'',kind:a.kind,assetId:a.id});assetSources.push({src:a.path,rel});}const {invoke}=await import("/node_modules/@tauri-apps/api/core.js");const exported=await invoke('pack_export',{outDir:'G:/Project/momo智能画布/work/agent-runs/20261016-agent-p1-video/交付',projectName:p.name,projectJson:JSON.stringify(p,null,2),templatesJson:JSON.stringify(q.comfy.getState().templates.filter(t=>t.id==='jiVodXYj'),null,2),assets,assetSources});const readback=await invoke('pack_import',{dir:exported.dir});return {classification:'真实原pack_export/pack_import原生协议验收，不代替原文件选择对话框操作',exported,manifest:readback.manifest,project:JSON.parse(readback.projectJson),sources:assetSources};});
 await writeFile(`${out}/native-package.json`,JSON.stringify(result,null,2));result={classification:result.classification,dir:result.exported.dir,assets:result.sources.length};
}else if(mode==='open-director'){
 await page.evaluate(()=>window.p1.ui.getState().setAgentOpen(true));if(!await page.locator('.ar-run').count())await page.getByRole('button',{name:'Agent 自主创作',exact:true}).click();await page.getByRole('button',{name:'打开原导演台',exact:true}).click();result={opened:true};
}else if(mode==='open-post'){
 await page.getByRole('button',{name:'初剪交付',exact:true}).click();await page.getByText("交付导出",{exact:true}).waitFor();result={opened:true};
}else if(mode==='decode'){
 result=await page.evaluate(async()=>{const q=window.p1;const r=q.store.getAgentRun('agent_p1_1792166336241'),p=q.director.getState().getById(r.directorBinding?.projectId);const ids=[...r.tasks.flatMap(t=>t.outputAssetIds),...p?.deliveries?.map(d=>d.assetId)??[]];const rows=[];for(const id of ids){const a=q.assets.getState().items.find(a=>a.id===id&&a.kind==='video');if(!a)continue;rows.push(await new Promise(resolve=>{const v=document.createElement('video');v.muted=true;v.preload='auto';v.style.display='none';document.body.append(v);const finish=x=>{clearTimeout(timer);v.removeAttribute('src');v.load();v.remove();resolve({assetId:a.id,...x})};const timer=setTimeout(()=>finish({error:'原生视频解码超时'}),15000);v.onerror=()=>finish({error:v.error?.message??'解码失败'});v.onloadeddata=()=>finish({readyState:v.readyState,width:v.videoWidth,height:v.videoHeight,duration:v.duration});v.src=q.files.assetUrl(a.path)}));}return rows});
 await writeFile(`${out}/native-decode.json`,JSON.stringify(result,null,2));
}else if(mode==='retry'){
 const runId=process.argv[3];assert.ok(runId);
 result=await page.evaluate(async id=>{const q=window.p1;for(const shot of ['shot1','shot2']){const task=q.store.getAgentRun(id).tasks.find(t=>t.id===shot);if(task?.status!=='failed')throw Error('只重置已知失败镜头');await q.runtime.reworkAgentTask(id,shot);}return {id,status:q.store.getAgentRun(id).status}},runId);
}else if(mode==='text-stage'){
 const runId=process.argv[3];assert.ok(runId);
 result=await page.evaluate(async id=>{const q=window.p1;for(const task of q.store.getAgentRun(id).tasks.filter(t=>!['comfy','videoGen','imageGen'].includes(t.kind))){if(q.store.getAgentRun(id).tasks.find(t=>t.id===task.id).status!=='succeeded')await q.runtime.startAgentRun(id,task.id);}return q.store.getAgentRun(id)},runId);
 await writeFile(`${out}/native-text-stage.json`,JSON.stringify(result,null,2));
}else if(mode==='capture'){
 await page.screenshot({path:`${out}/native-p1.png`});result={saved:'native-p1.png'};
}else if(mode==='close'){
 const state=await page.evaluate(()=>({runs:window.p1.store.useAgentRuns.getState().runs.filter(r=>['running','planning'].includes(r.status))}));assert.equal(state.runs.length,0,'运行中不可关闭');
 await page.evaluate(async()=>{const {getCurrentWindow}=await import('/node_modules/@tauri-apps/api/window.js');await getCurrentWindow().close()}).catch(e=>{if(!/closed|destroyed|Target page/i.test(String(e)))throw e});result={closedAt:Date.now()};
}else throw Error(`未知模式${mode}`);
if(mode!=='inspect')console.log(JSON.stringify(result?{mode,...(mode==='setup'?{boardId:result.boardId,nodeId:result.nodeId}:mode==='text-stage'?{id:result.id,status:result.status}:result)}:{mode},null,2));
process.exit(0);
