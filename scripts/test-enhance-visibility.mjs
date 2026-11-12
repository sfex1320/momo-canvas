/** P15-U4：真实放大节点/参数面板/runner，离线桩代替 Tauri 与本地模型。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, join, relative, isAbsolute } from 'node:path';
import { createServer } from './qa/p13-integ-vite.mjs';
import {prepareVirtualVite,routeVirtualServer} from './qa/no-listen-server.mjs';

const root = process.cwd(), cache = resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p15-u4');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-enhance-visibility"), port = Number(process.env.MOMO_QA_PORT ?? 1610);
// 临时文件固定落在本测试的 G 盘缓存目录；端口默认 1610，回归调度可用 MOMO_QA_PORT 改。
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = cache;
await mkdir(cache, { recursive: true });
await mkdir(evidence, { recursive: true });
const require = createRequire(import.meta.url);
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const source = `import React from 'react';
import {createRoot} from 'react-dom/client';
import {ReactFlow,ReactFlowProvider} from '@xyflow/react';
import {EnhanceLocalNode} from '/src/modules/canvas/nodes/EnhanceLocalNode';
import {EnhanceConfigPanel} from '/src/modules/canvas/EditPanels';
import {runEnhanceLocal} from '/src/core/runner';
import {useBoard} from '/src/core/stores/boardStore';
import {useAssets} from '/src/core/stores/assetStore';
import {useSettings} from '/src/core/stores/settingsStore';
import '@xyflow/react/dist/style.css';
import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';
const q=window.enhanceQa=Object.assign(window.enhanceQa,{useBoard,useSettings,runEnhanceLocal,collected:[]});
useAssets.setState({loaded:false,collect:async x=>{q.collected.push(x);return {...x,id:'qa-asset'};}});
const image=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');const g=x.createLinearGradient(0,0,w,h);g.addColorStop(0,'#f2e8ce');g.addColorStop(1,'#d1bfa0');x.fillStyle=g;x.fillRect(0,0,w,h);x.fillStyle='#345354';x.fillRect(w*.12,h*.17,w*.22,h*.64);x.fillStyle='#243c3d';x.font='600 '+(w*.058)+'px sans-serif';x.fillText('MOMO',w*.4,h*.46);x.font=(w*.019)+'px sans-serif';x.fillText('本地放大 · 处理记录',w*.4,h*.58);return c.toDataURL('image/png');};
q.input=image(3000,1800);q.preview=image(3840,2304);
q.base={status:'idle',preset:'balanced',target:'4k',tileSize:0,detailStrength:0,contentMode:'auto',outputFormat:'png'};
// 先完成画布初始化，避免首轮任务账本加载覆盖注入节点。
await useBoard.getState().init();
q.setup=(patch={})=>{const nodes=[{id:'source',type:'image',position:{x:-500,y:0},data:{src:q.input,status:'done'}},{id:'enhance',type:'enhanceLocal',position:{x:0,y:0},selected:true,data:{...q.base,...patch}}];const edges=[{id:'input',source:'source',target:'enhance'}];useBoard.setState({activeId:'u4-qa',loaded:true,nodes,edges,boards:{'u4-qa':{meta:{id:'u4-qa',name:'隔离验收',createdAt:1,updatedAt:1},nodes,edges}}});};
q.data=()=>useBoard.getState().nodes.find(n=>n.id==='enhance').data;
q.patch=p=>useBoard.getState().updateData('enhance',p);
const nodeTypes={enhanceLocal:EnhanceLocalNode};
function View(){const nodes=useBoard(s=>s.nodes);return <ReactFlowProvider><div style={{position:'absolute',inset:0}}><ReactFlow nodes={nodes.filter(n=>n.id==='enhance')} nodeTypes={nodeTypes} defaultViewport={{x:80,y:100,zoom:1}} nodesDraggable={false} proOptions={{hideAttribution:true}}/><EnhanceConfigPanel/></div></ReactFlowProvider>;}
q.setup();createRoot(document.getElementById('root')).render(<View/>);q.ready=true;`;
await writeFile(join(cache, 'visibility.tsx'), source);
await writeFile(join(cache, 'index.html'), '<!doctype html><html data-theme="light"><head><meta charset="utf-8"><title>本地放大离线验收</title></head><body><div id="root"></div><script type="module" src="./visibility.tsx"></script></body></html>');
const plugin = { name: 'enhance-offline-models', enforce: 'pre', load(id) {
  if (id.replaceAll('\\', '/').endsWith('/src/core/localModelRegistry.ts')) return `export const LOCAL_MODELS=[];export const modelStatus=async()=>({downloaded:true});export const modelFilePath=async id=>'/qa/'+id;export const bundledModelPath=modelFilePath;export const resolveLocalModel=async id=>({path:'/qa/'+id,model:{scale:4,displayName:'离线主模型',license:'测试桩'}});`;
  if (id.replaceAll('\\', '/').endsWith('/src/core/sound.ts')) return 'export const notifyDone=()=>{};export const notifyError=()=>{};';
} };
const include = ['react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom', 'react-dom/client', 'zustand', 'zustand/shallow', 'zustand/react/shallow', 'nanoid', '@xyflow/react', 'ag-psd', 'jszip', 'pdf-lib', 'pdfjs-dist', 'opencc-js', '@tauri-apps/api/core', '@tauri-apps/api/path', '@tauri-apps/plugin-fs', '@tauri-apps/plugin-store', '@tauri-apps/plugin-http'];
const result = { checks: [], screenshots: [], port, ipc: '全部为桩；没有模型推理、AppData 读写或外网请求' };
const check = (name, fn) => { fn(); result.checks.push(name); console.log('通过：' + name); };
let server, browser;
try {
  server = await createServer({ configFile: false, root, cacheDir: join(cache, 'vite'), plugins: [plugin], esbuild: { jsx: 'automatic' }, optimizeDeps: { entries: [], noDiscovery: true, include }, logLevel: 'error', server: { host: '127.0.0.1', port, strictPort: true, open: false, hmr: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } } });
  if(process.argv.includes('--no-listen'))await prepareVirtualVite(server,port);
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  page.setDefaultTimeout(15000);
  const errors = [], blocked = [], consoleErrors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  await page.route('**/*', r => r.request().url().startsWith(`http://127.0.0.1:${port}/`) || /^(data:|blob:)/.test(r.request().url()) ? r.continue() : (blocked.push(r.request().url()), r.abort()));
  await page.addInitScript(() => {
    const q = window.enhanceQa = { calls: [], stores: 0 };
    // 任务账本关闭后会重开存储并校验写后读回；仅用页面内存按路径保留值。
    const stores = new Map(), storeValues = new Map();
    window.__TAURI_INTERNALS__ = { metadata: { currentWindow: { label: 'qa' }, currentWebview: { label: 'qa' } }, convertFileSrc: () => q.preview, transformCallback: () => 1, unregisterCallback: () => {}, invoke: async (cmd, args = {}) => {
      q.calls.push(cmd);
      if (cmd === 'enhance_upscale') { q.lastConfig = args.config; if (q.reject) throw Error('离线失败桩'); return { ...q.reply, outPath: q.preview }; }
      if (cmd === 'plugin:path|join') return args.paths.join('/');
      if (cmd === 'plugin:path|resolve_directory') return '/qa';
      if (cmd === 'plugin:fs|exists') return true;
      if (cmd === 'plugin:store|load') { const id = ++q.stores; stores.set(id, args.path); return id; }
      if (cmd === 'plugin:store|get') { const key = JSON.stringify([stores.get(args.rid), args.key]); return storeValues.has(key) ? [structuredClone(storeValues.get(key)), true] : [null, false]; }
      if (cmd === 'plugin:store|set') { storeValues.set(JSON.stringify([stores.get(args.rid), args.key]), structuredClone(args.value)); return null; }
      if (cmd === 'plugin:resources|close') { stores.delete(args.rid); return null; }
      if (cmd.startsWith('plugin:store|')) return cmd.endsWith('|entries') ? [] : null;
      throw Error('未预期 IPC：' + cmd);
    } };
  });
  if(process.argv.includes('--no-listen'))await routeVirtualServer(page,server.httpServer,port);
  await page.goto(`http://127.0.0.1:${port}/${relative(root, join(cache, 'index.html')).replaceAll('\\', '/')}`, { timeout: 120000 });
  try { await page.waitForFunction(() => window.enhanceQa?.ready); }
  catch (e) { throw Error(e.message + '; 页面异常：' + JSON.stringify({ errors, consoleErrors, blocked })); }
  await page.getByRole('button', { name: '增强', exact: true }).waitFor();
  const baseReply = { width: 3840, height: 2304, elapsedMs: 12400, tiles: 15, tileSizeUsed: 512, estimatedVramMb: 700, backend: 'directml', pipeline: '单主模型', quality: { contentType: 'poster', jpegScore: .5, edgeDensity: .15, hardEdgeRatio: .2, flatRatio: .65, noise: .1, blur: .1 }, fidelity: { sourceMaeBefore: .04, sourceMaeAfter: .02, correctedBlockRatio: .3, candidateRejectedRatio: .02, maxCorrection: .1, score: .94 }, analysisPath: null, vectorGuidePath: null, faceReport: null };
  const run = async (reply, patch = {}) => {
    await page.evaluate(({ reply, patch }) => { window.enhanceQa.setup(patch); window.enhanceQa.reply = reply; }, { reply, patch });
    await page.getByRole('button', { name: '增强', exact: true }).click();
    await page.waitForFunction(() => window.enhanceQa.data().status === 'done' || window.enhanceQa.data().status === 'error');
    const d = await page.evaluate(() => window.enhanceQa.data());
    assert.equal(d.status, 'done', JSON.stringify(d));
    return d;
  };
  const newReply = { ...baseReply, pipeline: '单主模型；保真后处理完成', modelInput: [3000, 1800], steps: ['去 JPEG 压缩', '原图全分辨率推理', '平坦区去纹理', '硬边防振铃', '平滑残差一致性校正', '面积平均缩小'], stageTimings: [{ stage: '去 JPEG 压缩', ms: 240 }, { stage: '主模型推理', ms: 10000 }, { stage: '平坦区去纹理', ms: 880 }], faceReport: '原貌保护：检测到 1 张人脸，已保护五官' };
  result.initialIdle = await page.evaluate(() => ({ summaryRows: document.querySelectorAll('.enh-report').length }));
  let d = await run(newReply, { preset: 'portrait' });
  check('新返回值写回短摘要、中文内容判断和完整详情', () => {
    assert.equal(d.report, '去纹理 · 防振铃 · 12.4 秒');
    assert.equal(d.detectedContentType, 'poster');
    for (const text of ['平坦区去纹理', '平滑残差一致性校正', '面积平均缩小', '3000×1800', '0.24 秒', '10.00 秒', '去 JPEG：已执行', '已保护五官', 'directml', '保真 94']) assert.ok(d.reportDetail.includes(text), text + ' 未出现在详情');
  });
  await page.locator('.enh-report').waitFor();
  assert.equal(await page.locator('.enh-report').textContent(), d.report);
  assert.equal(await page.locator('.enh-report').getAttribute('title'), d.reportDetail);
  assert.ok((await page.locator('.enh-fidelity').textContent()).includes('94'));
  await page.waitForFunction(() => document.querySelector('.res-badge')?.textContent === '3840×2304');
  await page.getByRole('button', { name: '高级', exact: true }).click();
  const content = () => page.locator('.gp-scope').getByRole('button', { name: /自动 · 判断为海报/ });
  await content().waitFor();
  await content().click();
  await page.getByRole('button', { name: /^照片/ }).click();
  assert.equal(await page.evaluate(() => window.enhanceQa.data().contentMode), 'photo');
  await page.locator('.gp-scope').getByRole('button', { name: /^照片/ }).click();
  await page.getByRole('button', { name: /自动 · 判断为海报.*识别/ }).click();
  assert.equal(await page.evaluate(() => window.enhanceQa.data().contentMode), 'auto');
  check('自动判断显示在可直接切换的内容选项中', () => {});
  await page.keyboard.press('Escape');
  const oldPipeline = '单主模型；模型输入为原图 3000×1800；整数 4× 完成硬边/人脸防振铃钳制、平坦区去纹理、平滑残差一致性校正；最终 12000×7200→3840×2304（面积平均缩小）';
  d = await run({ ...baseReply, pipeline: oldPipeline });
  check('旧返回值从 pipeline 提取步骤和模型输入，不虚报去 JPEG 或分步计时', () => {
    assert.equal(d.report, '去纹理 · 防振铃 · 12.4 秒');
    assert.equal(d.detectedContentType, 'poster');
    for (const text of ['3000×1800', '平滑残差一致性校正', '未提供分步耗时', '旧引擎未报告执行状态']) assert.ok(d.reportDetail.includes(text), text);
    assert.ok(!d.reportDetail.includes('去 JPEG：已执行'));
  });
  await page.getByRole('button', { name: '高级', exact: true }).click();
  await content().waitFor();
  await page.keyboard.press('Escape');
  d = await run({ ...baseReply, steps: [], stageTimings: [], quality: null, modelInput: undefined, pipeline: '目标≤原图，仅面积平均缩放(未跑超分)', fidelity: null, elapsedMs: 120 }, { dejpeg: 'on', detectedContentType: 'poster' });
  check('仅缩放不虚报模型和自动处理，清除上次内容判断', () => {
    assert.equal(d.detectedContentType, undefined);
    assert.ok(d.report.includes('缩放'));
    assert.ok(!/去纹理|防振铃/.test(d.report));
    assert.ok(d.reportDetail.includes('未运行模型'));
    assert.ok(d.reportDetail.includes('未执行'));
  });
  d = await run({ ...baseReply, pipeline: oldPipeline, steps: ['主模型推理'], stageTimings: [{ stage: '主模型推理', ms: 10000 }], quality: { ...baseReply.quality, contentType: 'photo' } }, { dejpeg: 'off', contentMode: 'illustration' });
  check('新步骤为实际真源、关闭去 JPEG 可见、手动内容选择保留', () => {
    assert.ok(!/去纹理|防振铃/.test(d.report));
    assert.ok(d.reportDetail.includes('去 JPEG：未执行（已关闭）'));
    assert.equal(d.contentMode, 'illustration');
    assert.equal(d.detectedContentType, 'photo');
  });
  d = await run({ ...baseReply, pipeline: '单模型直放大（细节模型超时，已回退）', steps: ['平坦区去纹理', '硬边防振铃', '去 JPEG 失败，已跳过'], stageTimings: [{ stage: '主模型推理', ms: 10000 }], quality: { ...baseReply.quality, contentType: 'illustration' } });
  check('回退可见且失败的去 JPEG 不记为已执行', () => {
    assert.ok(d.report.startsWith('已回退'));
    assert.ok(d.reportDetail.includes('细节模型超时'));
    assert.ok(d.reportDetail.includes('去 JPEG 失败，已跳过'));
    assert.ok(!d.reportDetail.includes('去 JPEG：已执行'));
  });
  await page.getByRole('button', { name: '高级', exact: true }).click();
  await page.locator('.gp-scope').getByRole('button', { name: '自动 · 判断为插画', exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.enhanceQa.reject = true; });
  await page.getByRole('button', { name: '增强', exact: true }).click();
  await page.waitForFunction(() => window.enhanceQa.data().status === 'error');
  const failed = await page.evaluate(() => window.enhanceQa.data());
  check('重新运行失败后不沿用上次判断或处理报告', () => {
    assert.equal(failed.detectedContentType, undefined);
    assert.equal(failed.reportDetail, undefined);
    assert.equal(failed.report, undefined);
  });
  await page.evaluate(() => { window.enhanceQa.reject = false; });
  await page.evaluate(() => window.enhanceQa.setup({ status: 'done', result: window.enhanceQa.preview, reportDetail: '旧稿完整报告' }));
  await page.getByRole('button', { name: '高级', exact: true }).click();
  assert.equal(await page.locator('.gp-scope').getByRole('button', { name: '自动', exact: true }).count(), 2);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.enhanceQa.setup({ status: 'idle' }));
  await page.locator('.gen-empty').waitFor();
  check('没有新增字段的已完成/未运行旧节点可打开', () => {});
  d = await run(newReply, { preset: 'portrait' });
  await page.getByRole('button', { name: '高级', exact: true }).click();
  for (const theme of ['light', 'dark', 'black']) {
    await page.evaluate(t => { document.documentElement.dataset.theme = t; }, theme);
    await page.mouse.move(0, 0);
    await page.screenshot({ path: join(evidence, `enhance-${theme}.png`), animations: 'disabled' });
    result.screenshots.push(`enhance-${theme}.png`);
  }
  await page.setViewportSize({ width: 760, height: 780 });
  await page.screenshot({ path: join(evidence, 'enhance-narrow.png'), animations: 'disabled' });
  result.screenshots.push('enhance-narrow.png');
  const layout = await page.locator('.gp-scope').evaluate(el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, bottom: r.bottom, width: r.width, scroll: el.scrollWidth, client: el.clientWidth, viewport: innerWidth }; });
  result.narrow = layout;
  check('三主题和窄窗口：浮层不溢出且摘要保持单行', () => {
    assert.ok(layout.left >= 0 && layout.right <= layout.viewport && layout.scroll <= layout.client + 1, JSON.stringify(layout));
  });
  const reportBox = await page.locator('.enh-report').evaluate(el => ({ h: el.clientHeight, line: parseFloat(getComputedStyle(el).lineHeight), padding: parseFloat(getComputedStyle(el).paddingTop) + parseFloat(getComputedStyle(el).paddingBottom), whiteSpace: getComputedStyle(el).whiteSpace, scroll: el.scrollWidth, client: el.clientWidth }));
  assert.ok(reportBox.scroll <= reportBox.client + 1, JSON.stringify(reportBox));
  assert.equal(reportBox.whiteSpace, 'nowrap');
  assert.ok(reportBox.h <= reportBox.line + reportBox.padding + 1, JSON.stringify(reportBox));
  await page.keyboard.press('Escape');
  await page.screenshot({ path: join(evidence, 'enhance-narrow-result.png'), animations: 'disabled' });
  result.screenshots.push('enhance-narrow-result.png');
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.getByRole('button', { name: '质量档位说明', exact: true }).click();
  await page.getByRole('tooltip').waitFor();
  await page.screenshot({ path: join(evidence, 'enhance-preset-help.png'), animations: 'disabled' });
  result.screenshots.push('enhance-preset-help.png');
  check('档位 InfoTip 可用、无运行时异常和外网请求', () => { assert.deepEqual(errors, []); assert.deepEqual(blocked, []); assert.deepEqual(consoleErrors, []); });
  result.after = { report: d.report, detectedContentType: d.detectedContentType, reportDetail: d.reportDetail };
  result.exitCode = 0;
} catch (e) {
  result.failure = e.stack;
  result.exitCode = 1;
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await server?.close();
  result.sourceHashes = {};
  for (const path of ['src/core/runner.ts', 'src/core/types.ts', 'src/modules/canvas/EditPanels.tsx', 'src/modules/canvas/nodes/EnhanceLocalNode.tsx', 'src/modules/canvas/canvas.css', 'docs/使用说明/MOMO超清增强-使用说明.md', 'scripts/test-enhance-visibility.mjs']) result.sourceHashes[path] = createHash('sha256').update(await readFile(path)).digest('hex');
  result.environment = { node: process.version, TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR };
  result.finishedAt = new Date().toISOString();
  await writeFile(join(evidence, 'visibility-summary.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ exitCode: result.exitCode, checks: result.checks.length, screenshots: result.screenshots }));
}
