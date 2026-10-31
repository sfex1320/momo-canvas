import { createRoot } from 'react-dom/client';
import { applyNodeChanges, ReactFlow } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';
import { ComfyNode } from '../../src/modules/canvas/nodes/ComfyNode';
import { ImageGenNode } from '../../src/modules/canvas/nodes/ImageGenNode';
import { useBoard } from '../../src/core/stores/boardStore';
import { useComfy } from '../../src/core/stores/comfyStore';
import type { AppNode, ComfyTemplate } from '../../src/core/types';

if (location.hostname !== '[::1]') throw Error('媒体界面验收使用独立 [::1] 来源');
window.fetch = async () => { throw Error('媒体界面验收不调用服务'); };
document.documentElement.dataset.theme = 'light';
const image = `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><defs><linearGradient id="bg" x2="0" y2="1"><stop stop-color="#dbdfed"/><stop offset="1" stop-color="#b7d6ca"/></linearGradient></defs><rect width="600" height="900" fill="url(#bg)"/><circle cx="300" cy="295" r="145" fill="#f9f2d5"/><path d="M0 630L210 400L420 640L600 450V900H0Z" fill="#648d8a"/><text x="300" y="775" text-anchor="middle" font-size="52" font-family="sans-serif" fill="white">合成验收图片</text></svg>')}`;
const template: ComfyTemplate = {id: 'qa-comfy', name: '结果里不应显示的模板名称', createdAt: 0, workflow: {'1': {class_type: 'PrimitiveStringMultiline', inputs: {value: '测试提示词'}}}, params: [{key: '1.value', nodeId: '1', input: 'value', label: '提示词', kind: 'text', value: '测试提示词'}]};
useComfy.setState({templates: [template], loaded: true});
const nodes: AppNode[] = [
  {id: 'qa-comfy-image', type: 'comfy', position: {x: 140, y: 140}, data: {status: 'done', templateId: template.id, params: {}, results: [image], picked: 0, textOut: '运行说明应从图片结果 DOM 移除'}},
  {id: 'qa-imagegen', type: 'imageGen', position: {x: 530, y: 140}, data: {status: 'done', prompt: '', results: [image], picked: 0}},
  {id: 'qa-comfy-text', type: 'comfy', position: {x: 920, y: 140}, data: {status: 'done', templateId: template.id, params: {}, results: [], picked: 0, textOut: '纯文字工作流的实际输出仍能阅读和复制。'}},
];
// 只替换此独立页面的内存节点及更新函数，不初始化或落盘用户画布。
useBoard.setState({nodes, edges: [], updateData: (id, patch) => useBoard.setState(s => ({nodes: s.nodes.map(node => node.id === id ? {...node, data: {...node.data, ...patch} as AppNode['data']} : node)})), onNodesChange: changes => useBoard.setState(s => ({nodes: applyNodeChanges(changes, s.nodes)}))});
const nodeTypes = {comfy: ComfyNode, imageGen: ImageGenNode};
function Preview() {
  const current = useBoard(s => s.nodes);
  return <><header style={{position: 'absolute', left: 24, top: 24, zIndex: 10, fontSize: 18}}>ComfyUI 单图 · 普通生图 · 纯文字</header><ReactFlow nodes={current} edges={[]} nodeTypes={nodeTypes} onNodesChange={useBoard.getState().onNodesChange} defaultViewport={{x: 0, y: 0, zoom: 1}} minZoom={1} maxZoom={1} nodesConnectable={false} /></>;
}
const style = document.createElement('style');
style.textContent = 'body{margin:0;background:var(--canvas-bg)}#root{width:100vw;height:100vh}';
document.head.appendChild(style);
createRoot(document.getElementById('root')!).render(<Preview />);
