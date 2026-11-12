// 独立浏览器夹具：只注入内存任务，图片为本地示意图，不执行处理或模型请求。
import { createRoot } from 'react-dom/client';
import { ReactFlowProvider } from '@xyflow/react';
import type { AgentRuntimeRun, AgentRuntimeTask, AppNode } from '../../src/core/types';
import { AgentRunFeed } from '../../src/modules/agent/AgentRunFeed';
import { useAgent } from '../../src/core/stores/agentStore';
import { useBoard } from '../../src/core/stores/boardStore';
import { loadAgentRuns, useAgentRuns } from '../../src/core/agentRuntime/store';
import { getAgentDerivedCapability } from '../../src/core/agentRuntime/derivedCapabilities/index';
import { agentDerivedNodeOutputFingerprint } from '../../src/core/agentRuntime/derivedQuality';
import fixtures from './fixtures/agent-task-display-title.json';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';

const boardId = 'QetqsZRY', runId = 'agent_titles_browser_qa', conversationId = 'titles-browser-qa';
const image = `<svg xmlns="http://www.w3.org/2000/svg" width="849" height="849" viewBox="0 0 849 849"><rect width="849" height="849" fill="#eee9dd"/><path d="M90 650V300h220v350M120 300V190h160v110M150 190v-70h100v70M135 360h125M135 420h125M135 480h125M135 540h125M135 600h125M350 650l90-150 80 150 105-240 125 240" fill="none" stroke="#364d59" stroke-width="9"/><circle cx="574" cy="245" r="72" fill="none" stroke="#a8693d" stroke-width="9"/></svg>`;
const preview = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(image);
const groups: AppNode[] = ['原图', '放大', '矢量'].map((title, index) => ({ id: `titles-group-${index}`, type: 'group', position: { x: index * 500, y: 0 }, data: { title, status: 'idle' } }));
const nodes: AppNode[] = [
  { id: 'n_xE2F-vBs', type: 'image', position: { x: 0, y: 80 }, data: { src: preview, name: '原图', status: 'done' } },
  ...fixtures.map((fixture, index) => ({ id: `titles-result-${index}`, type: fixture.kind, position: { x: (index + 1) * 500, y: 80 }, data: { ...fixture.data, result: preview, resultW: fixture.output.width, resultH: fixture.output.height, pathCount: fixture.output.pathCount, ...(fixture.kind === 'vectorize' ? { svg: image } : {}), status: 'done' } } as AppNode)),
  ...groups,
];
const makeTask = (index: number): AgentRuntimeTask => {
  const fixture = fixtures[index], capability = getAgentDerivedCapability(fixture.kind)!;
  const id = `titles-task-${index}`, nodeId = `titles-result-${index}`, attemptId = `titles-attempt-${index}`, assetId = `titles-asset-${index}`;
  const data = nodes.find(node => node.id === nodeId)!.data;
  const outputFingerprint = agentDerivedNodeOutputFingerprint(data), signature = `browser-fixture-input-${index}`;
  return {
    id, nodeId, kind: fixture.kind as AgentRuntimeTask['kind'], goal: fixture.goal, data: structuredClone(fixture.data), agent: 'production', skills: [], dependsOn: [], inputs: ['n_xE2F-vBs'], status: 'succeeded', inputSignature: signature, outputFingerprint, outputAssetIds: [assetId], quality: [],
    attempts: [{ id: attemptId, signature, outputFingerprint, status: 'done', startedAt: 1000, finishedAt: 4000, estimatedCost: 0, assetIds: [assetId], derived: {
      schemaVersion: 1, kind: fixture.kind as 'enhanceLocal' | 'vectorize', costClass: 'free-local', runId, boardId, taskId: id, nodeId, attemptId, engine: capability.engines[0], inputSignature: signature, outputFingerprint, sourceTaskIds: [], inputNodeIds: ['n_xE2F-vBs'],
      assets: [{ assetId, kind: capability.outputKind, path: `browser-fixture/${index}.${fixture.kind === 'vectorize' ? 'svg' : 'png'}`, sha256: 'b'.repeat(64), width: fixture.output.width, height: fixture.output.height }],
      checks: capability.requiredChecks.map(rule => ({ rule, passed: true, evidence: '仅用于浏览器展示协议的隔离夹具' })), ...(fixture.output.pathCount === undefined ? {} : { objects: fixture.output.pathCount, facts: { pathCount: fixture.output.pathCount } }),
    } }],
  };
};
const makeRun = (scene: 'completed' | 'running'): AgentRuntimeRun => ({
  schemaVersion: 1, id: runId, boardId, conversationId, goal: '把原图本地放大到 4K，制作智能矢量，并按原图、放大、矢量整理', mode: 'autonomous', status: scene === 'completed' ? 'succeeded' : 'running', revision: 1, createdAt: 1, updatedAt: 4000, assumptions: [], questions: [], events: [], applied: true,
  tasks: fixtures.map((_, index) => { const task = makeTask(index); return scene === 'completed' ? task : { ...task, status: index === 0 ? 'running' : 'pending', attempts: [], outputAssetIds: [], outputFingerprint: undefined }; }),
  limits: { maxCalls: 1, maxCost: 0, maxRetries: 0, maxParallel: 1, perModelParallel: 1, timeoutMs: 600000, allowUnknownCost: false },
  goalSupervisor: { schemaVersion: 1, enabled: true, originalGoal: '按原图、放大、矢量整理', phase: scene === 'completed' ? 'completed' : 'executing', round: 1, maxRounds: 1, modelKey: 'qa::text', modelsSignature: 'qa', manifestFrozen: true, deliverables: [{ id: 'titles-layout', kind: 'layout', title: '原图、放大、矢量', sourceText: '按原图、放大、矢量整理', source: 'original-goal', required: true }], receipts: [], coverage: [], reworkCount: 0, reworkedTaskIds: [], createdAt: 1, updatedAt: 4000,
    toolReceipts: scene === 'completed' ? [{ id: 'titles-arrange', tool: 'canvas.arrange', status: 'done', args: { operation: 'apply', scope: 'board', runId }, result: { kind: 'done', data: { applied: true, receipt: { schemaVersion: 1, boardId, runId, scope: 'board', sectionSource: { runId, text: '按原图、放大、矢量整理' }, nodePositions: groups.map(node => ({ id: node.id, ...node.position })), sections: groups.map((node, index) => ({ groupId: node.id, title: node.data.title, category: `section-${index + 1}` })) } } } }] : [],
  },
});

await loadAgentRuns();
useAgent.setState({ conversationId, running: false, messages: [], attachments: [] });
useBoard.setState({ loaded: true, activeId: boardId, boards: {}, nodes, edges: [] });
const setScene = (scene: 'completed' | 'running') => {
  useBoard.setState({ nodes: nodes.map(node => node.id.startsWith('titles-result-') ? { ...node, data: { ...node.data, status: scene === 'running' ? 'running' : 'done' } } : node) });
  useAgentRuns.setState({ loaded: true, runs: [makeRun(scene)], error: undefined });
};
Object.assign(window, { p19TitlesQA: { setScene, setTheme: (theme: string) => { document.documentElement.dataset.theme = theme; }, snapshot: () => JSON.stringify(useAgentRuns.getState().runs), goals: fixtures.map(fixture => fixture.goal) } });
const style = document.createElement('style');
style.textContent = 'html,body{height:auto;min-height:100%;overflow:visible}body{margin:0;background:var(--bg-app);color:var(--text-1)}#root{min-height:100vh;height:auto;overflow:visible}.titles-qa{padding:20px 12px;max-width:440px;margin:0 auto}.titles-qa>h1{font-size:18px;margin:0 0 16px;color:var(--text-1)}@media(max-width:440px){.titles-qa{padding:12px 10px}}';
document.head.append(style);
setScene('completed');
createRoot(document.getElementById('root')!).render(<ReactFlowProvider><main className="titles-qa"><h1>图片处理任务</h1><AgentRunFeed runId={runId}/></main></ReactFlowProvider>);
