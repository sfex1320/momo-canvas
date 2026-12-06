// 生图任务卡：透明、GIF、SVG标题与实际提交参数；仅内存夹具，不执行模型。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), require = createRequire(import.meta.url);
const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/stk-agent/titles-ui');
const out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? path.join(cache, 'evidence'));
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(out, { recursive: true });
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
const port = Number(process.env.MOMO_QA_PORT);
assert(Number.isInteger(port) && port > 0 && port <= 65535, '请用 MOMO_QA_PORT 指定合法端口');
const origin = `http://127.0.0.1:${port}`;
const fixturePath = path.join(cache, 'titles.tsx'), htmlPath = path.join(cache, 'titles.html');
const fixtureUrl = '/' + path.relative(root, htmlPath).replaceAll('\\', '/');
const titles = ['图片 1', '动图 2', '矢量图 3'];
const fixture = `
import {createRoot} from 'react-dom/client';
import {ReactFlowProvider} from '@xyflow/react';
import {AgentRunFeed} from '/src/modules/agent/AgentRunFeed';
import {useAgent} from '/src/core/stores/agentStore';
import {useBoard} from '/src/core/stores/boardStore';
import {loadAgentRuns,useAgentRuns} from '/src/core/agentRuntime/store';
import '/src/styles/theme.css'; import '/src/styles/base.css';
const boardId='stk-titles-board',runId='stk-titles-run',conversationId='stk-titles-conversation';
const image='<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><circle cx="160" cy="112" r="72" fill="#f2c960"/><path d="M121 94v8m78-8v8m-64 30q25 31 50 0" fill="none" stroke="#624b40" stroke-width="8" stroke-linecap="round"/></svg>';
const preview='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(image);
const specs=[{background:'transparent'},{outputFormat:'gif',gifFrameCount:8,gifFrameMs:200,gifSize:'auto'},{outputFormat:'svg',svgModel:'gpt-5',svgReasoning:'high'}];
const sent=[{model:'gpt-image-2.6-flare',n:1,background:'transparent'},{model:'gpt-image-2.6-flare',n:1,output_format:'gif',frame_count:8,frame_duration_ms:200},{model:'gpt-image-2.6-flare',n:1,output_format:'svg',svg:{model:'gpt-5',reasoning:{effort:'high'}}}];
const goals=['根据同一张人物照片制作开心的透明表情','根据同一张人物照片制作眨眼的8帧动图','纯文字描述制作一张SVG笑脸图标'];
const nodes=specs.map((data,index)=>({id:'stk-titles-result-'+index,type:'imageGen',position:{x:index*360,y:0},data:{...data,modelId:'qa::gpt-image-2.6-flare',status:'done',results:[preview],picked:0,resultW:320,resultH:240}}));
const makeRun=scene=>({schemaVersion:1,id:runId,boardId,conversationId,goal:'根据照片里的形象制作一套卡通表情，并补一张SVG图标',mode:'autonomous',status:scene==='completed'?'succeeded':'running',revision:1,createdAt:1,updatedAt:4000,assumptions:[],questions:[],events:[],applied:true,
tasks:specs.map((data,index)=>({id:'stk-titles-task-'+index,nodeId:nodes[index].id,kind:'imageGen',goal:goals[index],data:{prompt:goals[index],modelId:'qa::gpt-image-2.6-flare',count:1,...data},agent:'production',skills:[],dependsOn:[],inputs:index===2?[]:['same-character-photo'],status:scene==='completed'?'succeeded':index===0?'running':'pending',quality:[],outputAssetIds:scene==='completed'?['stk-titles-asset-'+index]:[],attempts:scene==='completed'?[{id:'stk-titles-attempt-'+index,signature:'fixture-'+index,status:'done',startedAt:1000,finishedAt:4000,estimatedCost:0,assetIds:['stk-titles-asset-'+index],imageRequests:[{id:'stk-titles-request-'+index,status:'done',sentParameters:sent[index]}]}]:[]})),
limits:{maxCalls:1,maxCost:0,maxRetries:0,maxParallel:1,perModelParallel:1,timeoutMs:600000,allowUnknownCost:false},goalSupervisor:{schemaVersion:1,enabled:true,originalGoal:'制作表情与图标',phase:scene==='completed'?'completed':'executing',round:1,maxRounds:1,modelKey:'qa::text',modelsSignature:'qa',manifestFrozen:true,deliverables:[{id:'stk-image-output',kind:'image',title:'透明表情、动图与SVG图标',sourceText:'制作表情与图标',source:'original-goal',required:true}],receipts:[],toolReceipts:[],coverage:[],reworkCount:0,reworkedTaskIds:[],createdAt:1,updatedAt:4000}});
await loadAgentRuns();
useAgent.setState({conversationId,running:false,messages:[],attachments:[]});
useBoard.setState({loaded:true,activeId:boardId,boards:{},nodes,edges:[]});
const setScene=scene=>{useBoard.setState({nodes:nodes.map(node=>({...node,data:{...node.data,status:scene==='running'?'running':'done'}}))});useAgentRuns.setState({loaded:true,runs:[makeRun(scene)],error:undefined});};
Object.assign(window,{stkTitlesQA:{setScene,setTheme:theme=>document.documentElement.dataset.theme=theme,snapshot:()=>JSON.stringify(useAgentRuns.getState().runs),goals,sent}});
const style=document.createElement('style');style.textContent='html,body{height:auto;min-height:100%;overflow:visible}body{margin:0;background:var(--bg-app);color:var(--text-1)}#root{min-height:100vh;height:auto;overflow:visible}.stk-titles-qa{padding:20px 12px;max-width:440px;margin:0 auto}.stk-titles-qa>h1{font-size:18px;margin:0 0 16px;color:var(--text-1)}@media(max-width:440px){.stk-titles-qa{padding:12px 10px}}';document.head.append(style);
setScene('completed');createRoot(document.getElementById('root')).render(<ReactFlowProvider><main className="stk-titles-qa"><h1>卡通表情生成任务</h1><AgentRunFeed runId={runId}/></main></ReactFlowProvider>);
`;
await fs.writeFile(fixturePath, fixture);
await fs.writeFile(htmlPath, '<!doctype html><html lang="zh-CN" data-theme="light"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/><title>STK 生图任务标题检查</title></head><body><div id="root"></div><script type="module" src="./titles.tsx"></script></body></html>');
const server = await createServer({ root, configFile: false, cacheDir: path.join(cache, 'vite'), optimizeDeps: { entries: [fixtureUrl.slice(1)] }, server: { host: '127.0.0.1', port, strictPort: true, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } }, esbuild: { jsx: 'automatic' } });
const checks = [], errors = [], externalRequests = [], screenshots = [], themeColors = {};
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const context = await browser.newContext({ viewport: { width: 640, height: 1250 } });
  await context.route('**/*', route => { const url = new URL(route.request().url()); if (!['http:', 'https:'].includes(url.protocol) || url.origin === origin) return route.continue(); externalRequests.push(url.origin); return route.abort(); });
  const page = await context.newPage(); page.on('pageerror', error => errors.push(String(error))); page.setDefaultTimeout(10000);
  await page.goto(origin + fixtureUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const card = page.locator('.ag-run-message'); await card.waitFor();
  const settled = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const checkBounds = async () => {
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '任务卡不能造成页面横向溢出');
    const bounds = await card.boundingBox(), viewport = page.viewportSize();
    assert(bounds.x >= 0 && bounds.x + bounds.width <= viewport.width + 1, '任务卡须完整留在窗口内');
  };
  for (const scene of ['completed', 'running']) {
    await page.evaluate(scene => window.stkTitlesQA.setScene(scene), scene); await settled();
    const before = await page.evaluate(() => window.stkTitlesQA.snapshot());
    const plan = card.locator('details.ag-run-plan');
    if (scene === 'completed') {
      assert.equal(await plan.getAttribute('open'), null, '完成态计划默认折叠');
      assert.deepEqual(await card.locator('.ag-run-result:not(.ag-run-result-old)>.ag-run-result-heading>b').allInnerTexts(), titles);
      await plan.locator('summary').click();
    } else {
      assert.equal(await plan.getAttribute('open'), '', '进行中计划默认展开');
      assert.equal(await card.locator('.ag-run-results').count(), 0, '进行中不采用旧结果');
    }
    assert.deepEqual(await plan.locator('.ag-run-plan-title').allInnerTexts(), titles, '计划与成果沿用同一标题');
    assert.equal(await card.locator('.ag-run-details').getAttribute('open'), null, '技术参数默认藏在详细记录');
    const visible = await card.innerText(); assert(!visible.includes('output_format'), '主卡片不显示内部参数键');
    for (const goal of await page.evaluate(() => window.stkTitlesQA.goals)) assert(!visible.includes(goal), '执行长句只在详细记录保留');
    await card.locator('.ag-run-details>summary').click(); await settled();
    const technical=card.locator('.ag-run-technical'); if(await technical.getAttribute('open')===null) await technical.locator('summary').first().click();
    const detail = await card.locator('.ag-run-detail-body').innerText();
    if (scene === 'completed') {
      const sent = await page.evaluate(() => window.stkTitlesQA.sent);
      for (const params of sent) assert(detail.includes(JSON.stringify(params)), '详细记录必须列出真实回执的提交参数');
      assert.equal((detail.match(/实际提交参数/g) ?? []).length, 3);
    } else assert(!detail.includes('实际提交参数'), '尚未提交时不能拿计划参数冒充实际提交');
    await checkBounds();
    if (scene === 'completed') {
      const file = 'completed-parameters.png'; await page.screenshot({ path: path.join(out, file), fullPage: true, animations: 'disabled' }); screenshots.push(file);
    }
    await card.locator('.ag-run-details>summary').click();
    for (const theme of ['light', 'dark', 'black']) {
      await page.setViewportSize({ width: 640, height: 1250 });
      await page.evaluate(theme => window.stkTitlesQA.setTheme(theme), theme); await settled(); await checkBounds();
      themeColors[theme] = await page.evaluate(() => ({ background: getComputedStyle(document.body).backgroundColor, text: getComputedStyle(document.body).color }));
      const file = `${scene}-${theme}.png`; await page.screenshot({ path: path.join(out, file), fullPage: true, animations: 'disabled' }); screenshots.push(file);
    }
    await page.setViewportSize({ width: 390, height: 1250 });
    await page.evaluate(() => window.stkTitlesQA.setTheme('light')); await settled(); await checkBounds();
    const narrow = `${scene}-narrow.png`; await page.screenshot({ path: path.join(out, narrow), fullPage: true, animations: 'disabled' }); screenshots.push(narrow);
    assert.equal(await page.evaluate(() => window.stkTitlesQA.snapshot()), before, '查看计划与参数不能改写原任务或执行模型');
    checks.push({ scene, titles, dataUnchanged: true });
  }
  assert.equal(new Set(Object.values(themeColors).map(value => JSON.stringify(value))).size, 3, '三主题实际令牌须不同');
  assert.deepEqual(errors, []); assert.deepEqual(externalRequests, []); assert.equal(screenshots.length, 9);
  await fs.writeFile(path.join(out, 'summary.json'), JSON.stringify({ checks, themeColors, screenshots, errors, externalRequests, exitCode: 0 }, null, 2));
  console.log('PASS STK 透明/GIF/SVG任务计划与成果标题、实际提交参数、三主题与窄窗口（9张截图）');
} catch (error) {
  await fs.writeFile(path.join(out, 'failure.json'), JSON.stringify({ error: String(error.stack ?? error), checks, errors, externalRequests }, null, 2)); throw error;
} finally { await browser?.close(); await server.close(); }
