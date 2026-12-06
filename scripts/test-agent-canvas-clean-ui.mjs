// 三主题与窄窗：真实画布/助手组件，仅离线内存夹具，不调用模型。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createServer} from './qa/p13-integ-vite.mjs';

const root=process.cwd(),require=createRequire(import.meta.url);
const {chromium}=require(path.join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const port=Number(process.env.MOMO_QA_PORT);
assert(Number.isInteger(port)&&port>0&&port<=65535,'请用 MOMO_QA_PORT 指定合法端口');
const origin='http://127.0.0.1:'+port,cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/stk3-n2/ui');
const out=path.resolve(process.env.MOMO_QA_EVIDENCE??path.join(cache,'evidence'));
await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});
Object.assign(process.env,{TEMP:cache,TMP:cache,TMPDIR:cache});
const fixture=JSON.parse(await fs.readFile('scripts/qa/fixtures/agent-canvas-clean.json','utf8'));
const multistep=JSON.parse(await fs.readFile('work/build-cache/stk-fixtures/multistep-story-run.json','utf8'));
const entry=path.join(cache,'canvas-clean.tsx'),html=path.join(cache,'canvas-clean.html');
await fs.writeFile(entry,`
import {createRoot} from 'react-dom/client';
import {ReactFlowProvider} from '@xyflow/react';
import {SmartCanvas} from '/src/modules/canvas/SmartCanvas';
import {AgentPanel} from '/src/modules/agent/AgentPanel';
import {Workspace} from '/src/ui/Workspace';
import {useBoard} from '/src/core/stores/boardStore';
import {useAgent} from '/src/core/stores/agentStore';
import {useUi} from '/src/core/stores/uiStore';
import {loadAgentRuns,useAgentRuns} from '/src/core/agentRuntime/store';
import {applyWirePlan} from '/src/core/aiWire';
import {createAgentGoalState} from '/src/core/agentRuntime/goalPlan';
import '/src/styles/theme.css';import '/src/styles/base.css';
const fixture=${JSON.stringify(fixture)},raw=JSON.stringify({story:fixture.story,shots:fixture.shots});
const boardId='canvas-clean-ui',conversationId='canvas-clean-ui-conversation',runId='agent_canvas_clean_ui';
const preview=(label,index)=>{const c=document.createElement('canvas');c.width=640;c.height=480;const x=c.getContext('2d');x.fillStyle=index?'#bed7db':'#cbd9b1';x.fillRect(0,0,640,480);x.fillStyle='#6d8d68';for(let n=0;n<5;n++){x.beginPath();x.arc(70+n*140,100,90,0,Math.PI*2);x.fill();}if(index){x.fillStyle='#76b3cb';x.fillRect(0,300,640,180);}x.fillStyle='#cf9b62';x.beginPath();x.ellipse(310,290,72,48,0,0,Math.PI*2);x.fill();x.beginPath();x.arc(375,255,42,0,Math.PI*2);x.fill();x.fillStyle='#594432';x.beginPath();x.arc(395,247,5,0,Math.PI*2);x.fill();x.font='24px sans-serif';x.fillText(label,24,440);return c.toDataURL();};
await loadAgentRuns();await useAgent.getState().initPrefs();
useBoard.setState({loaded:true,activeId:boardId,nodes:[],edges:[],boards:{[boardId]:{meta:{id:boardId,name:'离线界面验收',updatedAt:1},nodes:[],edges:[]}}});
const tasks=fixture.tasks.map(t=>({...structuredClone(t),nodeId:runId+'_'+t.id,agent:'production',skills:[],inputs:[],status:'succeeded',outputAssetIds:t.kind==='imageGen'?['fixture-'+t.id]:[],quality:[{rule:'fresh-output',passed:true,evidence:'由本轮严格单步执行器返回，未采用节点旧 done'},{rule:'asset-registration',passed:true,evidence:'离线夹具：结果与任务对应'}],attempts:[{id:'attempt-'+t.id,status:'done',signature:'fixture-'+t.id,estimatedCost:0,startedAt:1,finishedAt:2,...(t.kind==='llmText'?{textOutput:raw}:{}),assetIds:t.kind==='imageGen'?['fixture-'+t.id]:[]}]}));
tasks[0].data.text=fixture.goal;tasks[1].data.result=raw;
let image=0;for(const t of tasks)if(t.kind==='imageGen'){t.data.results=[preview(image?'溪边渡河 · 离线测试插图':'森林相遇 · 离线测试插图',image++)];t.data.picked=0;t.data.resultW=640;t.data.resultH=480;}
applyWirePlan({summary:'故事与两幅插图',nodes:tasks.map(t=>({ref:t.id,kind:t.kind,note:t.goal,data:t.data})),edges:tasks.flatMap(t=>t.dependsOn.map(from=>({from,to:t.id,port:from==='forest'?'image':'text'})))},{x:80,y:100},{boardId,existingRefs:{},nodeIds:Object.fromEntries(tasks.map(t=>[t.id,t.nodeId]))});
useBoard.setState(s=>({nodes:s.nodes.map(n=>({...n,selected:false,data:{...n.data,status:'done'}}))}));
const run={schemaVersion:1,id:runId,boardId,conversationId,goal:fixture.goal,summary:'故事与两幅插图已完成',mode:'autonomous',status:'succeeded',revision:2,createdAt:1,updatedAt:2,questions:[],assumptions:[],tasks,applied:true,events:[{id:'plan',type:'planning-detail',at:1,message:'保留完整目标与内部规划，画布只呈现作品。'}],limits:{maxCalls:20,maxCost:0,maxRetries:0,maxParallel:1,perModelParallel:1,timeoutMs:600000,allowUnknownCost:false}};
useAgentRuns.setState({loaded:true,runs:[run],error:undefined});
useAgent.setState({conversationId,running:false,messages:[{id:'user',role:'user',text:fixture.goal,time:1},{id:'assistant',role:'assistant',kind:'agent',text:'故事与两幅插图已完成。',agentRunId:runId,time:2}],attachments:[],mediaAttachments:[],draft:'',resolver:null});
useUi.setState({agentOpen:true,galleryOpen:false});
window.canvasCleanQA={raw,runId,useBoard,useAgentRuns,showStopped(){const goal=createAgentGoalState(run.goal,'offline::vision','offline');goal.phase='stopped';goal.stopReason=${JSON.stringify(multistep.goalSupervisor.stopReason)};useAgentRuns.setState({runs:[{...run,status:'needs_review',goalSupervisor:goal}]});},showCompleted(){useAgentRuns.setState({runs:[run]});}};
const style=document.createElement('style');style.textContent='html,body,#root{height:100%;margin:0;overflow:hidden}body{background:var(--bg-app);color:var(--text-1)}.workspace{top:var(--sp-2)}';document.head.append(style);
createRoot(document.getElementById('root')).render(<ReactFlowProvider><Workspace><SmartCanvas/><AgentPanel/></Workspace></ReactFlowProvider>);
`);
await fs.writeFile(html,'<!doctype html><html lang="zh-CN" data-theme="light"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/><title>画布清洁离线验收</title></head><body><div id="root"></div><script type="module" src="./canvas-clean.tsx"></script></body></html>');
const server=await createServer({root,configFile:false,cacheDir:path.join(cache,'vite'),esbuild:{jsx:'automatic'},optimizeDeps:{entries:[path.relative(root,html)]},server:{host:'127.0.0.1',port,strictPort:true,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}});
const errors=[],external=[],screenshots=[],checks=[],themeColors={};let browser;
try{
  await server.listen();browser=await chromium.launch({headless:true,executablePath:process.env.MOMO_QA_CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const context=await browser.newContext({viewport:{width:1800,height:1120}});
  await context.route('**/*',route=>{const url=new URL(route.request().url());if(['data:','blob:'].includes(url.protocol)||url.origin===origin)return route.continue();external.push(url.origin);return route.abort();});
  const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(String(e)));
  await page.goto(origin+'/'+path.relative(root,html).replaceAll('\\','/'),{waitUntil:'domcontentloaded',timeout:90000});
  await page.locator('.ag-run-results').waitFor();await page.locator('.react-flow__node-llmText textarea[readonly]').waitFor();
  assert.equal(await page.locator('.react-flow__node-llmText textarea').count(),1,'Agent工作要求只保存在任务记录，画布仅显示正文结果');
  const card=page.locator('[data-agent-run-id="agent_canvas_clean_ui"]');
  assert.equal(await page.locator('.react-flow__node-note').count(),0);
  const titles=await page.evaluate(()=>window.canvasCleanQA.useBoard.getState().nodes.map(n=>n.data.name));
  assert.deepEqual(titles,['原话','故事','插图 1 · 清晨森林相遇','插图 2 · 溪边渡河']);checks.push('真实画布落图短标题与无报告便签');
  const result=await page.locator('.react-flow__node-llmText textarea[readonly]').inputValue();assert(result.includes(fixture.story));assert(!result.includes('"shots"'));
  const shown=await card.locator('.ag-run-results').innerText();assert(shown.includes(fixture.story));assert(!shown.includes('"story"'));checks.push('画布结果与任务卡成果可读');
  for(const theme of ['light','dark','black']){
    await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
    themeColors[theme]=await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--bg-canvas').trim());
    assert(themeColors[theme],'主题必须有实际画布色，不能使用未知主题键');
    await page.screenshot({path:path.join(out,'desktop-'+theme+'.png'),animations:'disabled'});screenshots.push('desktop-'+theme+'.png');
  }
  assert.equal(new Set(Object.values(themeColors)).size,3,'三主题必须实际生效');
  await page.evaluate(()=>window.canvasCleanQA.showStopped());
  const stopText=await card.locator('.ag-run-user-status').innerText();
  assert.match(stopText,/两张插图已完成/);assert.match(stopText,/无法自动确认/);assert.match(stopText,/直接采用/);assert.doesNotMatch(stopText,/UNVERIFIED|programFacts|\brun\b/iu);
  for(const theme of ['light','dark','black']){await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await card.locator('.ag-run-user-status').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,'stopped-'+theme+'.png'),animations:'disabled'});screenshots.push('stopped-'+theme+'.png');}
  checks.push('真实旧停止原因三主题普通话与可采用说明');
  await page.evaluate(()=>window.canvasCleanQA.showCompleted());
  await card.locator('details.ag-run-details>summary').click();
  const technical=card.locator('details.ag-run-technical');await technical.locator('summary').first().click();
  const record=technical.locator('pre.ag-run-technical-text');assert.equal(await record.count(),1,'质量检查和原始记录必须在同一技术全文中');
  const detail=await record.innerText();for(const text of ['fresh-output','asset-registration',fixture.goal])assert(detail.includes(text));
  assert(detail.includes(await page.evaluate(()=>window.canvasCleanQA.raw)),'同一技术全文必须逐字保留原始JSON');assert(detail.includes('"shots"'));checks.push('详细记录保留原始JSON与全部质量信息');
  await record.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,'detail-records.png'),animations:'disabled'});screenshots.push('detail-records.png');
  await card.locator('details.ag-run-details>summary').click();
  for(const theme of ['light','dark','black']){
    await page.setViewportSize({width:390,height:1000});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert(await page.locator('.agent-panel').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'窄窗助手不横向溢出');
    await page.screenshot({path:path.join(out,'narrow-'+theme+'.png'),animations:'disabled'});screenshots.push('narrow-'+theme+'.png');
  }
  checks.push('三主题与390px窄窗无横向溢出');assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
}finally{
  await browser?.close();await server.close();
  await fs.writeFile(path.join(out,'ui-summary.json'),JSON.stringify({checks,errors,external,screenshots,themeColors,fixture:'离线内存组件夹具；预览为本地测试图，不代表真实模型出图'},null,2));
}
console.log('PASS canvas clean UI: '+checks.join('；'));
