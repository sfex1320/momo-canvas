import { createRoot } from 'react-dom/client';
import type { ComfyData, ComfyTemplate } from '../../src/core/types';
import { useComfy } from '../../src/core/stores/comfyStore';
import { useBoard } from '../../src/core/stores/boardStore';
import { useUi } from '../../src/core/stores/uiStore';
import { useSettings } from '../../src/core/stores/settingsStore';
import { ComfyConfigPanel } from '../../src/modules/canvas/ComfyConfigPanel';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';

// ComfyUI 文本/图片映射交互验收夹具：真实 ComfyConfigPanel + 内存节点/模板；
// 不连真实 ComfyUI（object_info 由测试路由拦截）、不上传素材、不读写用户配置。
if (location.hostname !== '[::1]') throw Error('字段映射验收仅允许独立 [::1] 来源');
document.documentElement.dataset.theme = 'light';

const p = (nodeId: string, input: string, value: string, kind = 'text', label?: string): any =>
  ({ key: `${nodeId}.${input}`, nodeId, input, value, kind, label: label ?? input, widget: 'text', multiline: kind === 'text' });

/** 主模板：正/负提示词 + 正文 + system_prompt + 两个图片入口（暴露图片参数） */
const template: ComfyTemplate = {
  id: 'qa-text-map', name: '字段映射验收', createdAt: 1, outputNodeId: '9',
  workflow: {
    '1': { class_type: 'CLIPTextEncode', inputs: { text: '' }, _meta: { title: '正向提示词' } },
    '2': { class_type: 'PrimitiveStringMultiline', inputs: { value: '正文模板值' }, _meta: { title: '正文' } },
    '3': { class_type: 'CLIPTextEncode', inputs: { text: '负面模板' }, _meta: { title: '负面提示词' } },
    '4': { class_type: 'PrimitiveStringMultiline', inputs: { system_prompt: '系统模板' }, _meta: { title: '系统提示' } },
    '5': { class_type: 'LoadImage', inputs: { image: '占位A.png' }, _meta: { title: '主图入口' } },
    '6': { class_type: 'LoadImage', inputs: { image: '占位B.png' }, _meta: { title: '参考入口' } },
    '9': { class_type: 'SaveImage', inputs: { images: ['1', 0], filename_prefix: 'qa' }, _meta: { title: '输出' } },
  },
  params: [
    p('1', 'text', '', 'text', '正向提示词'),
    p('2', 'value', '正文模板值', 'text', '正文'),
    p('3', 'text', '负面模板', 'text', '负面提示词'),
    p('4', 'system_prompt', '系统模板', 'text', '系统提示'),
    p('5', 'image', '占位A.png', 'image', '主图入口'),
    p('6', 'image', '', 'image', '参考入口'),
  ],
};
/** 换模板后的孤儿映射验收：没有 2.value 字段 */
const other: ComfyTemplate = {
  id: 'qa-other', name: '无正文字段的另一模板', createdAt: 1, outputNodeId: '9',
  workflow: {
    '1': { class_type: 'CLIPTextEncode', inputs: { text: '' }, _meta: { title: '正向提示词' } },
    '9': { class_type: 'SaveImage', inputs: { images: ['1', 0], filename_prefix: 'qa2' }, _meta: { title: '输出' } },
  },
  params: [p('1', 'text', '', 'text', '正向提示词')],
};
useComfy.setState({ loaded: true, templates: [template, other] });
useSettings.setState((s) => ({ settings: { ...s.settings, comfy: { ...s.settings.comfy, host: 'http://[::1]:1430/__qa_comfy' } } }));
useUi.setState({ genPanelSuppressed: false });

const STALE_IMG = 'data:image/png;base64,U1RBTEUtb2xkLWltYWdl';
const data: ComfyData = {
  status: 'idle', results: [], picked: 0, templateId: template.id,
  params: { '2.value': '我的手填正文' },
  textInputMap: { '2.value': { from: 'node', nodeId: 'up-qwen' } },
};
const upstream: any = { id: 'up-qwen', type: 'prompt', position: { x: -260, y: 0 }, selected: false, data: { status: 'done', text: 'Qwen 当前输出' } };
const comfy: any = { id: 'qa-comfy', type: 'comfy', position: { x: 0, y: 0 }, selected: true, data };
useBoard.setState({
  nodes: [upstream, comfy],
  edges: [{ id: 'qa-edge', source: 'up-qwen', target: 'qa-comfy' }],
  updateData: (id: string, patch: any) =>
    useBoard.setState((s) => ({ nodes: s.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)) })),
});

(window as any).__review = {
  state: () => useBoard.getState().nodes.find((n) => n.id === 'qa-comfy')?.data,
  disconnect: () => useBoard.setState({ edges: [] }),
  connect: () => useBoard.setState({ edges: [{ id: 'qa-edge', source: 'up-qwen', target: 'qa-comfy' }] }),
  setTextMap: (map: any) => useBoard.getState().updateData('qa-comfy', { textInputMap: map }),
  connectImage: () => {
    const pixel = document.createElement('canvas');
    pixel.width = pixel.height = 2;
    const ctx = pixel.getContext('2d')!;
    ctx.fillStyle = '#4a7dff';
    ctx.fillRect(0, 0, 2, 2);
    useBoard.setState((s) => ({
      nodes: [...s.nodes.filter((n) => n.id !== 'up-image'), { id: 'up-image', type: 'image', position: { x: -260, y: 180 }, selected: false, data: { status: 'done', src: pixel.toDataURL('image/png') } } as any],
      edges: s.edges.some((e) => e.id === 'qa-img-edge') ? s.edges : [...s.edges, { id: 'qa-img-edge', source: 'up-image', target: 'qa-comfy' }],
    }));
  },
  disconnectImage: () => useBoard.setState((s) => ({ edges: s.edges.filter((e) => e.id !== 'qa-img-edge') })),
  setImageCase: () => useBoard.getState().updateData('qa-comfy', {
    params: { ...(useBoard.getState().nodes.find((n) => n.id === 'qa-comfy')?.data as any)?.params, '5.image': '本地图.png' },
    imageSlotMap: { '5.image': STALE_IMG, '6.image': STALE_IMG },
  }),
  switchTemplate: (id: string) => useBoard.getState().updateData('qa-comfy', { templateId: id, variantId: undefined, params: {}, paramsByVariant: undefined }),
};

const style = document.createElement('style');
style.textContent = 'body{margin:0;background:var(--canvas-bg);color:var(--text-1)}.qa-page{padding:20px;min-height:100vh}.qa-page .gen-panel{position:relative;inset:auto;transform:none;width:min(100%,1100px);margin:430px auto 30px;max-height:none}.qa-page .gd-side-panel{z-index:30}';
document.head.appendChild(style);
createRoot(document.getElementById('root')!).render(<main className="qa-page"><h1>ComfyUI 字段映射交互验收</h1><ComfyConfigPanel /></main>);
