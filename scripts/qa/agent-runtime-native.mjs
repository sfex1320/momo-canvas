// 原生 Tauri 集成验收；仅连接本轮显式启用的本机 WebView 调试端口。
// 不替换 HTTP、不读取设置密钥、不修改其他画布，不关闭所连接的应用。
import { createRequire } from 'node:module';
import { writeFile, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const out = 'work/agent-runs/20261016-agent-p0-native';
const mode = process.argv[2] || 'inspect';
const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
const pages = browser.contexts().flatMap(c => c.pages()).filter(p => p.url() === 'http://localhost:14300/');
assert.equal(pages.length, 1, '只连接当前 Momo 开发窗口');
const page = pages[0];
try {
  if(mode==='reload') {await page.addInitScript(()=>performance.setResourceTimingBufferSize(10000));await page.reload();await page.waitForFunction(()=>document.body.innerText.includes('P0 原生真实媒体验收 20261016'));}
  if(mode!=='setup')await page.waitForFunction(()=>document.body.innerText.includes('P0 原生真实媒体验收 20261016'));
  await page.evaluate(async () => {
    // Vite 热更新可能给 store 附加 ?t；连接应用实际已加载的模块，避免新建第二个 Zustand 实例。
    const loaded = path => performance.getEntriesByType('resource').filter(r=>new URL(r.name).pathname===path).at(-1)?.name || path;
    const [board, agent, ui, store, runtime, assets, comfy, models, plan, utils] = await Promise.all([
      ...['/src/core/stores/boardStore.ts','/src/core/stores/agentStore.ts','/src/core/stores/uiStore.ts',
      '/src/core/agentRuntime/store.ts','/src/core/agentRuntime/runtime.ts','/src/core/stores/assetStore.ts',
      '/src/core/stores/comfyStore.ts','/src/core/agentRuntime/models.ts','/src/core/agentRuntime/plan.ts','/src/core/utils.ts'].map(path=>import(/* @vite-ignore */ loaded(path))),
    ]);
    if (!utils.isTauri) throw Error('必须是真实 Tauri，禁止浏览器兜底');
    await store.loadAgentRuns();
    window.nativeAgentQA = { board:board.useBoard, agent:agent.useAgent, ui:ui.useUi, assets:assets.useAssets, comfy:comfy.useComfy, store, runtime, models, plan };
  });
  if(mode!=='setup') {
    const setup=JSON.parse(await readFile(`${out}/native-setup.json`,'utf8'));
    assert.equal(await page.evaluate(()=>window.nativeAgentQA.board.getState().activeId),setup.boardId,'测试仅允许在独立验收画布执行');
  }
  let result;
  if (mode === 'setup') {
    result = await page.evaluate(() => {
      const q=window.nativeAgentQA, b=q.board.getState(), original={boardId:b.activeId,modelId:q.agent.getState().modelId,agentOpen:q.ui.getState().agentOpen};
      b.newBoard(); const id=q.board.getState().activeId; q.board.getState().renameBoard(id,'P0 原生真实媒体验收 20261016');
      // 只调整当前内存中的测试角色，避免改变用户默认模型和持久偏好。
      q.agent.setState({modelId:'w5gKFyrb::qwen3.5:9b'}); q.ui.getState().setAgentOpen(true);
      return {classification:'原生Tauri验收设置',original,boardId:id,templates:q.comfy.getState().templates.filter(t=>t.id==='SGkN-6oE').map(t=>({id:t.id,name:t.name,params:t.params}))};
    });
    await writeFile(`${out}/native-setup.json`,JSON.stringify(result,null,2));
  } else if (mode === 'start') {
    const runId=process.argv[3]; assert.ok(runId);
    await page.evaluate(id=>{const q=window.nativeAgentQA; window.nativeExecution=q.runtime.startAgentRun(id).catch(e=>{window.nativeExecutionError=String(e)});},runId);
    result={started:runId};
  } else if (mode === 'ui-plan') {
    const goal=await readFile(`${out}/goal.txt`,'utf8');
    await page.evaluate(()=>{const q=window.nativeAgentQA;q.agent.setState({modelId:'w5gKFyrb::qwen3.5:9b'});q.ui.getState().setAgentOpen(true)});
    const toggle=page.getByRole('button',{name:'Agent 自主创作',exact:true});
    if(!await page.getByLabel('自主创作目标',{exact:true}).count()) await toggle.click();
    await page.getByLabel('自主创作目标',{exact:true}).fill(goal);
    await page.getByRole('button',{name:'生成计划并落图',exact:true}).click();
    result={classification:'真实原生WebView界面输入并点击规划',goal};
  } else if (mode === 'ui-start') {
    const runId=process.argv[3]; assert.ok(runId);
    await page.evaluate(()=>window.nativeAgentQA.ui.getState().setAgentOpen(true));
    if(!await page.locator('.ar-run').count())await page.getByRole('button',{name:'Agent 自主创作',exact:true}).click();
    const index=await page.evaluate(id=>{const q=window.nativeAgentQA;return [...q.store.useAgentRuns.getState().runs].reverse().filter(r=>r.boardId===q.board.getState().activeId).findIndex(r=>r.id===id)},runId);assert.ok(index>=0);
    const card=page.locator('.ar-run').nth(index);
    await card.getByRole('button',{name:'审阅并执行 / 恢复',exact:true}).click(); result={clicked:'审阅并执行',runId};
  } else if(mode === 'verify') {
    const runId=process.argv[3]; assert.ok(runId);
    await page.waitForFunction(id=>['succeeded','failed','needs_review','paused','waiting_approval','canceled'].includes(window.nativeAgentQA.store.getAgentRun(id).status),runId,{timeout:240000});
    const state=await page.evaluate(id=>{const q=window.nativeAgentQA,r=q.store.getAgentRun(id),b=q.board.getState();return {run:r,nodes:b.nodes.filter(n=>r.tasks.some(t=>t.nodeId===n.id)).map(n=>({id:n.id,type:n.type,status:n.data.status,result:n.type==='llmText'?n.data.result:undefined,resultCount:n.data.results?.length})),edges:b.edges.filter(e=>r.tasks.some(t=>t.nodeId===e.target)),assets:q.assets.getState().items.filter(a=>r.tasks.some(t=>t.outputAssetIds.includes(a.id)))}},runId);
    // 失败状态先落证据，再断言；不以成功退出隐藏真实失败。
    await writeFile(`${out}/${runId}-observed.json`,JSON.stringify(state,null,2));
    assert.equal(state.run.status,'succeeded',state.run.tasks.map(t=>`${t.id}:${t.status}:${t.error||''}`).join('\n'));
    assert.ok(state.run.applied); assert.equal(state.nodes.length,state.run.tasks.length);
    for(const task of state.run.tasks) {
      assert.equal(task.status,'succeeded'); assert.ok(task.quality.every(q=>q.passed||q.severity==='warning'));
      for(const dep of task.dependsOn) {
        const upstream=state.run.tasks.find(t=>t.id===dep);
        assert.ok(state.edges.some(e=>e.source===upstream.nodeId&&e.target===task.nodeId));
        if(upstream.attempts.length&&task.attempts.length)assert.ok(upstream.attempts.at(-1).finishedAt<=task.attempts.at(-1).startedAt,'依赖先完成后提交');
      }
    }
    const files=[];
    for(const asset of state.assets) {
      const bytes=await readFile(asset.path); assert.ok(bytes.length>100);
      const file={id:asset.id,path:asset.path,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),kind:asset.kind,agentRun:asset.agentRun};
      if(asset.kind==='image') {assert.equal(bytes.subarray(1,4).toString(),'PNG');file.width=bytes.readUInt32BE(16);file.height=bytes.readUInt32BE(20);const task=state.run.tasks.find(t=>t.outputAssetIds.includes(asset.id));assert.equal(file.width,Number(task.data.params?.['5.width']??512));assert.equal(file.height,Number(task.data.params?.['5.height']??512));}
      assert.equal(asset.agentRun?.runId,runId);files.push(file);
    }
    assert.ok(files.length,'至少一份真实媒体落盘');
    const comfyJobs=[];
    for(const t of state.run.tasks.filter(t=>t.kind==='comfy')) {
      const job=t.attempts.at(-1).providerJob;assert.ok(job?.id,'Comfy回执必须持久化');
      const history=await (await fetch(`${job.host.replace(/\/$/,'')}/history/${job.id}`)).json();
      assert.equal(history[job.id]?.status?.status_str,'success');comfyJobs.push({job,status:history[job.id].status,outputs:history[job.id].outputs});
    }
    const version=await(await fetch('http://127.0.0.1:9222/json/version')).json();
    result={classification:'Passed (Real) / 原生Tauri+真实后端+原图库文件',...state,files,comfyJobs,browserIdentity:version.webSocketDebuggerUrl};
    await writeFile(`${out}/${runId}-verified.json`,JSON.stringify(result,null,2));
    console.log(`原生媒体闭环通过：${state.nodes.length}任务，${files.length}真实文件，依赖/文件/回执均通过`);
  } else if(mode==='rework') {
    const runId=process.argv[3],taskId=process.argv[4];assert.ok(runId&&taskId);
    result=await page.evaluate(async({runId,taskId})=>{const q=window.nativeAgentQA;const before=q.store.getAgentRun(runId);const task=before.tasks.find(t=>t.id===taskId),n=q.board.getState().nodes.find(n=>n.id===task.nodeId);q.board.getState().updateData(n.id,{params:{...n.data.params,'3.seed':20261017}},{historyStep:true});await q.runtime.reworkAgentTask(runId,taskId);return {before,after:q.store.getAgentRun(runId)};},{runId,taskId});
    await writeFile(`${out}/${runId}-rework.json`,JSON.stringify(result,null,2));
  } else if(mode==='begin-interruption') {
    const runId=process.argv[3],taskId=process.argv[4];assert.ok(runId&&taskId);
    await page.evaluate(({runId,taskId,seed})=>{const q=window.nativeAgentQA,t=q.store.getAgentRun(runId).tasks.find(t=>t.id===taskId),n=q.board.getState().nodes.find(n=>n.id===t.nodeId);q.board.getState().updateData(n.id,{params:{...n.data.params,'5.width':1536,'5.height':1536,'3.seed':seed}},{historyStep:true});},{runId,taskId,seed:process.argv[5]==='close'?20261021:20261020});
    await page.evaluate(id=>{const q=window.nativeAgentQA;window.nativeExecution=q.runtime.startAgentRun(id).catch(e=>window.nativeExecutionError=String(e))},runId);
    await page.waitForFunction(({runId,taskId})=>{const t=window.nativeAgentQA.store.getAgentRun(runId).tasks.find(t=>t.id===taskId);return t.status==='running'&&t.attempts.at(-1)?.status==='submitted'&&t.attempts.at(-1)?.providerJob}, {runId,taskId},{timeout:30000,polling:50});
    result=await page.evaluate(({runId,taskId})=>{const q=window.nativeAgentQA;return {run:q.store.getAgentRun(runId),task:q.store.getAgentRun(runId).tasks.find(t=>t.id===taskId)}},{runId,taskId});
    await writeFile(`${out}/${runId}-before-interruption.json`,JSON.stringify(result,null,2));
    if(process.argv[5]==='close') {
      const job=result.task.attempts.at(-1).providerJob,queue=await(await fetch(`${job.host}/queue`)).json();assert.ok(queue.queue_running.some(x=>x[1]===job.id),'关闭前必须核对原job正在执行');
      const evidence={job,observedAt:Date.now(),running:queue.queue_running.map(x=>x[1]),pending:queue.queue_pending.map(x=>x[1])};
      await writeFile(`${out}/native-running-at-close.json`,JSON.stringify(evidence,null,2));
      await page.evaluate(async()=>{const {getCurrentWindow}=await import('/node_modules/@tauri-apps/api/window.js');await getCurrentWindow().close()}).catch(e=>{if(!/closed|destroyed|Target page/i.test(String(e)))throw e});
      evidence.closedAt=Date.now();await writeFile(`${out}/native-running-at-close.json`,JSON.stringify(evidence,null,2));
    }
  } else if(mode==='cancel') {
    const runId=process.argv[3],taskId=process.argv[4];assert.ok(runId&&taskId);
    const before=await page.evaluate(async({runId,taskId})=>{const q=window.nativeAgentQA,r=q.store.getAgentRun(runId),t=r.tasks.find(t=>t.id===taskId),n=q.board.getState().nodes.find(n=>n.id===t.nodeId);q.board.getState().updateData(n.id,{params:{...n.data.params,'5.width':1536,'5.height':1536,'3.seed':20261018}},{historyStep:true});await q.runtime.reworkAgentTask(runId,taskId);window.nativeExecution=q.runtime.startAgentRun(runId).catch(e=>window.nativeExecutionError=String(e));return r;},{runId,taskId});
    await page.waitForFunction(({runId,taskId,previousCount})=>{const t=window.nativeAgentQA.store.getAgentRun(runId).tasks.find(t=>t.id===taskId);return t.status==='running'&&t.attempts.length>previousCount&&t.attempts.at(-1)?.status==='submitted'&&t.attempts.at(-1)?.providerJob},{runId,taskId,previousCount:before.tasks.find(t=>t.id===taskId).attempts.length},{timeout:30000,polling:20});
    const owned=await page.evaluate(({runId,taskId})=>window.nativeAgentQA.store.getAgentRun(runId).tasks.find(t=>t.id===taskId).attempts.at(-1).providerJob,{runId,taskId});
    // 独立的受控队列哨兵，用于证明暂停不清除其他任务；仅内置64像素测试图。
    const response=await fetch('http://127.0.0.1:8909/prompt',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({client_id:'momo-p0-sentinel',prompt:{'1':{class_type:'EmptyImage',inputs:{width:64,height:64,batch_size:1,color:0}},'2':{class_type:'SaveImage',inputs:{images:['1',0],filename_prefix:'Momo_P0_cancel_sentinel'}}}})});assert.equal(response.status,200);const sentinel=(await response.json()).prompt_id;assert.ok(sentinel);
    const queueBefore=await(await fetch('http://127.0.0.1:8909/queue')).json();
    const index=await page.evaluate(id=>{const q=window.nativeAgentQA;return [...q.store.useAgentRuns.getState().runs].reverse().filter(r=>r.boardId===q.board.getState().activeId).findIndex(r=>r.id===id)},runId);
    await page.evaluate(()=>window.nativeAgentQA.ui.getState().setAgentOpen(true));if(!await page.locator('.ar-run').count())await page.getByRole('button',{name:'Agent 自主创作',exact:true}).click();
    await page.locator('.ar-run').nth(index).getByRole('button',{name:'暂停 / 手动接管',exact:true}).click();
    await page.waitForFunction(({runId,taskId})=>{const t=window.nativeAgentQA.store.getAgentRun(runId).tasks.find(t=>t.id===taskId);return t.status==='needs_review'&&t.attempts.at(-1)?.providerJob?.cancellation},{runId,taskId},{timeout:30000});
    const after=await page.evaluate(id=>window.nativeAgentQA.store.getAgentRun(id),runId),at=after.tasks.find(t=>t.id===taskId).attempts.at(-1);
    assert.equal(after.status,'paused');assert.equal(at.providerJob.cancellation.state,'cancelled');
    assert.equal(after.tasks.find(t=>t.kind==='llmText').attempts.length,before.tasks.find(t=>t.kind==='llmText').attempts.length);
    let history;for(let i=0;i<30;i++){history=await(await fetch('http://127.0.0.1:8909/history')).json();if(history[sentinel])break;await new Promise(r=>setTimeout(r,300));}
    assert.equal(history[sentinel]?.status?.status_str,'success','取消自有任务不能清除其他队列任务');
    assert.equal(history[owned.id]?.status?.status_str,'error');assert.equal(Object.keys(history[owned.id].outputs??{}).length,0);
    const queueAfter=await(await fetch('http://127.0.0.1:8909/queue')).json();assert.ok(![...queueAfter.queue_running,...queueAfter.queue_pending].some(x=>x[1]===owned.id));
    result={classification:'Passed (Real) / UI暂停与手动接管、精确取消、其他任务继续完成',before,after,owned,sentinel,queueBefore:{running:queueBefore.queue_running.map(x=>x[1]),pending:queueBefore.queue_pending.map(x=>x[1])},queueAfter:{running:queueAfter.queue_running.map(x=>x[1]),pending:queueAfter.queue_pending.map(x=>x[1])},ownedHistory:history[owned.id].status,sentinelHistory:history[sentinel].status};
    await writeFile(`${out}/native-cancel.json`,JSON.stringify(result,null,2));
    // 实际查询已证实未产出，按人工核对入口解除unknown，保留取消账本后准备恢复演练。
    await page.evaluate(async({runId,taskId})=>{const q=window.nativeAgentQA;await q.runtime.resolveAgentUnknown(runId,taskId,'not-produced');const t=q.store.getAgentRun(runId).tasks.find(t=>t.id===taskId),n=q.board.getState().nodes.find(n=>n.id===t.nodeId);q.board.getState().updateData(n.id,{params:{...n.data.params,'5.width':512,'5.height':512,'3.seed':20261019}},{historyStep:true});await q.runtime.reworkAgentTask(runId,taskId)},{runId,taskId});
  } else if(mode==='recover') {
    const runId=process.argv[3],taskId=process.argv[4];assert.ok(runId&&taskId);
    const before=await page.evaluate(id=>window.nativeAgentQA.store.getAgentRun(id),runId);
    assert.ok(before.tasks.find(t=>t.id===taskId).attempts.some(a=>a.status==='unknown'),'必须先恢复未知账本');
    const requests=[];page.on('request',r=>requests.push({method:r.method(),url:r.url()}));
    await page.evaluate(async({runId,taskId})=>{const q=window.nativeAgentQA;await q.runtime.recoverAgentComfyTask(runId,taskId)},{runId,taskId});
    result={before,after:await page.evaluate(id=>window.nativeAgentQA.store.getAgentRun(id),runId),webviewRequests:requests};
    await writeFile(`${out}/${runId}-recovered.json`,JSON.stringify(result,null,2));
  } else if(mode==='close') {
    // 使用Momo自身窗口关闭接口；不强杀进程、不终止其他任务或服务。
    result={classification:'用户授权的原生窗口正常关闭',at:Date.now()};
    await writeFile(`${out}/normal-close.json`,JSON.stringify(result,null,2));
    try {await page.evaluate(async()=>{const {getCurrentWindow}=await import('/node_modules/@tauri-apps/api/window.js');await getCurrentWindow().close()});}
    catch(e){if(!/closed|destroyed|Target page/i.test(String(e)))throw e;}
  } else if(mode==='supplement') {
    result=await page.evaluate(async()=>{
      const q=window.nativeAgentQA, evidence=[];q.agent.setState({modelId:'w5gKFyrb::qwen3.5:9b'});
      async function fixture(label,tasks,limits={},mode='confirm') {
        const draft=q.plan.validateAgentPlan({summary:label,assumptions:['工程验收的显式任务图；模型响应未替换'],questions:[],tasks},[]);
        const id='native_'+crypto.randomUUID().replaceAll('-','').slice(0,14);
        const run={schemaVersion:1,id,boardId:q.board.getState().activeId,goal:label,mode,status:'ready',revision:1,createdAt:Date.now(),updatedAt:Date.now(),...draft,tasks:draft.tasks.map(t=>({...t,data:q.models.freezeAgentModel(t),nodeId:`${id}_${t.id}`,status:'pending',attempts:[],outputAssetIds:[],quality:[]})),limits:{...q.plan.DEFAULT_AGENT_LIMITS,...limits},events:[],applied:false,planningCalls:0,contextSignatures:{},modelsSignature:q.models.agentModelsSignature()};
        await q.store.changeAgentRuns(rs=>[...rs,run]);await q.runtime.materializeAgentRun(id);return id;
      }
      const brief={id:'brief',goal:'明确目标',kind:'prompt',data:{text:'描写一座安静的未来车站，30个汉字以内。'},dependsOn:[],inputs:[],agent:'planner',skills:[]};
      const text=id=>({id,goal:`独立文字${id}`,kind:'llmText',data:{op:'custom',custom:'直接写出作品，30个汉字以内，不复述要求。',customMode:'create',modelId:'w5gKFyrb::qwen3.5:9b'},dependsOn:['brief'],inputs:[],agent:'creative',skills:[]});
      const concurrent=await fixture('P0 独立任务真实并发验收',[brief,text('a'),text('b')],{perModelParallel:2,maxParallel:2});
      await q.runtime.startAgentRun(concurrent);const r=q.store.getAgentRun(concurrent),a=r.tasks.find(t=>t.id==='a').attempts[0],b=r.tasks.find(t=>t.id==='b').attempts[0];
      if(r.status!=='succeeded'||!(Math.max(a.startedAt,b.startedAt)<Math.min(a.finishedAt,b.finishedAt)))throw Error('真实并发或输出断言失败');
      evidence.push({test:'T07',classification:'Passed (Real)，调度请求时间重叠，不等同GPU内核同时执行',run:r});
      const budget=await fixture('P0 调用上限真实守卫验收',[brief,text('a'),text('b')],{maxCalls:1,maxParallel:1});
      await q.runtime.startAgentRun(budget);const br=q.store.getAgentRun(budget);
      if(br.tasks.flatMap(t=>t.attempts).length!==1||!br.tasks.some(t=>t.status==='blocked'&&/上限/.test(t.error)))throw Error('调用预算未阻断第二次请求');
      evidence.push({test:'T15',classification:'Passed (Real)，第二个实际节点在HTTP前被预算阻断',run:br});
      const manual=await fixture('P0 手动逐项与前置阻断验收',[brief,text('a'),text('b')],{},'manual');
      await q.runtime.startAgentRun(manual,'a');let mr=q.store.getAgentRun(manual);
      if(mr.tasks.some(t=>t.attempts.length))throw Error('手动执行不应自动补跑前置');
      await q.runtime.startAgentRun(manual,'brief');await q.runtime.startAgentRun(manual,'a');mr=q.store.getAgentRun(manual);
      if(mr.tasks.find(t=>t.id==='a').status!=='succeeded'||mr.tasks.find(t=>t.id==='b').attempts.length)throw Error('手动范围越界');
      evidence.push({test:'T06/T14',classification:'Passed (Real)，逐项执行不越界',run:mr});
      const blocked=await fixture('P0 配置失效定位与有限重试验收',[brief,text('a')]);
      const bt=q.store.getAgentRun(blocked).tasks.find(t=>t.id==='a');q.board.getState().updateData(bt.nodeId,{modelId:'not-installed::missing'},{historyStep:true});
      await q.runtime.startAgentRun(blocked);const bad=q.store.getAgentRun(blocked);
      if(!bad.tasks.some(t=>t.id==='a'&&t.status==='blocked'&&t.attempts.length===0))throw Error('配置失效未在提交前定位');
      evidence.push({test:'T09部分',classification:'Passed (Real)，失效配置0次提交；供应商明确失败重试另测',run:bad});
      // 使用原Comfy服务的合法零尺寸参数触发真实执行异常，不伪造HTTP或异常响应。
      const tplId='P0_NATIVE_FAILURE_20261016';
      q.comfy.getState().upsert({id:tplId,name:'P0验收：零尺寸失败与有限重试（测试模板）',createdAt:Date.now(),workflow:{
        '1':{class_type:'EmptyImage',inputs:{width:64,height:64,batch_size:1,color:0}},
        '2':{class_type:'ImageScaleToMaxDimension',inputs:{image:['1',0],upscale_method:'bilinear',largest_size:0}},
        '3':{class_type:'SaveImage',inputs:{images:['2',0],filename_prefix:'Momo_P0_fixture'}},
      },outputNodeId:'3',params:[{key:'2.largest_size',nodeId:'2',input:'largest_size',classType:'ImageScaleToMaxDimension',kind:'number',label:'测试输出边长',value:0,min:0,max:16384,step:1}]});
      const failure=await fixture('P0 真实服务明确失败最多重试一次',[{id:'fail',goal:'真实零尺寸后端错误',kind:'comfy',data:{templateId:tplId,params:{'2.largest_size':0}},dependsOn:[],inputs:[],agent:'production',skills:[]}]);
      await q.runtime.startAgentRun(failure);const fr=q.store.getAgentRun(failure),ft=fr.tasks[0];
      if(fr.status!=='failed'||ft.attempts.length!==2||ft.attempts.some(a=>a.status!=='failed'||!a.providerJob))throw Error('真实服务有限重试断言失败：'+JSON.stringify(ft));
      evidence.push({test:'T09',classification:'Passed (Real)，原Comfy服务2个真实执行错误后停止，无响应替换',run:fr});
      q.board.getState().updateData(ft.nodeId,{params:{'2.largest_size':64}},{historyStep:true});await q.runtime.reworkAgentTask(failure,'fail');await q.runtime.startAgentRun(failure);
      const fixed=q.store.getAgentRun(failure);if(fixed.status!=='succeeded'||fixed.tasks[0].attempts.length!==3)throw Error('原节点修正局部重试失败');
      evidence.push({test:'T09修正',classification:'Passed (Real)，原节点参数纠正后局部恢复',run:fixed});
      return evidence;
    });
    await writeFile(`${out}/native-supplement.json`,JSON.stringify(result,null,2));
  } else if(mode==='question') {
    result=await page.evaluate(async()=>{
      const q=window.nativeAgentQA;q.agent.setState({modelId:'w5gKFyrb::qwen3.5:9b'});
      const id=await q.runtime.proposeAgentGoal('为我写一段品牌海报创意文字。必须原样使用客户指定的主标题，但我还没有告诉你标题；你不能编造或代写标题，必须先向我询问主标题，其他普通风格你自己决定。本轮只做文字方案，补齐后仅创建目标prompt与一个依赖它的llmText创作节点，不运行图像或视频。','confirm');
      const before=q.store.getAgentRun(id);
      if(before.applied||before.questions.length<1||before.questions.length>3||!before.questions.some(x=>/标题/.test(x.text)))throw Error('真实模型未问必要标题');
      const answers=Object.fromEntries(before.questions.map(x=>[x.id,/标题/.test(x.text)?'从此刻，走向明天':'由你自主决定安静未来感风格']));
      await q.runtime.answerAgentGoal(id,answers);const after=q.store.getAgentRun(id);
      if(!after.applied||after.questions.some(x=>!x.answer))throw Error('补答后未形成可执行图');
      if(!after.tasks.some(t=>t.kind==='prompt'&&String(t.data.text).includes('从此刻，走向明天')))throw Error('已确认的标题未进入实际创作输入');
      return {classification:'Passed (Real) / 本地模型必要追问与补答，不执行未授权媒体',before,answers,after};
    });
    await writeFile(`${out}/native-question.json`,JSON.stringify(result,null,2));
  } else if(mode==='terminal-cancel') {
    const runId=await page.evaluate(async()=>{
      const q=window.nativeAgentQA;q.agent.setState({modelId:'w5gKFyrb::qwen3.5:9b'});
      const tasks=[{id:'brief',goal:'取消验收目标',kind:'prompt',data:{text:'描写安静的未来车站。'},dependsOn:[],inputs:[],agent:'planner',skills:[]},
      {id:'a',goal:'取消时正在进行的本地文本',kind:'llmText',data:{op:'custom',custom:'直接写1000字车站故事，不列提纲。',customMode:'create',modelId:'w5gKFyrb::qwen3.5:9b'},dependsOn:['brief'],inputs:[],agent:'script',skills:[]},
      {id:'b',goal:'取消后不可启动的后续文本',kind:'llmText',data:{op:'shorten',modelId:'w5gKFyrb::qwen3.5:9b'},dependsOn:['a'],inputs:[],agent:'creative',skills:[]}];
      const draft=q.plan.validateAgentPlan({summary:'终止取消与权限守卫验收',assumptions:[],questions:[],tasks},[]);
      let denied=false;try{q.plan.validateAgentPlan({...draft,tasks:[{...tasks[0],kind:'shell',data:{command:'untrusted-command'}}]},[])}catch{denied=true}if(!denied)throw Error('危险工具未拒绝');
      const id='native_cancel_'+crypto.randomUUID().slice(0,8),now=Date.now();
      await q.store.changeAgentRuns(rs=>[...rs,{schemaVersion:1,id,boardId:q.board.getState().activeId,goal:'P0 用户取消后停止后续调度及工具白名单验收',mode:'confirm',status:'ready',revision:1,createdAt:now,updatedAt:now,...draft,tasks:tasks.map(t=>({...t,data:q.models.freezeAgentModel(t),nodeId:`${id}_${t.id}`,status:'pending',attempts:[],outputAssetIds:[],quality:[]})),limits:{...q.plan.DEFAULT_AGENT_LIMITS,maxParallel:1},events:[],applied:false,contextSignatures:{},modelsSignature:q.models.agentModelsSignature()}]);
      await q.runtime.materializeAgentRun(id);window.nativeExecution=q.runtime.startAgentRun(id).catch(e=>window.nativeExecutionError=String(e));return id;
    });
    await page.waitForFunction(id=>window.nativeAgentQA.store.getAgentRun(id).tasks.find(t=>t.id==='a').attempts.some(a=>a.status==='submitted'),runId,{timeout:30000,polling:20});
    await page.locator('.ar-run').first().getByRole('button',{name:'取消',exact:true}).click();
    await page.waitForFunction(id=>{const r=window.nativeAgentQA.store.getAgentRun(id);return r.status==='canceled'&&r.tasks.find(t=>t.id==='a').status!=='running'},runId);
    result=await page.evaluate(id=>window.nativeAgentQA.store.getAgentRun(id),runId);assert.equal(result.status,'canceled');assert.equal(result.tasks.find(t=>t.id==='b').attempts.length,0);assert.equal(result.tasks.find(t=>t.id==='b').status,'canceled');
    await writeFile(`${out}/native-terminal-cancel.json`,JSON.stringify({classification:'Passed (Real) / UI取消后下游0提交、原生工具白名单拒绝shell',run:result},null,2));
  } else if(mode==='autonomous') {
    const previous=await page.evaluate(()=>{const q=window.nativeAgentQA;q.agent.setState({modelId:'w5gKFyrb::qwen3.5:9b'});q.ui.getState().setAgentOpen(true);const b=q.board.getState();b.onNodesChange(b.nodes.map(n=>({type:'select',id:n.id,selected:false})));return q.store.useAgentRuns.getState().runs.map(r=>r.id)});
    if(!await page.getByLabel('自主创作目标',{exact:true}).count())await page.getByRole('button',{name:'Agent 自主创作',exact:true}).click();
    await page.getByRole('button',{name:'自主模式',exact:true}).click();
    await page.getByLabel('自主创作目标',{exact:true}).fill('自主完成一段安静未来车站的文字意象，正文30个汉字以内。普通时间、天气与细节自行决定，不追问。只创建2个节点：prompt目标，以及依赖它的llmText创作正文（op=custom，customMode=create）。仅使用当前本地Ollama qwen3.5:9b，不引用画布素材，不创建媒体节点。规划后自动执行交付文字。');
    await page.getByRole('button',{name:'规划并按预算执行',exact:true}).click();
    await page.waitForFunction(ids=>window.nativeAgentQA.store.useAgentRuns.getState().runs.some(r=>!ids.includes(r.id)),previous);
    const id=await page.evaluate(ids=>window.nativeAgentQA.store.useAgentRuns.getState().runs.find(r=>!ids.includes(r.id)).id,previous);
    await page.waitForFunction(id=>['succeeded','failed','waiting_approval','paused','needs_review'].includes(window.nativeAgentQA.store.getAgentRun(id).status),id,{timeout:180000});
    result=await page.evaluate(id=>{const q=window.nativeAgentQA,r=q.store.getAgentRun(id);return {run:r,nodes:q.board.getState().nodes.filter(n=>r.tasks.some(t=>t.nodeId===n.id)).map(n=>({id:n.id,type:n.type,text:n.data.text,result:n.data.result}))}},id);
    await writeFile(`${out}/native-autonomous-observed.json`,JSON.stringify(result,null,2));
    assert.equal(result.run.mode,'autonomous');assert.equal(result.run.status,'succeeded');assert.ok(result.run.assumptions.length);assert.equal(result.run.questions.length,0);assert.equal(result.run.tasks.length,2);assert.ok(result.nodes.find(n=>n.type==='llmText').result.length>4);
    await writeFile(`${out}/native-autonomous.json`,JSON.stringify({classification:'Passed (Real) / 原生UI自主模式规划后自动执行，无二次确认点击',...result},null,2));
  } else if(mode==='preview') {
    const runId=process.argv[3];assert.ok(runId);
    await page.evaluate(()=>{const q=window.nativeAgentQA;q.assets.getState().setOpen(false);q.ui.getState().setAgentOpen(true)});
    if(!await page.locator('.ar-run').count())await page.getByRole('button',{name:'Agent 自主创作',exact:true}).click();
    const index=await page.evaluate(id=>{const q=window.nativeAgentQA;return [...q.store.useAgentRuns.getState().runs].reverse().filter(r=>r.boardId===q.board.getState().activeId).findIndex(r=>r.id===id)},runId);
    const taskIndex=await page.evaluate(id=>window.nativeAgentQA.store.getAgentRun(id).tasks.findIndex(t=>t.kind==='comfy'),runId);
    await page.locator('.ar-run').nth(index).locator('.ar-locate').nth(taskIndex).click();
    const id=await page.evaluate(id=>window.nativeAgentQA.store.getAgentRun(id).tasks.find(t=>t.kind==='comfy').nodeId,runId);
    const node=page.locator(`[data-id="${id}"]`);
    await node.waitFor({state:'visible'});await page.waitForFunction(id=>[...document.querySelectorAll(`[data-id="${id}"] img`)].some(img=>img.complete&&img.naturalWidth>0),id);
    await page.locator('.react-flow__pane').click({position:{x:600,y:40}});
    await page.evaluate(()=>{const q=window.nativeAgentQA,b=q.board.getState();b.onNodesChange(b.nodes.map(n=>({type:'select',id:n.id,selected:false})));q.ui.setState({genPanelSuppressed:true})});
    await page.waitForTimeout(450);
    await page.screenshot({path:`${out}/native-canvas.png`});
    await page.evaluate(()=>window.nativeAgentQA.assets.getState().setOpen(true));
    await page.waitForFunction(()=>document.querySelector('.assetlib'));
    const name=await page.evaluate(id=>{const q=window.nativeAgentQA,r=q.store.getAgentRun(id),a=q.assets.getState().items.find(a=>r.tasks.some(t=>t.outputAssetIds.includes(a.id)));return a.name},runId);
    await page.waitForFunction(()=>[...document.querySelectorAll('.assetlib img')].some(img=>img.complete&&img.naturalWidth>0));
    assert.ok(await page.locator('.assetlib').getByText(name,{exact:true}).count(),'原图库显示本轮资产名称');
    await page.screenshot({path:`${out}/native-library.png`});
    result={classification:'Passed (Real) / 原生WebView画布与原图库预览可解码'};
    await writeFile(`${out}/native-preview.json`,JSON.stringify(result,null,2));
    await page.evaluate(()=>window.nativeAgentQA.assets.getState().setOpen(false));
  } else if(mode==='export') {
    const runId=process.argv[3];assert.ok(runId);
    result=await page.evaluate(async id=>{
      const q=window.nativeAgentQA,r=q.store.getAgentRun(id),b=q.board.getState();
      const api=await import('/src/core/momoflow.ts'),files=await import('/src/core/services/assetFiles.ts');
      const nodes=structuredClone(b.nodes.filter(n=>r.tasks.some(t=>t.nodeId===n.id)));
      for(const node of nodes)if(node.type==='comfy'){
        node.data.results=await Promise.all((node.data.results??[]).map(src=>files.assetToDataUrl(src)));
        delete node.data.history;
      }
      const payload=await api.buildPayload('P0 原生真实图像小样（视觉约束待复核）',nodes,b.edges,true);
      // 本包只需要本地Ollama/Comfy，不携带与本样本无关的其他服务商协议。
      payload.requires={models:['qwen3.5:9b']};
      const parsed=await api.parsePayload(payload);
      if(parsed.nodes.length!==3||parsed.edges.length!==2||!parsed.nodes.find(n=>n.kind==='comfy').data.results[0].startsWith('data:image/'))throw Error('原分享包回读未保留节点/媒体');
      return {payload,nodeCount:parsed.nodes.length,edgeCount:parsed.edges.length,mediaCount:parsed.nodes.find(n=>n.kind==='comfy').data.results.length};
    },runId);
    await writeFile(`${out}/P0原生真实图像小样.momoflow`,JSON.stringify(result.payload,null,2));
    await writeFile(`${out}/native-export-verified.json`,JSON.stringify({classification:'Passed (Real) / 原分享包导出与parsePayload回读、嵌入真实PNG、未调用模型',nodeCount:result.nodeCount,edgeCount:result.edgeCount,mediaCount:result.mediaCount,requires:'本机原Ollama配置及SGkN-6oE模板，导入不自动执行'},null,2));
    result={nodeCount:result.nodeCount,edgeCount:result.edgeCount,mediaCount:result.mediaCount};
  } else if(mode==='cleanup') {
    result=await page.evaluate(()=>{const q=window.nativeAgentQA;const own=q.comfy.getState().templates.find(t=>t.id==='P0_NATIVE_FAILURE_20261016');if(own&&!own.name.startsWith('P0验收：'))throw Error('测试模板归属不符，不删除');if(own)q.comfy.getState().remove(own.id);q.assets.getState().setOpen(false);q.ui.getState().setAgentOpen(false);return {removedOwnTemplate:own?.id,remainingTemplates:q.comfy.getState().templates.length}});
    await page.waitForTimeout(700);await writeFile(`${out}/native-cleanup.json`,JSON.stringify(result,null,2));
  } else if(mode==='restart-check') {
    const runId=process.argv[3];assert.ok(runId);
    const verified=JSON.parse(await readFile(`${out}/${runId}-verified.json`,'utf8'));
    const version=await(await fetch('http://127.0.0.1:9222/json/version')).json();assert.notEqual(version.webSocketDebuggerUrl,verified.browserIdentity,'必须是新的原生WebView进程，不能把同页对比当重启');
    const actual=await page.evaluate(id=>{const q=window.nativeAgentQA,r=q.store.getAgentRun(id),b=q.board.getState();return {run:r,nodes:b.nodes.filter(n=>r.tasks.some(t=>t.nodeId===n.id)).map(n=>({id:n.id,type:n.type,status:n.data.status,result:n.type==='llmText'?n.data.result:undefined,resultCount:n.data.results?.length})),assets:q.assets.getState().items.filter(a=>r.tasks.some(t=>t.outputAssetIds.includes(a.id)))}},runId);
    assert.equal(actual.run.status,'succeeded');assert.deepEqual(JSON.parse(JSON.stringify(actual.nodes)),verified.nodes);
    assert.deepEqual(JSON.parse(JSON.stringify(actual.run.tasks.map(t=>t.attempts))),verified.run.tasks.map(t=>t.attempts),'重启不新增提交尝试');
    const files=[];for(const f of verified.files){const bytes=await readFile(f.path);assert.equal(createHash('sha256').update(bytes).digest('hex'),f.sha256);assert.ok(actual.assets.some(a=>a.id===f.id));files.push({id:f.id,sha256:f.sha256})}
    const history=await(await fetch('http://127.0.0.1:8909/history')).json();const historyIds=Object.keys(history);
    const expected=JSON.parse(await readFile(`${out}/pre-restart-history.json`,'utf8'));assert.deepEqual(historyIds.sort(),expected.sort(),'重启不新增Comfy提交');
    result={classification:'Passed (Real) / 原生进程重启恢复',runId,files,attempts:actual.run.tasks.map(t=>({id:t.id,count:t.attempts.length})),historyIds,beforeBrowser:verified.browserIdentity,afterBrowser:version.webSocketDebuggerUrl};
    await writeFile(`${out}/${runId}-restart-verified.json`,JSON.stringify(result,null,2));
  } else if (mode === 'plan') {
    const goal=await readFile(`${out}/goal.txt`,'utf8');
    result=await page.evaluate(async goal=>{const q=window.nativeAgentQA;const id=await q.runtime.proposeAgentGoal(goal,'confirm',{...q.plan.DEFAULT_AGENT_LIMITS,timeoutMs:1200000});return {id,run:q.store.getAgentRun(id)};},goal);
    await writeFile(`${out}/native-plan.json`,JSON.stringify(result,null,2));
  } else if (mode === 'inspect' || mode==='reload') {
    result=await page.evaluate(()=>{const q=window.nativeAgentQA,b=q.board.getState();return {isTauri:true,boardId:b.activeId,boards:Object.values(b.boards).map(x=>({id:x.meta.id,name:x.meta.name,count:x.nodes.length})),runs:q.store.useAgentRuns.getState().runs.filter(r=>r.boardId===b.activeId),assets:q.assets.getState().items.filter(a=>a.boardId===b.activeId),nodes:b.nodes.map(n=>({id:n.id,type:n.type,status:n.data.status,error:n.data.error,resultCount:n.data.results?.length,videoCount:n.data.videoResults?.length,text:n.data.text,result:n.type==='llmText'?n.data.result:undefined})),executionError:window.nativeExecutionError};});
    await writeFile(`${out}/native-current.json`,JSON.stringify(result,null,2));
  } else throw Error(`未知步骤 ${mode}`);
  if(mode!=='verify') console.log(JSON.stringify(mode==='inspect'||mode==='reload'?{...result,runs:result.runs.map(r=>({id:r.id,status:r.status,error:r.error,tasks:r.tasks.map(t=>({id:t.id,kind:t.kind,status:t.status,error:t.error,attempts:t.attempts,outputAssetIds:t.outputAssetIds,quality:t.quality}))}))}:result,null,2));
} catch(e) { console.error(e); process.exitCode=1; }
// 断开测试客户端；不能对真实用户窗口调用 browser.close()。
setTimeout(()=>process.exit(process.exitCode||0),50);
