import { createRoot } from 'react-dom/client';
import { applyEdgeChanges, Handle, Position, ReactFlow, type Edge, type NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';
import { useBoard } from '../../src/core/stores/boardStore';
import { FlowEdge } from '../../src/modules/canvas/FlowEdge';

if (location.hostname !== '[::1]' && location.hostname !== 'localhost') throw Error('连线验收仅在本机运行');
document.documentElement.dataset.theme = 'light';

function QaNode({ data }: NodeProps) {
  return <div style={{ width: 180, height: 120, padding: 12, background: 'var(--panel)', border: '2px solid var(--panel-border)', borderRadius: 18 }}>
    <Handle type="target" position={Position.Left} />
    <strong>{String(data.label)}</strong>
    <Handle type="source" position={Position.Right} />
  </div>;
}
const nodes = [
  { id: 'left', type: 'qa', position: { x: 50, y: 220 }, data: { label: '左侧源节点' } },
  { id: 'middle', type: 'qa', position: { x: 440, y: 220 }, data: { label: '中间遮挡节点' } },
  { id: 'right', type: 'qa', position: { x: 900, y: 220 }, data: { label: '右侧目标节点' } },
] as any;
const edges: Edge[] = [{ id: 'cross-middle', source: 'left', target: 'right', type: 'flow' }];
useBoard.setState({
  nodes, edges: edges as any,
  onEdgesChange: (changes: any) => useBoard.setState((state) => ({ edges: applyEdgeChanges(changes, state.edges as Edge[]) as any })),
});
function Preview() {
  const currentEdges = useBoard((state) => state.edges);
  return <main style={{ width: '100vw', height: '100vh', background: 'var(--canvas-bg)' }}>
    <ReactFlow nodes={nodes} edges={currentEdges} nodeTypes={{ qa: QaNode }} edgeTypes={{ flow: FlowEdge }} defaultViewport={{ x: 0, y: 0, zoom: 1 }} minZoom={1} maxZoom={1} nodesDraggable={false} nodesConnectable={false} panOnDrag={false} zoomOnScroll={false} />
  </main>;
}
createRoot(document.getElementById('root')!).render(<Preview />);
