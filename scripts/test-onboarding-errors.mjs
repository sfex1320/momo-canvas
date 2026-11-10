import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite'))('esbuild');
const qa = globalThis.__onboardingErrorsQA = { running: false };
const built = await build({
  stdin: { contents: "export {useUi} from './src/core/stores/uiStore.ts';", resolveDir: process.cwd() },
  bundle: true, platform: 'node', format: 'cjs', write: false,
  plugins: [{ name: '只隔离运行宿主与音效', setup(b) {
    b.onResolve({ filter: /(^|\/)(runControl|sound|settingsStore|jobCenter)$/ }, a => ({ path: a.path.split('/').at(-1), namespace: 'ports' }));
    b.onLoad({ filter: /.*/, namespace: 'ports' }, a => ({ contents: ({
      runControl: `export const useRunTasks={getState:()=>({tasks:{}}),subscribe:()=>()=>{}};export const configureRunTaskNotifications=host=>{globalThis.__onboardingErrorsQA.host=host;};export const isRunTaskError=()=>globalThis.__onboardingErrorsQA.running;export const markRunViewed=()=>{};export const runTaskLabel=x=>x;`,
      sound: 'export const notifyError=()=>{};',
      settingsStore: 'export const useSettings={getState:()=>({settings:{}})};',
      jobCenter: 'export const useJobCenter={getState:()=>({setPanelOpen:()=>{}})};',
    })[a.path] }));
  } }],
});
const module = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
const { useUi } = module.exports;
const rows = [];
async function test(name, run) {
  useUi.setState({ toasts: [], errlog: [], onboardingOpen: false, settingsOpen: true }); qa.running = false;
  try { await run(); rows.push({ name, passed: true }); console.log('通过：' + name); }
  catch (e) { rows.push({ name, passed: false, error: e.message }); console.error(e); }
}
await test('统一 toast 出口：保留原文，动作打开同一向导并关闭设置', () => {
  const message = 'Codex 会员生图需要 MOMO 桌面端';
  useUi.getState().toast(message, 'err');
  const notice = useUi.getState().toasts[0];
  assert.equal(notice.msg, message); assert.equal(notice.action.label, '打开新手引导');
  notice.action.run();
  assert.equal(useUi.getState().onboardingOpen, true); assert.equal(useUi.getState().settingsOpen, false);
});
await test('pushError 统一出口：原始错误被既有翻译命中时仍保留引导动作', () => {
  const original = 'Codex 启动失败：not found';
  useUi.getState().pushError('生成', original);
  const state = useUi.getState();
  assert.match(state.toasts[0].msg, /接口不存在（404）/);
  assert.equal(state.toasts[0].action.label, '打开新手引导');
  assert.ok(state.errlog[0].message.includes(original));
});
await test('多任务完成出口：配置错误不是第一项时仍提供引导，运行中通知不重复', () => {
  qa.running = true;
  useUi.getState().toast('未找到 Codex。请安装 Codex 桌面端或 CLI', 'err');
  assert.equal(useUi.getState().toasts.length, 0);
  const base = { status: 'failed', startedAt: 100, finishedAt: 200, viewed: false, kind: 'image', title: '生图' };
  qa.host.onComplete([{ ...base, id: 'first', error: '普通服务失败' }, { ...base, id: 'second', error: '请先在 Codex 使用 ChatGPT 会员登录' }]);
  assert.equal(useUi.getState().toasts.length, 1);
  const notice = useUi.getState().toasts[0];
  assert.equal(notice.action.label, '打开新手引导'); notice.action.run();
  assert.equal(useUi.getState().onboardingOpen, true);
});
await test('非配置错误：保留已有查看动作；额度失败不加新手引导', () => {
  const action = { label: '查看', run() {} };
  useUi.getState().toast('普通服务失败', 'err', action);
  assert.equal(useUi.getState().toasts[0].action, action);
  useUi.getState().toast('CODEX_IMAGE_NOT_DISPATCHED: Codex 会员额度已用完', 'err');
  assert.equal(useUi.getState().toasts[1].action, undefined);
});
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p18-w8/evidence');
await mkdir(evidence, { recursive: true });
await writeFile(join(evidence, 'errors.json'), JSON.stringify({ rows, exitCode: rows.some(r => !r.passed) ? 1 : 0 }, null, 2));
process.exitCode = rows.some(r => !r.passed) ? 1 : 0;
