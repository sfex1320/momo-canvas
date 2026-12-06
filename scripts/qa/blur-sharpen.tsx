import { createRoot } from 'react-dom/client';
import { ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { SmartCanvas } from '../../src/modules/canvas/SmartCanvas';
import { useBoard } from '../../src/core/stores/boardStore';
import { useAssets } from '../../src/core/stores/assetStore';
import { useUi } from '../../src/core/stores/uiStore';
import { useSettings } from '../../src/core/stores/settingsStore';
import { useRunTasks, abortAll } from '../../src/core/runControl';
import { readImagePixels } from '../../src/core/imagePixels';
import { processBlurSharpenImage } from '../../src/core/blurSharpenClient';
import { applyBlurSharpen } from '../../src/core/blurSharpenRuntime';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';

const q: any = (window as any).blurQA = { useBoard, useAssets, useUi, useRunTasks, readImagePixels, applyBlurSharpen, processBlurSharpenImage };
q.image = (w = 640, h = 420) => {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const x = canvas.getContext('2d')!;
  x.fillStyle = '#f0e8d7'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#45746d'; x.fillRect(w * .12, h * .13, w * .25, h * .66);
  x.fillStyle = '#e8a676'; x.beginPath(); x.arc(w * .65, h * .5, h * .28, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#244947'; x.font = `600 ${Math.round(w * .07)}px sans-serif`; x.fillText('MOMO', w * .45, h * .56);
  for (let i = 0; i < 15; i++) { x.fillStyle = i % 2 ? '#ead9b9' : '#688e85'; x.fillRect(w * .1 + i * 5, h * .84, 2, h * .04); }
  return canvas.toDataURL('image/png');
};
q.src = q.image();
useSettings.setState(s => ({ loaded: true, settings: { ...s.settings, sound: false, codexChatEnabled: false, codexImageEnabled: false, models: { providers: [], defaults: {} }, save: { ...s.settings.save, autoSave: false } } }));
q.setup = ({ theme = 'light', width = 320, source = q.src, legacy = false } = {}) => {
  abortAll(); useUi.getState().closeMediaEdit(); useRunTasks.setState({ tasks: {}, recent: [] });
  const boardId = 'blur-qa-board';
  const nodes: any[] = [{ id: 'source', type: 'image', selected: true, position: { x: 0, y: 0 }, data: { src: source, dims: { w: 640, h: 420 }, name: '色彩与细节', status: 'done', storyTile: true, tileSize: { w: width, h: width * 420 / 640 }, ...(legacy ? { backgroundRepair: { schemaVersion: 1 }, model: '背景修复 · 线性渐变', report: '旧背景修复成品', reportDetail: '原有背景修复详情保留' } : {}) } }];
  const edges: any[] = [], meta = { id: boardId, name: '模糊锐化验收', createdAt: 1, updatedAt: 1, viewport: { x: 0, y: 0, zoom: 1 } };
  useBoard.setState({ loaded: true, activeId: boardId, nodes, edges, boards: { [boardId]: { meta, nodes, edges } }, order: [boardId], archived: {} });
  useAssets.setState({ loaded: true, items: [], folders: [], trash: [], open: false });
  useUi.setState({ agentOpen: false, runLogOpen: false, genPanelSuppressed: true, toasts: [], errors: [] });
  document.documentElement.dataset.theme = theme;
};
q.center = async () => { const r = document.querySelector('.canvas-wrap')!.getBoundingClientRect(); await q.flow.setViewport({ x: (r.width - 320) / 2, y: 360, zoom: 1 }, { duration: 0 }); };
q.open = () => useUi.getState().openMediaEdit('source', 'blurSharpen');
q.setup();
function App() { q.flow = useReactFlow(); return <div className="workspace" style={{ inset: '10px 0 0' }}><SmartCanvas /></div>; }
createRoot(document.getElementById('root')!).render(<ReactFlowProvider><App /></ReactFlowProvider>);
