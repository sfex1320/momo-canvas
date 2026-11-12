import { createRoot } from 'react-dom/client';
import { ReactFlow, ReactFlowProvider, Background, type ReactFlowInstance } from '@xyflow/react';
import { ImageEditNode } from '../../src/modules/canvas/nodes/ImageEditNode';
import { StoryboardNode } from '../../src/modules/canvas/nodes/StoryboardNode';
import { CharCardNode } from '../../src/modules/canvas/nodes/CharCardNode';
import { EcomImageNode } from '../../src/modules/canvas/nodes/EcomImageNode';
import { useBoard, defaultData } from '../../src/core/stores/boardStore';
import { useSettings } from '../../src/core/stores/settingsStore';
import { useUi } from '../../src/core/stores/uiStore';
import type { AppNode } from '../../src/core/types';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';
import '@xyflow/react/dist/style.css';

// 所有图像为本页内存绘制；不初始化应用、不加载用户数据、不请求任何模型。
function image(label: string, variant = 0, tall = false): string {
  const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = tall ? 520 : 180;
  const context = canvas.getContext('2d')!;
  context.fillStyle = ['#e9e2d1', '#c3d3cf', '#e7cdb9', '#d8cbd9'][variant % 4]; context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#344d53'; context.fillRect(34, 30, 84, canvas.height - 60);
  context.fillStyle = '#c56442'; context.beginPath(); context.arc(205, tall ? 180 : 90, 57, 0, Math.PI * 2); context.fill();
  context.fillStyle = '#f3dca6'; context.fillRect(72, tall ? 310 : 86, 170, 40);
  context.fillStyle = '#344d53'; context.font = 'bold 18px sans-serif'; context.fillText(label, 140, tall ? 440 : 154);
  return canvas.toDataURL('image/png');
}
const source = image('REFERENCE'), tiles = [0, 1, 2, 3].map(i => image('FRAME ' + (i + 1), i));
const pending = (kind: string) => ({ taskId: kind, kind, selection: 'offline-selection', signature: 'offline-source', questionId: 'confirm-' + kind });
const nodes = [
  { id: 'parts', type: 'imageEdit', position: { x: 40, y: 50 }, data: { ...defaultData('imageEdit'), operation: 'parts', agentCapability: 'parts', status: 'idle', result: source, results: [source],
    multiStepState: { preparedSource: 'offline-source', pending: pending('parts') }, agentSummary: '已完成免费识别，等待确认框选',
    reportDetail: '已在本机识别2个部件。请打开拆件面板确认要保留的框，确认后再决定是否付费重绘。', quickElementJob: { id: 'offline-parts', hostNodeId: 'parts', sourceNodeId: 'parts', sourceSrc: source, items: [{ id: 'part-a', selected: true }, { id: 'part-b', selected: true }] } } },
  { id: 'preset', type: 'imageEdit', position: { x: 510, y: 50 }, data: { ...defaultData('imageEdit'), operation: 'creativePreset', agentCapability: 'creativePreset', presetId: 'ai-story4', scene: '同一场景的四种发展', status: 'done', results: tiles, result: tiles[0], picked: 0, productionReady: true,
    agentSummary: 'Agent 模板 · 4张', reportDetail: '使用剧情推演四宫格原模板，一次生成整图后按story4免费切出4张，源图和整图均保留。',
    multiStepFacts: { presetId: 'ai-story4', gridPresetId: 'story4', expectedCount: 4, actualCount: 4, childNodeId: 'offline-child' } } },
  { id: 'storyboard', type: 'storyboard', position: { x: 980, y: 50 }, data: { ...defaultData('storyboard'), agentCapability: 'storyboard', status: 'done', count: 2, shotSec: 4, style: '水彩淡彩', story: '', productionReady: true,
    shots: [{ time: '0–4秒', prompt: '镜头一：主角在窗边看见一束暖光。', img: tiles[0] }, { time: '4–8秒', prompt: '镜头二：主角走向门口，抬手轻轻推门。', img: tiles[1] }],
    agentSummary: 'Agent 分镜 · 2镜均有图', reportDetail: '沿已完成的分镜正文逐镜出图；2个镜头对应2张图片。' } },
  { id: 'char', type: 'charCard', position: { x: 40, y: 510 }, data: { ...defaultData('charCard'), agentCapability: 'charCard', status: 'idle', deliverables: ['turnaround', 'expressions'],
    profile: { name: '小川', nameEn: 'XIAO CHUAN', age: '24', occupation: '旅行者', artStyle: '水彩淡彩', appearance: '短发与圆框眼镜', outfit: '浅色外套', keywords: ['温和', '自然'], intro: '已准备角色档案和素材提示词。确认要生成的素材后继续。' },
    prompts: { turnaround: '同一角色的正面、侧面与背面', expressions: '同一角色的不同表情' }, results: {}, multiStepState: { preparedSource: 'offline-source', pending: pending('charCard') },
    agentSummary: '已准备角色素材，等待确认勾选', reportDetail: '当前勾选三视图和表情，只生成用户确认后的素材。' } },
  { id: 'ecom', type: 'ecomImage', position: { x: 510, y: 570 }, data: { ...defaultData('ecomImage'), agentCapability: 'ecomImage', status: 'done', sliceCount: 2, result: image('PRODUCT DETAIL', 0, true), resultW: 320, resultH: 520, productionReady: true,
    analysis: { product: { name: '随行杯', category: '生活用品', sellingPoints: ['轻便', '保温'] } },
    slides: [{ title: '轻装出发', prompt: '杯子主视觉', copy: '轻便随行', entryEdge: '顶部留白', exitEdge: '米白背景', img: tiles[2] }, { title: '细节设计', prompt: '杯盖细节', copy: '日常好用', entryEdge: '米白背景', exitEdge: '底部留白', img: tiles[3] }],
    agentSummary: 'Agent 长图 · 2片已拼接', reportDetail: '按照已确认切片顺序生成两张图片并拼接长图，边界规则和最终尺寸已核对。' } },
] as unknown as AppNode[];
const edges: [] = [];
useBoard.setState({ loaded: true, activeId: 'p19-multi-ui', nodes, edges, boards: { 'p19-multi-ui': { meta: { id: 'p19-multi-ui', name: '多阶段离线界面' }, nodes, edges } } } as never);
useSettings.setState(state => ({ settings: { ...state.settings, theme: 'light', models: { ...state.settings.models, providers: [], defaults: {} } } }));
let flow: ReactFlowInstance;
const afterFrames = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
const state = { ready: false, source, nodes,
  setTheme: async (theme: string) => { document.documentElement.dataset.theme = theme; await afterFrames(); },
  fit: async () => { await flow.fitView({ padding: .08, maxZoom: 1 }); await afterFrames(); },
  focus: async (id: string) => { const node = nodes.find(node => node.id === id)!, width = flow.getNode(id)?.measured?.width ?? 440, zoom = Math.min(.85, 320 / width); await flow.setViewport({ x: 20 - node.position.x * zoom, y: 58 - node.position.y * zoom, zoom }); await afterFrames(); },
  ui: () => ({ layerEditorNodeId: useUi.getState().layerEditorNodeId, layerEditorMode: useUi.getState().layerEditorMode, quickElementStep: useUi.getState().quickElementStep }),
};
Object.assign(window, { p19MultiUI: state });
const style = document.createElement('style'); style.textContent = 'html,body,#root{height:100%;width:100%;margin:0;overflow:hidden}body{background:var(--bg-app);color:var(--text-1)}.multi-ui{height:100%;width:100%;position:relative}.multi-caption{position:absolute;top:8px;left:16px;z-index:5;color:var(--text-3);font-size:12px;pointer-events:none}.multi-caption b{font-weight:500;color:var(--text-2)}'; document.head.append(style);
function Scene() {
  const currentNodes = useBoard(board => board.nodes), currentEdges = useBoard(board => board.edges);
  return <main className="multi-ui"><p className="multi-caption"><b>创作助手 · 多阶段处理</b>　离线界面验收</p><ReactFlow nodes={currentNodes} edges={currentEdges}
    nodeTypes={{ imageEdit: ImageEditNode, storyboard: StoryboardNode, charCard: CharCardNode, ecomImage: EcomImageNode }} fitView fitViewOptions={{ padding: .08, maxZoom: 1 }}
    onInit={instance => { flow = instance; state.ready = true; }}><Background /></ReactFlow></main>;
}
createRoot(document.getElementById('root')!).render(<ReactFlowProvider><Scene /></ReactFlowProvider>);
