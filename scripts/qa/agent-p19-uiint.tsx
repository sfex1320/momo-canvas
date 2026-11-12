// 离线浏览器夹具：真实排版事务、分区组件、画布 Store 和 ReactFlow；不加载用户数据。
import { createRoot } from 'react-dom/client';
import { ReactFlow, ReactFlowProvider, Background, applyNodeChanges, type NodeProps } from '@xyflow/react';
import { useAgentArrangeAutoFit } from '../../src/modules/canvas/useAgentArrangeAutoFit';
import { GroupNode } from '../../src/modules/canvas/nodes/GroupNode';
import { NodeShell, PortIn, PortOut } from '../../src/modules/canvas/NodeShell';
import { IcImage } from '../../src/ui/icons';
import { useBoard } from '../../src/core/stores/boardStore';
import { useAgent } from '../../src/core/stores/agentStore';
import { loadAgentRuns, useAgentRuns } from '../../src/core/agentRuntime/store';
import { AgentRunFeed } from '../../src/modules/agent/AgentRunFeed';
import { planSemanticCanvasLayout } from '../../src/core/agentRuntime/semanticCanvasLayout';
import { materializeWorkbenchTransaction } from '../../src/core/agentRuntime/canvasLayout';
import type { SemanticClassification } from '../../src/core/agentRuntime/semanticCanvasSections';
import type { AppNode, AppEdge, AgentRuntimeRun } from '../../src/core/types';
import '@xyflow/react/dist/style.css';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';

const names = ['原图', '放大', '矢量'];
const art = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="190"><rect width="320" height="190" fill="#eee9dd"/><path d="M20 150L70 83l53 67 35-43 52 43 42-86 48 86M43 146V42h65v104M58 40V24h35v16" stroke="#364d59" stroke-width="3" fill="none"/><circle cx="174" cy="47" r="19" stroke="#a8693d" stroke-width="3" fill="none"/></svg>`;
const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(art)}`;
const before: AppNode[] = names.map((name, i) => ({ id: `result_${i}`, type: i === 0 ? 'image' : i === 1 ? 'enhanceLocal' : 'vectorize', position: { x: 1000 + i * 500, y: 900 }, width: 320, height: 190, data: { status: 'done', name, src, result: src } } as AppNode));
const edges = [[0, 1], [0, 2]].map(([a, b], i) => ({ id: `edge_${i}`, source: `result_${a}`, target: `result_${b}`, sourceHandle: 'out', targetHandle: 'in', type: 'straight' })) as AppEdge[];
const classification: SemanticClassification = {
  profile: 'custom', runId: 'uiint-run', sourceStamp: 'uiint-fixture', originalNodeIds: before.map(n => n.id).sort(),
  members: before.map((node, i) => ({ nodeId: node.id, category: `section-${i + 1}`, source: { kind: 'ui-fixture' } })),
  reuseSources: [], unmet: [], sectionDefinitions: names.map((title, i) => ({ id: `section-${i + 1}`, title })), sectionText: '分区：原图、放大、矢量', sectionDeliverableIds: ['layout'], unmappedNodeIds: [],
};
let sequence = 0;
const plan = planSemanticCanvasLayout(before, edges, classification, { direction: 'LR', gap: 80 }, () => `uiint${++sequence}`);
if (!plan.satisfied) throw Error(plan.unmet.join('；'));
const after = materializeWorkbenchTransaction(before, edges, plan.transaction);
const receipt = { schemaVersion: 1, boardId: 'uiint-board', scope: 'board', runId: 'uiint-run', sections: plan.sections, sectionSource: { ...plan.source, text: classification.sectionText }, nodePositions: after.map(n => ({ id: n.id, x: n.position.x, y: n.position.y, ...(n.parentId ? { parentId: n.parentId } : {}) })) };
const baseRun: AgentRuntimeRun = {
  schemaVersion: 1, id: 'uiint-run', boardId: 'uiint-board', conversationId: 'uiint-conversation', goal: '分区：原图、放大、矢量', mode: 'autonomous', status: 'succeeded', revision: 1, createdAt: 1, updatedAt: 2, summary: '画布已按输入关系整理。', assumptions: [], questions: [], events: [], applied: true, tasks: [], limits: { maxCalls: 1, maxCost: 0, maxRetries: 0, maxParallel: 1, perModelParallel: 1, timeoutMs: 600000, allowUnknownCost: false },
  goalSupervisor: { enabled: true, phase: 'completed', originalGoal: '分区：原图、放大、矢量', manifestFrozen: true, deliverables: [], receipts: [], coverage: [], reworkCount: 0, reworkedTaskIds: [], toolReceipts: [] },
};
useAgent.setState({ conversationId: baseRun.conversationId!, running: false });
await loadAgentRuns();
// 加载任务会初始化画布；隔离夹具须在初始化结束后注入内存节点。
useBoard.setState({ loaded: true, activeId: 'uiint-board', nodes: before, edges, fitGroupToMembers: () => {}, relayoutGroup: () => {} });
useAgentRuns.setState({ loaded: true, runs: [], error: undefined });
let starts = 0, latestViewport = { x: 0, y: 0, zoom: 1 }, instance: any;
let runBoard = 'uiint-board';
function publish(status: 'intent' | 'done') {
  const tool = { id: 'arrange-1', tool: 'canvas.arrange', args: { operation: 'apply', scope: 'board', runId: baseRun.id }, status, ...(status === 'done' ? { result: { kind: 'done', data: { applied: true, receipt: { ...receipt, boardId: runBoard } } } } : {}) };
  useAgentRuns.setState({ runs: [{ ...baseRun, boardId: runBoard, goalSupervisor: { ...baseRun.goalSupervisor!, toolReceipts: [tool] } } as AgentRuntimeRun] });
}
function PreviewNode({ id, data, selected }: NodeProps) {
  return <NodeShell id={id} title={String(data.name)} icon={<IcImage size={17}/>} status="done" selected={selected} width={320} media hideUpstream><div className="mnode-body"><img src={src} alt="线稿预览" width="320" height="190"/></div><PortIn/><PortOut/></NodeShell>;
}
const nodeTypes = { group: GroupNode, image: PreviewNode, enhanceLocal: PreviewNode, vectorize: PreviewNode };
function Scene() {
  const nodes = useBoard(s => s.nodes);
  const markViewChange = useAgentArrangeAutoFit();
  return <div className="uiint-app"><div className="uiint-canvas"><ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onlyRenderVisibleElements={new URLSearchParams(location.search).has('offscreen')} onNodesChange={changes => useBoard.setState(state => ({ nodes: applyNodeChanges(changes, state.nodes) as AppNode[] }))} onInit={flow => { instance = flow; }} onMoveStart={() => { starts++; }} onMove={(event, viewport) => { if (event) markViewChange(); latestViewport = viewport; }} minZoom={.05} maxZoom={2.5} nodesDraggable={false} nodesConnectable={false} panOnDrag proOptions={{ hideAttribution: true }}><Background color="var(--dot)"/></ReactFlow></div><aside><h1>创作助手</h1><AgentRunFeed runId="uiint-run"/></aside></div>;
}
Object.assign(window, { p19Uiint: {
  ready: () => !!instance,
  begin: (boardId = 'uiint-board') => { runBoard = boardId; publish('intent'); },
  finish: () => { useBoard.setState({ nodes: after }); publish('done'); },
  repeat: () => publish('done'),
  setViewport: (viewport: { x: number; y: number; zoom: number }) => instance.setViewport(viewport),
  resetStarts: () => { starts = 0; },
  state: () => ({ starts, viewport: latestViewport, groups: plan.sections.map(s => s.groupId) }),
  setTheme: (theme: string) => { document.documentElement.dataset.theme = theme; },
} });
const style = document.createElement('style');
style.textContent = `html,body,#root{width:100%;height:100%;margin:0}.uiint-app{display:flex;width:100%;height:100%;background:var(--bg-app);color:var(--text-1)}.uiint-canvas{flex:1;min-width:0;height:100%;background:var(--bg-canvas)}.uiint-canvas .react-flow__node-group{background:transparent;border:0;padding:0}.uiint-canvas .mnode-body img{display:block}.uiint-canvas .react-flow__edge-path{stroke:var(--accent);stroke-width:2}aside{width:360px;flex:none;overflow:auto;padding:16px;background:var(--bg-panel);border-left:1px solid var(--border);box-sizing:border-box}aside h1{font-size:17px;margin:0 0 16px}@media(max-width:600px){.uiint-app{display:block;overflow:auto}.uiint-canvas{width:100%;height:65vh}aside{width:100%;min-height:35vh;border-left:0;border-top:1px solid var(--border)}}`;
document.head.append(style);
createRoot(document.getElementById('root')!).render(<ReactFlowProvider><Scene/></ReactFlowProvider>);
