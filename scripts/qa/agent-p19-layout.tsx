// 只用内存夹具，真实排版、GroupNode、NodeShell 和 ReactFlow；不初始化用户工程或模型。
import { createRoot } from 'react-dom/client';
import { ReactFlow, Background, ReactFlowProvider, useNodesState, type NodeProps } from '@xyflow/react';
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

const cycle = new URLSearchParams(location.search).has('cycle');
const titles = cycle ? ['原图', '文案', '审阅'] : ['原图', '放大', '矢量'];
const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="190" viewBox="0 0 320 190"><rect width="320" height="190" fill="#eee9dd"/><path d="M20 150L70 83l53 67 35-43 52 43 42-86 48 86M43 146V42h65v104M58 40V24h35v16M58 60h34M58 77h34M58 94h34M58 111h34M58 128h34" stroke="#364d59" stroke-width="3" fill="none"/><circle cx="174" cy="47" r="19" stroke="#a8693d" stroke-width="3" fill="none"/></svg>`;
const source = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(picture)}`;
const before: AppNode[] = titles.flatMap((title, i) => {
  const x = i * 525;
  return [
    { id: `layout_outer_${i}`, type: 'group', position: { x, y: 0 }, width: 448, height: 390, style: { width: 448, height: 390 }, data: { status: 'idle', title } },
    { id: `layout_inner_${i}`, type: 'group', parentId: `layout_outer_${i}`, position: { x: 32, y: 56 }, width: 384, height: 285, style: { width: 384, height: 285 }, data: { status: 'idle', title } },
    { id: `result_${i}`, type: i === 0 ? 'image' : i === 1 ? 'enhanceLocal' : 'vectorize', parentId: `layout_inner_${i}`, position: { x: 32, y: 56 }, width: 320, height: 190, data: { status: 'done', name: i === 0 ? 'P18 验收线稿' : i === 1 ? '本地放大' : '矢量', src: source, result: source } },
  ] as AppNode[];
});
for (let i = 0; i < 2; i++) {
  before.push({ id: `layout_other_${i}`, type: 'group', position: { x: i * 525, y: 460 }, width: 384, height: 170, style: { width: 384, height: 170 }, data: { status: 'idle', title: '其他' } });
  before.push({ id: `record_${i}`, type: 'note', parentId: `layout_other_${i}`, position: { x: 32, y: 56 }, width: 320, height: 80, data: { status: 'idle', name: '过程记录', text: i ? '放大与矢量均完成' : '保留输入与处理说明' } });
}
const edges = (cycle ? [[0, 1], [1, 2], [2, 0]] : [[0, 1], [0, 2]]).map(([a, b], i) => ({ id: `edge_${i}`, source: `result_${a}`, target: `result_${b}`, sourceHandle: 'out', targetHandle: 'in', type: 'straight' })) as AppEdge[];
const classification: SemanticClassification = {
  profile: 'custom', runId: 'p19-ui', sourceStamp: 'ui-fixture', originalNodeIds: before.map(n => n.id).sort(),
  members: before.filter(n => n.type !== 'group').map(n => ({ nodeId: n.id, category: n.id.startsWith('result_') ? `section-${Number(n.id.slice(-1)) + 1}` : 'records', source: { kind: n.type === 'note' ? 'definition-or-unverified-record' : 'ui-fixture' } })),
  reuseSources: [], unmet: [], sectionDefinitions: titles.map((title, i) => ({ id: `section-${i + 1}`, title })), sectionText: '分区：原图、放大、矢量', sectionDeliverableIds: ['layout'], unmappedNodeIds: [],
};
const baseline = new URLSearchParams(location.search).has('baseline');
let sequence = 0;
const plan = baseline ? undefined : planSemanticCanvasLayout(before, edges, classification, { direction: 'LR', gap: 80 }, () => `ui${++sequence}`);
if (plan && !plan.satisfied) throw Error(plan.unmet.join('；'));
const after = plan?.satisfied ? materializeWorkbenchTransaction(before, edges, plan.transaction) : structuredClone(before);
const prefixNodes = (nodes: AppNode[], prefix: string) => nodes.map(n => ({ ...n, id: prefix + n.id, ...(n.parentId ? { parentId: prefix + n.parentId } : {}), draggable: false, selectable: true }));
const prefixEdges = (prefix: string) => edges.map(e => ({ ...e, id: prefix + e.id, source: prefix + e.source, target: prefix + e.target }));
const originalNodes = prefixNodes(before, 'before_'), correctedNodes = prefixNodes(after, 'after_');
// 控制 props 固定显示排版快照；不让组的挂载期自动 fit 覆盖此次几何验收。
useBoard.setState({ loaded: true, activeId: 'p19-layout-ui', nodes: [...originalNodes, ...correctedNodes], edges: [...prefixEdges('before_'), ...prefixEdges('after_')], fitGroupToMembers: () => {}, relayoutGroup: () => {} });
// 展示真实运行卡片对本次排版结果的解释，不替换为测试页手写提示。
const statusRun: AgentRuntimeRun = {
  schemaVersion: 1, id: 'p19-ui', boardId: 'p19-layout-ui', conversationId: 'p19-cycle-ui', goal: '分区：原图、文案、审阅', mode: 'autonomous', status: 'succeeded', revision: 1, createdAt: 1, updatedAt: 2, summary: '画布已按相互引用关系整理。', assumptions: [], questions: [], events: [], applied: true, tasks: [], limits: { maxCalls: 1, maxCost: 0, maxRetries: 0, maxParallel: 1, perModelParallel: 1, timeoutMs: 600000, allowUnknownCost: false },
  goalSupervisor: { enabled: true, phase: 'completed', originalGoal: '分区：原图、文案、审阅', manifestFrozen: true, deliverables: [{ id: 'layout', kind: 'layout', title: '分区：原图、文案、审阅', sourceText: '分区：原图、文案、审阅', required: true, source: 'original-goal' }], receipts: [], coverage: [], reworkCount: 0, reworkedTaskIds: [], toolReceipts: [] },
};
if (cycle && plan?.satisfied) {
  const receipt = { schemaVersion: 1, boardId: statusRun.boardId, scope: 'board', sections: plan.sections.map(s => ({ ...s, groupId: 'after_' + s.groupId })), sectionSource: { ...plan.source, text: statusRun.goal }, nodePositions: correctedNodes.map(n => ({ id: n.id, x: n.position.x, y: n.position.y, ...(n.parentId ? { parentId: n.parentId } : {}) })) };
  statusRun.goalSupervisor!.toolReceipts!.push({ id: 'cycle-layout', tool: 'canvas.arrange', args: { operation: 'apply', scope: 'board', runId: statusRun.id }, status: 'done', result: { kind: 'done', data: { applied: true, ...plan.summary, receipt } } });
  useAgent.setState({ conversationId: statusRun.conversationId!, running: false });
  await loadAgentRuns();
  useAgentRuns.setState({ loaded: true, runs: [statusRun], error: undefined });
}

function PreviewNode({ id, data, selected }: NodeProps) {
  const record = id.includes('record_');
  return <NodeShell id={id} title={String(data.name)} icon={<IcImage size={17}/>} status="done" selected={selected} width={320} media={!record} hideUpstream>
    <div className="mnode-body">{record ? <div className="p19-record">{String(data.text)}</div> : <img src={source} alt="线稿预览" width="320" height="190"/>}</div><PortIn/><PortOut/>
  </NodeShell>;
}
const nodeTypes = { group: GroupNode, image: PreviewNode, enhanceLocal: PreviewNode, vectorize: PreviewNode, note: PreviewNode };
const fitCanvases: Array<() => Promise<boolean>> = [];
function Canvas({ nodes, prefix }: { nodes: AppNode[]; prefix: string }) {
  const [snapshot, , onNodesChange] = useNodesState(nodes);
  return <ReactFlowProvider><ReactFlow nodes={snapshot} onNodesChange={onNodesChange} edges={prefixEdges(prefix)} nodeTypes={nodeTypes} onInit={instance => fitCanvases.push(() => instance.fitView({ padding: .15, maxZoom: 1 }))} fitView fitViewOptions={{ padding: .15, maxZoom: 1 }} minZoom={.05} nodesDraggable={false} nodesConnectable={false} elementsSelectable panOnDrag={false} zoomOnScroll={false} zoomOnDoubleClick={false} proOptions={{ hideAttribution: true }}><Background color="var(--border)"/></ReactFlow></ReactFlowProvider>;
}
const style = document.createElement('style');
style.textContent = `html,body{height:auto;min-height:100%;overflow:visible}body{margin:0;background:var(--bg-app);color:var(--text-1)}#root{height:auto;min-height:100vh}.p19-page{padding:20px;display:grid;gap:16px;max-width:1800px;margin:auto}.p19-page h1{font-size:20px;margin:0}.p19-page p{font-size:12px;color:var(--text-3);margin:6px 0 0}.p19-card{min-width:0;border:1px solid var(--border);border-radius:var(--r-lg);overflow:hidden;background:var(--bg-canvas)}.p19-card header{padding:12px 16px;border-bottom:1px solid var(--border)}.p19-card h2{margin:0;font-size:14px}.p19-canvas{height:600px;width:100%}.p19-record{padding:15px;color:var(--text-2);font-size:12px;height:80px}.p19-canvas .mnode-body img{display:block}.p19-canvas .react-flow__edge-path{stroke:var(--accent);stroke-width:2}.p19-canvas .react-flow__node-group{background:transparent;border:0;padding:0}@media(max-width:600px){.p19-page{padding:10px;gap:12px}.p19-canvas{height:570px}.p19-card header{padding:10px}.p19-page h1{font-size:17px}}`;
document.head.append(style);
Object.assign(window, { p19LayoutQA: { before, after, sections: plan?.satisfied ? plan.sections : [], cycle, edgePolicy: plan?.satisfied ? plan.summary.edgePolicy : '', baseline, fitAll: () => Promise.all(fitCanvases.map(fit => fit())), setTheme: (theme: string) => { document.documentElement.dataset.theme = theme; } } });
createRoot(document.getElementById('root')!).render(<main className="p19-page"><div><h1>画布分区排版</h1><p>{cycle ? '原图、文案与审阅互相连回；过程记录保留在分区之外。' : '同一张原图分别连接放大与矢量；过程记录保留在分区之外。'}</p></div>{cycle && <ReactFlowProvider><AgentRunFeed runId={statusRun.id}/></ReactFlowProvider>}<section className="p19-card" data-case="before"><header><h2>排版前 · 8 个分区组</h2><p>重复套层，过程记录另成两组。</p></header><div className="p19-canvas"><Canvas nodes={originalNodes} prefix="before_"/></div></section><section className="p19-card" data-case="after"><header><h2>排版后 · 3 个分区组</h2><p>复用已有分区，按输入关系排列。</p></header><div className="p19-canvas"><Canvas nodes={correctedNodes} prefix="after_"/></div></section></main>);
