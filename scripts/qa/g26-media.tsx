/** 真实节点、资产库和灯箱；只用测试内生成的媒体，不启动应用或调用模型。 */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ReactFlowProvider, ReactFlow } from '@xyflow/react';
import { Lightbox } from '../../src/App';
import { AssetLibrary } from '../../src/modules/assets/AssetLibrary';
import { ImageGenNode } from '../../src/modules/canvas/nodes/ImageGenNode';
import { ImageNode } from '../../src/modules/canvas/nodes/ImageNode';
import { makeThumb } from '../../src/ui/Thumb';
import { imageMediaKind, countGifFrames } from '../../src/ui/imageMedia';
import { defaultData, useBoard } from '../../src/core/stores/boardStore';
import { useAssets } from '../../src/core/stores/assetStore';
import { useUi } from '../../src/core/stores/uiStore';
import type { AssetItem } from '../../src/core/types';
import '@xyflow/react/dist/style.css';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/shell/shell.css';
import '../../src/modules/canvas/canvas.css';

const svg = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="960" height="600"><rect width="960" height="600" fill="#29465a"/><circle cx="710" cy="150" r="90" fill="#e0c992"/><path d="M0 600 330 210 690 600ZM430 600 720 340 960 600Z" fill="#628389"/><text x="70" y="125" fill="#f8f0da" font-family="sans-serif" font-size="52">MOMO / VECTOR</text></svg>');
// 固定三位 LZW：每个像素前 clear，不依赖安装图片处理工具。
function gif(frames: number) {
  const w = 160, h = 100;
  const bytes = [...new TextEncoder().encode('GIF89a'), w, 0, h, 0, 0x81, 0, 0, 41, 70, 90, 224, 201, 146, 98, 131, 137, 248, 240, 218,
    0x21, 0xff, 11, ...new TextEncoder().encode('NETSCAPE2.0'), 3, 1, 0, 0, 0];
  for (let f = 0; f < frames; f++) {
    bytes.push(0x21, 0xf9, 4, 4, 20, 0, 0, 0, 0x2c, 0, 0, 0, 0, w, 0, h, 0, 0, 2);
    const encoded: number[] = []; let bits = 0, used = 0;
    const code = (n: number) => { bits |= n << used; used += 3; while (used >= 8) { encoded.push(bits & 255); bits >>>= 8; used -= 8; } };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      code(4); code((x - (f ? 117 : 105)) ** 2 + (y - 25) ** 2 < 12 ** 2 ? 1 : y > 75 - Math.abs(x - 65) * 0.35 ? 2 : 0);
    }
    code(5); if (used) encoded.push(bits & 255);
    for (let n = 0; n < encoded.length; n += 255) bytes.push(Math.min(255, encoded.length - n), ...encoded.slice(n, n + 255));
    bytes.push(0);
  }
  bytes.push(0x3b);
  return 'data:image/gif;base64,' + btoa(String.fromCharCode(...bytes));
}
const animated = gif(2), staticGif = gif(1);
const asset = (id: string, src: string, mime: string, extra: Partial<AssetItem> = {}): AssetItem => ({ id, name: id === 'gif' ? '动图 · 山野微光' : '矢量 · 山野', kind: 'image', path: src, mime, width: mime === 'image/gif' ? 160 : 960, height: mime === 'image/gif' ? 100 : 600, size: 25000, source: 'canvas', boardId: 'g26-media', createdAt: 1, tags: [], ...extra });
useBoard.setState({ activeId: 'g26-media', nodes: [], edges: [] });
useAssets.setState({ loaded: true, open: false, items: [], folders: [], trash: [] });
let view: (v: string) => void;
const nodeTypes = { imageGen: ImageGenNode, image: ImageNode };
const api = {
  src: { gif: animated, svg, staticGif },
  nodes() {
    view('nodes'); useAssets.setState({ open: false }); useUi.getState().setLightbox(null);
    useBoard.setState({ nodes: [
      { id: 'gif-node', type: 'image', position: { x: 100, y: 130 }, data: { ...defaultData('image'), name: 'GIF · 山野微光', src: animated, status: 'done' } },
      { id: 'result-node', type: 'imageGen', position: { x: 550, y: 130 }, data: { ...defaultData('imageGen'), results: [svg, animated], picked: 0, status: 'done', prompt: '山野微光' } },
    ], edges: [] });
  },
  assets() {
    view('assets'); useUi.getState().setLightbox(null);
    useAssets.setState({ open: true, items: [asset('gif', animated, 'image/gif'), asset('svg', svg, 'image/svg+xml'), asset('mime-only', svg, 'image/svg+xml', { name: '由 MIME 识别的矢量', kind: 'vector' })] });
  },
  lightbox(kind: 'gif' | 'svg') { view('lightbox'); useAssets.setState({ open: false }); useUi.getState().setLightbox(kind === 'gif' ? animated : svg); },
  assetLightbox(kind: 'gif' | 'svg') {
    view('lightbox'); const path = `${location.origin}/g26-mime/${kind}-no-extension`;
    useAssets.setState({ open: false, items: [asset('mime-source', path, kind === 'gif' ? 'image/gif' : 'image/svg+xml')] });
    useUi.getState().setLightbox(path);
  },
  duplicateAssetNode() {
    view('nodes'); useUi.getState().setLightbox(null);
    const path = `${location.origin}/g26-mime/gif-duplicate-records`;
    useAssets.setState({ open: false, items: [asset('duplicate-a', path, 'image/gif', { width: 4096, height: 1000 }), asset('duplicate-b', path, 'image/gif', { width: 1000, height: 4096 })] });
    useBoard.setState({ nodes: [{ id: 'duplicate-node', type: 'image', position: { x: 100, y: 130 }, data: { ...defaultData('image'), name: '重复登记的动图', src: path, status: 'done' } }], edges: [] });
    return path;
  },
  stores: { useBoard, useAssets, useUi },
  async mediaChecks() {
    const first = await makeThumb(staticGif), repeated = await makeThumb(staticGif);
    const bytes = new Uint8Array(await (await fetch(animated)).arrayBuffer());
    const comment = new Uint8Array([0x21, 0xfe, 4, 0x2c, 0x2c, 0x2c, 0x2c, 0]);
    const commented = new Uint8Array(bytes.length + comment.length); commented.set(bytes.subarray(0, bytes.length - 1)); commented.set(comment, bytes.length - 1); commented[commented.length - 1] = 0x3b;
    return { staticThumb: first.startsWith('data:image/webp'), reused: first === repeated, noFilenameGuess: imageMediaKind('https://example.invalid/image.gif') === undefined,
      mimeOnly: imageMediaKind('https://example.invalid/no-extension', 'image/gif'), counted: countGifFrames(commented), malformed: countGifFrames(bytes.subarray(0, 20)) };
  },
};
(window as any).g26media = api;
function Fixture() {
  const [mode, setMode] = useState('nodes'); view = setMode;
  const nodes = useBoard(s => s.nodes);
  return <ReactFlowProvider><main style={{ height: '100vh', background: 'var(--bg-app)' }}>
    {mode === 'nodes' ? <ReactFlow key={window.innerWidth} nodes={nodes} edges={[]} nodeTypes={nodeTypes} defaultViewport={{ x: 0, y: 0, zoom: window.innerWidth < 1000 ? 0.8 : 1 }} proOptions={{ hideAttribution: true }} /> : null}
    <AssetLibrary key={mode} /><Lightbox />
  </main></ReactFlowProvider>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
