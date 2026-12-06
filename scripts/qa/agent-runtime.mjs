import {guardPageRoutes,installBrowserCleanup} from './test-lifecycle.mjs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
const require=createRequire(import.meta.url);
const {chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
installBrowserCleanup({browser:()=>browser});
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1440,height:960}}), errors=[];
page.on('pageerror',e=>errors.push(e.message));
const out=process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/agent-runtime';await mkdir(out,{recursive:true});
let calls=0,images=0,planner=0,generations=0,reviews=0;
const blocked=[];
// 测试只允许本页静态资源和下方明确拦截的假响应，不能误调本机/远程模型。
await guardPageRoutes(page).route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===`http://127.0.0.1:${process.env.MOMO_QA_PORT??14305}`&&['GET','HEAD'].includes(request.method())&&url.searchParams.get('backend')!=='real'&&!url.pathname.startsWith('/__qa__/'))return route.continue();
  blocked.push({method:request.method(),url:request.url()});return route.abort('blockedbyclient');
});
const plan={summary:'两条独立文本任务，再做关键帧；这是隔离模型响应。',assumptions:['先以方形小样验证'],questions:[],tasks:[
  {id:'brief',goal:'用户目标',kind:'prompt',data:{text:'近未来城市科幻广告；正文：未来已来'},dependsOn:[],inputs:[],agent:'planner',skills:[]},
  {id:'script',goal:'编写剧本',kind:'llmText',data:{op:'custom',custom:'将目标创作为短剧本'},dependsOn:['brief'],inputs:[],agent:'script',skills:['builtin-agent-script-writing']},
  {id:'scene',goal:'场景设定',kind:'llmText',data:{op:'custom',custom:'将目标改写成场景设定'},dependsOn:['brief'],inputs:[],agent:'creative',skills:[]},
  {id:'image',goal:'关键帧小样',kind:'imageGen',data:{prompt:'',aspect:'1:1',size:'1024x1024',count:1},dependsOn:['script'],inputs:[],agent:'production',skills:[]},
]};
try {
  await guardPageRoutes(page).route('**/__qa__/v1/chat/completions',async route=>{
    calls++;const body=route.request().postDataJSON(),isPlan=body.messages[0].content.includes('原生自主创作规划师');if(isPlan)planner++;
    const context=JSON.parse(body.messages[1].content);
    let selected=plan;
    if(isPlan){const context=JSON.parse(body.messages[1].content);if(context.goal==='追问测试'&&!context.answeredQuestions?.length)selected={...plan,questions:[{id:'brand',text:'必须保留的品牌文案是什么？',options:[]}]}}
    let value=selected;
    if(!isPlan){
      if(typeof context.candidateText==='string'){
        // 当前候选逐字留存；只模拟审核协议，不冒充真实内容质量验收。
        assert.ok(context.currentContract&&Array.isArray(context.allowedEvidenceQuotes));
        assert.ok(context.allowedEvidenceQuotes.every(quote=>context.candidateText.includes(quote)));
        reviews++;value={passed:true,violations:[]};
      }else{
        const kind=context.outputType,schema=context.outputSchema;
        assert.ok(schema&&schema.properties.artifact.const===kind,'使用真实请求中的输出种类与schema');
        const content=kind==='script'?{起因:'雨夜城市，一位青年走近灯光通道。',发展:'青年走进有前景遮挡的灯光通道。',结果:'字幕：未来已来。'}:kind==='scene'?{空间布局:'雨夜城市中的灯光通道。',材质与光线:'雨夜与通道灯光。',遮挡与纵深:'通道前有前景遮挡。'}:undefined;
        assert.ok(content,'本fixture仅覆盖原有剧本与场景任务，不伪造其他工位');
        assert.deepEqual(Object.keys(content).sort(),[...schema.properties.content.required].sort());
        generations++;value={artifact:kind,content,references:schema.properties.references.const,environmentSoundSources:[]};
      }
    }
    const text=JSON.stringify(value);
    await route.fulfill({status:200,contentType:'text/event-stream',body:`data: ${JSON.stringify({choices:[{delta:{content:text}}]})}\n\ndata: [DONE]\n\n`});
  });
  await guardPageRoutes(page).route('**/__qa__/v1/images/generations',async route=>{
    images++;const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=1024;c.height=1024;const x=c.getContext('2d');x.fillStyle='#293849';x.fillRect(0,0,1024,1024);x.fillStyle='#aee3df';x.font='80px sans-serif';x.fillText('隔离测试图',80,512);return c.toDataURL('image/png').split(',')[1]});
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({data:[{b64_json:png}]})});
  });
  await page.goto(`http://127.0.0.1:${process.env.MOMO_QA_PORT??14305}/scripts/qa/agent-runtime.html`, { timeout: 120000 });await page.waitForFunction(()=>window.agentRuntimeQA);
  await page.getByRole('button',{name:'Agent 自主创作',exact:true}).click();
  await page.getByLabel('自主创作目标').fill('做一个科幻广告，先写剧本和场景，再生成关键帧小样');
  await page.getByRole('button',{name:'生成计划并落图',exact:true}).click();
  await page.locator('.ar-run').waitFor();await page.waitForFunction(()=>window.agentRuntimeQA.store.useAgentRuns.getState().runs[0]?.applied);
  assert.equal(planner,1);assert.equal(images,0,'关键确认模式不能规划后自动扣费');
  assert.equal(await page.locator('.react-flow__node').count(),4,'真实画布出现四个节点');
  await page.locator('.ar-run').getByText('允许未知价格/会员额度调用，仍限制总次数',{exact:false}).click();
  await page.locator('.ar-run').getByRole('button',{name:'审阅并执行 / 恢复'}).click();
  await page.waitForFunction(()=>window.agentRuntimeQA.store.useAgentRuns.getState().runs[0]?.status==='succeeded',{},{timeout:30000});
  assert.equal(images,1);assert.equal(generations,2,'原两份正文各生成一次');assert.equal(reviews,2,'两份正文各审核一次');assert.equal(calls,5,'规划1+正文2+审核2均是实际HTTP调用');assert.equal(calls,planner+generations+reviews);assert.equal(await page.locator('.react-flow__node').count(),5,'质量报告写回便签节点');
  const record=await page.evaluate(()=>{const q=window.agentRuntimeQA,r=q.store.useAgentRuns.getState().runs[0];return {id:r.id,status:r.status,assets:q.useAssets.getState().items.map(a=>({id:a.id,nodeId:a.nodeId,boardId:a.boardId,size:a.size})),tasks:r.tasks.map(t=>({id:t.id,status:t.status,attempts:t.attempts,quality:t.quality,outputAssetIds:t.outputAssetIds}))}});
  assert.equal(record.tasks.reduce((n,t)=>n+t.attempts.reduce((m,a)=>m+1+(a.contentReviews?.length??0),0),0)+planner,calls+images,'真实提交账本与全部HTTP调用一致');
  assert.ok(record.tasks.filter(t=>t.id==='script'||t.id==='scene').every(t=>t.attempts.length===1&&t.attempts[0].textOutput&&t.attempts[0].contentReviews?.length===1),'成功来自保存正文和真实审核账本，不能硬改status');
  assert.equal(record.assets.length,1);assert.ok(record.assets[0].size>0);assert.equal(record.tasks.find(t=>t.id==='image').outputAssetIds.length,1);
  const oldScene=record.tasks.find(t=>t.id==='scene').attempts[0].id;
  await page.evaluate(async()=>{const q=window.agentRuntimeQA,r=q.store.useAgentRuns.getState().runs[0];await q.runtime.reworkAgentTask(r.id,'script','第三镜改为低机位向前推进')});
  const after=await page.evaluate(()=>window.agentRuntimeQA.store.useAgentRuns.getState().runs[0]);
  assert.equal(after.tasks.find(t=>t.id==='scene').status,'succeeded');assert.equal(after.tasks.find(t=>t.id==='scene').attempts[0].id,oldScene);assert.equal(after.tasks.find(t=>t.id==='image').status,'pending');
  await page.waitForTimeout(900);await page.reload();await page.waitForFunction(()=>window.agentRuntimeQA);await page.getByRole('button',{name:'Agent 自主创作',exact:true}).click();
  const restored=await page.evaluate(()=>window.agentRuntimeQA.store.useAgentRuns.getState().runs[0]);assert.equal(restored.id,record.id);assert.equal(restored.status,'paused');assert.equal(images,1,'重载不能自动重提');assert.equal(restored.authorization,undefined);
  for(const theme of ['light','dark','black']){
    await page.evaluate(theme=>window.agentRuntimeQA.useSettings.getState().update('theme',theme),theme);
    for(const width of [3840,1440,520]){await page.setViewportSize({width,height:960});const dims=await page.locator('.ar-panel').evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth}));assert.ok(dims.scroll<=dims.width+1,`${theme}/${width}溢出`)}
    await page.screenshot({path:`${out}/agent-${theme}.png`});
  }
  const cancellation=await page.evaluate(async()=>{
    const q=window.agentRuntimeQA,b=q.useBoard.getState(),before=b.nodes.length;let cancelWork;
    const unsubscribe=q.store.useAgentRuns.subscribe(s=>{const r=s.runs[s.runs.length-1];if(r?.status==='ready'&&!r.applied){unsubscribe();cancelWork=q.runtime.stopAgentRun(r.id,true)}});
    try{await q.runtime.proposeAgentGoal('规划落盘期间取消','autonomous',{maxCalls:5,maxCost:1,maxRetries:0,maxParallel:1,perModelParallel:1,timeoutMs:10000,allowUnknownCost:true})}catch{}
    await cancelWork;const r=q.store.useAgentRuns.getState().runs.slice(-1)[0];return {status:r.status,applied:r.applied,nodeCount:q.useBoard.getState().nodes.length,before};
  });
  assert.equal(cancellation.status,'canceled','规划落盘与取消竞争后不能恢复执行');assert.equal(cancellation.applied,false);assert.equal(cancellation.nodeCount,cancellation.before);
  const applyingFailure=await page.evaluate(async()=>{
    const q=window.agentRuntimeQA,source=q.store.useAgentRuns.getState().runs[0],id='invalid_model_test';
    await q.store.changeAgentRuns(rs=>[...rs,{...source,id,status:'ready',applied:false,applying:false,authorization:undefined,modelsSignature:'changed',contextSignatures:{},tasks:source.tasks.map(t=>({...t,nodeId:id+'_'+t.id,status:'pending',attempts:[]}))}]);
    try{await q.runtime.materializeAgentRun(id)}catch{}
    return q.store.getAgentRun(id).applying;
  });
  assert.equal(applyingFailure,false,'落图前校验失败必须解除applying');
  const clarification=await page.evaluate(async()=>{const q=window.agentRuntimeQA,limits={maxCalls:6,maxCost:1,maxRetries:0,maxParallel:1,perModelParallel:1,timeoutMs:10000,allowUnknownCost:false};const id=await q.runtime.proposeAgentGoal('追问测试','confirm',limits);const before=q.store.getAgentRun(id);await q.runtime.answerAgentGoal(id,{brand:'MOMO 未来已来'});const after=q.store.getAgentRun(id);return{before:{status:before.status,applied:before.applied,questions:before.questions.length},after:{applied:after.applied,questions:after.questions.length,unanswered:after.questions.filter(q=>!q.answer).length,answers:after.questions.map(q=>({id:q.id,answer:q.answer})),planningCalls:after.planningCalls}}});
  assert.deepEqual(clarification.before,{status:'waiting_approval',applied:false,questions:1});assert.deepEqual(clarification.after,{applied:true,questions:1,unanswered:0,answers:[{id:'brand',answer:'MOMO 未来已来'}],planningCalls:2},'已答问题保留，未答数量为0，不再次追问');
  assert.equal(calls,planner+generations+reviews,'整个测试所有聊天请求均分类记录');
  assert.deepEqual(blocked,[],'不允许真实后端调用');
  assert.deepEqual(errors,[]);
  await writeFile(`${out}/ui-isolated-result.json`,JSON.stringify({classification:'Mock Only',plannerCalls:planner,textCalls:generations,reviewCalls:reviews,totalChatCalls:calls,imageCalls:images,blocked,record,restoredStatus:restored.status,errors},null,2));
  console.log('通过：真实画布/助手/图库组件，目标规划、落图、审阅执行、资产关联、质量报告、局部返工、重载防重、三主题和4K/窄屏。模型响应为隔离测试数据。');
}finally{await browser.close()}
