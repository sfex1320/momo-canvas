// 真实画布方法与真实标题栏组件；只隔离持久化介质和任务迁移端口，零模型调用。
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { createServer } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-ledger/ui');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/ledger/ui');
for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = cache;
await mkdir(cache, { recursive: true }); await mkdir(evidence, { recursive: true });
const boardSource = (await readFile(join(root, 'src/core/stores/boardStore.ts'), 'utf8')).replaceAll('\r\n', '\n');
const titleSource = await readFile(join(root, 'src/modules/shell/Titlebar.tsx'), 'utf8');
const feedSource = await readFile(join(root, 'src/modules/agent/AgentRunFeed.tsx'), 'utf8');
const feedAst = ts.createSourceFile('AgentRunFeed.tsx', feedSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const feedComponent = name => { const node = feedAst.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name); assert.ok(node, name + '真实组件必须存在'); return node.getText(feedAst).replace(/^export /, '').replaceAll('import(\"../../core/agentRuntime/designDelivery\")','import(\"/src/core/agentRuntime/designDelivery.ts\")'); };
// 详细记录已拆为真实组件，原 Feed 不再有内联状态/要求常量。
const feedConstants = '';
const boardStart = boardSource.indexOf('    archiveBoard: (id, options) =>'), boardEnd = boardSource.indexOf('\n  };\n});', boardStart);
assert.ok(boardStart >= 0 && boardEnd > boardStart, '真实画布生命周期方法边界必须存在');
const methods = boardSource.slice(boardStart, boardEnd);
const ast = ts.createSourceFile('Titlebar.tsx', titleSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const component = name => {
  const node = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(node, name + ' 真实组件必须存在'); return node.getText(ast).replace(/^export /, '');
};
const record = id => ({ meta: { id, name: '画布 ' + id, updatedAt: 1700000000000 }, nodes: [], edges: [] });
const initial = () => ({ loaded: true, activeId: 'live', order: ['live', 'other'], boards: { live: record('live'), other: record('other') }, archived: { closed: record('closed') }, nodes: [{ id: 'latest', data: { text: '未丢失的原文' } }], edges: [] });
const hostSource = `function host(ports) {
  let state = ports.initial, protectMode = ports.protected ?? false, queue = Promise.resolve();
  const get = () => state, set = patch => { state = { ...state, ...patch }; };
  const changeBoardLifecycle = work => { const p = queue.catch(() => {}).then(work); queue = p; return p; };
  const { inspectBoardAgentRuns, archiveBoardAgentRuns, restoreBoardAgentRuns, flushBoards } = ports;
  const boardHistories = new Map(), switchHistory = () => {}, makeBoard = () => ({ meta: { id: 'new', name: '画布 1', updatedAt: 1 }, nodes: [], edges: [] });
  const sanitizeNodes = nodes => ({ nodes }), sanitizeEdges = edges => edges, repairPlanarLinks = (nodes, edges) => ({ nodes, edges });
  Object.assign(state, { switchBoard(id) { set({ activeId: id, nodes: get().boards[id].nodes, edges: get().boards[id].edges }); }, ...{${methods}} });
  return { get, set, protect: value => { protectMode = value; } };
}`;
const host = new Function(ts.transpileModule(hostSource + ';return host;', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText)();
const checks = [], layouts = [], browserErrors = [];
async function check(name, run) {
  try { await run(); checks.push({ name, passed: true }); console.log('通过：' + name); }
  catch (e) { checks.push({ name, passed: false, error: String(e.stack ?? e) }); console.error('失败：' + name, e); }
}
function fixture(options = {}) {
  const events = []; let writes = 0, archives = 0, restores = 0, failSave = options.failSave, failArchive = options.failArchive;
  const api = host({ initial: initial(), protected: options.protected,
    inspectBoardAgentRuns: async id => { events.push('inspect:' + id); return { count: 3, unfinished: options.unfinished ?? false }; },
    archiveBoardAgentRuns: async (id, deleted = false) => { archives++; events.push(`archive:${id}:${deleted}`); if (failArchive) { failArchive = false; throw Error('任务整理失败'); } },
    restoreBoardAgentRuns: async id => { restores++; events.push('restore:' + id); },
    flushBoards: async () => { writes++; events.push('saved:' + api.get().order.join(',')); if (failSave) { failSave = false; throw Error('画布保存失败'); } },
  });
  return { ...api, events, get writes() { return writes; }, get archives() { return archives; }, get restores() { return restores; } };
}

await check('未结束任务未经确认：所有画布入口返回false，零状态变化、零保存、零迁移', async () => {
  const h = fixture({ unfinished: true }), before = JSON.stringify(h.get());
  assert.equal(await h.get().archiveBoard('live'), false);
  assert.equal(JSON.stringify(h.get()), before); assert.equal(h.writes, 0); assert.equal(h.archives, 0);
});
await check('确认关闭先保存画布再移出记录，当前节点原文与未知字段原样进入历史', async () => {
  const h = fixture({ unfinished: true }), nodes = structuredClone(h.get().nodes);
  assert.equal(await h.get().archiveBoard('live', { confirmed: true }), true);
  assert.equal(h.get().activeId, 'other'); assert.ok(!h.get().boards.live); assert.deepEqual(h.get().archived.live.nodes, nodes);
  assert.deepEqual(h.events, ['inspect:live', 'saved:other', 'archive:live:false']);
});
await check('无未结束任务可直接关闭；最后一张关闭后保留新空白画布', async () => {
  const h = fixture(); await h.get().archiveBoard('live'); await h.get().archiveBoard('other');
  assert.deepEqual(h.get().order, ['new']); assert.equal(h.get().activeId, 'new'); assert.ok(h.get().archived.live && h.get().archived.other);
});
await check('画布保存失败不开始迁移；原关闭操作可在已关闭状态重试', async () => {
  const h = fixture({ failSave: true }); await assert.rejects(h.get().archiveBoard('live'), /画布保存失败/);
  assert.equal(h.archives, 0); await h.get().archiveBoard('live'); assert.equal(h.archives, 1); assert.equal(h.writes, 2);
});
await check('记录整理失败保留已保存的画布归属，并允许重试原关闭操作', async () => {
  const h = fixture({ failArchive: true }); await assert.rejects(h.get().archiveBoard('live'), /任务整理失败/);
  const saved = JSON.stringify(h.get().archived.live); await h.get().archiveBoard('live');
  assert.equal(JSON.stringify(h.get().archived.live), saved); assert.equal(h.archives, 2);
});
await check('恢复先保存打开列表再恢复任务；已打开画布可重试记录恢复', async () => {
  const h = fixture(); await h.get().restoreBoard('closed');
  assert.ok(h.get().boards.closed && !h.get().archived.closed); assert.equal(h.get().activeId, 'closed');
  assert.deepEqual(h.events, ['saved:live,other,closed', 'restore:closed']);
  await h.get().restoreBoard('closed'); assert.equal(h.restores, 2); assert.equal(h.get().order.filter(id => id === 'closed').length, 1);
});
await check('彻底删除只去掉历史画布，任务迁移端口收到deleted标记；打开画布仍拒绝删除', async () => {
  const h = fixture(); await h.get().purgeBoard('live'); await h.get().purgeBoard('other');
  assert.equal(h.writes, 0); assert.equal(h.archives, 0);
  await h.get().purgeBoard('closed'); assert.ok(!h.get().archived.closed);
  assert.deepEqual(h.events, ['saved:live,other', 'archive:closed:true']);
  await h.get().purgeBoard('closed'); assert.equal(h.archives, 2, '删除中断后的已删除画布可以重试标记');
});
await check('保护模式拒绝关闭、恢复和删除，零任务读取/保存/迁移', async () => {
  const h = fixture({ protected: true });
  await assert.rejects(h.get().archiveBoard('live'), /保护模式/); await assert.rejects(h.get().restoreBoard('closed'), /保护模式/); await assert.rejects(h.get().purgeBoard('closed'), /保护模式/);
  assert.deepEqual(h.events, []);
});
await check('并发关闭与恢复串行处理，不产生交错的归属快照', async () => {
  const h = fixture(); await Promise.all([h.get().archiveBoard('live'), h.get().restoreBoard('live')]);
  assert.deepEqual(h.events, ['inspect:live', 'saved:other', 'archive:live:false', 'saved:other,live', 'restore:live']);
  assert.equal(h.get().activeId, 'live'); assert.ok(!h.get().archived.live);
});

let browser, server;
if (!process.argv.includes('--unit-only')) {
  await check('真实关闭提示、取消/确认/恢复、任务统计、失败重试与三主题窄窗口', async () => {
    const require = createRequire(import.meta.url);
    const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
    const port = Number(process.env.MOMO_QA_PORT ?? 1960); assert.ok(Number.isInteger(port) && port > 0 && port <= 65535, 'QA端口必须是合法端口');
    const fixtureCode = `import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';import {create} from 'zustand';
import {IcTrash,IcHistory,IcPlus,IcClose,IcLoading,IcCheck,IcChevronD,IcFlow} from '/src/ui/icons.tsx';
import {PopLayer} from '/src/ui/PopSelect.tsx';
import {AgentRunDetails,AgentPlanningWait} from '/src/modules/agent/AgentRunDetails.tsx';
import {agentRunCompletionText,agentResultReviewLabel} from '/src/modules/agent/agentRunDetailModel.ts';
const isAgentGoalSupervisionRunning=()=>false;
import {deriveAgentRunPresentation,selectAgentRunResultNodes} from '/src/modules/agent/agentRunPresentation.ts';
import {agentPlainText,agentRunUserStatus,agentStopMessage} from '/src/core/agentRuntime/agentUserStatus.ts';
import {agentQualityReportText} from '/src/core/agentRuntime/qualityReportText.ts';
import {agentCallLimitPending,agentCallLimitSourceLabel} from '/src/core/agentRuntime/callLimits.ts';
import {agentPlanningRetrySource,agentPlanningRetryBudgetReason} from '/src/core/agentRuntime/planningPolicy.ts';
import {AgentRunPlan} from '/src/modules/agent/AgentRunPlan.tsx';
import '/src/modules/agent/autonomous.css';
import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/shell/shell.css';
const record=${record.toString()};const initial=${initial.toString()};
const events=[],toasts=[];let unfinished=true,failArchive=false,protectMode=false,queue=Promise.resolve();
const changeBoardLifecycle=work=>{const p=queue.catch(()=>{}).then(work);queue=p;return p;};
const errMsg=e=>e.message??String(e),useUi={getState:()=>({toast:(msg,type,action)=>toasts.push({msg,type,action})})},toast=(msg,type)=>useUi.getState().toast(msg,type);
const useAgentRunArchives=create(()=>({counts:{closed:3},runBoards:{'closed-run':'closed'}}));
const originalRun={schemaVersion:1,id:'closed-run',boardId:'closed',goal:'恢复后的原任务',mode:'autonomous',status:'succeeded',revision:7,summary:'关闭前的任务内容仍在',assumptions:[],questions:[],contextSignatures:{},tasks:[],limits:{maxCalls:24,maxCost:0,maxRetries:1,maxParallel:1,perModelParallel:1,timeoutMs:3600000,allowUnknownCost:false},events:[],createdAt:1,updatedAt:2};
const useAgentRuns=create(()=>({runs:[],loaded:true})),useAgent=create(()=>({conversationId:'conv',running:false}));
let feedLoads=0;const loadAgentRuns=async()=>{feedLoads++;},getAgentRun=id=>useAgentRuns.getState().runs.find(r=>r.id===id);
const safeAgentText=v=>String(v),useReactFlow=()=>({fitView:()=>{}}),useBoardContentNodes=store=>store(s=>s.nodes);
const hasPendingAgentAssetReplacement=()=>false,hasPendingAgentInputRebind=()=>false,hasPendingAgentSeedUpdate=()=>false,hasPendingAgentImageSizeUpdate=()=>false,hasPendingAgentVideoDurationUpdate=()=>false,hasPendingAgentGroupInput=()=>false,agentGoalHasPendingReceipt=()=>false,agentDesignDeliveryPending=()=>false;
const inspectBoardAgentRuns=async id=>({count:3,unfinished:id==='live'&&unfinished});
const archiveBoardAgentRuns=async(id,deleted=false)=>{events.push('archive:'+id+':'+deleted);if(failArchive){failArchive=false;throw Error('测试存储不可用');}if(!deleted)useAgentRunArchives.setState(s=>({counts:{...s.counts,[id]:3}}));};
const restoreBoardAgentRuns=async id=>{events.push('restore:'+id);const counts={...useAgentRunArchives.getState().counts};delete counts[id];const runBoards={...useAgentRunArchives.getState().runBoards};for(const key of Object.keys(runBoards))if(runBoards[key]===id)delete runBoards[key];if(id==='closed')useAgentRuns.setState({runs:[originalRun]});useAgentRunArchives.setState({counts,runBoards});};
const flushBoards=async()=>{events.push('saved:'+useBoard.getState().order.join(','));};
const boardHistories=new Map(),switchHistory=()=>{},makeBoard=()=>record('new'),sanitizeNodes=nodes=>({nodes}),sanitizeEdges=edges=>edges,repairPlanarLinks=(nodes,edges)=>({nodes,edges});
const useBoard=create((set,get)=>({...initial(),init:async()=>{},newBoard:()=>{},renameBoard:(id,name)=>set(s=>({boards:{...s.boards,[id]:{...s.boards[id],meta:{...s.boards[id].meta,name}}}})),switchBoard:id=>set({activeId:id,nodes:get().boards[id].nodes,edges:get().boards[id].edges}),${methods}}));
${component('BoardHistoryPop')}
${component('BoardTabs')}
${feedConstants}
${['agentRunFeedBlockReason','boardBlock','costDecisionPending','agentRunFeedNeedsCostConsent','RunMessage','AgentRunFeed'].map(feedComponent).join('\n')}
window.ledgerUI={board:useBoard,archives:useAgentRunArchives,runs:useAgentRuns,getFeedLoads:()=>feedLoads,events,toasts,setFailure:()=>{failArchive=true;},reset:()=>{useBoard.setState(initial());useAgentRunArchives.setState({counts:{closed:3},runBoards:{'closed-run':'closed'}});useAgentRuns.setState({runs:[]});events.length=0;toasts.length=0;unfinished=true;}};
createRoot(document.getElementById('root')).render(<><div className="titlebar"><BoardTabs/></div><main style={{padding:24,color:'var(--text-2)'}}>画布任务记录管理 · 隔离组件验收</main><div style={{position:'fixed',top:330,left:24,right:24}}><AgentRunFeed runId="closed-run"/></div></>);
`;
    const origin = 'http://127.0.0.1:' + port;
    server = await createServer({ configFile: false, root, cacheDir: join(cache, 'vite'), logLevel: 'error', esbuild: { jsx: 'automatic' },
      optimizeDeps: { entries: [] }, server: { host: '127.0.0.1', port, strictPort: true, hmr: false, open: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } },
      plugins: [{ name: 'ledger-real-titlebar-fixture', resolveId(id) { if (id === '/__ledger_fixture.tsx') return '\0ledger-fixture.tsx'; }, load(id) { if (id === '\0ledger-fixture.tsx') return ts.transpileModule(fixtureCode, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText; }, configureServer(vite) { vite.middlewares.use('/__ledger_ui', (_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><html data-theme="light"><meta charset="utf-8"><div id="root"></div><script type="module" src="/__ledger_fixture.tsx"></script></html>'); }); } }],
    });
    await server.listen(); browser = await chromium.launch({ headless: true, downloadsPath: join(cache, 'downloads') });
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await context.newPage(); page.on('pageerror', e => browserErrors.push(e.message)); page.setDefaultTimeout(15000);
    await page.goto(origin + '/__ledger_ui', { timeout: 120000 }); await page.waitForFunction(() => window.ledgerUI);
    assert.equal(await page.getByText('该任务所在画布已关闭，恢复画布后可查看', { exact: true }).count(), 1);
    assert.equal(await page.locator('[data-agent-run-id=\"closed-run\"]').count(), 0);
    const feedLoadCount = await page.evaluate(() => window.ledgerUI.getFeedLoads());
    const closeLive = () => page.locator('.btab').filter({ hasText: '画布 live' }).getByRole('button');
    const prompt = () => page.getByRole('alertdialog', { name: '确认关闭画布' });
    await closeLive().click(); await prompt().waitFor();
    assert.match(await prompt().innerText(), /该画布还有未结束的任务/); assert.match(await prompt().innerText(), /任务记录会一起收起，恢复画布即可找回/);
    for (const theme of ['light', 'dark', 'black']) {
      await page.evaluate(t => document.documentElement.dataset.theme = t, theme);
      await page.screenshot({ path: join(evidence, 'close-' + theme + '.png'), animations: 'disabled' });
    }
    await page.setViewportSize({ width: 390, height: 760 }); await page.screenshot({ path: join(evidence, 'close-narrow.png'), animations: 'disabled' });
    let b = await prompt().boundingBox(); assert.ok(b.x >= 0 && b.x + b.width <= 391);
    await prompt().getByRole('button', { name: '取消', exact: true }).click(); assert.ok(await page.evaluate(() => !!window.ledgerUI.board.getState().boards.live));
    assert.equal(await page.evaluate(() => window.ledgerUI.events.length), 0);
    assert.equal(await page.evaluate(() => window.ledgerUI.board.getState().archiveBoard('live')), false);
    await closeLive().click(); await prompt().getByRole('button', { name: '确认关闭', exact: true }).click();
    await page.waitForFunction(() => window.ledgerUI.archives.getState().counts.live === 3);
    assert.deepEqual(await page.evaluate(() => window.ledgerUI.events), ['saved:other', 'archive:live:false']);
    await page.getByRole('button', { name: /^画布历史（/ }).click();
    await page.getByText('含 3 个 Agent 任务记录（已移出内存）', { exact: true }).first().waitFor();
    for (const theme of ['light', 'dark', 'black']) {
      await page.setViewportSize({ width: 1280, height: 720 }); await page.evaluate(t => document.documentElement.dataset.theme = t, theme);
      const geometry = await page.locator('.board-pop.bhist').evaluate(el => ({ left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right, overflow: el.scrollWidth - el.clientWidth }));
      layouts.push({ theme, width: 1280, ...geometry }); assert.ok(geometry.left >= 0 && geometry.right <= 1281 && geometry.overflow <= 1);
      await page.screenshot({ path: join(evidence, 'history-' + theme + '.png'), animations: 'disabled' });
    }
    await page.setViewportSize({ width: 390, height: 760 });
    const geometry = await page.locator('.board-pop.bhist').evaluate(el => ({ left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right, overflow: el.scrollWidth - el.clientWidth }));
    layouts.push({ theme: 'black', width: 390, ...geometry }); assert.ok(geometry.left >= 0 && geometry.right <= 391 && geometry.overflow <= 1);
    await page.screenshot({ path: join(evidence, 'history-narrow.png'), animations: 'disabled' });
    await page.locator('.bcard').filter({ has: page.locator('b', { hasText: '画布 live' }) }).click();
    await page.waitForFunction(() => window.ledgerUI.board.getState().activeId === 'live' && window.ledgerUI.archives.getState().counts.live === undefined);
    await closeLive().click(); await page.evaluate(() => window.ledgerUI.setFailure()); await prompt().getByRole('button', { name: '确认关闭', exact: true }).click();
    await page.waitForFunction(() => window.ledgerUI.toasts.some(t => t.type === 'err'));
    const errorText = await page.evaluate(() => window.ledgerUI.toasts.findLast(t => t.type === 'err').msg); assert.match(errorText, /未能完整收起/);
    await page.evaluate(() => window.ledgerUI.toasts.findLast(t => t.type === 'err').action.run());
    await page.waitForFunction(() => window.ledgerUI.archives.getState().counts.live === 3);
    await page.evaluate(() => window.ledgerUI.board.getState().restoreBoard('closed'));
    await page.locator('[data-agent-run-id=\"closed-run\"]').waitFor();
    assert.equal(await page.getByText('该任务所在画布已关闭，恢复画布后可查看', { exact: true }).count(), 0);
    assert.match(await page.locator('[data-agent-run-id=\"closed-run\"]').innerText(), /恢复后的原任务/);
    // P19 将原始任务摘要收进详细记录；显式展开后仍核对原文，不替换保全断言。
    const details = page.locator('[data-agent-run-id="closed-run"] .ag-run-details');
    assert.equal(await details.getAttribute('open'), null);
    await details.locator(':scope > summary').click();
    assert.equal(await details.getAttribute('open'), '');
    assert.doesNotMatch(await details.innerText(), /关闭前的任务内容仍在/, '原摘要归入技术层，普通层不平铺历史说明');
    await details.locator('.ag-run-technical > summary').click();
    assert.match(await details.locator('pre.ag-run-technical-text').innerText(), /关闭前的任务内容仍在/, '技术全文仍逐字保留原摘要');
    assert.match(await page.locator('[data-agent-run-id=\"closed-run\"]').innerText(), /关闭前的任务内容仍在/);
    assert.equal(await page.evaluate(() => window.ledgerUI.getFeedLoads()), feedLoadCount, '只读索引变化和恢复不得重载整个冷存储');
    await page.screenshot({ path: join(evidence, 'restored-task-card.png'), animations: 'disabled' });
    assert.deepEqual(browserErrors, []);
  });
}
if (browser) await browser.close(); if (server) await server.close();
const result = { status: checks.every(row => row.passed) ? 'PASS' : 'FAIL', passed: checks.filter(row => row.passed).length, failed: checks.filter(row => !row.passed).length, checks, layouts, browserErrors, modelCalls: 0, boundary: '真实画布生命周期方法/标题栏组件；持久化与任务迁移端口隔离，非原生GUI' };
await writeFile(join(evidence, 'results.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result)); if (result.failed) process.exitCode = 1;
