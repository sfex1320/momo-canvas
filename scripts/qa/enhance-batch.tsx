/** P18-W9 隔离页面：真实画布、资产库、运行窗口和通知；运行器由测试服务器替换。 */
import { createRoot } from 'react-dom/client';
import { ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { SmartCanvas } from '../../src/modules/canvas/SmartCanvas';
import { AssetLibrary } from '../../src/modules/assets/AssetLibrary';
import { RunningNodes } from '../../src/modules/shell/Titlebar';
import { Toasts } from '../../src/ui/Toasts';
import { useBoard } from '../../src/core/stores/boardStore';
import { useAssets } from '../../src/core/stores/assetStore';
import { useSettings } from '../../src/core/stores/settingsStore';
import { useUsage } from '../../src/core/stores/usageStore';
import { useUi } from '../../src/core/stores/uiStore';
import { DEFAULT_SETTINGS } from '../../src/core/types';
import * as control from '../../src/core/runControl';
import { batchCanvasSources } from '../../src/core/enhanceBatch';
import { createEnhanceBatch } from '../../src/core/enhanceBatchRuntime';
import '@xyflow/react/dist/style.css';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/shell/shell.css';
import '../../src/modules/assets/assets.css';

if (!import.meta.env.DEV) throw Error('仅开发验收');
const q = (window as any).batchQA = { control, useBoard, useAssets, useUi, useSettings, createEnhanceBatch, batchCanvasSources,
  calls: [], active: 0, maximum: 0, pending: new Map(), failures: new Set(), spent: 0, hold: true };
q.pictures = Array.from({ length: 8 }, (_, index) => {
  const canvas = document.createElement('canvas'); canvas.width = 480; canvas.height = 280;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = ['#e7eee6', '#e9e7f4', '#f7e9d5'][index % 3]; ctx.fillRect(0, 0, 480, 280);
  ctx.fillStyle = ['#357568', '#62569c', '#b67245'][index % 3]; ctx.fillRect(280, 36, 150, 208);
  ctx.font = '36px sans-serif'; ctx.fillText('MOMO', 28, 86); ctx.font = '20px sans-serif'; ctx.fillText(`BATCH / 0${index + 1}`, 30, 128);
  ctx.fillRect(30, 186, 178, 3); return canvas.toDataURL();
});
q.setup = (count = 3) => {
  control.abortAll();
  for (const [id] of Object.entries(control.useRunTasks.getState().tasks)) control.endTask(id);
  control.flushRunNotifications(); control.useRunTasks.setState({ recent: [] });
  q.calls = []; q.active = q.maximum = q.spent = 0; q.pending.clear(); q.failures = new Set();
  const nodes = Array.from({ length: count }, (_, index) => ({ id: `source-${index}`, type: index === 1 ? 'imageGen' : index === 2 ? 'enhanceLocal' : 'image',
    selected: false, position: { x: 0, y: index * 350 }, data: { status: 'done', name: `原图 ${index + 1}`,
      ...(index === 1 ? { results: [q.pictures[index]], picked: 0, prompt: '离线测试图' } : index === 2 ? { result: q.pictures[index], preset: 'balanced', target: '4k', outputFormat: 'png' } : { src: q.pictures[index] }) } }));
  const boardId = 'batch-qa';
  useBoard.setState({ loaded: true, activeId: boardId, nodes, edges: [], archived: {}, order: [boardId], boards: {
    [boardId]: { meta: { id: boardId, name: '批量放大验收', createdAt: 0, updatedAt: 0 }, nodes, edges: [], viewport: { x: 180, y: 45, zoom: 0.75 } },
  } });
  useAssets.setState({ loaded: false, open: false, folders: [], trash: [], items: q.pictures.slice(0, 3).map((src: string, index: number) => ({
    id: `asset-${index}`, kind: 'image', path: src, thumb: src, name: `素材 ${index + 1}`, mime: 'image/png', size: 1200, source: 'import', boardId, createdAt: index + 1,
  })) });
  useSettings.setState({ settings: { ...DEFAULT_SETTINGS, theme: 'light', save: { ...DEFAULT_SETTINGS.save, autoSave: false }, models: { providers: [], defaults: {} } } });
  useUsage.setState({ todayCost: () => q.spent });
  useUi.setState({ toasts: [], errlog: [], agentOpen: false, galleryOpen: false, runNavigation: null, zen: false, settingsOpen: false });
  document.documentElement.dataset.theme = 'light';
};
q.release = (id?: string) => id ? q.pending.get(id)?.() : [...q.pending.values()].forEach((resolve: () => void) => resolve());
function Capture() { q.flow = useReactFlow(); return null; }
q.setup();
createRoot(document.getElementById('root')!).render(<ReactFlowProvider><Capture /><div className="titlebar"><b>批量放大 · 隔离验收</b><RunningNodes /></div><SmartCanvas /><AssetLibrary /><Toasts /></ReactFlowProvider>);
q.ready = true;
