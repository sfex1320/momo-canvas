/** 真实界面状态：两种侧栏互斥，关闭当前侧栏不重开另一栏。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const out = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk2-c/workspace-state');
await mkdir(out, { recursive: true });
const bundle = await build({ entryPoints: ['src/core/stores/uiStore.ts'], bundle: true, write: false, platform: 'node', format: 'cjs', logLevel: 'silent' });
const module = { exports: {} };
new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, require);
const { useUi } = module.exports, checks = [];
const check = (name, fn) => { fn(); checks.push(name); console.log('PASS ' + name); };
check('打开助手收起生成记录', () => {
  useUi.getState().setGalleryOpen(true); useUi.getState().setAgentOpen(true);
  assert.equal(useUi.getState().agentOpen, true); assert.equal(useUi.getState().galleryOpen, false);
});
check('关闭助手不重开生成记录', () => {
  useUi.getState().setAgentOpen(false);
  assert.equal(useUi.getState().agentOpen, false); assert.equal(useUi.getState().galleryOpen, false);
});
check('打开生成记录收起助手', () => {
  useUi.getState().setAgentOpen(true); useUi.getState().setGalleryOpen(true);
  assert.equal(useUi.getState().agentOpen, false); assert.equal(useUi.getState().galleryOpen, true);
});
check('关闭生成记录不重开助手', () => {
  useUi.getState().setGalleryOpen(false);
  assert.equal(useUi.getState().agentOpen, false); assert.equal(useUi.getState().galleryOpen, false);
});
check('从运行状态打开助手同样收起生成记录', () => {
  useUi.getState().setGalleryOpen(true);
  useUi.getState().navigateRun({ scope: 'global', kind: 'assistant', startedAt: 0, editView: 'assistant' });
  assert.equal(useUi.getState().agentOpen, true); assert.equal(useUi.getState().galleryOpen, false);
});
await writeFile(resolve(out, 'summary.json'), JSON.stringify({ passed: checks.length, failed: 0, checks }, null, 2));
