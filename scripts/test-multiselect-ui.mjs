/** 多选交互：真实 SmartCanvas/React Flow，存储与模型替身，隔离浏览器截图。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createServer, transformWithEsbuild } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), output = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/ux-a/ui');
const tmp = resolve(process.env.TEMP ?? 'work/build-cache/ux-a/tmp'), cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/ux-a/cache/ui');
const port = Number(process.env.MOMO_QA_PORT ?? 1705);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535, 'MOMO_QA_PORT 必须是有效端口');
await Promise.all([output, tmp, cache].map(path => mkdir(path, { recursive: true })));
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = tmp;
const require = createRequire(import.meta.url);
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));

const fixture = String.raw`
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ReactFlowProvider,useReactFlow} from '@xyflow/react';
import {SmartCanvas} from '/src/modules/canvas/SmartCanvas';
import {AgentPanel} from '/src/modules/agent/AgentPanel';
import {useBoard} from '/src/core/stores/boardStore';
import {useUi} from '/src/core/stores/uiStore';
import {useSettings} from '/src/core/stores/settingsStore';
import {useAgent} from '/src/core/stores/agentStore';
import {useUsage} from '/src/core/stores/usageStore';
import {useRunTasks} from '/src/core/runControl';
import '/src/styles/theme.css';import '/src/styles/base.css';
const qa=window.multiSelectQA={board:useBoard,ui:useUi,settings:useSettings,tasks:useRunTasks,llmCalls:[],persistCalls:[],sequence:0};
function picture(label,second=false){const c=document.createElement('canvas');c.width=480;c.height=320;const x=c.getContext('2d');x.fillStyle=second?'#e9d9bd':'#bcd5c7';x.fillRect(0,0,480,320);x.fillStyle=second?'#896b52':'#526e63';x.beginPath();x.ellipse(240,185,112,82,0,0,Math.PI*2);x.fill();x.fillStyle='#f3eddf';x.fillRect(227,85,26,84);x.beginPath();x.ellipse(240,85,64,22,0,0,Math.PI*2);x.fill();x.fillStyle='#344c42';x.font='26px sans-serif';x.textAlign='center';x.fillText(label,240,285);return c.toDataURL('image/png');}
const src=picture('春日静物'),src2=picture('暖色构图',true);
const image=(id,x,y,selected=true)=>({id,type:'image',position:{x,y},selected,data:{src:id==='photo2'?src2:src,name:id==='photo2'?'暖色构图':'春日静物',status:'done',dims:{w:480,h:320}}});
const prompt=(id,x,y,selected=true)=>({id,type:'prompt',position:{x,y},selected,data:{text:'柔和光线下的静物，保留原有构图。',status:'idle'}});
const gen=(id,x,y,selected=true)=>({id,type:'imageGen',position:{x,y},selected,data:{status:'idle',prompt:'',results:[],picked:0,count:1,size:'default'}});
const text=(id,x,y)=>({id,type:'llmText',position:{x,y},selected:true,data:{status:'idle',result:'可编辑的文本结果',op:'optimize',custom:''}});
qa.setup=(kind='imagePrompt')=>{
 let nodes=[],edges=[];
 if(kind==='imagePrompt')nodes=[image('photo',160,220),prompt('words',600,190)];
 if(kind==='images')nodes=[image('photo',140,210),image('photo2',590,270)];
 if(kind==='texts')nodes=[prompt('words',140,210),prompt('words2',590,270)];
 if(kind==='inputGen')nodes=[prompt('words',140,210),gen('gen',590,270)];
 if(kind==='textImage')nodes=[image('photo',140,210),text('words',590,270)];
 if(kind==='groupImage')nodes=[{id:'box',type:'group',selected:true,position:{x:120,y:190},style:{width:390,height:350},data:{status:'idle'}},image('member',28,86,false),image('photo2',650,270)];
 if(kind==='groupImage')nodes[1].parentId='box';
 if(kind==='arrange'){nodes=[prompt('words',130,180),image('photo',460,390),gen('gen',740,120)];edges=[{id:'p-g',source:'words',target:'gen',sourceHandle:'out',targetHandle:'in'},{id:'i-g',source:'photo',target:'gen',sourceHandle:'out',targetHandle:'in'}];}
 if(kind==='connect')nodes=[prompt('words',140,170),image('photo',140,450),gen('gen',850,300,false)];
 if(kind==='reverseConnect')nodes=[gen('gen',600,180),gen('gen2',600,480),image('photo',100,300,false)];
 const id='multiselect-qa-'+(++qa.sequence),meta={id,name:'多选离线验收',createdAt:Date.now(),updatedAt:Date.now(),viewport:{x:0,y:0,zoom:1}};
 useBoard.setState({loaded:true,activeId:id,nodes,edges,boards:{[id]:{meta,nodes,edges}},archived:{},canUndo:false,canRedo:false});
 useUi.setState({addMenu:null,tool:'move',zen:false,genPanelSuppressed:true,toasts:[]});
 return id;
};
useSettings.setState(s=>({loaded:true,settings:{...s.settings,shortcuts:[],models:{providers:[{id:'qa',name:'离线视觉替身',baseUrl:'https://qa.invalid/v1',apiKey:'',models:{chat:{protocol:'openai',models:['gpt-4o'],visionOverrides:{'gpt-4o':true}}}}],defaults:{chat:'qa::gpt-4o'}}}}));
useAgent.setState({loaded:true,messages:[],draft:'',attachments:[],mediaAttachments:[],running:false,panelWidth:360});
useUsage.setState({loaded:true,rows:{}});
// 助手任务账本会调用画布 init；隔离夹具已手工加载，禁止它从空存储重建画布。
useBoard.setState({init:async()=>{}});
qa.setup();
function App(){const open=useUi(s=>s.agentOpen),flow=useReactFlow();qa.flow=flow;return <div className="workspace" style={{inset:'10px 0 0 0'}}><SmartCanvas/>{open&&<AgentPanel/>}</div>;}
createRoot(document.getElementById('root')).render(<ReactFlowProvider><App/></ReactFlowProvider>);
`;
const persisted = `const memory=new Map();export const loadJSON=async(f,k)=>memory.get(f+':'+k)??null;export const loadJSONChecked=async(f,k)=>({ok:true,value:await loadJSON(f,k)});export const saveJSON=async(f,k,v)=>{memory.set(f+':'+k,structuredClone(v));window.multiSelectQA?.persistCalls.push(f);};export const releaseJSONStore=async()=>{};`;
const llm = `export const OPTIMIZE_SYSTEM='离线替身';export const prepareVisionMessages=async msgs=>msgs;export async function chatPromptResult(card,msgs,system,signal){signal?.throwIfAborted();window.multiSelectQA.llmCalls.push({card:card.model,images:msgs[0]?.images?.length??0,system});await new Promise((done,reject)=>{const timer=setTimeout(done,30);signal?.addEventListener('abort',()=>{clearTimeout(timer);reject(new DOMException('已取消','AbortError'));},{once:true});});return '柔和日光下的静物，居中构图，哑光质感与自然阴影。';}export async function chatStream(card,msgs,opts={}){const text=await chatPromptResult(card,msgs,opts.system,opts.signal);opts.onText?.(text,text);return {text,reasoning:''};}export async function chatOnce(card,system,user){return chatPromptResult(card,[{role:'user',text:user}],system);}`;
const server = await createServer({ root, configFile: false, configLoader: 'runner', cacheDir: cache,
  optimizeDeps: { entries: [], noDiscovery: true, include: [...Object.keys(require('../package.json').dependencies), 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom/client', 'zustand/react/shallow', 'zustand/shallow', 'opencc-js/t2cn'] },
  logLevel: 'error', server: { host: '::1', port, strictPort: true, hmr: false, open: false },
  plugins: [{ name: 'multiselect-ui-fixture', enforce: 'pre', configureServer(s) {
    s.middlewares.use((req, res, next) => { if (req.url?.split('?')[0] !== '/multiselect-ui.html') return next();
      res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><html lang="zh-CN" data-theme="light"><meta charset="utf-8"><title>多选交互离线验收</title><body><div id="root"></div><script type="module" src="/multiselect-ui.tsx"></script></body></html>'); });
  }, resolveId(id) { if (id === '/multiselect-ui.tsx') return '\0multiselect-ui.tsx'; },
  load(id) { const clean = id.replaceAll('\\', '/').split('?')[0]; if (id === '\0multiselect-ui.tsx') return fixture;
    if (clean.endsWith('/src/core/persist.ts')) return persisted;
    if (clean.endsWith('/src/core/services/llm.ts')) return llm;
  }, transform(code, id) { if (id === '\0multiselect-ui.tsx') return transformWithEsbuild(code, id, { loader: 'tsx', jsx: 'automatic' }); } }],
});
await server.listen();
const browser = await chromium.launch({ headless: true }), page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
page.setDefaultTimeout(10000);
const errors = [], consoleErrors = [], requests = [], checks = [], shots = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', event => { if (event.type() === 'error') consoleErrors.push(event.text()); });
await page.route('**/*', route => {
  const url = route.request().url();
  if (/^(data:|blob:)/.test(url) || url.startsWith(`http://[::1]:${port}/`)) return route.continue();
  requests.push(url); return route.abort('blockedbyclient');
});
const toolbar = () => page.getByRole('toolbar', { name: '多选节点工具条' });
const pause = () => page.waitForTimeout(260);
const setup = async name => { await page.keyboard.press('Escape'); await page.evaluate(name => window.multiSelectQA.setup(name), name); await toolbar().waitFor(); await pause(); };
const screenshot = async (name, keepPointer = false) => { if (!keepPointer) await page.mouse.move(1490, 980); await page.screenshot({ path: join(output, name + '.png'), animations: 'disabled' }); shots.push(name + '.png'); };
const check = async (name, work) => { try { await work(); checks.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { checks.push({ name, passed: false, error: error.stack }); console.error('FAIL ' + name + ': ' + error.message); await page.screenshot({ path: join(output, 'failure-' + checks.length + '.png') }); } };
async function action(label) {
  const direct = toolbar().getByRole('button', { name: label, exact: true });
  if (await direct.count()) { await direct.click(); return; }
  await toolbar().getByRole('button', { name: '更多多选操作', exact: true }).click();
  await page.locator('.pop-layer .pop-item').filter({ has: page.getByText(label, { exact: true }) }).first().click();
}
async function actionLabels() {
  const direct = await toolbar().locator('button').allTextContents();
  const more = toolbar().getByRole('button', { name: '更多多选操作', exact: true });
  let extra = [];
  if (await more.count()) { await more.click(); extra = await page.locator('.pop-layer .pi-label').allTextContents(); await page.keyboard.press('Escape'); }
  return [...direct, ...extra].map(text => text.trim());
}
async function handle(id, kind) { const box = await page.locator(`[data-id="${id}"] .react-flow__handle.${kind}`).boundingBox(); assert.ok(box, `${id} ${kind} 端口存在`); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; }
async function drag(from, to, inspect) { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + 15, from.y + 5, { steps: 3 }); await page.mouse.move(to.x, to.y, { steps: 15 }); if (inspect) await inspect(); await page.mouse.up(); await pause(); }
try {
  await page.goto(`http://[::1]:${port}/multiselect-ui.html`, { waitUntil: 'networkidle', timeout: 120000 });
  await page.waitForFunction(() => window.multiSelectQA && document.querySelector('.multi-toolbar'), undefined, { timeout: 30000 });
  await check('多选仅一条工具条，单节点工具条隐藏', async () => {
    assert.equal(await toolbar().count(), 1);
    const visible = await page.locator('.mnode-toolbar').evaluateAll(elements => elements.filter(element => { const style = getComputedStyle(element); return style.display !== 'none' && style.visibility !== 'hidden'; }).length);
    assert.equal(visible, 0);
  });
  for (const theme of ['light', 'dark', 'black']) {
    await check(theme + '：工具条、对齐菜单、反推卡片、排列前后截图', async () => {
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme); await setup('imagePrompt'); await screenshot(theme + '-toolbar');
      await action('对齐与分布'); assert.equal(await page.locator('.pop-layer .pop-item').count(), 8); await screenshot(theme + '-align'); await page.keyboard.press('Escape');
      await action('反推提示词'); await page.getByRole('dialog', { name: '反推提示词设置' }).waitFor(); await screenshot(theme + '-reverse'); await page.keyboard.press('Escape');
      await setup('arrange'); await screenshot(theme + '-arrange-before');
      const before = await page.evaluate(() => window.multiSelectQA.board.getState().nodes.map(n => [n.id, n.position]));
      await action('智能排列'); await pause();
      await page.waitForFunction(before => JSON.stringify(window.multiSelectQA.board.getState().nodes.map(n => [n.id, n.position])) !== before, JSON.stringify(before));
      const after = await page.evaluate(() => window.multiSelectQA.board.getState().nodes.map(n => [n.id, n.position])); assert.notDeepEqual(after, before);
      await screenshot(theme + '-arrange-after');
      await page.evaluate(() => window.multiSelectQA.board.getState().undo());
      assert.deepEqual(await page.evaluate(() => window.multiSelectQA.board.getState().nodes.map(n => [n.id, n.position])), before);
    });
  }
  for (const [scenario, present, absent] of [
    ['images', ['批量编辑', '首尾帧连拍', '存入资产库'], ['反推提示词', '运行所选']],
    ['imagePrompt', ['反推提示词', '批量编辑'], ['首尾帧连拍', '运行所选']],
    ['texts', ['智能排列', '保存'], ['反推提示词', '批量编辑', '运行所选']],
    ['inputGen', ['运行所选'], ['反推提示词', '批量编辑']],
    ['textImage', ['运行所选', '反推提示词'], ['首尾帧连拍']],
    ['groupImage', ['解散组'], ['打包成组', '反推提示词']],
  ]) await check('组合菜单：' + scenario, async () => { await setup(scenario); const labels = await actionLabels(); for (const label of present) assert.ok(labels.includes(label), `${label} 应出现：${labels}`); for (const label of absent) assert.ok(!labels.includes(label), `${label} 不应出现：${labels}`); });
  await check('已有正文替换/追加卡片，模型替身写入并可撤销', async () => {
    await setup('imagePrompt'); await action('反推提示词'); const dialog = page.getByRole('dialog', { name: '反推提示词设置' });
    await dialog.getByRole('button', { name: '追加到末尾', exact: true }).click(); await dialog.getByRole('button', { name: '开始反推', exact: true }).click();
    await page.waitForFunction(() => window.multiSelectQA.board.getState().nodes.find(n => n.id === 'words')?.data.text.includes('哑光质感'));
    const text = await page.evaluate(() => window.multiSelectQA.board.getState().nodes.find(n => n.id === 'words').data.text);
    assert.match(text, /^柔和光线下的静物，保留原有构图。\n\n/); assert.equal(await page.evaluate(() => window.multiSelectQA.llmCalls.length), 1);
    await page.evaluate(() => window.multiSelectQA.board.getState().undo()); assert.equal(await page.evaluate(() => window.multiSelectQA.board.getState().nodes.find(n => n.id === 'words').data.text), '柔和光线下的静物，保留原有构图。');
  });
  await check('取消多选后恢复单选工具条', async () => {
    await setup('imagePrompt'); await page.evaluate(() => { const b = window.multiSelectQA.board; b.setState(s => ({ nodes: s.nodes.map(n => ({ ...n, selected: n.id === 'photo' })) })); }); await pause();
    assert.equal(await toolbar().count(), 0); assert.ok(await page.locator('[data-id="photo"] .mnode-toolbar').evaluate(element => { const style = getComputedStyle(element); return !element.hidden && style.visibility !== 'hidden'; }));
  });
  await check('多选拖动保持相对位置，工具条跟随，缺空间时翻到下方', async () => {
    await setup('imagePrompt');
    const before = await page.evaluate(() => window.multiSelectQA.board.getState().nodes.map(n => ({ id: n.id, ...n.position })));
    const barBefore = await toolbar().boundingBox(), box = await page.locator('[data-id="photo"] .img-main').boundingBox();
    await drag({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, { x: box.x + box.width / 2 + 24, y: box.y + box.height / 2 + 46 });
    const after = await page.evaluate(() => window.multiSelectQA.board.getState().nodes.map(n => ({ id: n.id, ...n.position })));
    const first = { x: after[0].x - before[0].x, y: after[0].y - before[0].y }, second = { x: after[1].x - before[1].x, y: after[1].y - before[1].y };
    assert.notDeepEqual(first, { x: 0, y: 0 }); assert.deepEqual(second, first); assert.notEqual((await toolbar().boundingBox()).y, barBefore.y);
    await page.evaluate(() => window.multiSelectQA.flow.setViewport({ x: 0, y: -235, zoom: 1 })); await pause();
    assert.equal(await toolbar().getAttribute('data-placement'), 'bottom'); await screenshot('toolbar-below-selection');
  });
  await check('默认智能排列快捷键与减少动效设置', async () => {
    await setup('arrange'); const before = await page.evaluate(() => window.multiSelectQA.board.getState().nodes.map(n => n.position));
    await page.keyboard.press('Control+Alt+a'); await pause();
    await page.waitForFunction(before => JSON.stringify(window.multiSelectQA.board.getState().nodes.map(n => n.position)) !== before, JSON.stringify(before));
    assert.notDeepEqual(await page.evaluate(() => window.multiSelectQA.board.getState().nodes.map(n => n.position)), before);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await page.locator('.react-flow__node').first().evaluate(element => { document.querySelector('.react-flow').classList.add('multi-arranging'); return getComputedStyle(element).transitionDuration; }), '0s');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  });
  await check('多选输出端口拖线、预览计数与一次撤销', async () => {
    await setup('connect'); const from = await handle('words', 'source'), to = await handle('gen', 'target');
    await drag(from, to, async () => { await page.getByText('连接 2 个节点', { exact: true }).waitFor(); await screenshot('connect-preview', true); });
    assert.deepEqual(await page.evaluate(() => window.multiSelectQA.board.getState().edges.map(e => [e.source, e.target])), [['words', 'gen'], ['photo', 'gen']]);
    await page.evaluate(() => window.multiSelectQA.board.getState().undo()); assert.equal(await page.evaluate(() => window.multiSelectQA.board.getState().edges.length), 0);
  });
  await check('多选输入反向拖线连接同一上游', async () => {
    await setup('reverseConnect'); await drag(await handle('gen', 'target'), await handle('photo', 'source'));
    assert.deepEqual(await page.evaluate(() => window.multiSelectQA.board.getState().edges.map(e => [e.source, e.target])), [['photo', 'gen'], ['photo', 'gen2']]);
  });
  await check('从未选中的节点起拖仍只连接一条边', async () => {
    await setup('connect');
    await page.evaluate(() => { const board = window.multiSelectQA.board; board.setState(state => ({ nodes: state.nodes.map(node => ({ ...node, selected: node.id !== 'words' })) })); });
    await drag(await handle('words', 'source'), await handle('gen', 'target'));
    assert.deepEqual(await page.evaluate(() => window.multiSelectQA.board.getState().edges.map(edge => [edge.source, edge.target])), [['words', 'gen']]);
  });
  await check('拖空白快速添加接全部所选，一次撤销新节点与边', async () => {
    await setup('connect'); await drag(await handle('words', 'source'), { x: 1110, y: 180 }); await page.locator('.add-menu').waitFor();
    await page.locator('.add-menu .am-item').filter({ has: page.getByText('生成图像', { exact: true }) }).click();
    await page.waitForFunction(() => window.multiSelectQA.board.getState().nodes.length === 4);
    const edges = await page.evaluate(() => window.multiSelectQA.board.getState().edges.map(e => [e.source, e.target])); assert.equal(edges.length, 2); assert.equal(edges[0][1], edges[1][1]);
    await page.evaluate(() => window.multiSelectQA.board.getState().undo()); assert.equal(await page.evaluate(() => window.multiSelectQA.board.getState().nodes.length), 3); assert.equal(await page.evaluate(() => window.multiSelectQA.board.getState().edges.length), 0);
  });
  await check('窄窗口助手打开：工具条在画布内、溢出进入更多', async () => {
    await page.setViewportSize({ width: 980, height: 820 }); await setup('imagePrompt'); await page.evaluate(() => window.multiSelectQA.ui.getState().setAgentOpen(true));
    await page.locator('.agent-panel').waitFor(); await page.evaluate(() => window.multiSelectQA.flow.setViewport({ x: -55, y: 30, zoom: .56 })); await pause();
    const more = toolbar().getByRole('button', { name: '更多多选操作', exact: true }); await more.waitFor();
    const a = await toolbar().boundingBox(), c = await page.locator('.react-flow').boundingBox(); assert.ok(a.x >= c.x && a.x + a.width <= c.x + c.width + 1, '工具条完整位于可见画布');
    assert.ok(await toolbar().evaluate(element => element.scrollWidth <= element.clientWidth), '工具条子按钮不得撑出容器');
    const last = await more.boundingBox(); assert.ok(last.x + last.width <= c.x + c.width + 1, '更多按钮不得盖住助手侧边');
    await screenshot('narrow-agent-toolbar'); await more.click(); assert.ok(await page.locator('.pop-layer .pop-item').count() > 0); await screenshot('narrow-agent-more');
    await page.keyboard.press('Escape'); await page.evaluate(() => window.multiSelectQA.ui.getState().setAgentOpen(false));
  });
  await check('页面无异常，未触达外部网络', async () => { assert.deepEqual(errors, []); assert.deepEqual(requests, []); });
} catch (error) { checks.push({ name: '夹具启动或测试调度', passed: false, error: error.stack }); console.error(error); await page.screenshot({ path: join(output, 'harness-failure.png') }).catch(() => {}); }
finally {
  const result = { passed: checks.every(check => check.passed), checks, screenshots: shots, errors, consoleErrors, blockedExternalRequests: requests, port };
  await writeFile(join(output, 'results.json'), JSON.stringify(result, null, 2)); console.log(JSON.stringify({ passed: result.passed, checks: checks.length, failures: checks.filter(check => !check.passed).map(check => check.name), screenshots: shots.length, errors }, null, 2));
  await browser.close(); await server.close(); if (!result.passed) process.exitCode = 1;
}
