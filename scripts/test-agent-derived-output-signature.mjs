// 使用 bridge 的实际签名声明，隔离画布与原生端口；输入改动仍必须使签名失效。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const source = ts.createSourceFile('bridge.ts', await readFile('src/core/agentRuntime/bridge.ts', 'utf8'), ts.ScriptTarget.Latest, true);
const declaration = name => {
  const node = source.statements.find(n => ts.isFunctionDeclaration(n) ? n.name?.text === name : ts.isVariableStatement(n) && n.declarationList.declarations.some(d => d.name.getText(source) === name));
  assert(node, `缺少 bridge 声明 ${name}`);
  return node.getText(source);
};
const contents = `
import { agentFingerprint } from './src/core/agentRuntime/fingerprint';
import { agentTaskNodeKind, isAgentMultiStage } from './src/core/agentRuntime/multiStepPolicy';
import { AGENT_DERIVED_OUTPUT_KEYS, isAgentDerivedKind, assertAgentDerivedFactorTarget } from './src/core/agentRuntime/derivedTask';
import { agentDerivedNodeOutputFingerprint } from './src/core/agentRuntime/derivedQuality';
const useBoard = { getState: () => globalThis.__derivedSignature.board };
const useComfy = { getState: () => ({ templates: [] }) };
const assertAgentLocalExecutionTasks = () => {}, assertAgentTextModelSelection = () => {};
const agentModelsSignature = () => 'models', agentRunModelsSignature = () => 'models';
const collectUpstream = () => ({ images: ['source'], texts: [], videos: [], audios: [] });
const semanticSignature = () => 'source', agentDesignContractForTask = () => undefined;
const agentTaskGroupConfiguration = () => { throw Error('没有分组输入'); };
${['derivedOutputKeys', 'outputKeys', 'agentTaskNode', 'agentTaskSignature', 'agentTaskConfiguration', 'agentOutputDataFingerprint', 'agentTaskOutputFingerprint'].map(declaration).join('\n')}
export { agentDerivedNodeOutputFingerprint };
`;
const built = await build({ stdin: { contents, resolveDir: resolve('.'), loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const mod = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, require);
const api = mod.exports;
const node = { id: 'node', type: 'enhanceLocal', data: { engine: 'local', target: '4k', status: 'running' } };
const run = { boardId: 'board' }, task = { nodeId: 'node', kind: 'enhanceLocal', inputs: [], attempts: [] };
globalThis.__derivedSignature = { board: { activeId: 'board', boards: { board: {} }, nodes: [node], edges: [] } };
try {
  const signature = api.agentTaskSignature(run, task), configuration = api.agentTaskConfiguration(run, task);
  for (const [key, value] of Object.entries({ resultEngine: 'local', modelLocalUsed: false, hybridMaskPreview: 'data:image/png;base64,AAAA', hybridUsedLocal: false })) {
    const outputBefore = api.agentTaskOutputFingerprint(run, task);
    node.data[key] = value;
    assert.equal(api.agentTaskSignature(run, task), signature, `${key} 是运行输出，不应使输入签名变化`);
    assert.equal(api.agentTaskConfiguration(run, task), configuration, `${key} 不应使配置签名变化`);
    assert.notEqual(api.agentTaskOutputFingerprint(run, task), outputBefore, `${key} 应参与产物指纹`);
  }
  const output = api.agentTaskOutputFingerprint(run, task);
  assert.equal(output, api.agentDerivedNodeOutputFingerprint(node.data), '调度器与派生质量回执须计算相同的输出指纹');
  Object.assign(node.data, { status: 'done', progress: '完成', progressPct: 100, error: undefined });
  assert.equal(api.agentTaskSignature(run, task), signature, '进度和状态不改变输入签名');
  assert.equal(api.agentTaskOutputFingerprint(run, task), output, '进度和状态不改变稳定产物指纹');
  node.data.target = '8k';
  assert.notEqual(api.agentTaskSignature(run, task), signature, '真实目标尺寸变化必须改变输入签名');
  assert.notEqual(api.agentTaskConfiguration(run, task), configuration, '真实目标尺寸变化必须改变配置签名');
  console.log('通过：Agent 运行输出不改变输入签名；真实输入变化仍被检测。');
} finally {
  delete globalThis.__derivedSignature;
}
