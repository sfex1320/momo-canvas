// 真实运行卡片组件；复用已有隔离页面，只注入本任务的内存状态，不连接原生 MOMO。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from './qa/p13-integ-vite.mjs';
const require = createRequire(path.join(process.cwd(), 'package.json'));
const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-goalrun/ui');
const out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/goalrun/ui');
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(out, { recursive: true });
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
const port = Number(process.env.MOMO_QA_PORT ?? 2259), origin = 'http://127.0.0.1:' + port;
const server = await createServer({ root: process.cwd(), configFile: false, cacheDir: path.join(cache, 'vite'), optimizeDeps: { entries: ['scripts/qa/agent-p18-g2.html'] }, server: { host: '127.0.0.1', port, strictPort: true, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } }, esbuild: { jsx: 'automatic' } });
let browser; const errors = [], external = [], shots = [], colors = {};
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, args: ['--explicitly-allowed-ports=' + port], executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const page = await browser.newPage({ viewport: { width: 960, height: 1000 } });
  page.on('pageerror', error => errors.push(String(error)));
  await page.route('**/*', route => { const url = new URL(route.request().url()); if (url.origin !== origin) { external.push(url.origin); return route.abort(); } return route.continue(); });
  await page.goto(origin + '/scripts/qa/agent-p18-g2.html', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.g2QA?.run);
  const proof = await page.evaluate(async () => {
    const { useAgentRuns } = await import('/src/core/agentRuntime/store.ts');
    const { createAgentGoalState } = await import('/src/core/agentRuntime/goalPlan.ts');
    const { agentDerivedNodeOutputFingerprint, agentDerivedOutputChecks } = await import('/src/core/agentRuntime/derivedQuality.ts');
    const { readAgentGoalTaskOutput } = await import('/src/core/agentRuntime/goalReadOutput.ts');
    const run = structuredClone(window.g2QA.run), board = window.g2QA.useBoard;
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 849;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 849, 849); ctx.strokeStyle = '#111'; ctx.lineWidth = 8; ctx.strokeRect(170, 220, 509, 400); ctx.beginPath(); ctx.moveTo(170, 220); ctx.lineTo(425, 100); ctx.lineTo(679, 220); ctx.stroke();
    run.goal = '把当前线稿用免费本地放大到4K，只用本地放大，不要付费';
    run.status = 'waiting_approval'; run.summary = '原图与结果均为849×849，已保留文件，等待按4K重新处理。';
    run.goalSupervisor = createAgentGoalState(run.goal, 'offline::chat', 'offline-models', 1);
    Object.assign(run.goalSupervisor, { phase: 'waiting_user', manifestFrozen: true, round: 1, question: { id: 'retry', text: '放大结果仍与原图同尺寸，是否继续按4K免费本地放大？', options: ['继续免费放大到4K', '稍后处理'], requirementChange: false } });
    const data = { engine: 'local', factor: 1, status: 'done', result: canvas.toDataURL('image/png'), resultW: 849, resultH: 849, productionReady: true, qualityGate: 'passed' };
    const fingerprint = agentDerivedNodeOutputFingerprint(data), task = { id: 'upscale_4k', goal: '免费本地放大到4K', kind: 'enhanceLocal', data: { engine: 'local', factor: 1 }, nodeId: 'upscale-node', status: 'needs_review', dependsOn: [], inputs: [], inputSignature: 'source-signature', agent: 'production', skills: [], quality: [], outputFingerprint: fingerprint, outputAssetIds: ['output-849'], attempts: [{ id: 'image-attempt', status: 'done', signature: 'source-signature', outputFingerprint: fingerprint, assetIds: ['output-849'] }] };
    const checks = agentDerivedOutputChecks('enhanceLocal', data, { width: 849, height: 849, sourceWidth: 849, sourceHeight: 849 });
    task.attempts[0].derived = { schemaVersion: 1, runId: run.id, boardId: run.boardId, taskId: task.id, nodeId: task.nodeId, attemptId: 'image-attempt', kind: 'enhanceLocal', engine: 'local', costClass: 'free-local', inputSignature: 'source-signature', outputFingerprint: fingerprint, sourceTaskIds: [], inputNodeIds: [], checks, assets: [{ assetId: 'output-849', path: 'offline-849.png', kind: 'image', sha256: 'a'.repeat(64), width: 849, height: 849 }] };
    run.tasks = [task];
    const args = { taskId: task.id, attemptId: 'image-attempt', offset: 0, length: 8000 }, outcome = readAgentGoalTaskOutput(run, args, () => { throw Error('图片不能读成正文'); }, text => text);
    run.goalSupervisor.toolReceipts = [{ id: 'failed-read', round: 1, tool: 'goal.read_output', args, status: 'blocked', result: outcome, at: 2 }];
    run.goalSupervisor.receipts = [{ id: 'read-decision', round: 1, status: 'accepted', startedAt: 1, model: 'offline::chat', estimatedCost: 0, request: { system: '离线展示', user: '{}' }, responseText: JSON.stringify({ action: 'tool', tool: 'goal.read_output', args }) }];
    const nodes = [{ id: task.nodeId, type: 'enhanceLocal', position: { x: 0, y: 0 }, data }], current = board.getState();
    board.setState({ nodes, edges: [], boards: { ...current.boards, [run.boardId]: { ...current.boards[run.boardId], nodes, edges: [] } } });
    useAgentRuns.setState({ loaded: true, runs: [run], error: undefined });
    return { output: [849, 849], source: [849, 849], failedUpscale: checks.find(c => c.rule === 'derived-upscale'), reader: outcome, phase: run.goalSupervisor.phase };
  });
  await page.locator('.ag-run-details > summary').click();
  await page.getByText('未放大：输出与原图同尺寸', { exact: false }).first().waitFor();
  await page.locator('.ag-run-technical > summary').click();
  await page.getByText('该任务产物是图片，没有正文', { exact: false }).first().waitFor();
  assert.equal(proof.failedUpscale.passed, false); assert.equal(proof.reader.kind, 'blocked'); assert.equal(proof.phase, 'waiting_user');
  assert.equal(await page.getByRole('button', { name: '继续免费放大到4K', exact: true }).count(), 1);
  assert.equal(await page.getByText('原始停止原因：', { exact: false }).count(), 0);
  for (const theme of ['light', 'dark', 'black']) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); }, theme);
    colors[theme] = await page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.body).color]);
    const shot = theme + '.png'; await page.screenshot({ path: path.join(out, shot), fullPage: true, animations: 'disabled' }); shots.push(shot);
  }
  assert.equal(new Set(Object.values(colors).map(JSON.stringify)).size, 3);
  await page.setViewportSize({ width: 360, height: 900 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: path.join(out, 'narrow.png'), fullPage: true, animations: 'disabled' }); shots.push('narrow.png');
  assert.deepEqual(errors, []); assert.deepEqual(external, []);
  await fs.writeFile(path.join(out, 'summary.json'), JSON.stringify({ exitCode: 0, proof, shots, colors, errors, external, scope: '真实运行卡片和真实检查函数；只用内存画布与同源浏览器存储，不连接原生应用、不调用模型' }, null, 2));
  console.log('PASS 未放大原因、读取失败说明、继续入口、三主题及360px窗口');
} catch (error) {
  await fs.writeFile(path.join(out, 'failure.json'), JSON.stringify({ error: String(error.stack ?? error), errors, external }, null, 2)); throw error;
} finally { await browser?.close(); await server.close(); }
