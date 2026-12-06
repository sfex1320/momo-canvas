/** 真实界面状态：两种侧栏互斥，关闭当前侧栏不重开另一栏。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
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
check('提示词工具按实际选中节点登记，不混入助手重开回调', () => {
  const ts = require('typescript'), file = 'src/core/runner.ts';
  const source = process.env.MOMO_QA_SOURCE_REF ? execFileSync('git', ['show', `${process.env.MOMO_QA_SOURCE_REF}:${file}`], { encoding: 'utf8' }) : readFileSync(file, 'utf8');
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const transform = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'llmTextTransform');
  const registration = transform.body.statements.find(ts.isReturnStatement).expression;
  assert.equal(registration.expression.getText(ast), 'trackRunCommand');
  const board = { nodes: [{ id: 'other', selected: false }, { id: 'prompt-node', selected: true }], activeId: 'prompt-board' };
  const details = new Function('useBoard', `return (${registration.arguments[1].getText(ast)});`)({ getState: () => board });
  assert.equal(details.nodeId, 'prompt-node'); assert.equal(details.boardId, 'prompt-board');
  assert.equal(details.reopen, undefined, '画布提示词工具不得登记创作助手回调');
});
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
for (const [agentOpen, galleryOpen] of [[false, false], [true, false], [false, true]]) {
  check(`节点运行导航保持侧栏状态：助手 ${agentOpen}、记录 ${galleryOpen}`, () => {
    useUi.setState({ agentOpen, galleryOpen, genPanelSuppressed: true, runNavigation: null });
    useUi.getState().navigateRun({ nodeId: 'agent_任务_节点', boardId: '另一画布', scope: 'global', kind: '提示词工具', startedAt: 0,
      editView: 'assistant' });
    const state = useUi.getState();
    assert.equal(state.agentOpen, agentOpen); assert.equal(state.galleryOpen, galleryOpen);
    assert.equal(state.genPanelSuppressed, false, '跳转节点后重新显示被 Esc 收起的底部参数面板');
    assert.equal(state.runNavigation.nodeId, 'agent_任务_节点'); assert.equal(state.runNavigation.boardId, '另一画布');
  });
}
await writeFile(resolve(out, 'summary.json'), JSON.stringify({ passed: checks.length, failed: 0, checks }, null, 2));
