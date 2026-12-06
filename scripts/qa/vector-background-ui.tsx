/** 真实矢量工具与重绘面板的隔离宿主，只使用合成素材。 */
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { VectorizeConfigPanel } from '../../src/modules/canvas/EditPanels';
import { VectorRebuildEditor } from '../../src/modules/canvas/VectorRebuildPanel';
import { useBoard } from '../../src/core/stores/boardStore';
import { useUi } from '../../src/core/stores/uiStore';
import { useSettings } from '../../src/core/stores/settingsStore';
import { useAssets } from '../../src/core/stores/assetStore';
import { DEFAULT_SETTINGS, type AppNode } from '../../src/core/types';
import { createVectorRebuildDraft } from '../../src/core/vectorRebuild/draft';
import { sha256Hex } from '../../src/core/vectorRebuild/hash';
import { readImagePixels, pixelsPng } from '../../src/core/imagePixels';
import { auditSvg } from '../../src/core/vectorRebuild/svgAudit';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';
if (!import.meta.env.DEV) throw Error('仅开发验收');
const q = (window as any).vectorBackgroundQA = { useBoard, useUi, useSettings, useAssets, readImagePixels, auditSvg };
const W = 480, H = 320;
q.svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${Array.from({ length: 16 }, (_, i) => `<rect id="bg-${i}" x="0" y="${i * 20}" width="480" height="20" fill="#${[210 - i * 3, 44 - i, 55 - i].map(n => n.toString(16).padStart(2, '0')).join('')}"/>`).join('')}<path id="title" d="M36 50H60V98H36ZM72 50H96V98H72ZM108 50H132V98H108Z" fill="#FFF0DF"/><circle id="subject" cx="330" cy="202" r="66" fill="#EBC695"/></svg>`;
q.svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(q.svg)}`;
q.source = await pixelsPng(await readImagePixels(q.svgUrl));
const sourceBytes = new Uint8Array(await (await fetch(q.source)).arrayBuffer());
q.hash = await sha256Hex(sourceBytes);
q.setup = (mode = 'legacy') => {
  q.mode = mode;
  const legacySvg = mode === 'occluded' ? q.svg.replace('</svg>', '<rect id="bg-occluder" x="310" y="184" width="48" height="38" fill="#AB222C"/></svg>') : q.svg;
  const boardId = 'vector-background-qa', draft = createVectorRebuildDraft({ boardId, nodeId: 'modern', probe: { src: q.source, hash: q.hash, width: W, height: H, revision: 0 } });
  draft.execution = 'done'; draft.config.engine = 'smart-vector'; draft.config.protectDetails = false;
  draft.candidates = [{ id: 'original', engine: 'smart-vector', engineVersion: 'synthetic-qa', svg: q.svg, preview: q.source, previewHash: q.hash, width: W, height: H, elapsedMs: 0, objects: [], objectsTruncated: false, quality: { status: 'NEEDS_REVIEW', profile: 'synthetic', issues: [] } }]; draft.selectedCandidateId = 'original';
  const nodes: AppNode[] = mode !== 'modern' ? [
    { id: 'source', type: 'image', position: { x: 0, y: 0 }, data: { src: q.source, status: 'done' } },
    { id: 'vector', type: 'vectorize', selected: true, position: { x: 400, y: 0 }, data: { status: 'done', preset: 'auto', colorMode: 'color', hierarchical: 'stacked', colorPrecision: 0, filterSpeckle: 0, pathPrecision: 2, geometry: false, result: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(legacySvg)}`, svg: legacySvg, resultW: W, resultH: H, report: '原稿', selfSig: 'legacy-signature' } },
  ] : [{ id: 'modern', type: 'image', position: { x: 0, y: 0 }, selected: true, data: { src: q.source, status: 'done', vectorRebuild: draft } }];
  const edges = mode !== 'modern' ? [{ id: 'source-vector', source: 'source', target: 'vector', sourceHandle: 'out', targetHandle: 'in' }] : [];
  useBoard.setState({ loaded: true, activeId: boardId, nodes, edges, archived: {}, order: [boardId], boards: { [boardId]: { meta: { id: boardId, name: '矢量背景验收', createdAt: 0, updatedAt: 0 }, nodes, edges, viewport: { x: 0, y: 0, zoom: 1 } } } });
  useSettings.setState({ settings: { ...DEFAULT_SETTINGS, save: { ...DEFAULT_SETTINGS.save, autoSave: false }, theme: 'light', models: { providers: [], defaults: {} } } });
  useAssets.setState({ loaded: true, folders: [], trash: [], items: [] });
  useUi.setState({ toasts: [], errlog: [], vectorRebuildNodeId: mode === 'modern' ? 'modern' : null, agentOpen: false, settingsOpen: false, zen: false });
  q.refresh?.(mode + ':' + Date.now());
};
function Host() {
  const [mode, refresh] = useState('legacy'); q.refresh = refresh;
  const nodes = useBoard(s => s.nodes), current = nodes.find(n => n.id === 'vector');
  return <main style={{ padding: 24, height: '100vh', background: 'var(--bg-app)', overflow: 'auto' }}>
    <h3>矢量背景 · 隔离验收</h3>
    {q.mode === 'modern' ? <VectorRebuildEditor key={mode} nodeId="modern" /> : <><img style={{ width: 'min(480px,100%)' }} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(String(current?.data.svg ?? q.svg))}`} /><VectorizeConfigPanel key={mode} /></>}
  </main>;
}
q.setup(); createRoot(document.getElementById('root')!).render(<Host />); q.ready = true;
